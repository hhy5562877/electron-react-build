import { cp, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

if (process.platform !== 'win32') throw new Error('请在 Windows 上生成设计器分发目录')
const root = await realpath(fileURLToPath(new URL('..', import.meta.url)))
const release = join(root, 'release', 'studio')
const destination = join(release, 'win-unpacked')
const runtime = dirname(electron)
const app = join(destination, 'resources', 'app')
const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version
const metadata = { name: 'erb-studio', productName: 'ERB Studio', main: 'main.cjs', version }

async function prepare() {
  for (const file of ['index.html', 'main.cjs', 'preload.cjs']) {
    if (!(await stat(join(root, 'dist', file))).isFile()) throw new Error('缺少构建产物，请先运行 pnpm build')
  }
  await mkdir(release, { recursive: true })
  if ((await realpath(release)) !== release) throw new Error('请使用本地的 release/studio 目录')
  const exists = await stat(destination).catch((error) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  if (!exists) return
  if ((await realpath(destination)) !== destination) throw new Error('输出路径无效')
  const manifest = JSON.parse(await readFile(join(app, 'package.json'), 'utf8'))
  if (manifest.name !== metadata.name) throw new Error('输出目录已被其他应用占用')
  await rm(destination, { recursive: true, maxRetries: 3 })
}

await prepare()
await cp(runtime, destination, {
  recursive: true,
  filter: (source) => source !== join(runtime, 'resources', 'default_app.asar'),
})
await rename(join(destination, 'electron.exe'), join(destination, 'ERB Studio.exe'))
await mkdir(app, { recursive: true })
await writeFile(join(app, 'package.json'), JSON.stringify(metadata, null, 2) + '\n')
for (const file of ['index.html', 'main.cjs', 'preload.cjs', 'assets', 'nsis']) {
  await cp(join(root, 'dist', file), join(app, file), { recursive: true })
}
const launcher = [
  '@echo off',
  'setlocal DisableDelayedExpansion',
  'for %%I in ("%~dp0..\\..") do set "ERB_WORKSPACE=%%~fI"',
  'start "" "%~dp0win-unpacked\\ERB Studio.exe"',
  '',
]
await writeFile(join(release, 'Start Studio.cmd'), launcher.join('\r\n'))
console.log(join(destination, 'ERB Studio.exe'))
