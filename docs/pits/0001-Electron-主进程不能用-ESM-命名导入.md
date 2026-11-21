# 坑 1 · Electron 主进程不能用 ESM 命名导入

`import { app } from "electron"` 报
   `SyntaxError: The requested module 'electron' does not provide an export named 'BrowserWindow'`
   （解析到 npm 的 CJS shim）。主进程只能是 `main.cjs` + `require("electron")`。
