# 坑 10 · 别用 `Get-Content -Raw | Set-Content` 改源码

PowerShell 5.1 按 GBK 读 UTF-8 文件，
    写回时中文全成乱码、还可能吃掉换行造成语法错误（本仓 `ui/src/Library.tsx` 被这么毁过一次）。
    改源码用编辑器/edit 工具，或用 Python 显式 `encoding="utf-8"`。
