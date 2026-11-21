// 预加载脚本：只暴露「取一张封面缩略图」这一件事给页面。
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dsh", {
  thumb: (filePath, size) => ipcRenderer.invoke("thumb", filePath, size),
});
