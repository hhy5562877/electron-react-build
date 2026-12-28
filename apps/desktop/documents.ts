import { createHash, randomUUID } from 'node:crypto'
import { readFile, lstat, realpath } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { dialog, type BrowserWindow } from 'electron'
import { loadProject } from '../../packages/builder/project.ts'
import { resolveConfig } from '../../packages/builder/config.ts'
import { encodeProject, saveFile } from './project-files.ts'

const filters = [{ name: 'ERB 工程', extensions: ['erb', 'json'] }]
const files = new Map<string, { file: string; compact: boolean; revision: string }>()
function hash(text: string) {
  return createHash('sha256').update(text).digest('hex')
}
async function read(file: string) {
  const info = await lstat(file)
  if (!info.isFile() || info.size > 24000000 || (await realpath(file)) !== file)
    throw Error('工程须为本地普通文件')
  return readFile(file, 'utf8')
}
function record(file: string, compact: boolean, revision: string, id: string = randomUUID()) {
  const state = { file, compact, revision }
  files.set(id, state)
  return { id, ...state }
}
export async function openDocument(owner: BrowserWindow, action: unknown) {
  let file: string
  const inline = process.argv.indexOf('--inline-project')
  if (action === 'initial') {
    const i = inline < 0 ? process.argv.indexOf('--project') : inline
    if (i < 0) return null
    file = resolve(process.argv[i + 1])
  } else if (action === 'open') {
    const choice = await dialog.showOpenDialog(owner, {
      title: '打开工程',
      filters,
      properties: ['openFile'],
    })
    if (choice.canceled) return null
    file = choice.filePaths[0]
  } else throw Error('无效的来源')
  file = await realpath(file)
  const raw = await read(file)
  const json = JSON.parse(raw.replace(/^\uFEFF/, ''))
  const embedded = action === 'initial' && inline >= 0
  const project = embedded
    ? (await resolveConfig({ appDir: dirname(file) })).project
    : await loadProject(file)
  if (raw !== (await read(file))) throw Error('读取期间工程已变化，请重新打开')
  const compact =
    embedded ||
    !Array.isArray(json.pages) ||
    !!json.app?.versionSource ||
    [json.brand?.logo, json.brand?.background, json.features?.license].some(
      (v) => typeof v === 'string' && v.startsWith('./'),
    )
  return { ...record(file, compact, hash(raw)), project }
}
let saving = false
export async function writeDocument(owner: BrowserWindow, id: unknown, input: unknown, as: boolean) {
  if (saving) throw Error('正在保存')
  saving = true
  try {
    const prev = typeof id === 'string' ? files.get(id) : undefined
    if (id && !prev) throw Error('文件会话已失效，请重新打开')
    const body = encodeProject(input)
    let file = prev?.file
    if (as || !file || prev?.compact) {
      const choice = await dialog.showSaveDialog(owner, {
        title: '另存完整工程',
        defaultPath: 'design.erb',
        filters,
      })
      if (choice.canceled || !choice.filePath) return null
      file = choice.filePath
    }
    if (basename(file).toLowerCase() === 'package.json') throw Error('不能覆盖应用配置')
    const same =
      prev &&
      (process.platform === 'win32' ? file.toLowerCase() === prev.file.toLowerCase() : file === prev.file)
    if (same && prev.compact) throw Error('请另存完整工程，保留原配置')
    if (same && hash(await read(file).catch(() => '')) !== prev.revision)
      throw Error('文件已在外部修改或移除，请另存为或重新打开')
    await saveFile(file, body)
    return record(file, false, hash(body), same ? String(id) : undefined)
  } finally {
    saving = false
  }
}
