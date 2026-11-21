# douyin-downloader（抖音收藏夹批量下载器）

Python 3.11 后端 + Electron/React/Tailwind 界面。界面是独立窗口，所有活都由 Python 干：
Electron 主进程拉起 `server.py`（本地 HTTP），React 前端 fetch 它。

## 判据（改完就跑）

**唯一入口：`scripts\check.ps1`**（四条都跑，任何一条失败 exit 1）。

```bat
scripts\check.ps1
```

它内部跑：

```bat
.venv\Scripts\python.exe scripts\verify_docs.py                     :: 文档自己的断言（热层 <200 行 / 坑索引↔pits / 链接）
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

索引在 [docs/README.md](docs/README.md) §七（14 条，症状 → 坑号）；全文一坑一文件，在 `docs/pits/NNNN-结论.md`。
新增坑：先写 pits 文件，再去 README 表加一行；**不要写回本文件**。

## 待办

- 打包成免安装 exe（electron-builder）还没做，现在依赖本机 Node + `.venv`。
- 界面只支持浅色/深色两套手写 token，没有接设计系统。
