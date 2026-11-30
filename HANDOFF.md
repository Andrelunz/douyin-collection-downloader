# 交接 · douyin-downloader

> 更新 2026-11-30 · 接手体检 · 现场以 `git log -1` 为准

## 下一步（第一条必须能直接执行）

1. **没有已知的功能待办 —— 接活从 `git log -5` 和用户新需求开始，别自己找活干**。
   `AGENTS.md` 的「## 待办」只有两条：打包免安装 exe（electron-builder）、界面没接设计系统
2. 真动代码就按改动挑判据（后端 `unittest discover` 57 项 / 前端 `cd ui && npm run build`），
   PowerShell 会把 unittest 的 stderr 记成 `[exit code: 1]` —— 看输出里的 `OK`，不看退出码

## 卡住 / 等用户

- 无已知阻塞
- `下载/` 与 `data/download_state.sqlite3` 是用户唯一真源，删之前必须问

## 不要碰

- `.cmd` 必须是 UTF-8 **无 BOM + CRLF**（坑 0006）
- 别用 `Get-Content -Raw | Set-Content` 改源码（坑 0010）
- 坑号**永不复用**；被取代的在原文写「并入坑 N」

## 现场

分支 `main` · 工作区干净 · `git log -1` 即最新
