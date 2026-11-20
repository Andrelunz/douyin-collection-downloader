# douyin-downloader（抖音收藏夹批量下载器）

Python 3.11 后端 + Electron/React/Tailwind 界面。界面是独立窗口，所有活都由 Python 干：
Electron 主进程拉起 `server.py`（本地 HTTP），React 前端 fetch 它。

## 判据（改完就跑）

**唯一入口：`scripts\check.ps1`**（三条都跑，任何一条失败 exit 1）。

```bat
scripts\check.ps1
```

它内部跑：

```bat
.venv\Scripts\python.exe -m unittest discover -s tests -q     :: 57 项，必须 OK
.venv\Scripts\python.exe server.py --self-check               :: 不开端口的数据层冒烟
cd ui && npm run build                                        :: 前端能编译，产物在 ui/dist
```

PowerShell 会把 unittest 的 stderr 记成 `[exit code: 1]`，`check.ps1` 按输出里的 `OK` 判断，不看退出码。

## 启动

- 用户入口：`启动界面.cmd`（已在里面 `set "ELECTRON_RUN_AS_NODE="`）。
- 手动起：先 `Remove-Item Env:\ELECTRON_RUN_AS_NODE`，再
  `ui\node_modules\electron\dist\electron.exe ui`。
- 加 `--remote-debugging-port=9333` 可用 CDP 验证交互（见坑 4）。

## 结构

| 路径 | 作用 |
|---|---|
| `douyin_collection_downloader.py` | CLI 入口 + `run_downloads`（下载主流程，GUI 与 CLI 共用） |
| `douyin_api.py` | DrissionPage 驱动 Chrome 读收藏夹分页（`should_stop` 回调可提前停） |
| `downloader_core.py` | `Work`/`build_asset_plans`/`download_asset`/`StateStore`（SQLite） |
| `reorganizer.py` | 按作者归类、`merge_collection_dirs` 合并旧目录 |
| `app_settings.py` | 界面与服务端共用的默认值、设置读写、收藏夹缓存 |
| `server.py` | HTTP 接口（`--port 0` 随机端口并打印 JSON 行给 Electron） |
| `ui/electron/main.cjs` | Electron 主进程（拉 server、读端口、开窗口、`thumb` IPC 出封面） |
| `ui/electron/preload.cjs` | 只暴露 `window.dsh.thumb(path, size)` |
| `ui/src/App.tsx` | 主界面（顶栏/侧栏/作品表/任务表/日志，~870 行） |
| `ui/src/Library.tsx` | 资料库页（作品/作者卡片、封面、详情弹层、`VirtualGrid` 窗口化滚动） |
| `tests/` | 57 项单元测试 |

## 不变量

- **所有收藏夹共用一个 `下载/` 目录**，按作品 ID 跨收藏夹去重；文件名带 19 位作品 ID，天然不撞名。
- `StateStore` 的完成记录按 `work_id` 查（`completed_files`），收藏夹只是「这个作品也在哪个收藏夹里」的关联（`link_work`）。
- 界面与服务端**不许各存一份默认值**，一律走 `app_settings.py`。
- 资料库页读取的是**磁盘真实内容**（`scan_local_files(OUTPUT_BASE)` + 状态库补标题/作者），
  不是状态库的副本；索引按 `HUB.library_stamp` 缓存，任务跑完（`Hub.start` 的 finally）自动失效。
- 封面只走 Electron 主进程的 `nativeImage.createThumbnailFromPath`（视频取首帧），
  不要让渲染进程直接读文件系统；结果按「尺寸 + 路径 + mtime」落盘到 `data/thumbs/*.jpg`，
  重启也命中（抽视频首帧一次几百毫秒，五千张卡不缓存就会卡）。
- 缩略图**保持原始比例**：系统返回的是等比缩进 `edge×edge` 框的图（竖屏视频是 270×480），
  不要再 `resize({width: edge, height: edge})` 拉成正方形，那样人脸会被压扁。
  卡片用 `object-cover` 裁切，那是裁不是压。
- 资料库网格必须走 `VirtualGrid`（只渲染可见的几行）。五千多张卡片全挂 DOM，滑动必卡。
- **查看一律在应用内**（用户 m02429）：图集/视频经 `GET /api/file` 流式返回（支持 Range），
  缩略图点开是全屏 Lightbox，视频用内置 `<video>`；资料库卡片、作品表双击都不许 `os.startfile`
  拉资源管理器。唯一例外是顶栏与侧栏的「打开目录」。
