import { join, resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createProject, templateNames } from '../templates/index.ts'
import { resolveConfig, type ConfigOptions } from '../builder/config.ts'
import { application } from '../builder/project.ts'
import { resolveOutput } from '../builder/output.ts'
import { exportNsis, resolveNsis } from '../nsis/index.ts'
import { preview, version } from './runtime.ts'

export function listTemplates() {
  return Object.entries(templateNames).map(([id, name]) => ({ id, name }))
}
export async function templatePreview(id: string) {
  if (!Object.hasOwn(templateNames, id)) throw Error('未知模板')
  return preview(resolve('erb.json'), createProject(id))
}

export async function nsisCommand(sub: string, options: ConfigOptions, output?: string) {
  if (sub === 'export') {
    const root = resolve(options.appDir ?? '.')
    const dir = await resolveOutput(root, 'package.json', output ?? 'installer')
    return { files: await exportNsis(dir) }
  }
  const { project, projectDir } = await resolveConfig(options)
  const app = await application(projectDir, project)
  const plan = await resolveNsis({ ...project, installation: app.installation }, projectDir)
  if (sub === 'validate' && plan.script) {
    const source = await readFile(plan.script, 'utf8')
    if (!/\bSection\b/i.test(source) || !/\bBUILD_UNINSTALLER\b/i.test(source))
      throw Error('主脚本缺少安装区段或两阶段卸载器支持')
  }
  return { ...plan, validation: sub === 'validate' ? 'static' : undefined }
}

export async function doctor() {
  const env = {
    version,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    templates: listTemplates().length,
  }
  if (process.platform !== 'win32') return env
  try {
    const native = new URL('../../native/build.mjs', import.meta.url)
    const { toolchain } = await import(native.href)
    const { rc, cl } = toolchain(join(fileURLToPath(native), '..'), false)
    return { ...env, windows: { toolchain: true, rc, cl } }
  } catch {
    return { ...env, windows: { toolchain: false, message: '请安装 MSVC x64 和 Windows SDK' } }
  }
}
