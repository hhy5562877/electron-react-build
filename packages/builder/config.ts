import { lstat, mkdir, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { z } from 'zod'
import { type Project, projectSchema } from '../schema/index.ts'
import { createProject } from '../templates/index.ts'
import { resolveAssets } from './assets.ts'
import { checkProject, expandProject, loadProject, packageErb, readJson } from './project.ts'
import { validateOutput } from './output.ts'
import { resolveTarget } from './targets.ts'

const pathArg = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^[^\u0000-\u001f]+$/)
const locations = z.object({
  cwd: pathArg.optional(),
  project: pathArg.optional(),
  appDir: pathArg.optional(),
})
export type ConfigOptions = z.input<typeof locations>
type BuildDefaults = NonNullable<z.output<typeof packageErb>['build']>
export interface ResolvedConfig {
  project: Project
  projectDir: string
  file: string
  build: BuildDefaults
}

function checkFile(file: string) {
  if (
    !['.json', '.erb'].includes(extname(file).toLowerCase()) ||
    basename(file).toLowerCase() === 'package.json'
  )
    throw Error('请选择独立的 .erb 或 .json 工程文件')
  return file
}

function paths(options: ConfigOptions) {
  const parsed = locations.safeParse(options)
  if (!parsed.success) throw Error('请检查工程路径和应用目录')
  const { cwd = process.cwd(), project, appDir } = parsed.data
  const file = project && checkFile(resolve(cwd, project))
  const projectDir = appDir ? resolve(cwd, appDir) : file ? dirname(file) : resolve(cwd)
  return { file, projectDir, manifest: join(projectDir, 'package.json') }
}

async function optionalFile(file: string) {
  try {
    const info = await lstat(file)
    if (info.isFile()) return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
  }
  throw Error('配置必须是可读取的普通文件')
}

const settings = z.object({ erb: packageErb.optional() })
async function readPackage(file: string) {
  if (!(await optionalFile(file))) return
  const raw = await readJson(file, 1_000_000)
  const parsed = settings.safeParse(raw)
  if (!parsed.success) throw Error('请检查 package.json 中的 erb.project、erb.build 或 erb.components')
  const build = parsed.data.erb?.build
  if (build?.output) validateOutput(build.output)
  if (build?.target) resolveTarget(build.target, build.arch, build.formats)
  return { raw, erb: parsed.data.erb }
}

async function localProject(dir: string, ref: string) {
  const parts = ref.replace(/^\.\//, '').split('/')
  if (parts.some((part) => !/^[\p{L}\p{N}_. -]+$/u.test(part) || /[. ]$/.test(part)))
    throw Error('erb.project 须为应用目录内的相对路径')
  const base = await realpath(dir)
  const file = checkFile(join(base, ...parts))
  if (!(await optionalFile(file))) throw Error('未找到 ERB 工程，请运行 erb init 或指定 --project')
  if ((await realpath(file)) !== file) throw Error('erb.project 路径不能经过链接')
  return file
}

export async function discoverConfig(options: ConfigOptions = {}): Promise<ResolvedConfig | undefined> {
  const { projectDir, file, manifest } = paths(options)
  const pkg = await readPackage(manifest)
  const ref = file ? undefined : pkg?.erb?.project
  if (!file && ref === undefined && !(await optionalFile(join(projectDir, 'erb.json')))) return
  const build = pkg?.erb?.build ?? {}
  const inline = typeof ref === 'object'
  const source = inline ? manifest : file || (await localProject(projectDir, ref ?? 'erb.json'))
  const project = inline ? expandProject(await resolveAssets(ref, projectDir)) : await loadProject(source)
  checkProject(project)
  return { project, projectDir, file: source, build }
}

export async function resolveConfig(options: ConfigOptions = {}): Promise<ResolvedConfig> {
  const config = await discoverConfig(options)
  if (!config) throw Error('未找到 ERB 工程，请运行 erb init 或指定 --project')
  return config
}

const product = z
  .string()
  .max(80)
  .regex(/^[\p{L}\p{N}._ -]+$/u)
  .refine((v) => v.trim() === v)
const metadata = z.object({
  name: z
    .string()
    .max(80)
    .regex(/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/)
    .refine((name) => !/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(name))
    .optional(),
  productName: product.optional(),
  version: projectSchema.shape.app.shape.version.optional(),
  build: z
    .object({
      productName: product.optional(),
      appId: projectSchema.shape.app.shape.appId
        .max(128)
        .regex(/^[a-zA-Z0-9]/)
        .optional(),
    })
    .optional(),
})

function initialData(input: unknown, template: string | undefined, sameFolder: boolean) {
  if (template !== undefined && (typeof template !== 'string' || template.length > 128))
    throw Error('请检查模板名称')
  const base = createProject(template)
  if (!input) return base
  const parsed = metadata.safeParse(input)
  if (!parsed.success) throw Error('请检查应用名称、版本与 build.appId')
  const { name, version, productName, build } = parsed.data
  const app = {
    name: build?.productName ?? productName ?? name ?? base.app.name,
    appId: build?.appId ?? (name ? 'com.example.' + name : base.app.appId),
    version: version ?? base.app.version,
  }
  if (!projectSchema.shape.app.safeParse(app).success) throw Error('请在 build.appId 指定合法的应用标识')
  if (!version || !sameFolder) return { ...base, app }
  return {
    schemaVersion: base.schemaVersion,
    template: base.template,
    templateVersion: base.templateVersion,
    app: { name: app.name, appId: app.appId, versionSource: 'package.json' },
  }
}

export async function initProject(options: ConfigOptions & { template?: string } = {}): Promise<string> {
  const { projectDir, file, manifest } = paths(options)
  const pkg = await readPackage(manifest)
  if (!file && pkg?.erb?.project !== undefined)
    throw Error('package.json 已配置 erb.project，请使用 --project 指定新的工程文件')
  const output = file || join(projectDir, 'erb.json')
  const compact = dirname(output) === projectDir && extname(output).toLowerCase() === '.json'
  const data = initialData(pkg?.raw, options.template, compact)
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
  return output
}
