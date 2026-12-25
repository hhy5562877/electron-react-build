import { WinPackager } from 'electron-builder'
import type { NsisPlan } from './index.ts'
import { quotePath } from './paths.ts'

// electron-builder 26.18.0 skips uninstaller generation if nsis.script is set.
// Replace the main source in both compilation passes on just this target.
type ScriptTarget = {
  options: { script?: string | null }
  computeFinalScript(source: string, installer: boolean, archs: Map<number, string>): Promise<string>
}

function useMainScript(target: object, script: string) {
  const nsis = target as ScriptTarget
  const compile = nsis.computeFinalScript
  if (typeof compile !== 'function' || !nsis.options)
    throw Error('当前 electron-builder 版本不支持 ERB 两阶段 NSIS 编译')
  if (nsis.options.script) throw Error('请在 installation.script 中指定 NSIS 主脚本')
  nsis.options.script = null // Disable build/installer.nsi auto-discovery.
  const source = '!include ' + quotePath(script) + '\n'
  nsis.computeFinalScript = (_original, installer, archs) => compile.call(nsis, source, installer, archs)
}

export function createWindowsPackager(info: ConstructorParameters<typeof WinPackager>[0], plan?: NsisPlan) {
  const packager = new WinPackager(info)
  const script = plan?.script
  if (!script) return packager
  const create = packager.createTargets.bind(packager)
  packager.createTargets = (targets, mapper) =>
    create(targets, (name, factory) => {
      mapper(name, (outDir) => {
        const target = factory(outDir)
        if (name === 'nsis') useMainScript(target, script)
        return target
      })
    })
  return packager
}
