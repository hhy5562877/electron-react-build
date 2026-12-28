// @ts-check
const { app, BrowserWindow, dialog } = require('electron')
const { join } = require('node:path')

// 引导页可能是唯一窗口，主窗口接管前不触发默认退出。
let starting = true
app.on('window-all-closed', () => {
  if (!starting) app.quit()
})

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
    starting = false
    await main.loadFile(join(__dirname, 'index.html'))
  })
  .catch(() => {
    dialog.showErrorBox('启动失败', '请检查应用安装文件是否完整。')
    app.quit()
  })
