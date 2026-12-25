import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, writeFile, copyFile, rm, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { Configuration, WinPackager } from 'electron-builder'
import { parseProject, type Project } from '../schema/index.ts'
import { compileHtml } from '../renderer/compile.ts'
import { checkProject, application } from './project.ts'
import { readComponents, stageComponents } from './components.ts'
import { packageApplication } from './packager.ts'
import { resolveOutput } from './output.ts'
import { resolveTarget, targets, type Target, type TargetPlan, type Architecture } from './targets.ts'
export { resolveTarget, type Target, type TargetPlan, type Architecture } from './targets.ts'
export { loadProject, expandProject, checkProject } from './project.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))
export interface BuildOptions {
  project: Project
  projectDir: string
  target: Target
  arch?: Architecture
  formats?: string[]
  output?: string
  dryRun?: boolean
  onProgress?: (message: string) => void
}

export interface InstallerResult extends TargetPlan {
  outputDir: string
  artifacts: string[]
  appOutDir?: string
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

export async function createInstaller(options: BuildOptions): Promise<InstallerResult> {
  const { target, onProgress } = options
  const selection = resolveTarget(target, options.arch, options.formats)
  const spec = targets[target]
  const project = parseProject(options.project)
  checkProject(project)
  if (!project.targets.includes(spec.id)) throw new Error('工程未启用所选平台')
  const app = await application(options.projectDir, project)
  const components = target === 'win' ? await readComponents(app.projectDir, app.components) : []
  const outputDir = await resolveOutput(
    app.projectDir,
    app.main,
    options.output === undefined ? join('release', target) : options.output,
  )
  const plan = { ...selection, outputDir }
  const label = app.name + '-' + project.app.version
  if (options.dryRun) return { ...plan, artifacts: [] }
  if (spec.host !== process.platform) throw new Error('请在目标操作系统的构建节点上运行')
  const dir = await mkdtemp(join(tmpdir(), 'erb-build-'))
  try {
    onProgress?.('正在编译离线安装界面')
    const assets = await stageAssets(project, target, dir)
    const nsis = selection.formats.includes('nsis')
    const optional = nsis ? await stageComponents(dir, components) : undefined
    const config: Configuration = {
      appId: project.app.appId,
      productName: project.app.name,
      directories: { output: outputDir },
      ...(/^\d+\.\d+\.\d+$/.test(app.electron) ? { electronVersion: app.electron } : {}),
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
      ...(selection.formats.includes('dmg') ? { dmg: await dmgSettings(project, dir) } : {}),
    }
    onProgress?.('正在生成 ' + plan.arch + ' ' + plan.formats.join(' 和 ') + ' 产物')
    const { artifacts, signer, appOutDir } = await packageApplication(
      plan,
      app.projectDir,
      config,
      assets.sdk,
      components.length > 0,
    )
    if (nsis) {
      onProgress?.('正在封装 Windows 离线安装器')
      return {
        ...plan,
        appOutDir,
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
    return { ...plan, appOutDir, artifacts }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
