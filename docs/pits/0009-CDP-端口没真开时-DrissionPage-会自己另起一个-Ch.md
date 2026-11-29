# 坑 9 · CDP 端口没真开时 DrissionPage 会自己另起一个 Chrome

> 何时读：CDP 连不上、怀疑端口
> 类：验证
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：DrissionPage 自起 Chrome / 9333

拿到的 `title` 是「新标签页」、
   `chrome://newtab/`，看着像连上了其实连的是别的浏览器。先确认 electron 带 `--remote-debugging-port`
   启动且窗口有标题，再判断页面元素。
