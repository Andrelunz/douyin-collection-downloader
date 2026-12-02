# 交接 · douyin-downloader

> 更新 2026-12-02（结构重构；内容沿 2026-11-30 接手体检）· 本文件是「上一棒给下一棒的信」，不是现状快照。
> 接手协议（照做，别只看「下一步」就动手）：
> ① 先现查现场：`git status -s`、`git log --oneline -12`、`docs/log/` 当月文件头部 —— 本文件的「现场」一律不信。
> ② 核对「下一步」里每条的依据 commit：`git log <commit>..HEAD` 若已有相关提交，先判断是否已完成，完成就划掉。
> ③ 本文件与 git 真实状态不符时（下一步已完成 / 有未记录的脏改动 / 分支变了），先据实重写本文件再动手。
> ④ 和用户复述「下一步」和「不要碰」，等确认再动手。

## 等用户拍板（慢变量；没拍板别实现）
- 无已知阻塞。没有指定的活：接活从 `git log -5` 和用户新需求开始，别自己找活干（`AGENTS.md` 待办只有两条：打包免安装 exe、界面没接设计系统）。

## 不要碰（慢变量）
- `下载/` 与 `data/download_state.sqlite3` 是用户唯一真源，**删之前必须问**。
- `.cmd` 必须是 UTF-8 **无 BOM + CRLF**（坑 0006）
- 别用 `Get-Content -Raw | Set-Content` 改源码（坑 0010）
- 坑号**永不复用**；被取代的在原文写「并入坑 N」

## 进行中 / 下一步（写意图 + 依据 commit，不写进度勾选）
- 无进行中任务。真动代码就按改动挑判据（后端 `unittest discover` 57 项 / 前端 `cd ui && npm run build`）；PowerShell 会把 unittest 的 stderr 记成 `[exit code: 1]`，看输出里的 `OK`，不看退出码。

## 现场（一律现查，别填具体值）
- 分支约定：`main`（`git branch --show-current` 核对）
- 其余现查：`git status -s`、`git log -1`
