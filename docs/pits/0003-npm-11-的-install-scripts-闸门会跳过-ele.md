# 坑 3 · npm 11 的 install-scripts 闸门会跳过 electron 的 postinstall

装完没有
   `ui\node_modules\electron\dist\electron.exe`。补装：`cd ui && node node_modules\electron\install.js`
   （必要时空 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`）。`安装界面.cmd` 已带这步。
