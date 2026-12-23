import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rename, unlink, writeFile, rm, realpath, stat, readFile } from 'node:fs/promises'
import { extname, dirname, join, resolve, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { z } from 'zod'
import { parseProject, type Project } from '../../packages/schema/index.ts'

const resultSchema = z.object({
  outputDir: z.string().min(1).max(32767),
  artifacts: z.array(z.string().min(1).max(32767)).min(1).max(256),
})

export const targetSchema = z.enum(['win', 'linux', 'mac'])
export type Target = z.infer<typeof targetSchema>
export const systems: Record<Target, NodeJS.Platform> = { win: 'win32', linux: 'linux', mac: 'darwin' }

export async function builderWorkspace(location: string | undefined) {
  if (!location || location.length > 32767 || !isAbsolute(location)) throw new Error('未指定工作区')
  const root = await realpath(location)
  const manifest = join(root, 'package.json')
  if ((await stat(manifest)).size > 1_000_000) throw new Error('工作区配置无效')
  z.object({ name: z.literal('electron-react-builder') }).parse(JSON.parse(await readFile(manifest, 'utf8')))
  const cli = join(root, 'packages', 'cli', 'index.ts')
  const tsx = join(root, 'node_modules', 'tsx', 'package.json')
  if ((await realpath(cli)) !== cli || !(await stat(cli)).isFile() || !(await stat(tsx)).isFile()) {
    throw new Error('缺少构建工具')
  }
  return root
}

export function encodeProject(input: unknown) {
  const project = parseProject(input)
  const body = JSON.stringify(project) + '\n'
  if (Buffer.byteLength(body) > 24_000_000) throw new Error('工程文件超过 24 MB')
  return body
}

export async function saveFile(file: string, body: string) {
  if (!['.erb', '.json'].includes(extname(file).toLowerCase())) throw new Error('工程扩展名无效')
  const temporary = join(dirname(file), randomUUID() + '.tmp')
  try {
    await writeFile(temporary, body, { flag: 'wx', mode: 0o600 })
    await rename(temporary, file)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}

export async function buildFile(root: string, project: Project, appDir: string, target: Target) {
  const body = encodeProject(project)
  const scratch = await mkdtemp(join(tmpdir(), 'erb-studio-'))
  try {
    const file = join(scratch, 'project.erb')
    await writeFile(file, body, { flag: 'wx', mode: 0o600 })
    const { stdout } = await promisify(execFile)(
      'node',
      [
        '--import',
        'tsx',
        join(root, 'packages', 'cli', 'index.ts'),
        'build',
        '--project',
        file,
        '--app-dir',
        appDir,
        '--' + targetSchema.parse(target),
      ],
      { cwd: root, shell: false, windowsHide: true, timeout: 1_800_000, maxBuffer: 4_000_000 },
    )
    const output = resultSchema.parse(JSON.parse(stdout.trim().split('\n').at(-1)!))
    const expected = resolve(appDir, 'release', target)
    if (resolve(output.outputDir) !== expected) throw new Error('构建输出目录不匹配')
    return expected
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 })
  }
}
