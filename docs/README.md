# douyin-downloader · 冷层地图

热层是 [`AGENTS.md`](../AGENTS.md)（每轮注入）；这里放不注入的东西，按需读。

## 我想知道…去哪查

| 我想知道 | 去哪 |
|---|---|
| 某个坑的根因和实测数字 | `rg "症状词" docs/pits/`，文件名就是结论 |
| **为什么不能那样做**（当时否掉了哪些做法） | `rg -N "^# ADR\|^状态：\|^取代：" docs/adr/` |
| 这个任务上次做到哪 | `git log --oneline` 搜关键词 |
| 为什么默认值/登录态这么放 | `AGENTS.md` 的「不变量」 |
| 判据跑什么、红的怎么分诊 | `AGENTS.md` 的「判据」+ `scripts/check.ps1` |
| 历史任务日志 | `docs/evidence/<月>/log-<月>.md`（已冻结，只读） |
| 新建坑模板 | `docs/_template.md` |
