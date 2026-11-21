# 坑 8 · `electron.exe <路径>` 的路径必须是 `ui`

（含 `package.json` 的那层），传项目根会弹
   `Unable to find Electron app at ...`。参数顺序是 `electron.exe ui --remote-debugging-port=9333`。