- `下载/`、`data/download_state.sqlite3` 是用户唯一真源，删之前必须问。

## 坑

1. **Electron 主进程不能用 ESM 命名导入**：`import { app } from "electron"` 报
   `SyntaxError: The requested module 'electron' does not provide an export named 'BrowserWindow'`
   （解析到 npm 的 CJS shim）。主进程只能是 `main.cjs` + `require("electron")`。
2. **`ELECTRON_RUN_AS_NODE=1` 会让 electron.exe 退化成 node**：窗口起不来，报
   `Cannot read properties of undefined (reading 'whenReady')`。这个变量会从宿主环境继承，
   启动前清掉；`启动界面.cmd` 里已经有 `set "ELECTRON_RUN_AS_NODE="`。
3. **npm 11 的 install-scripts 闸门会跳过 electron 的 postinstall**：装完没有
   `ui\node_modules\electron\dist\electron.exe`。补装：`cd ui && node node_modules\electron\install.js`
   （必要时空 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`）。`安装界面.cmd` 已带这步。
4. **不要用 SetCursorPos/mouse_event 点界面验证**：PowerShell 是 DPI 不感知进程，
   虚拟化后的窗口坐标和物理像素对不上，点不到按钮（会误判成「点不动」）。
   要验交互就 `--remote-debugging-port=9333` + DrissionPage 连 `127.0.0.1:9333`，
   用 JS 找 `button` 点它。截图仍可用 `GetWindowRect` + `CopyFromScreen`。
5. **测试里的 sqlite 临时目录要用 `tempfile.TemporaryDirectory(ignore_cleanup_errors=True)`**：
   Windows 上文件句柄没释放，否则 rmtree 报 `WinError 32`。
6. **`.cmd` 必须是 UTF-8 无 BOM + CRLF**：LF 会让 cmd 报
   `'not' is not recognized as an internal or external command`。
7. **翻页停止的连击判定要按作品 ID 去重**（`_known_streak_stopper` 用 `seen` 集合）：
   `fetch_collection_works` 传进来的是**累积**列表，只记「上一个」会每页重数一遍，第二页就误停。
8. **`electron.exe <路径>` 的路径必须是 `ui`**（含 `package.json` 的那层），传项目根会弹
   `Unable to find Electron app at ...`。参数顺序是 `electron.exe ui --remote-debugging-port=9333`。
9. **CDP 端口没真开时 DrissionPage 会自己另起一个 Chrome**：拿到的 `title` 是「新标签页」、
   `chrome://newtab/`，看着像连上了其实连的是别的浏览器。先确认 electron 带 `--remote-debugging-port`
   启动且窗口有标题，再判断页面元素。
10. **别用 `Get-Content -Raw | Set-Content` 改源码**：PowerShell 5.1 按 GBK 读 UTF-8 文件，
    写回时中文全成乱码、还可能吃掉换行造成语法错误（本仓 `ui/src/Library.tsx` 被这么毁过一次）。
    改源码用编辑器/edit 工具，或用 Python 显式 `encoding="utf-8"`。
11. **`content-visibility: auto` 和 IntersectionObserver 互斥**：屏幕外被跳过的内容不会触发 IO
    回调，封面永远停在加载态。要懒加载就只靠 IO，别叠 content-visibility。
12. **虚拟滚动的卡片高度必须由容器写死**（每行一个 `height: cardH` 的 flex 容器、卡片 `h-full`）：
    让内容撑高会把文字顶到下一行去。标题 `line-clamp-2` + 一行 meta 需要 `TEXT_H = 68`。
13. **缩略图请求要延时再发**：快速滑动时卡片成片挂上又卸掉，全发出去会把主进程队列堵死，
    整屏一直停在占位图。`Cover` 里 IO 命中后等 150ms（卸载就 `clearTimeout`）才取，配合磁盘缓存才顺。
14. **量滚动是否流畅**：`electron.exe ui --remote-debugging-port=9444`（别用 9333，可能被别的 Chrome 占着），
    然后 CDP 连 `127.0.0.1:9444`，点「资料库」→「作者」，用
    `requestAnimationFrame` 连续 `scrollTop += 90` 跑 120 帧统计耗时。判据：稳定态平均 <8ms/帧、
    单帧最差 <20ms；卡片数应只有几十个（虚拟滚动生效）。

## 待办

- 打包成免安装 exe（electron-builder）还没做，现在依赖本机 Node + `.venv`。
- 界面只支持浅色/深色两套手写 token，没有接设计系统。
