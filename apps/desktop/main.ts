import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadProject, application, checkProject } from '../../packages/builder/project.ts'
import { parseProject } from '../../packages/schema/index.ts'
import {
  encodeProject,
  saveFile,
  buildFile,
  builderWorkspace,
  systems,
  targetSchema,
} from './project-files.ts'

const entry = join(__dirname, 'index.html')
const filters = [{ name: 'ERB 工程', extensions: ['erb', 'json'] }]
let studio: BrowserWindow | undefined
let building = false

function source(event: IpcMainInvokeEvent) {
  const frame = event.senderFrame
  if (
    !studio ||
    studio.isDestroyed() ||
    event.sender !== studio.webContents ||
    !frame ||
    frame !== event.sender.mainFrame ||
    frame.url !== pathToFileURL(entry).href
  ) {
    throw new Error('无权访问桌面操作')
  }
  return studio
}

ipcMain.handle('studio:initial', async (event) => {
  source(event)
  const index = process.argv.indexOf('--project')
  if (index < 0) return null
  try {
    return await loadProject(process.argv[index + 1])
  } catch {
    throw new Error('无法打开启动工程，请检查文件路径和格式')
  }
})

ipcMain.handle('studio:open', async (event) => {
  const owner = source(event)
  try {
    const choice = await dialog.showOpenDialog(owner, {
      title: '打开工程',
      filters,
      properties: ['openFile'],
    })
    return choice.canceled ? null : await loadProject(choice.filePaths[0])
  } catch {
    throw new Error('打开失败，请检查文件格式及大小是否符合要求')
  }
})

ipcMain.handle('studio:save', async (event, input: unknown) => {
  const owner = source(event)
  try {
    const body = encodeProject(input)
    const choice = await dialog.showSaveDialog(owner, {
      title: '保存工程',
      defaultPath: 'project.erb',
      filters,
    })
    if (choice.canceled || !choice.filePath) return false
    await saveFile(choice.filePath, body)
    return true
  } catch {
    throw new Error('保存失败，请检查工程内容、文件扩展名和目录权限')
  }
})

ipcMain.handle('studio:build', async (event, input: unknown, platform: unknown) => {
  const owner = source(event)
  const result = targetSchema.safeParse(platform)
  if (!result.success || systems[result.data] !== process.platform) throw new Error('请在目标操作系统上构建')
  if (building) throw new Error('已有构建正在进行')
  building = true
  let problem = '工程校验失败，请检查流程、组件和目标平台'
  try {
    const project = parseProject(input)
    checkProject(project)
    const target = result.data
    if (!project.targets.includes(({ win: 'windows', mac: 'macos', linux: 'linux' } as const)[target])) {
      throw new Error()
    }
    problem = '请将 ERB_WORKSPACE 设置为已安装依赖的受信任 ERB 源码目录，重启设计器后构建'
    const root = await builderWorkspace(app.isPackaged ? process.env.ERB_WORKSPACE : app.getAppPath())
    problem = '请检查应用目录、package.json 中的入口、应用版本和 appId'
    const choice = await dialog.showOpenDialog(owner, {
      title: '选择受信任的 Electron 应用目录',
      properties: ['openDirectory'],
      buttonLabel: '构建安装包',
    })
    if (choice.canceled) return null
    const selected = await application(choice.filePaths[0], project)
    problem = '构建失败，请检查 Node.js、项目依赖和本机打包工具链，运行 CLI 可查看详细错误'
    return await buildFile(root, project, selected.projectDir, target)
  } catch {
    throw new Error(problem)
  } finally {
    building = false
  }
})

async function openStudio() {
  if (studio) return
  const win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 960,
    minHeight: 620,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
    },
  })
  studio = win
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
  win.webContents.session.setPermissionCheckHandler(() => false)
  win.webContents.session.on('will-download', (event) => event.preventDefault())
  win.once('closed', () => {
    studio = undefined
  })
  win.once('ready-to-show', () => win.show())
  try {
    await win.loadFile(entry)
  } catch {
    dialog.showErrorBox('ERB Studio', '无法加载设计器，请重新构建桌面资源')
    win.destroy()
  }
}

app
  .whenReady()
  .then(openStudio)
  .catch(() => app.quit())
app.on('activate', () => {
  void openStudio().catch(() => app.quit())
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
