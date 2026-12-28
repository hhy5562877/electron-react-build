import { readFile, realpath, stat } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { resolveAssets } from './assets.ts'
import { distributionSchema } from '../online/index.ts'
import { z } from 'zod'
import { parseProject, projectSchema, validateProject, type Project } from '../schema/index.ts'
import { actions, controls } from '../plugin-sdk/index.ts'
import { createProject, names } from '../templates/index.ts'
import { componentConfig } from './components.ts'

const compact = projectSchema
  .pick({
    schemaVersion: true,
    installation: true,
    template: true,
    templateVersion: true,
    app: true,
    locale: true,
    messages: true,
    theme: true,
    componentDefaults: true,
  })
  .extend({
    brand: projectSchema.shape.brand.partial().optional(),
    features: projectSchema.shape.features.partial().optional(),
    variables: projectSchema.shape.variables.optional(),
    targets: projectSchema.shape.targets.optional(),
  })

export function expandProject(input: unknown): Project {
  if (input && typeof input === 'object' && 'pages' in input) return parseProject(input)
  const parsed = compact.safeParse(input)
  if (!parsed.success) throw new Error('精简配置无效，请检查版本、应用和品牌字段')
  const config = parsed.data
  const base = createProject(config.template)
  if (base.templateVersion !== config.templateVersion)
    throw new Error('安装模板版本不匹配，请先还原锁定版本或升级工程')
  return parseProject({
    ...base,
    schemaVersion: config.schemaVersion,
    ...(config.installation ? { installation: config.installation } : {}),
    app: config.app,
    ...(config.locale && { locale: config.locale }),
    ...(config.messages && { messages: config.messages }),
    ...(config.theme && { theme: config.theme }),
    ...(config.componentDefaults && { componentDefaults: config.componentDefaults }),
    brand: { ...base.brand, ...config.brand },
    features: { ...base.features, ...config.features },
    variables: { ...base.variables, ...config.variables },
    targets: config.targets ?? base.targets,
  })
}

export function checkProject(project: Project) {
  const issues = validateProject(project, [...actions.keys()])
  for (const page of project.pages) {
    if (page.layers.some((layer) => !Object.hasOwn(names, layer.type) && !controls.has(layer.type))) {
      issues.push(page.name + '含有未注册组件')
    }
  }
  if (issues.length) throw new Error(issues.join('；'))
}

export async function readJson(file: string, maxSize: number): Promise<unknown> {
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > maxSize) throw new Error()
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('无法读取配置，请检查路径、文件大小及 JSON 格式')
  }
}

export async function loadProject(file: string): Promise<Project> {
  if (!['.json', '.erb'].includes(extname(file).toLowerCase())) throw new Error('请选择 .erb 或 .json 工程')
  const raw = await readJson(resolve(file), 24_000_000)
  return expandProject(await resolveAssets(raw, dirname(resolve(file))))
}

export const packageErb = componentConfig.extend({
  installation: projectSchema.shape.installation,
  distribution: distributionSchema.optional(),
  project: z.union([z.string().min(1).max(512), z.record(z.string(), z.unknown())]).optional(),
  build: z
    .strictObject({
      delivery: z.enum(['offline', 'fixed', 'latest', 'all']).optional(),
      target: z.enum(['win', 'mac', 'linux']).optional(),
      arch: z.enum(['x64', 'arm64']).optional(),
      formats: z
        .array(z.enum(['nsis', 'zip', 'dir', 'dmg', 'AppImage', 'appimage', 'deb']))
        .min(1)
        .max(3)
        .optional(),
      output: z.string().min(1).max(512).optional(),
    })
    .optional(),
})

const manifest = z.object({
  erb: packageErb.optional(),
  name: z
    .string()
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*[a-z0-9]$|^[a-z0-9]$/),
  version: projectSchema.shape.app.shape.version,
  main: z
    .string()
    .max(400)
    .regex(/\.[cm]?js$/),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  build: z
    .object({
      appId: z.string().optional(),
      nsis: z.object({ script: z.unknown().optional(), include: z.unknown().optional() }).optional(),
      files: z.unknown().optional(),
    })
    .optional(),
})

export async function application(dir: string, project: Project) {
  const projectDir = await realpath(resolve(dir))
  const parsed = manifest.safeParse(await readJson(join(projectDir, 'package.json'), 1_000_000))
  if (!parsed.success) throw new Error('应用的 package.json 需要有效 name、version、main')
  const pkg = parsed.data
  if (pkg.build?.appId && pkg.build.appId !== project.app.appId)
    throw new Error('工程与应用已有 appId 不一致')
  if (pkg.build?.nsis?.script)
    throw new Error('请改用 erb.installation.script 指定自定义主脚本，避免跳过卸载器签名')
  if (pkg.version !== project.app.version) throw new Error('工程版本与应用 package.json 版本不一致')
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(project.app.appId)) throw new Error('appId 与安装宿主不兼容')
  if (!/^[\p{L}\p{N}._ -]{1,80}$/u.test(project.app.name) || project.app.name.trim() !== project.app.name)
    throw new Error('请检查产品名称的特殊字符和长度')
  if (/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(pkg.name)) throw new Error('应用包名不能使用保留设备名')
  if (isAbsolute(pkg.main)) throw new Error('应用入口必须使用相对路径')
  const main = await realpath(resolve(projectDir, pkg.main))
  const local = relative(projectDir, main)
  if (isAbsolute(local) || local.startsWith('..' + sep) || !(await stat(main)).isFile())
    throw new Error('应用入口必须位于应用目录中')
  const electron = pkg.devDependencies?.electron ?? pkg.dependencies?.electron
  if (!electron) throw new Error('请在业务项目中声明 Electron 版本')
  const components = (pkg.erb?.components ?? []).map((component) => ({
    ...component,
    selected: project.componentDefaults?.[component.id] ?? component.selected,
  }))
  if (components.length && pkg.build?.nsis?.include)
    throw new Error('可选组件不能与业务 NSIS include 同时启用')
  if (
    pkg.erb?.installation &&
    project.installation &&
    JSON.stringify(pkg.erb.installation) !== JSON.stringify(project.installation)
  )
    throw Error('工程和 package.json 的安装策略冲突')
  const effective = pkg.erb?.installation || project.installation
  if (pkg.build?.nsis?.include && (effective ? effective.mode !== 'legacy' : project.schemaVersion === 2))
    throw Error('托管安装请将业务 include 合并到导出的自定义脚本')
  return {
    projectDir,
    installation: effective,
    distribution: pkg.erb?.distribution,
    name: pkg.name,
    main: local,
    electron,
    components,
    customFiles: !!pkg.build?.files,
  }
}
