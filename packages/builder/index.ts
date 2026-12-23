import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, writeFile, copyFile, rm, rename, lstat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build, Platform, Arch, type Configuration, type WinPackager } from 'electron-builder'
import { parseProject, type Project } from '../schema/index.ts'
import { compileHtml } from '../renderer/compile.ts'
import { checkProject, application } from './project.ts'
import { readComponents, stageComponents } from './components.ts'
export { loadProject, expandProject, checkProject } from './project.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))
const targets = {
  win: { platform: Platform.WINDOWS, host: 'win32', id: 'windows', formats: ['nsis'] },
  mac: { platform: Platform.MAC, host: 'darwin', id: 'macos', formats: ['dmg', 'zip'] },
  linux: { platform: Platform.LINUX, host: 'linux', id: 'linux', formats: ['AppImage'] },
} as const
export type Target = keyof typeof targets
export interface BuildOptions {
  project: Project
  projectDir: string
  target: Target
  dryRun?: boolean
  onProgress?: (message: string) => void
}

async function stageAssets(project: Project, target: Target, dir: string) {
  const sdk = join(dir, 'erb')
  await mkdir(sdk)
  for (const file of ['sdk.cjs', 'runtime.cjs', 'preload.cjs'])
    await copyFile(join(root, 'packages', 'sdk', file), join(sdk, file))
  const {
    width,
    height,
    app: { appId },
  } = project
  await writeFile(join(sdk, 'meta.json'), JSON.stringify({ width, height, appId }))
  const html = await compileHtml(project, target === 'win' ? 'windows' : 'onboarding')
  const page = target === 'win' ? join(dir, 'install.html') : join(sdk, 'onboarding.html')
  await writeFile(page, html, 'utf8')
  return { sdk, page }
}

async function dmgSettings(project: Project, dir: string) {
  const { width, height, brand } = project
  let background: string | undefined
  if (brand.background.startsWith('data:image/png;') || brand.background.startsWith('data:image/jpeg;')) {
    background = join(dir, brand.background.startsWith('data:image/png;') ? 'brand.png' : 'brand.jpg')
    await writeFile(background, Buffer.from(brand.background.split(',')[1], 'base64'))
  }
  return {
    background,
    window: { width, height },
    contents: [
      { x: Math.round(width / 4), y: Math.round(height / 2) },
      {
        x: Math.round((3 * width) / 4),
        y: Math.round(height / 2),
        type: 'link' as const,
        path: '/Applications',
      },
    ],
  }
}

async function wrapWindows(
  project: Project,
  applicationName: string,
  outputDir: string,
  artifacts: string[],
  page: string,
  signer?: WinPackager,
  manifest?: string,
) {
  const label = applicationName + '-' + project.app.version
  const inner = artifacts.find((path) => basename(path) === label + '-nsis.exe')
  if (!inner) throw new Error('未生成标准 NSIS 安装包')
  const setup = join(outputDir, label + '-Setup.exe')
  const staging = await mkdtemp(join(outputDir, '.erb-sign-'))
  try {
    const pending = join(staging, basename(setup))
    const args = [
      join(root, 'native', 'pack.mjs'),
      '--html',
      page,
      '--installer',
      inner,
      '--out',
      pending,
      '--app-id',
      project.app.appId,
      '--exe',
      applicationName + '.exe',
      '--width',
      String(project.width),
      '--height',
      String(project.height),
    ]
    const guid = signer?.config.nsis?.guid
    if (manifest) args.push('--components', manifest)
    if (guid) args.push('--guid', guid)
    const icon = await signer?.getIconPath()
    if (icon) args.push('--icon', icon)
    await promisify(execFile)(process.execPath, args, { windowsHide: true, shell: false, timeout: 300_000 })
    if (!signer) throw new Error('未取得 Windows 签名上下文')
    const signed = await signer.signIf(pending)
    if (!signed && signer.config.forceCodeSigning) throw new Error('安装器外壳签名失败')
    await rename(pending, setup)
    return [setup, ...artifacts]
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function ensureOutput(projectDir: string, target: Target) {
  for (const folder of [join(projectDir, 'release'), join(projectDir, 'release', target)]) {
    const info = await lstat(folder).catch((error) => {
      if (error.code === 'ENOENT') return undefined
      throw Error('无法检查构建目录')
    })
    if (info && (!info.isDirectory() || info.isSymbolicLink()))
      throw new Error('输出目录必须是应用内的真实目录')
  }
}

export async function createInstaller(options: BuildOptions) {
  const { target, onProgress } = options
  if (!Object.hasOwn(targets, target)) throw new Error('不支持的构建平台')
  const spec = targets[target]
  const project = parseProject(options.project)
  checkProject(project)
  if (!project.targets.includes(spec.id)) throw new Error('工程未启用所选平台')
  const app = await application(options.projectDir, project)
  const components = target === 'win' ? await readComponents(app.projectDir, app.components) : []
  const outputDir = join(app.projectDir, 'release', target)
  await ensureOutput(app.projectDir, target)
  const label = app.name + '-' + project.app.version
  if (options.dryRun) return { outputDir, artifacts: [] as string[] }
  if (spec.host !== process.platform) throw new Error('请在目标操作系统的构建节点上运行')
  const dir = await mkdtemp(join(tmpdir(), 'erb-build-'))
  try {
    onProgress?.('正在编译离线安装界面')
    const assets = await stageAssets(project, target, dir)
    const optional = await stageComponents(dir, components)
    let signer: WinPackager | undefined
    const config: Configuration = {
      extends: null,
      appId: project.app.appId,
      productName: project.app.name,
      directories: { output: outputDir },
      ...(/^\d+\.\d+\.\d+$/.test(app.electron) ? { electronVersion: app.electron } : {}),
      extraResources: [{ from: assets.sdk, to: 'erb' }],
      ...(optional && !app.customFiles ? { files: ['**/*', '!optional/**'] } : {}),
      win: { executableName: app.name },
      nsis: {
        ...(optional ? { include: optional.include } : {}),
        artifactName: label + '-nsis.exe',
        oneClick: false,
        perMachine: false,
        allowElevation: false,
        runAfterFinish: false,
        allowToChangeInstallationDirectory: project.features.customDirectory,
        createDesktopShortcut: project.features.desktopShortcut,
      },
      afterPack: async (context) => {
        if (target === 'win') signer = context.packager as WinPackager
      },
      ...(target === 'mac' ? { dmg: await dmgSettings(project, dir) } : {}),
    }
    onProgress?.('正在生成 ' + spec.formats.join(' 和 ') + ' 安装包')
    const artifacts = await build({
      projectDir: app.projectDir,
      config,
      publish: 'never',
      targets: spec.platform.createTarget(
        [...spec.formats],
        target === 'mac' && process.arch === 'arm64' ? Arch.arm64 : Arch.x64,
      ),
    })
    if (target === 'win') {
      onProgress?.('正在封装 Windows 离线安装器')
      return {
        outputDir,
        artifacts: await wrapWindows(
          project,
          app.name,
          outputDir,
          artifacts,
          assets.page,
          signer,
          optional?.manifest,
        ),
      }
    }
    return { outputDir, artifacts }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
