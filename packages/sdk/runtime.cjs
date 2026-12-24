// @ts-check
const { readFile, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

/** @typedef {'skipped' | 'dismissed' | 'completed'} OnboardingResult */

/** @param {string} marker */
async function completed(marker) {
  try {
    if ((await readFile(marker, 'utf8')) !== 'completed') throw new Error()
    return true
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') return false
    throw new Error('无法读取首次启动引导状态')
  }
}

/**
 * @param {Pick<typeof import('electron'), 'app' | 'BrowserWindow'>} electron
 * @param {string} platform
 * @param {string} resourcesPath
 * @returns {Promise<OnboardingResult>}
 */
async function open({ app, BrowserWindow }, platform, resourcesPath) {
  if (!app.isPackaged || platform === 'win32') return 'skipped'
  await app.whenReady()
  const resources = join(resourcesPath, 'erb')
  const { appId, width, height } = JSON.parse(await readFile(join(resources, 'meta.json'), 'utf8'))
  if (
    typeof appId !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(appId) ||
    ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 4096)
  ) {
    throw new Error('引导配置无效')
  }
  const marker = join(app.getPath('userData'), `erb-${appId}.done`)
  if (await completed(marker)) return 'skipped'
  const file = join(resources, 'onboarding.html')
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    resizable: false,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: join(__dirname, 'preload.cjs'),
      partition: 'erb-onboarding',
    },
  })
  const contents = win.webContents
  contents.session.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
  contents.session.setPermissionCheckHandler(() => false)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => event.preventDefault())

  return new Promise((resolve, reject) => {
    let finished = false
    win.once('closed', () => resolve(finished ? 'completed' : 'dismissed'))
    contents.once('render-process-gone', () => {
      reject(new Error('引导进程意外退出'))
      if (!win.isDestroyed()) win.destroy()
    })
    let writing = false
    /** @param {Electron.IpcMainEvent} event */
    const trusted = (event) =>
      !writing &&
      !win.isDestroyed() &&
      event.senderFrame === contents.mainFrame &&
      contents.getURL() === pathToFileURL(file).href
    contents.ipc.on('erb:onboarding-dismiss', (event) => {
      if (trusted(event)) win.destroy()
    })
    contents.ipc.on('erb:onboarding-minimize', (event) => {
      if (trusted(event)) win.minimize()
    })
    contents.ipc.on('erb:onboarding-done', async (event) => {
      if (!trusted(event)) return
      writing = true
      try {
        await writeFile(marker, 'completed', { flag: 'wx', mode: 0o600 })
        finished = true
      } catch {
        reject(new Error('无法保存引导完成状态'))
      } finally {
        if (!win.isDestroyed()) win.destroy()
      }
    })
    win
      .loadFile(file)
      .then(() => {
        if (!win.isDestroyed()) win.show()
      })
      .catch(() => {
        reject(new Error('无法载入首次启动界面'))
        if (!win.isDestroyed()) win.destroy()
      })
  })
}

module.exports = { open }
