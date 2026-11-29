# 坑 3 · npm 11 的 install-scripts 闸门会跳过 electron 的 postinstall

> 何时读：npm install 后 electron 缺失
> 类：构建
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：install-scripts / postinstall

装完没有
   `ui\node_modules\electron\dist\electron.exe`。补装：`cd ui && node node_modules\electron\install.js`
   （必要时空 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`）。`安装界面.cmd` 已带这步。
