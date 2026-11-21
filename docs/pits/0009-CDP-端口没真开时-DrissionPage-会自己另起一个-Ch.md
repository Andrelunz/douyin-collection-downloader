# 坑 9 · CDP 端口没真开时 DrissionPage 会自己另起一个 Chrome

拿到的 `title` 是「新标签页」、
   `chrome://newtab/`，看着像连上了其实连的是别的浏览器。先确认 electron 带 `--remote-debugging-port`
   启动且窗口有标题，再判断页面元素。
