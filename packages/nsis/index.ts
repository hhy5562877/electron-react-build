import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Project } from '../schema/index.ts'
import { capabilities } from '../renderer/lifecycle.ts'
import { quotePath } from './paths.ts'
import { associations } from './associations.ts'
export { createWindowsPackager } from './packager.ts'

const templates = fileURLToPath(new URL('../../packages/nsis/templates/', import.meta.url))
const sources = ['installer.nsi', 'guards.nsh', 'transaction.nsh', 'install.nsh', 'uninstall.nsh']

export type NsisPlan = NonNullable<Project['installation']> & {
  autoLaunch: boolean
  allowAutoLaunch: boolean
  defaultDesktop: boolean
}

async function customScript(projectDir: string, relative?: string, extension = '.nsi') {
  if (
    !relative ||
    relative.length > 240 ||
    !relative.endsWith(extension) ||
    !/^(?:[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.ns[ih]$/u.test(relative)
  )
    throw Error('NSIS 脚本必须是业务目录内的相对 ' + extension + ' 路径')
  try {
    const script = resolve(await realpath(projectDir), relative)
    const info = await lstat(script)
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.size < 1 ||
      info.size > 1024 * 1024 ||
      (await realpath(script)) !== script
    )
      throw Error()
    quotePath(script)
    return script
  } catch {
    throw Error('自管 NSIS 脚本不可读、超出大小限制或不是项目内的普通文件')
  }
}

export async function resolveNsis(project: Project, projectDir: string): Promise<NsisPlan> {
  const config = project.installation ?? {
    mode: project.schemaVersion === 1 ? 'legacy' : 'managed',
    scope: 'user',
    allowDowngrade: false,
    rollback: true,
  }
  if (config.mode !== 'custom' && config.script != null) throw Error('仅自管模式可指定 NSIS 主脚本')
  if (config.mode === 'legacy' && config.scope === 'machine') throw Error('旧版模式仅支持当前用户安装')
  const version = project.app.version.split('.')
  if (
    config.mode !== 'legacy' &&
    (version.length !== 3 || version.some((n) => !/^(0|[1-9]\d{0,4})$/.test(n) || Number(n) > 65535))
  )
    throw Error('托管安装需要三段式数字版本号，每段范围 0 至 65535')
  const script =
    config.mode === 'custom'
      ? await customScript(projectDir, config.script)
      : config.mode === 'managed'
        ? join(templates, 'installer.nsi')
        : undefined
  if (
    config.mode === 'legacy' &&
    (config.hooks ||
      config.requires?.length ||
      config.protocols?.length ||
      config.fileExtensions?.length ||
      config.autoLaunch)
  )
    throw Error('旧版安装脚本不支持扩展、依赖检查、关联或开机启动')
  associations(config)
  const hooks = config.hooks ? await customScript(projectDir, config.hooks, '.nsh') : undefined
  const available = capabilities(project)
  return {
    ...config,
    hooks,
    script,
    autoLaunch: available.autoLaunch && project.features.autoLaunch,
    allowAutoLaunch: available.autoLaunch,
    defaultDesktop: available.desktop && project.features.desktopShortcut,
  }
}

export async function stageNsis(plan: NsisPlan, dir: string, optional?: string, uninstallUi?: string) {
  if (!plan.script) throw Error('未指定 NSIS 主脚本')
  const include = join(dir, 'erb-settings.nsh')
  const settings = [
    '!define ERB_MANAGED',
    '!define ERB_SOURCE ' + quotePath(dirname(plan.script)),
    '!define ERB_AUTO_LAUNCH ' + Number(plan.autoLaunch),
    '!define ERB_DESKTOP ' + Number(plan.defaultDesktop),
    ...associations(plan),
  ]
  if (!plan.allowAutoLaunch) settings.push('!define ERB_NO_AUTO_LAUNCH')
  if (plan.hooks) settings.push('!include ' + quotePath(plan.hooks))
  if (plan.requires?.includes('webview2')) settings.push('!define ERB_WEBVIEW_RUNTIME')
  if (plan.requires?.includes('vcRuntimeX64')) settings.push('!define ERB_VC_RUNTIME')
  if (plan.allowDowngrade) settings.push('!define ERB_ALLOW_DOWNGRADE')
  if (plan.rollback) settings.push('!define ERB_ROLLBACK')
  if (uninstallUi && plan.scope === 'user')
    settings.push('!define ERB_UNINSTALL_UI ' + quotePath(uninstallUi))
  if (optional) settings.push('!include ' + quotePath(optional))
  try {
    await writeFile(include, settings.join('\r\n') + '\r\n', { flag: 'wx' })
    return include
  } catch {
    throw Error('无法暂存 NSIS 配置文件')
  }
}

export async function exportNsis(destination: string) {
  const dir = resolve(destination)
  try {
    await mkdir(dir, { recursive: true })
    if ((await realpath(dir)) !== dir) throw Error()
    const files = sources.map((file) => join(dir, file))
    for (const file of files) {
      const exists = await lstat(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
        return false
      })
      if (exists) throw Error()
    }
    for (const [i, file] of sources.entries()) {
      await copyFile(join(templates, file), files[i], constants.COPYFILE_EXCL)
    }
    return files
  } catch {
    throw Error('无法导出 NSIS 脚本，请检查目录权限、链接或已有同名文件')
  }
}
