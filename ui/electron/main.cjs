// Electron 主进程：拉起 server.py（Python 后端），把窗口指向本地接口。
// 用 CommonJS —— Electron 的 ESM 主进程还没法 import { app } from "electron"。
const { app, BrowserWindow, Menu, dialog, ipcMain, nativeImage } = require("electron");
const { spawn } = require("node:child_process");
const {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} = require("node:fs");
const { createHash } = require("node:crypto");
const path = require("node:path");

// 本应用仅访问本地 127.0.0.1 后端，禁用系统代理避免本地接口被拦截
app.commandLine.appendSwitch("no-proxy-server");

if (process.argv.includes("--thumb-worker")) {
  require("./thumb-worker.cjs");
  return;
}

const isPackaged = app.isPackaged;
const here = __dirname;
const uiRoot = path.resolve(here, "..");
const projectRoot = isPackaged
  ? path.dirname(process.execPath)
  : path.resolve(here, "..", "..");
const bundledServer = path.join(process.resourcesPath, "backend", "server.exe");
const devUrl = process.env.VITE_DEV_SERVER_URL || "";

/** .venv 里的 pythonw（无控制台窗口）；找不到就退回 python.exe */
function pythonPath() {
  const pythonw = path.join(projectRoot, ".venv", "Scripts", "pythonw.exe");
  if (existsSync(pythonw)) return pythonw;
  return path.join(projectRoot, ".venv", "Scripts", "python.exe");
}

let server = null;
let serverPort = 0;
let window = null;
let quitting = false;

// 封面缩略图：交给系统（视频取首帧、图片缩放）。内存 + 磁盘两级缓存，
// 因为抽视频首帧一次要几百毫秒，五千多张卡片重复取会明显卡。
const thumbsDir = path.join(projectRoot, "data", "thumbs");
const thumbCache = new Map();
const thumbPending = new Map();
const THUMB_CACHE_LIMIT = 800;
const THUMB_WORKERS = 4;

// 抽视频首帧是主进程的活，一次几百毫秒。并发放开会把窗口卡住，排个队慢慢来。
let thumbRunning = 0;
const thumbWaiting = [];

function takeThumbSlot() {
  if (thumbRunning < THUMB_WORKERS) {
    thumbRunning += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => thumbWaiting.push(resolve));
}

function releaseThumbSlot() {
  const next = thumbWaiting.shift();
  if (next) next();
  else thumbRunning -= 1;
}

// 缩略图缓存跟作品 ID 绑定，不跟文件路径走：归类把作品移到 作者/<昵称>/ 后，
// 路径变了但作品还是同一个，缩略图不该重抽。拿不到作品 ID 时才退回按路径缓存。
function thumbKey(filePath, edge, workId) {
  if (workId) {
    return createHash("sha1").update(`v3:${edge}:work:${workId}`).digest("hex");
  }
  let stamp = 0;
  try {
    stamp = statSync(filePath).mtimeMs;
  } catch {
    stamp = 0;
  }
  return createHash("sha1").update(`v3:${edge}:path:${filePath}|${stamp}`).digest("hex");
}

async function ensureThumb(filePath, edge, workId) {
  if (typeof filePath !== "string" || !existsSync(filePath)) return null;
  const workKey = typeof workId === "string" && workId ? workId : "";
  const memo = workKey ? `w:${workKey}:${edge}` : `${edge}:${filePath}`;
  if (thumbCache.has(memo)) return thumbCache.get(memo);
  if (thumbPending.has(memo)) return thumbPending.get(memo);

  const file = path.join(thumbsDir, `${thumbKey(filePath, edge, workKey)}.jpg`);
  const task = (async () => {
    try {
      if (existsSync(file)) {
        return `data:image/jpeg;base64,${readFileSync(file).toString("base64")}`;
      }
      const image = await (async () => {
        await takeThumbSlot();
        try {
          return await nativeImage.createThumbnailFromPath(filePath, {
            width: edge,
            height: edge,
          });
        } finally {
          releaseThumbSlot();
        }
      })();
      if (!image || image.isEmpty()) return null;
      // 系统缩略图已经等比缩放过，别再 resize 到正方形 —— 那会把竖屏视频压扁。
      const buffer = image.toJPEG(82);
      try {
        mkdirSync(thumbsDir, { recursive: true });
        writeFileSync(file, buffer);
      } catch {
        // 缓存写不进去不影响显示
      }
      return `data:image/jpeg;base64,${buffer.toString("base64")}`;
    } catch {
      return null;
    }
  })();

  thumbPending.set(memo, task);
  const url = await task;
  thumbPending.delete(memo);
  if (url) {
    if (thumbCache.size >= THUMB_CACHE_LIMIT) thumbCache.delete(thumbCache.keys().next().value);
    thumbCache.set(memo, url);
  }
  return url;
}

ipcMain.handle("thumb", async (_event, filePath, size, workId) => {
  const edge = size >= 1000 ? 1024 : size >= 400 ? 480 : 256;
  return ensureThumb(filePath, edge, workId);
});

// 批量抽帧全部交给独立的隐藏 Electron 进程（thumb-worker.cjs），主进程只排队。
// 否则几千个视频的 toJPEG 会把主线程占死，整个窗口都动不了。
const thumbQueueDir = path.join(projectRoot, "data", "thumb_queue");
const thumbStatusFile = path.join(projectRoot, "data", "thumb_status.json");
let thumbWorker = null;

function hasThumbCache(workId, edge) {
  if (!workId) return false;
  return existsSync(path.join(thumbsDir, `${thumbKey("", edge, workId)}.jpg`));
}

