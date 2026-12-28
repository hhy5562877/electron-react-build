import { app, BrowserWindow, dialog, ipcMain, nativeImage, shell, type IpcMainInvokeEvent } from 'electron'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, lstat, realpath } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  loadProject,
  application,
  checkProject,
  readJson,
  packageErb,
} from '../../packages/builder/project.ts'
import { projectSchema } from '../../packages/schema/index.ts'
import { z } from 'zod'
import { parseProject } from '../../packages/schema/index.ts'
import {
  encodeProject,
  saveFile,
  buildFile,
  type BuildSummary,
  systems,
  targetSchema,
  deliverySchema,
  runBuild,
  type BuildInput,
} from './project-files.ts'
import { scripts } from './scripts.ts'
import { openDocument, writeDocument } from './documents.ts'
import { prepare, resolveTools } from './toolset.ts'
import { verifyManifest } from '../../packages/builder/artifacts.ts'

const entry = join(__dirname, 'index.html')
const filters = [{ name: 'ERB 工程', extensions: ['erb', 'json'] }]
let studio: BrowserWindow | undefined
let building = false
let buildResult: BuildSummary | undefined
ipcMain.handle('studio:prepare', async (event, mode, hash) => {
  const owner = source(event)
  if (building) throw Error('已有操作进行中')
  building = true
  try {
    return await prepare(owner, mode, hash)
  } finally {
    building = false
  }
})
ipcMain.handle('studio:artifact', async (event, action) => {
  source(event)
  const result = buildResult
  if (building || !result || (await realpath(result.outputDir)) !== result.outputDir)
    throw Error('请重新构建')
  const dir = result.outputDir
  if (action === 'folder') {
    const err = await shell.openPath(dir)
    if (err) throw Error('无法打开目录')
    return '已打开产物目录'
  }
  const checked = await verifyManifest(join(dir, 'erb-manifest.json'))
  if (action === 'verify') return '已校验 ' + checked.count + ' 个文件'
  const file = result.files.find((f) => f.role === 'setup' && f.name.endsWith('-Setup.exe'))
  if (action !== 'launch' || !file || process.platform !== 'win32') throw Error('当前没有可启动的品牌安装包')
  const path = join(dir, file.name)
  if ((await realpath(path)) !== path || (await shell.openPath(path))) throw Error('无法启动安装器')
  return '已启动安装器'
})
let selection: { id: string; input: BuildInput; expires: number } | undefined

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

ipcMain.handle('studio:document', (event, action) => openDocument(source(event), action))
ipcMain.handle('studio:app', async (event) => {
  const choice = await dialog.showOpenDialog(source(event), {
    title: '选择 Electron 应用',
    properties: ['openDirectory'],
  })
  if (choice.canceled) return null
  const dir = await realpath(choice.filePaths[0])
  const pkg = z
    .object({
      name: z.string(),
      version: z.string(),
      productName: z.string().optional(),
      build: z
        .object({
          appId: z.string().optional(),
          productName: z.string().optional(),
          icon: z.string().optional(),
          win: z.object({ icon: z.string().optional() }).optional(),
        })
        .optional(),
      erb: packageErb.optional(),
    })
    .parse(await readJson(join(dir, 'package.json'), 1000000))
  const parsed = projectSchema.shape.app.safeParse({
    name: pkg.build?.productName ?? pkg.productName ?? pkg.name,
    version: pkg.version,
    appId: pkg.build?.appId ?? 'com.example.' + pkg.name,
  })
  if (!parsed.success) throw Error('请检查应用名称、版本及 build.appId')
  let logo = ''
  for (const candidate of [pkg.build?.icon, pkg.build?.win?.icon, 'build/icon.png', 'build/icon.ico']) {
    if (!candidate || !/^([\w./ -]|[\u4e00-\u9fff])+\.(png|ico|jpg|jpeg)$/i.test(candidate)) continue
    const path = resolve(dir, candidate)
    if (!path.startsWith(dir + sep) || (await realpath(path).catch(() => null)) !== path) continue
    const info = await lstat(path)
    if (!info.isFile() || info.size > 5500000) continue
    const icon = nativeImage.createFromPath(path)
    if (!icon.isEmpty()) {
      logo = icon.resize({ width: 192 }).toDataURL()
      break
    }
  }
  return {
    directory: dir,
    app: parsed.data,
    logo,
    components: pkg.erb?.components ?? [],
    placeholder: !pkg.build?.appId,
  }
})
ipcMain.handle('studio:write', (event, id, input, as) => writeDocument(source(event), id, input, as === true))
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

