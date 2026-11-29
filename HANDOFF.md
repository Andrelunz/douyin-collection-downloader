# 交接 · douyin-downloader

> 更新 2026-11-29 13:42 · WorkBuddy / deepseek-v4.1
> 上一棒：dsh，最后提交 `1f7e2af`（11-22）

## 下一步（第一条必须能直接执行）

1. **提交现有 18 个文档改动**（坑补抬头、ADR-002「UI 验证一律走 CDP」、README 重写）：
   `git add -A && git commit -m "docs: 冷层文档体系重做（抬头/ADR/log/索引）"`
2. 没有已知的功能待办 —— 接活从 `git log -5` 和用户新需求开始，别自己找活干

## 卡住 / 等用户

- 无已知阻塞

## 不要碰

- `.cmd` 必须是 UTF-8 **无 BOM + CRLF**（坑 0006）
- 别用 `Get-Content -Raw | Set-Content` 改源码（坑 0010）
- 坑号**永不复用**；被取代的在原文写「并入坑 N」

## 现场

分支 `main` · 未提交 18 个（全是 `docs/` 与 `AGENTS.md`）· 最后提交 `1f7e2af`（11-22）

## 上一棒干了什么

**别问本文件**，问 git 和 log：`git log -8 --oneline` + `docs/log/2026-11.md` 前 40 行。
