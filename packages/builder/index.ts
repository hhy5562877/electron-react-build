import { mkdir, mkdtemp, writeFile, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Configuration } from 'electron-builder'
import { resolveNsis, stageNsis } from '../nsis/index.ts'
import { validateOnline, type Delivery } from '../online/index.ts'
import { buildOnline } from '../online/build.ts'
import { packHost, wrapWindows } from './windows.ts'
import { parseProject, type Project } from '../schema/index.ts'
import { compileHtml } from '../renderer/compile.ts'
import { capabilities } from '../renderer/lifecycle.ts'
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
  delivery?: Delivery | 'offline'
  onProgress?: (message: string) => void
}

export interface InstallerResult extends TargetPlan {
  outputDir: string
  artifacts: string[]
  appOutDir?: string
  shellBytes?: number
  delivery?: Delivery | 'offline'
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

export async function createInstaller(options: BuildOptions): Promise<InstallerResult> {
  const { target, onProgress } = options
  const selection = resolveTarget(target, options.arch, options.formats)
  const spec = targets[target]
  const project = parseProject(options.project)
  checkProject(project)
  if (!project.targets.includes(spec.id)) throw new Error('工程未启用所选平台')
  const app = await application(options.projectDir, project)
  if (app.installation) {
    project.schemaVersion = 2
    project.installation = app.installation
  }
  const nsis = selection.formats.includes('nsis') ? await resolveNsis(project, app.projectDir) : undefined
  const delivery = options.delivery
  if (delivery && !nsis) throw Error('安装包分发选项仅支持 Windows NSIS')
  if (delivery && delivery !== 'offline') validateOnline(delivery, app.distribution, project.app.version)
  const components = target === 'win' ? await readComponents(app.projectDir, app.components) : []
  const outputDir = await resolveOutput(
    app.projectDir,
    app.main,
    options.output === undefined ? join('release', target) : options.output,
  )
  const plan = { ...selection, outputDir, ...(delivery ? { delivery } : {}) }
  const label = app.name + '-' + project.app.version
  if (options.dryRun) return { ...plan, artifacts: [] }
  if (spec.host !== process.platform) throw new Error('请在目标操作系统的构建节点上运行')
  const dir = await mkdtemp(join(tmpdir(), 'erb-build-'))
  try {
    onProgress?.('正在编译离线安装界面')
    const assets = await stageAssets(project, target, dir)
    const optional = nsis ? await stageComponents(dir, components) : undefined
    const machine = nsis?.scope === 'machine'
    const uninstallUi = nsis?.script && !machine ? join(dir, 'uninstall-ui.exe') : undefined
    const include = nsis?.script
      ? await stageNsis(nsis, dir, optional?.include, uninstallUi)
      : optional?.include
    const host = { project, name: app.name, page: assets.page, machine, managed: !!nsis?.script }
    const config: Configuration = {
      appId: project.app.appId,
      productName: project.app.name,
      directories: { output: outputDir },
      ...(/^\d+\.\d+\.\d+$/.test(app.electron) ? { electronVersion: app.electron } : {}),
      win: { executableName: app.name },
      nsis: {
        ...(include ? { include } : {}),
        artifactName: label + '-nsis.exe',
        oneClick: false,
        perMachine: machine,
        allowElevation: machine,
        runAfterFinish: false,
        allowToChangeInstallationDirectory: !machine && project.features.customDirectory,
        createDesktopShortcut: capabilities(project).desktop,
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
      nsis,
      uninstallUi ? (packager) => packHost(host, packager, uninstallUi) : undefined,
    )
    if (nsis) {
      onProgress?.('正在封装 Windows 离线安装器')
      if (!signer) throw Error('未取得 Windows 签名上下文')
      const { setup, shellBytes } = await wrapWindows(
        host,
        signer,
        outputDir,
        artifacts,
        appOutDir,
        optional?.manifest,
        components.reduce((sum, c) => sum + c.bytes.length, 0),
      )
      onProgress?.('安装外壳增量 ' + Math.ceil(shellBytes / 1024) + ' KiB')
      const result = [setup, ...artifacts]
      if (delivery && delivery !== 'offline') {
        onProgress?.('正在生成在线安装包')
        result.push(
          ...(await buildOnline({
            mode: delivery,
            config: app.distribution,
            appId: project.app.appId,
            version: project.app.version,
            name: app.name,
            setup,
            signer,
          })),
        )
      }
      return { ...plan, appOutDir, artifacts: result, shellBytes }
    }
    return { ...plan, appOutDir, artifacts }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
