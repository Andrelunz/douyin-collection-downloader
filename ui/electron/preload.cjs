// 预加载脚本：暴露封面缩略图与窗口主题同步给页面。
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dsh", {
  thumb: (filePath, size, workId) => ipcRenderer.invoke("thumb", filePath, size, workId),
  warmThumbs: (entries) => ipcRenderer.invoke("warm-thumbs", entries),
  warmStatus: () => ipcRenderer.invoke("warm-status"),
  setTheme: (theme) => ipcRenderer.send("set-theme", theme),
});
