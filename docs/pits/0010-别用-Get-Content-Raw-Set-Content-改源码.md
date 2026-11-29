# 坑 10 · 别用 `Get-Content -Raw | Set-Content` 改源码

> 何时读：要改源码文件
> 类：平台
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：Get-Content -Raw / Set-Content

PowerShell 5.1 按 GBK 读 UTF-8 文件，
    写回时中文全成乱码、还可能吃掉换行造成语法错误（本仓 `ui/src/Library.tsx` 被这么毁过一次）。
    改源码用编辑器/edit 工具，或用 Python 显式 `encoding="utf-8"`。
