// 预加载脚本：只暴露「取一张封面缩略图」这一件事给页面。
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dsh", {
  thumb: (filePath, size, workId) => ipcRenderer.invoke("thumb", filePath, size, workId),
  warmThumbs: (entries) => ipcRenderer.invoke("warm-thumbs", entries),
  warmStatus: () => ipcRenderer.invoke("warm-status"),
});
