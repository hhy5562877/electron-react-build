import { app, dialog, type BrowserWindow } from 'electron'
import { dirname, join } from 'node:path'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, lstat, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { builderWorkspace } from './project-files.ts'
import { version } from '../../package.json'

const name = 'electron-react-builder'
const exec = promisify(execFile)
function cache() {
  return join(app.getPath('userData'), 'tools', version)
}
async function installed(root: string) {
  const dir = await builderWorkspace(join(root, 'node_modules', name))
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  if (pkg.version !== version) throw Error('CLI 版本不匹配')
  return dir
}

async function exists(path: string) {
  try {
    await lstat(path)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
}

export async function resolveTools(dir: string) {
  const project = join(dir, 'node_modules', name)
  if (await exists(project)) {
    try {
      return await installed(dir)
    } catch {
      if (await exists(cache())) return installed(cache())
      throw Error('业务项目 CLI 损坏或版本不匹配，请安装或导入 ERB ' + version)
    }
  }
  if (!app.isPackaged) return builderWorkspace(app.getAppPath())
  const explicit = process.env.ERB_WORKSPACE
  if (explicit) {
    const root = await builderWorkspace(explicit)
    if (JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version !== version)
      throw Error('指定的 ERB_WORKSPACE 版本不符')
    return root
  }
  try {
    return await installed(cache())
  } catch {
    throw Error('请下载或导入 ERB ' + version + '，也可指定 ERB_WORKSPACE')
  }
}

async function npm() {
  const { stdout } = await exec('node', ['-p', 'process.execPath'], {
    windowsHide: true,
    cwd: app.getPath('userData'),
    timeout: 15000,
  })
  const bin = dirname(stdout.trim())
  for (const base of ['node_modules', '../lib/node_modules', '../share/nodejs']) {
    const path = join(bin, base, 'npm', 'bin', 'npm-cli.js')
    if (await exists(path)) return realpath(path)
  }
  throw Error('未找到 npm，请安装带 npm 的 Node.js 24')
}

export async function prepare(owner: BrowserWindow, mode: unknown, digest: unknown) {
  if (mode !== 'download' && mode !== 'import') throw Error('未知来源')
  const dest = cache()
  let spec = name + '@' + version
  let data: Buffer | undefined
  if (mode === 'import') {
    if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/i.test(digest))
      throw Error('请输入可信发布清单的 SHA-256')
    const { filePaths, canceled } = await dialog.showOpenDialog(owner, {
      title: '选择同版本、同系统及架构的 ERB 工具归档',
      properties: ['openFile'],
      filters: [{ name: 'ERB', extensions: ['tgz'] }],
    })
    if (canceled) return null
    const info = await lstat(filePaths[0])
    if (!info.isFile() || !info.size || info.size > 128 * 1024 * 1024)
      throw Error('请选择不超过 128 MiB 的普通归档文件')
    data = await readFile(filePaths[0])
    if (createHash('sha256').update(data).digest('hex') !== digest.toLowerCase())
      throw Error('CLI 归档校验失败')
    spec = 'file:./erb.tgz'
  }
  const root = dirname(dest)
  await mkdir(root, { recursive: true })
  if ((await lstat(root)).isSymbolicLink()) throw Error('工具缓存目录不能是链接')
  if (await exists(dest)) {
    if (!(await lstat(dest)).isDirectory()) throw Error('工具缓存目录无效')
    await installed(dest)
    if (
      data &&
      (await readFile(join(dest, 'archive.sha256'), 'utf8').catch(() => '')) !== String(digest).toLowerCase()
    )
      throw Error('已缓存其他来源的同版本工具，请先移走 ' + dest)
    return version
  }
  const work = await mkdtemp(join(root, '.preparing-'))
  try {
    if (data) await writeFile(join(work, 'erb.tgz'), data, { flag: 'wx' })
    await writeFile(join(work, 'package.json'), '{"private":true}')
    const cli = await npm()
    await exec(
      'node',
      [
        cli,
        'install',
        spec,
        '--prefix',
        work,
        '--ignore-scripts',
        '--no-fund',
        '--no-audit',
        ...(data ? ['--offline'] : ['--registry=https://registry.npmjs.org/']),
      ],
      { cwd: work, windowsHide: true, timeout: 300000 },
    ).catch(() => {
      throw Error(
        data
          ? '导入失败，请检查架构并使用包含依赖的 erb-tools 归档'
          : '下载失败，请检查网络、版本发布状态和 Node.js',
      )
    })
    const dir = await installed(work)
    const { stdout } = await exec(
      'node',
      [join(dir, 'lib', 'cli', 'index.js'), 'templates', 'list', '--json'],
      { cwd: work, windowsHide: true, timeout: 30000 },
    ).catch(() => {
      throw Error('ERB 工具无法启动，请检查依赖和 Node.js 版本')
    })
    if (!JSON.parse(stdout)?.data?.templates?.length) throw Error('工具归档缺少模板')
    if (data) {
      await writeFile(join(work, 'archive.sha256'), String(digest).toLowerCase(), { flag: 'wx' })
      await rm(join(work, 'erb.tgz'))
    }
    await rename(work, dest)
    return version
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 2 })
  }
}
