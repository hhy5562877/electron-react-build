import { cp, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'
import './notices.mjs'

if (!['win32', 'linux', 'darwin'].includes(process.platform)) throw new Error('不支持的 Studio 构建平台')
const root = await realpath(fileURLToPath(new URL('..', import.meta.url)))
const release = join(root, 'release', 'studio')
const destination = join(release, 'win-unpacked')
const runtime = dirname(electron)
const app = join(destination, 'resources', 'app')
const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version
const metadata = {
  name: 'erb-studio',
  productName: 'ERB Studio',
  main: 'main.cjs',
  version,
  description: 'ERB Studio 安装包设计器',
  license: 'MIT',
  author: 'hhy5562877 <1763846956@qq.com>',
  homepage: 'https://github.com/hhy5562877/electron-react-build',
}
const distribution = process.platform !== 'win32' || process.argv.includes('--dist')

async function prepare() {
  for (const file of ['index.html', 'main.cjs', 'preload.cjs']) {
    if (!(await stat(join(root, 'dist', file))).isFile()) throw new Error('缺少构建产物，请先运行 pnpm build')
  }
  await mkdir(release, { recursive: true })
  if ((await realpath(release)) !== release) throw new Error('请使用本地的 release/studio 目录')
  if (distribution) return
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
async function stage(folder) {
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'package.json'), JSON.stringify(metadata, null, 2) + '\n')
  for (const file of ['index.html', 'main.cjs', 'preload.cjs', 'assets', 'nsis', 'THIRD-PARTY-NOTICES.txt']) {
    await cp(join(root, 'dist', file), join(folder, file), { recursive: true })
  }
}
if (distribution) {
  const {
    default: { build, Platform, Arch },
  } = await import('electron-builder')
  const projectDir = await mkdtemp(join(release, 'studio-build-'))
  const output = await mkdtemp(join(release, 'candidate-' + process.platform + '-' + process.arch + '-'))
  const formats = { win32: ['zip'], darwin: ['dmg', 'zip'], linux: ['AppImage', 'deb'] }[process.platform]
  const arch = Arch[process.arch]
  if (
    arch === undefined ||
    !['x64', 'arm64'].includes(process.arch) ||
    (process.platform === 'win32' && process.arch !== 'x64')
  )
    throw Error('不支持的 Studio 架构')
  const signed = process.env.ERB_REQUIRE_SIGNATURE === '1'
  try {
    await stage(projectDir)
    const files = await build({
      projectDir,
      publish: 'never',
      targets: Platform.current().createTarget(formats, arch),
      config: {
        appId: 'com.hhy5562877.erb.studio',
        directories: { output },
        // macOS 包外的 Chromium 声明由 electron-builder 解压并移入 .app。
        electronDist: process.platform === 'darwin' ? undefined : runtime,
        electronVersion: JSON.parse(await readFile(join(root, 'node_modules/electron/package.json'), 'utf8'))
          .version,
        npmRebuild: false,
        artifactName: 'ERB-Studio-${version}-${os}-${arch}.${ext}',
        forceCodeSigning: signed && process.platform !== 'linux',
        mac: { category: 'public.app-category.developer-tools', hardenedRuntime: true, notarize: signed },
        linux: { category: 'Development' },
        extraResources: [{ from: 'THIRD-PARTY-NOTICES.txt', to: 'THIRD-PARTY-NOTICES.txt' }],
        files: ['**/*', '!THIRD-PARTY-NOTICES.txt'],
      },
    })
    const artifacts = []
    for (const file of files) {
      if (dirname(file) !== output || !formats.some((ext) => file.endsWith('.' + ext))) continue
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(file)) hash.update(chunk)
      artifacts.push({ name: basename(file), size: (await stat(file)).size, sha256: hash.digest('hex') })
    }
    if (artifacts.length !== formats.length) throw Error('Studio 产物缺失')
    const manifest = { version, platform: process.platform, arch: process.arch, artifacts }
    await writeFile(join(output, 'studio-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    console.log(output)
  } finally {
    if (dirname(await realpath(projectDir)) === release)
      await rm(projectDir, { recursive: true, force: true, maxRetries: 3 })
  }
} else {
  await cp(runtime, destination, {
    recursive: true,
    filter: (source) => source !== join(runtime, 'resources', 'default_app.asar'),
  })
  await rename(join(destination, 'electron.exe'), join(destination, 'ERB Studio.exe'))
  await stage(app)
  const launcher = [
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'for %%I in ("%~dp0..\\..") do set "ERB_WORKSPACE=%%~fI"',
    'start "" "%~dp0win-unpacked\\ERB Studio.exe"',
    '',
  ]
  await writeFile(join(release, 'Start Studio.cmd'), launcher.join('\r\n'))
  console.log(join(destination, 'ERB Studio.exe'))
}
