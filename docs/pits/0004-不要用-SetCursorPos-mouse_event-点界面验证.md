# 坑 4 · 不要用 SetCursorPos/mouse_event 点界面验证

> 何时读：要验界面交互
> 类：验证
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：SetCursorPos / DPI / 改用 CDP

> 决定与取舍见 [ADR-002](../adr/002-UI-验证一律走-CDP.md)。

PowerShell 是 DPI 不感知进程，
   虚拟化后的窗口坐标和物理像素对不上，点不到按钮（会误判成「点不动」）。
   要验交互就 `--remote-debugging-port=9333` + DrissionPage 连 `127.0.0.1:9333`，
   用 JS 找 `button` 点它。截图仍可用 `GetWindowRect` + `CopyFromScreen`。
