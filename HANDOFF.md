# 交接 · douyin-downloader

> 更新 2026-12-03 · 上一棒 WorkBuddy
> 规则与坑不在本文：见 `AGENTS.md` + `docs/pits/`。本文只放 git 里无处安放的东西（下一步 / 等拍板）。
> 接手协议：① 先现查 `git status -s`、`git log --oneline -12`、`docs/log/` 当月头部 —— 本文一律不信；
> ② 每条下一步都带依据 commit，已有相关提交就先判断是否已完成，完成就划掉；
> ③ 与 git 不符（已完成 / 脏改动 / 分支变了）就先据实重写本文；**脏改动先问用户归属，不算本棒进度**；
> ④ 复述「下一步」和「等拍板」，等确认再动手。

## 下一步（含验收）

**无进行中任务。真动代码按改动挑判据**：

- 后端：`unittest discover`（57 项）。PowerShell 会把 stderr 记成 `[exit code: 1]`，**看输出里的 `OK`，不看退出码**。
- 前端：`cd ui && npm run build` 通过。

## 等拍板（没拍板别实现）

- 打包成免安装 exe
- 界面还没接设计系统

## 分支

`main`（`git branch --show-current` 核对）