ipcMain.handle('studio:export-nsis', async (event) => {
  const owner = source(event)
  try {
    const choice = await dialog.showOpenDialog(owner, {
      title: '导出 NSIS 脚本至目录',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (choice.canceled) return null
    const dir = choice.filePaths[0]
    if ((await realpath(dir)) !== dir) throw Error()
    for (const file of scripts) {
      if (
        await lstat(join(dir, file)).catch((e: NodeJS.ErrnoException) => {
          if (e.code !== 'ENOENT') throw e
          return null
        })
      )
        throw Error()
    }
    for (const file of scripts)
      await copyFile(join(__dirname, 'nsis', file), join(dir, file), constants.COPYFILE_EXCL)
    return dir
  } catch {
    throw Error('导出失败，请检查目录权限、链接及同名文件')
  }
})

async function selectBuild(
  event: IpcMainInvokeEvent,
  input: unknown,
  platform: unknown,
  preflight: boolean,
  mode?: unknown,
) {
  const owner = source(event)
  const result = targetSchema.safeParse(platform)
  if (!result.success || systems[result.data] !== process.platform) throw new Error('请在目标操作系统上构建')
  if (building) throw new Error('已有构建正在进行')
  const delivery = deliverySchema.optional().safeParse(mode)
  if (!delivery.success || (result.data !== 'win' && delivery.data)) throw Error('不支持的分发方式')
  building = true
  selection = undefined
  let problem = '工程校验失败，请检查流程、组件和目标平台'
  try {
    const project = parseProject(input)
    checkProject(project)
    const target = result.data
    if (!project.targets.includes(({ win: 'windows', mac: 'macos', linux: 'linux' } as const)[target])) {
      throw new Error()
    }
    problem = '请检查应用目录、package.json 中的入口、应用版本和 appId'
    const choice = await dialog.showOpenDialog(owner, {
      title: '选择受信任的 Electron 应用目录',
      properties: ['openDirectory'],
      buttonLabel: preflight ? '构建预检' : '构建安装包',
    })
    if (choice.canceled) return null
    problem = '请检查 CLI 版本或准备 ERB 构建工具'
    const root = await resolveTools(choice.filePaths[0])
    problem = '请检查应用目录、版本与入口'
    const selected = await application(choice.filePaths[0], project)
    if (preflight) {
      problem = '预检失败，请检查 NSIS 脚本、分发配置、可选组件和输出目录'
      const pkg = z
        .object({ erb: packageErb.optional() })
        .parse(await readJson(join(selected.projectDir, 'package.json'), 1_000_000))
      const formats = pkg.erb?.build?.formats
      const next = {
        root,
        project,
        appDir: selected.projectDir,
        target,
        delivery:
          delivery.data === 'offline' && formats && !formats.includes('nsis') ? undefined : delivery.data,
      }
      const summary = await runBuild(next, true)
      source(event)
      selection = { id: randomUUID(), input: next, expires: Date.now() + 900000 }
      return {
        ...summary,
        id: selection.id,
        appDir: next.appDir,
        components: selected.components.length,
        testOnly: !!selected.distribution?.testOnly,
      }
    }
    problem = '构建失败，请检查 Node.js、项目依赖和本机打包工具链，运行 CLI 可查看详细错误'
    return await buildFile(root, project, selected.projectDir, target)
  } catch (err) {
    if (err instanceof Error && !('code' in err) && !err.message.includes('\n'))
      throw Error(problem + ' · ' + err.message)
    throw new Error(problem)
  } finally {
    building = false
  }
}

ipcMain.handle('studio:build', (event, input: unknown, target: unknown) =>
  selectBuild(event, input, target, false),
)
ipcMain.handle('studio:preflight', (event, input: unknown, target: unknown, delivery: unknown) =>
  selectBuild(event, input, target, true, delivery),
)
ipcMain.handle('studio:confirm-build', async (event, id: unknown) => {
  source(event)
  if (building || !selection || selection.id !== id || selection.expires <= Date.now())
    throw Error('预检已失效，请重新选择应用目录')
  const { input } = selection
  selection = undefined
  building = true
  try {
    if ((await realpath(input.appDir)) !== input.appDir || (await realpath(input.root)) !== input.root)
      throw Error()
    await application(input.appDir, input.project)
    buildResult = undefined
    const result = await runBuild(input, false, (text) => {
      if (!event.sender.isDestroyed()) event.sender.send('studio:progress', text)
    })
    buildResult = result
    return result
  } catch (err) {
    if (err instanceof Error && !('code' in err)) throw err
    throw Error('构建失败，请检查本机工具链、签名配置及项目依赖')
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
  win.webContents.on('will-prevent-unload', (event) => {
    const answer = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: '本地草稿尚未写入，关闭将丢失最近的编辑。',
      buttons: ['继续编辑', '放弃修改并关闭'],
      cancelId: 0,
      defaultId: 0,
    })
    if (answer === 1) event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
  win.webContents.session.setPermissionCheckHandler(() => false)
  win.webContents.session.on('will-download', (event) => event.preventDefault())
  win.once('closed', () => {
    selection = undefined
    buildResult = undefined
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
