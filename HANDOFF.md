# 交接 · douyin-downloader

> 更新 2026-12-03 · 上一棒 WorkBuddy
> 规则与坑不在本文：见 `AGENTS.md` + `docs/pits/`。本文只放 git 里无处安放的东西（下一步 / 等拍板）。

## 下一步（含验收）

**无进行中任务。真动代码按改动挑判据**：

- 后端：`unittest discover`（57 项）。PowerShell 会把 stderr 记成 `[exit code: 1]`，**看输出里的 `OK`，不看退出码**。
- 前端：`cd ui && npm run build` 通过。

## 等拍板（没拍板别实现）

- 打包成免安装 exe
- 界面还没接设计系统
