# 坑 2 · `ELECTRON_RUN_AS_NODE=1` 会让 electron.exe 退化成 node

> 何时读：用 node 起 electron.exe
> 类：环境
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：退化成 node / 退出码

窗口起不来，报
   `Cannot read properties of undefined (reading 'whenReady')`。这个变量会从宿主环境继承，
   启动前清掉；`启动界面.cmd` 里已经有 `set "ELECTRON_RUN_AS_NODE="`。