function startThumbWorker() {
  if (thumbWorker && !thumbWorker.killed) return;
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const workerArgs = isPackaged
    ? ["--thumb-worker", `--port=${serverPort}`]
    : [path.join(here, "thumb-worker.cjs"), `--port=${serverPort}`];
  thumbWorker = spawn(process.execPath, workerArgs, {
    cwd: projectRoot,
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
    env,
  });
  thumbWorker.stderr.on("data", (chunk) => process.stderr.write(chunk));
  thumbWorker.on("exit", () => {
    thumbWorker = null;
    if (!quitting) setTimeout(startThumbWorker, 3000);
  });
}


// 手动「抽视频首帧」：把缺的写成一个清单文件交给后台进程，主进程立刻返回，不做重活。
ipcMain.handle("warm-thumbs", async (_event, entries) => {
  const list = Array.isArray(entries) ? entries : [];
  const jobs = [];
  const seen = new Set();
  for (const entry of list) {
    const workId = entry && typeof entry.workId === "string" ? entry.workId : "";
    const filePath = entry && typeof entry.path === "string" ? entry.path : "";
    if (!workId || !filePath || seen.has(workId)) continue;
    seen.add(workId);
    if (hasThumbCache(workId, 480)) continue;
    jobs.push({ work_id: workId, path: filePath });
  }
  if (jobs.length) {
    try {
      mkdirSync(thumbQueueDir, { recursive: true });
      writeFileSync(
        path.join(thumbQueueDir, `manual-${Date.now()}-${Math.random().toString(36).slice(2)}.json`),
        JSON.stringify(jobs),
        "utf8",
      );
      startThumbWorker();
    } catch {
      /* 写不进队列时界面会看到 0，重新点一次即可 */
    }
  }
  return { total: jobs.length, queued: jobs.length, skipped: list.length - jobs.length, warmed: 0, failed: 0 };
});

ipcMain.handle("warm-status", async () => {
  try {
    return JSON.parse(readFileSync(thumbStatusFile, "utf8"));
  } catch {
    return { running: false, pending: 0, done: 0, failed: 0 };
  }
});

function startServer() {
  let command = "";
  let args = [];
  const env = {
    ...process.env,
    DOUYIN_APP_DIR: projectRoot,
    NO_PROXY: "*",
    no_proxy: "*",
  };

  if (isPackaged) {
    if (!existsSync(bundledServer)) {
      dialog.showErrorBox("缺少后端程序", `没有找到 ${bundledServer}\n请确认完整解压发行包后再运行。`);
      app.quit();
      return;
    }
    command = bundledServer;
    args = ["--port", "0"];
  } else {
    const python = pythonPath();
    if (!existsSync(python)) {
      dialog.showErrorBox(
        "找不到 Python 环境",
        `没有找到 ${python}\n请在项目根目录执行：\n  uv venv --python 3.11 .venv\n  uv pip install --python .venv\\Scripts\\python.exe -r requirements.txt`,
      );
      app.quit();
      return;
    }
    command = python;
    args = [path.join(projectRoot, "server.py"), "--port", "0"];
  }

  server = spawn(command, args, {
    cwd: projectRoot,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    env,
  });

  let buffered = "";
  server.stdout.on("data", (chunk) => {
    buffered += chunk.toString("utf8");
    let newline = buffered.indexOf("\n");
    while (newline !== -1) {
      const line = buffered.slice(0, newline).trim();
      buffered = buffered.slice(newline + 1);
      newline = buffered.indexOf("\n");
      try {
        const info = JSON.parse(line);
        if (info.port && !serverPort) {
          serverPort = info.port;
          createWindow();
          startThumbWorker();
        }
      } catch {
        /* 不是端口行，忽略 */
      }
    }
  });

  server.stderr.on("data", (chunk) => process.stderr.write(chunk));

  server.on("exit", (code) => {
    if (quitting) return;
    serverPort = 0;
    dialog.showErrorBox("后端已退出", `server.py 退出（代码 ${code}），界面无法继续工作。`);
    app.quit();
  });
}

function createWindow() {
  window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 980,
    minHeight: 660,
    show: false,
    backgroundColor: "#0b0b0d",
    title: "抖音收藏夹下载器",
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#0e0e11",
      symbolColor: "#a1a1aa",
      height: 46,
    },
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(here, "preload.cjs"),
    },
  });

  Menu.setApplicationMenu(null);

  if (devUrl) {
    window.loadURL(`${devUrl}?api=http://127.0.0.1:${serverPort}`);
  } else {
    window.loadFile(path.join(uiRoot, "dist", "index.html"), {
      search: `api=http://127.0.0.1:${serverPort}`,
    });
  }

  window.once("ready-to-show", () => window.show());
  window.on("closed", () => {
    window = null;
  });
}

ipcMain.on("set-theme", (_event, theme) => {
  if (!window || window.isDestroyed()) return;
  const dark = theme !== "light";
  window.setBackgroundColor(dark ? "#0b0b0d" : "#f3f4f6");
  if (typeof window.setTitleBarOverlay === "function") {
    window.setTitleBarOverlay({
      color: dark ? "#0e0e11" : "#ffffff",
      symbolColor: dark ? "#a1a1aa" : "#52525b",
      height: 46,
    });
  }
});

app.whenReady().then(startServer);
app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  quitting = true;
  if (thumbWorker && !thumbWorker.killed) thumbWorker.kill();
  if (server && !server.killed) server.kill();
});
