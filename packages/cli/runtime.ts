import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { access, mkdir, lstat, rename, rm, writeFile } from 'node:fs/promises'
import { join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { discoverConfig, resolveConfig, type ConfigOptions } from '../builder/config.ts'
import { compileHtml } from '../renderer/compile.ts'
import type { Project } from '../schema/index.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))
export const version = createRequire(import.meta.url)('../../package.json').version as string

export function currentPlatform() {
  switch (process.platform) {
    case 'win32':
      return 'win' as const
    case 'linux':
      return 'linux' as const
    case 'darwin':
      return 'mac' as const
    default:
      throw Error('不支持当前构建系统')
  }
}

export async function preview(file: string, project: Project) {
  const dir = join(dirname(file), '.erb-build')
  await mkdir(dir, { recursive: true })
  const stat = await lstat(dir)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('预览目录必须是工程内的真实目录')
  const temp = join(dir, randomUUID() + '.tmp')
  const output = join(dir, 'preview.html')
  try {
    await writeFile(temp, await compileHtml(project), { flag: 'wx' })
    await rename(temp, output)
    return output
  } finally {
    await rm(temp, { force: true })
  }
}

export async function studioLaunch(config: ConfigOptions) {
  const resolved =
    config.project || config.appDir ? await resolveConfig(config) : await discoverConfig(config)
  const dir = resolved?.projectDir ?? config.cwd ?? process.cwd()
  let electron: string
  try {
    const require = createRequire(join(dir, 'package.json'))
    electron = require.resolve('electron/cli.js', { paths: [dir, process.cwd(), root] })
  } catch {
    throw Error('请安装业务项目的 Electron 运行时')
  }
  return {
    electron,
    project: resolved?.project,
    projectDir: dir,
    file: resolved?.file,
    inline: !!resolved && basename(resolved.file).toLowerCase() === 'package.json',
  }
}

export async function studio(config: ConfigOptions) {
  const { electron, file, inline, projectDir } = await studioLaunch(config)
  await access(join(root, 'dist', 'main.cjs')).catch(() => {
    throw Error('缺少设计器资源，源码启动前需运行 pnpm build')
  })
  const args = [electron, root, '--app-dir', projectDir]
  if (file) args.push(inline ? '--inline-project' : '--project', file)
  await promisify(execFile)(process.execPath, args, { cwd: root, shell: false, windowsHide: true })
}
