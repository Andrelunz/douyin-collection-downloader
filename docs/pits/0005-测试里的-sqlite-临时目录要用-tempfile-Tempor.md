# 坑 5 · 测试里的 sqlite 临时目录要用 `tempfile.TemporaryDirectory(ignore_cleanup_errors=True)`

Windows 上文件句柄没释放，否则 rmtree 报 `WinError 32`。
