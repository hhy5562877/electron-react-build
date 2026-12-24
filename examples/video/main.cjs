// @ts-check
const { app, BrowserWindow, dialog } = require('electron')
const { join } = require('node:path')

app
  .whenReady()
  .then(async () => {
    if (app.isPackaged) {
      const sdk = require(join(process.resourcesPath, 'erb', 'sdk.cjs'))
      await sdk.showOnboarding()
    }
    const main = new BrowserWindow({
      width: 640,
      height: 400,
      autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    })
    main.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    main.webContents.on('will-navigate', (e) => e.preventDefault())
    app.on('window-all-closed', () => app.quit())
    await main.loadFile(join(__dirname, 'index.html'))
  })
  .catch(() => {
    dialog.showErrorBox('启动失败', '请检查应用安装文件是否完整。')
    app.quit()
  })
