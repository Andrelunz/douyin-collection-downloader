# douyin-downloader · 冷层地图

热层是 [`AGENTS.md`](../AGENTS.md)（每轮注入）；这里放不注入的东西，按需读。

## 我想知道…去哪查

| 我想知道 | 去哪 |
|---|---|
| 某个坑的根因和实测数字 | 下面 §七 的表 → `pits/NNNN-结论.md` |
| **为什么不能那样做**（当时否掉了哪些做法） | `adr/NNN-标题.md`（决策档案） |
| 为什么默认值/登录态这么放 | `AGENTS.md` 的「不变量」 |
| 判据跑什么、红的怎么分诊 | `AGENTS.md` 的「判据」+ `scripts/check.ps1` |

## 约定

- 新增坑：先写 `docs/pits/NNNN-结论.md`（`NNNN` 补四位，文件名就是结论），再来 §七 表加一行；**不要写回热层**。
- 新增**决策**（为什么不能那样、代价高难逆转）：写 `docs/adr/NNN-标题.md`，必须有 `## 决定` 与 `## 取代` 两节。
- 坑号**永不复用**；某条被取代就在原文写「并入坑 N」，表里保留一行指向新号。
- 这里不放逐条目录（除了坑索引），链接要能落地 —— `scripts/verify_docs.py` 会断言。

## 七、坑索引（症状 → 坑号）

共 14 条，全文在 `pits/`。

| 坑 | 结论 | 全文 |
|---|---|---|
| 1 | Electron 主进程不能用 ESM 命名导入 | [pits/0001-Electron-主进程不能用-ESM-命名导入.md](pits/0001-Electron-主进程不能用-ESM-命名导入.md) |
| 2 | `ELECTRON_RUN_AS_NODE=1` 会让 electron.exe 退化成 node | [pits/0002-ELECTRON_RUN_AS_NODE=1-会让-electron.md](pits/0002-ELECTRON_RUN_AS_NODE=1-会让-electron.md) |
| 3 | npm 11 的 install-scripts 闸门会跳过 electron 的 postinstall | [pits/0003-npm-11-的-install-scripts-闸门会跳过-ele.md](pits/0003-npm-11-的-install-scripts-闸门会跳过-ele.md) |
| 4 | 不要用 SetCursorPos/mouse_event 点界面验证 | [pits/0004-不要用-SetCursorPos-mouse_event-点界面验证.md](pits/0004-不要用-SetCursorPos-mouse_event-点界面验证.md) |
| 5 | 测试里的 sqlite 临时目录要用 `tempfile.TemporaryDirectory(ignore_cleanup_errors=True)` | [pits/0005-测试里的-sqlite-临时目录要用-tempfile-Tempor.md](pits/0005-测试里的-sqlite-临时目录要用-tempfile-Tempor.md) |
| 6 | `.cmd` 必须是 UTF-8 无 BOM + CRLF | [pits/0006-cmd-必须是-UTF-8-无-BOM-+-CRLF.md](pits/0006-cmd-必须是-UTF-8-无-BOM-+-CRLF.md) |
| 7 | 翻页停止的连击判定要按作品 ID 去重 | [pits/0007-翻页停止的连击判定要按作品-ID-去重.md](pits/0007-翻页停止的连击判定要按作品-ID-去重.md) |
| 8 | `electron.exe <路径>` 的路径必须是 `ui` | [pits/0008-electron-exe-路径-的路径必须是-ui.md](pits/0008-electron-exe-路径-的路径必须是-ui.md) |
| 9 | CDP 端口没真开时 DrissionPage 会自己另起一个 Chrome | [pits/0009-CDP-端口没真开时-DrissionPage-会自己另起一个-Ch.md](pits/0009-CDP-端口没真开时-DrissionPage-会自己另起一个-Ch.md) |
| 10 | 别用 `Get-Content -Raw \| Set-Content` 改源码 | [pits/0010-别用-Get-Content-Raw-Set-Content-改源码.md](pits/0010-别用-Get-Content-Raw-Set-Content-改源码.md) |
| 11 | `content-visibility: auto` 和 IntersectionObserver 互斥 | [pits/0011-content-visibility-auto-和-Intersec.md](pits/0011-content-visibility-auto-和-Intersec.md) |
| 12 | 虚拟滚动的卡片高度必须由容器写死 | [pits/0012-虚拟滚动的卡片高度必须由容器写死.md](pits/0012-虚拟滚动的卡片高度必须由容器写死.md) |
| 13 | 缩略图请求要延时再发 | [pits/0013-缩略图请求要延时再发.md](pits/0013-缩略图请求要延时再发.md) |
| 14 | 量滚动是否流畅 | [pits/0014-量滚动是否流畅.md](pits/0014-量滚动是否流畅.md) |
