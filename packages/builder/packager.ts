import {
  Arch,
  LinuxPackager,
  MacPackager,
  Platform,
  WinPackager,
  build,
  type Configuration,
  type FileSet,
} from 'electron-builder'
import type { Target, TargetPlan } from './targets.ts'
import { inside } from './output.ts'
import { createWindowsPackager, type NsisPlan } from '../nsis/index.ts'

const platforms = { win: Platform.WINDOWS, linux: Platform.LINUX, mac: Platform.MAC }
const packagers = { win: WinPackager, linux: LinuxPackager, mac: MacPackager }

function list(value: Configuration['files']): Array<FileSet | string> {
  return value == null ? [] : Array.isArray(value) ? value : [value]
}

function excludeGenerated(files: Array<FileSet | string>, exclude: string[]) {
  const result = files.map((entry) => {
    if (typeof entry === 'string' || (entry.from && entry.from !== '.')) return entry
    const filter =
      entry.filter == null ? ['**/*'] : Array.isArray(entry.filter) ? entry.filter : [entry.filter]
    return { ...entry, filter: [...filter, ...exclude] }
  })
  if (files.some((entry) => typeof entry === 'string')) result.push(...exclude)
  return result
}

// Hook into resolved settings so custom globs, resource paths and hooks survive.
export function addInstallerResources(config: Configuration, target: Target, sdk: string, optional: boolean) {
  const platform = config[target]
  const resources = list(config.extraResources)
  const allResources = resources.concat(list(platform?.extraResources))
  if (
    allResources.some(
      (entry) => typeof entry === 'object' && /^(?:\.[\\/])?erb(?:[\\/]|$)/i.test(entry.to ?? ''),
    )
  )
    throw Error('extraResources 中的 erb 目录已由安装器 SDK 使用')
  config.extraResources = [...resources, { from: sdk, to: 'erb' }]
  const exclude = ['!release{,/**/*}', '!.erb-build{,/**/*}', '!.erb-cache{,/**/*}']
  if (optional) exclude.push('!optional{,/**/*}')
  const files = list(config.files)
  const local = list(platform?.files)
  if (!files.length && !local.length) config.files = ['**/*', ...exclude]
  if (files.length) config.files = excludeGenerated(files, exclude)
  if (platform && local.length) platform.files = excludeGenerated(local, exclude)
}

export async function packageApplication(
  plan: TargetPlan & { outputDir: string },
  projectDir: string,
  config: Configuration,
  sdk: string,
  optional: boolean,
  nsis?: NsisPlan,
  prepare?: (signer: WinPackager) => Promise<void>,
) {
  const { target, arch, formats, outputDir } = plan
  let signer: WinPackager | undefined
  let appOutDir: string | undefined
  const artifacts = await build({
    projectDir,
    config,
    publish: 'never',
    targets: platforms[target].createTarget(formats, Arch[arch]),
    platformPackagerFactory(info) {
      addInstallerResources(info.config, target, sdk, optional)
      info.onAfterPack(async (context) => {
        appOutDir = context.appOutDir
        if (target === 'win') {
          signer = context.packager as WinPackager
          await prepare?.(signer)
        }
      })
      if (target === 'win') return createWindowsPackager(info, nsis)
      return new packagers[target](info)
    },
  })
  if (!appOutDir || !inside(outputDir, appOutDir)) throw Error('未找到有效的应用输出目录')
  if (!formats.includes('dir') && !artifacts.length) throw Error('未生成目标产物')
  return { artifacts, signer, appOutDir }
}
