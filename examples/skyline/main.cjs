// @ts-check
const { app, BrowserWindow, dialog } = require('electron')
const { join } = require('node:path')

app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({
      width: 640,
      height: 400,
      autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    app.on('window-all-closed', () => app.quit())
    await win.loadFile(join(__dirname, 'index.html'))
  })
  .catch(() => {
    dialog.showErrorBox('启动失败', '请检查应用安装文件是否完整。')
    app.quit()
  })
