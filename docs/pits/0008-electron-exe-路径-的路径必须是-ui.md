# 坑 8 · `electron.exe <路径>` 的路径必须是 `ui`

> 何时读：用命令行起 ui
> 类：构建
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：路径必须是 ui

（含 `package.json` 的那层），传项目根会弹
   `Unable to find Electron app at ...`。参数顺序是 `electron.exe ui --remote-debugging-port=9333`。
