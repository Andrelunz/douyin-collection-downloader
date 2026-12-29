// 独立的缩略图工作进程：由 main.cjs 通过 electron.exe 拉起（不创建窗口）。
// 批量抽首帧、下载时预热都在这里做，主进程只负责排队 —— 再大的批量也不会卡住窗口。
const { app, nativeImage } = require("electron");
const { createHash } = require("node:crypto");
const {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} = require("node:fs");
const path = require("node:path");

const here = __dirname;
const projectRoot = app.isPackaged
  ? path.dirname(process.execPath)
  : path.resolve(here, "..", "..");
const thumbsDir = path.join(projectRoot, "data", "thumbs");
const queueDir = path.join(projectRoot, "data", "thumb_queue");
const statusFile = path.join(projectRoot, "data", "thumb_status.json");
const portArg = process.argv.find((arg) => arg.startsWith("--port="));
const serverPort = Number(portArg ? portArg.slice(7) : process.argv[2]) || 0;
const EDGE = 480;
const MAX_ATTEMPTS = 8;

app.disableHardwareAcceleration();
app.setPath("userData", path.join(projectRoot, "data", "thumb-worker-profile"));

function thumbKey(workId) {
  return createHash("sha1").update(`v3:${EDGE}:work:${workId}`).digest("hex");
}

function thumbFile(workId) {
  return path.join(thumbsDir, `${thumbKey(workId)}.jpg`);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function queueFiles() {
  try {
    return readdirSync(queueDir).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
}

let done = 0;
let failed = 0;
let remaining = 0;
let running = false;

function writeStatus() {
  const status = {
    running,
    pending: remaining,
    total: done + failed + remaining,
    done,
    failed,
    updated: Date.now(),
  };
  try {
    mkdirSync(path.dirname(statusFile), { recursive: true });
    writeFileSync(statusFile, JSON.stringify(status), "utf8");
  } catch {
    /* 状态写不进去不影响抽帧 */
  }
}

async function createFile(filePath, workId) {
  if (!filePath || !existsSync(filePath)) return false;
  const output = thumbFile(workId);
  if (existsSync(output)) return true;
  try {
    const image = await nativeImage.createThumbnailFromPath(filePath, {
      width: EDGE,
      height: EDGE,
    });
    if (!image || image.isEmpty()) return false;
    const buffer = image.toJPEG(82);
    mkdirSync(thumbsDir, { recursive: true });
    writeFileSync(output, buffer);
    return true;
  } catch {
    return false;
  }
}

async function resolvePath(job) {
  if (job && typeof job.path === "string" && existsSync(job.path)) return job.path;
  if (!job || !job.work_id || !serverPort) return "";
  try {
    const url = `http://127.0.0.1:${serverPort}/api/library/item?work_id=${encodeURIComponent(
      job.work_id,
    )}`;
    const response = await fetch(url);
    if (!response.ok) return "";
    const item = await response.json();
    return item && typeof item.cover === "string" && existsSync(item.cover) ? item.cover : "";
  } catch {
    return "";
  }
}

async function processJob(job) {
  if (!job || !job.work_id || typeof job.path !== "string") return { ok: true };
  const filePath = await resolvePath(job);
  if (filePath && (await createFile(filePath, job.work_id))) return { ok: true };
  job.attempts = (job.attempts || 0) + 1;
  return { ok: false, retry: job.attempts < MAX_ATTEMPTS, job };
}

let ticking = false;

async function tick() {
  if (ticking) return;
  const names = queueFiles();
  if (!names.length) {
    if (running) {
      running = false;
      writeStatus();
    }
    return;
  }
  ticking = true;
  if (!running) {
    running = true;
    done = 0;
    failed = 0;
    remaining = 0;
  }
  try {
    for (const name of names) {
      const jobFile = path.join(queueDir, name);
      let payload = null;
      try {
        payload = JSON.parse(readFileSync(jobFile, "utf8"));
      } catch {
        payload = null;
      }
      const jobs = Array.isArray(payload) ? payload : payload ? [payload] : [];
      const retryJobs = [];
      if (!jobs.length) {
        try {
          unlinkSync(jobFile);
        } catch {
          /* ignore */
        }
        continue;
      }
      remaining += jobs.length;
      writeStatus();
      for (const job of jobs) {
        const result = await processJob(job);
        if (result.ok) done += 1;
        else if (result.retry) retryJobs.push(result.job);
        else failed += 1;
        remaining = Math.max(0, remaining - 1);
        writeStatus();
        await delay(20);
      }
      try {
        unlinkSync(jobFile);
      } catch {
        /* ignore */
      }
      if (retryJobs.length) {
        remaining += retryJobs.length;
        try {
          writeFileSync(
            path.join(queueDir, `retry-${Date.now()}-${Math.random().toString(36).slice(2)}.json`),
            JSON.stringify(retryJobs),
            "utf8",
          );
        } catch {
          /* ignore */
        }
      }
      writeStatus();
    }
  } finally {
    ticking = false;
  }
}

app.on("window-all-closed", () => {
  /* 后台常驻，不随窗口关闭退出 */
});

app.whenReady().then(() => {
  writeStatus();
  setInterval(() => {
    tick().catch(() => {});
  }, 1000);
});