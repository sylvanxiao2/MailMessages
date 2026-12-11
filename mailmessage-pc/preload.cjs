// 安全桥：只暴露版本号与「检查更新」给页面，Node/Electron 能力不泄漏
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('mailmsg', {
  version: ipcRenderer.sendSync('mailmsg:version'),
  platform: process.platform,
  checkUpdates: () => ipcRenderer.invoke('mailmsg:check-updates'),
  lanInfo: () => ipcRenderer.invoke('mailmsg:lan-info'),
  setLan: (on) => ipcRenderer.invoke('mailmsg:set-lan', on),
})
