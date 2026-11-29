# 坑 5 · 测试里的 sqlite 临时目录要用 `tempfile.TemporaryDirectory(ignore_cleanup_errors=True)`

> 何时读：测试里开 sqlite 临时目录
> 类：平台
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：TemporaryDirectory / 清不掉

Windows 上文件句柄没释放，否则 rmtree 报 `WinError 32`。
