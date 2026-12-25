import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rename, unlink, writeFile, rm, realpath, stat, readFile } from 'node:fs/promises'
import { basename, extname, dirname, join, relative, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { parseProject, type Project } from '../../packages/schema/index.ts'

const resultSchema = z.object({
  outputDir: z.string().min(1).max(32767),
  artifacts: z.array(z.string().min(1).max(32767)).max(256),
  appOutDir: z.string().min(1).optional(),
  formats: z.array(z.string().min(1).max(16)).min(1).max(4),
  arch: z.enum(['x64', 'arm64']),
  shellBytes: z.number().int().nonnegative().optional(),
  dryRun: z.boolean(),
})

export const deliverySchema = z.enum(['offline', 'fixed', 'latest', 'all'])
export type Delivery = z.infer<typeof deliverySchema>
export const targetSchema = z.enum(['win', 'linux', 'mac'])
export type Target = z.infer<typeof targetSchema>
export const systems: Record<Target, NodeJS.Platform> = { win: 'win32', linux: 'linux', mac: 'darwin' }

export async function builderWorkspace(location: string | undefined) {
  if (!location || location.length > 32767 || !isAbsolute(location)) throw new Error('未指定工作区')
  const root = await realpath(location)
  const manifest = join(root, 'package.json')
  if ((await stat(manifest)).size > 1_000_000) throw new Error('工作区配置无效')
  z.object({ name: z.literal('electron-react-builder') }).parse(JSON.parse(await readFile(manifest, 'utf8')))
  const compiled = join(root, 'lib', 'cli', 'index.js')
  if (!(await hasSource(root)) && (await realpath(compiled)) === compiled && (await stat(compiled)).isFile())
    return root
  const cli = join(root, 'packages', 'cli', 'index.ts')
  const tsx = join(root, 'node_modules', 'tsx', 'package.json')
  if ((await realpath(cli)) !== cli || !(await stat(cli)).isFile() || !(await stat(tsx)).isFile()) {
    throw new Error('缺少构建工具')
  }
  return root
}

async function hasSource(root: string) {
  return stat(join(root, 'packages', 'cli', 'index.ts')).then(
    (info) => info.isFile(),
    () => false,
  )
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

export interface BuildInput {
  root: string
  project: Project
  appDir: string
  target: Target
  delivery?: Delivery
}

function cliFlags(target: Target, delivery?: Delivery) {
  if (!delivery) return []
  if (target !== 'win') throw Error('仅 Windows 支持分发选项')
  const value = deliverySchema.parse(delivery)
  if (value === 'all') return ['--all-installers']
  if (value === 'offline') return ['--offline']
  return ['--online', value]
}

export async function runBuild({ root, project, appDir, target, delivery }: BuildInput, dryRun: boolean) {
  const body = encodeProject(project)
  const scratch = await mkdtemp(join(tmpdir(), 'erb-studio-'))
  try {
    const file = join(scratch, 'project.erb')
    await writeFile(file, body, { flag: 'wx', mode: 0o600 })
    const source = await hasSource(root)
    const cli = source
      ? [
          '--import',
          pathToFileURL(createRequire(join(root, 'package.json')).resolve('tsx')).href,
          join(root, 'packages', 'cli', 'index.ts'),
        ]
      : [join(root, 'lib', 'cli', 'index.js')]
    const { stdout } = await promisify(execFile)(
      'node',
      [
        ...cli,
        'build',
        '--json',
        '--project',
        file,
        '--app-dir',
        appDir,
        '--' + targetSchema.parse(target),
        ...cliFlags(target, delivery),
        ...(dryRun ? ['--dry-run'] : []),
      ],
      { cwd: appDir, shell: false, windowsHide: true, timeout: 1_800_000, maxBuffer: 4_000_000 },
    )
    const { data: output } = z
      .object({ result: z.literal(true), data: resultSchema })
      .parse(JSON.parse(stdout))
    if (output.dryRun !== dryRun || !isAbsolute(output.outputDir)) throw Error('构建返回值无效')
    const expected = dryRun ? output.outputDir : await realpath(output.outputDir)
    const base = await realpath(appDir)
    const local = relative(base, expected)
    if (
      !local ||
      local.startsWith('..') ||
      isAbsolute(local) ||
      (!dryRun && !output.artifacts.length && !output.appOutDir)
    )
      throw new Error('构建输出目录不匹配')
    const files = []
    for (const path of output.artifacts) {
      const actual = await realpath(path)
      if (dirname(actual) !== expected) throw Error('产物不在输出目录')
      const info = await stat(actual)
      if (!info.isFile()) throw Error('产物类型无效')
      files.push({ name: basename(actual), size: info.size })
    }
    return {
      outputDir: expected,
      formats: output.formats,
      arch: output.arch,
      shellBytes: output.shellBytes,
      files,
    }
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 })
  }
}

export type BuildSummary = Awaited<ReturnType<typeof runBuild>>

export async function buildFile(root: string, project: Project, appDir: string, target: Target) {
  return (await runBuild({ root, project, appDir, target }, false)).outputDir
}
