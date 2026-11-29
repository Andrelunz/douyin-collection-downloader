# 坑 1 · Electron 主进程不能用 ESM 命名导入

> 何时读：写 Electron 主进程代码
> 类：平台
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：ESM 命名导入 / 报错

`import { app } from "electron"` 报
   `SyntaxError: The requested module 'electron' does not provide an export named 'BrowserWindow'`
   （解析到 npm 的 CJS shim）。主进程只能是 `main.cjs` + `require("electron")`。
