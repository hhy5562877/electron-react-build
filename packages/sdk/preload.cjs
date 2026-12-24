// @ts-check
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('erbOnboarding', {
  dismiss: () => ipcRenderer.send('erb:onboarding-dismiss'),
  minimize: () => ipcRenderer.send('erb:onboarding-minimize'),
  done: () => ipcRenderer.send('erb:onboarding-done'),
})
