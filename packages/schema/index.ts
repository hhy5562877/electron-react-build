import { z } from 'zod'
import { workflowSchema, validateWorkflow } from '../workflow/index.ts'

const key = z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,79}$/)
const name = z.string().min(1).max(100)
const color = z.string().regex(/^(#[a-fA-F0-9]{6}|transparent|primary)$/)
const image = z
  .string()
  .max(8_000_000)
  .regex(/^(?:data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*)?$/)
const dim = z.number().int().min(1).max(4096)
export const layerSchema = z.strictObject({
  id: key,
  name,
  type: key,
  text: z.string().max(8000).default(''),
  x: z.number().int().min(-4096).max(4096),
  y: z.number().int().min(-4096).max(4096),
  w: dim,
  h: dim,
  rotation: z.number().min(-360).max(360).default(0),
  radius: z.number().min(0).max(1024).default(0),
  size: z.number().min(8).max(256).default(14),
  weight: z.number().int().min(100).max(900).default(400),
  color: color.default('#243347'),
  fill: color.default('transparent'),
  opacity: z.number().min(0).max(1).default(1),
  align: z.enum(['left', 'center', 'right']).default('center'),
  action: z
    .enum(['none', 'next', 'alternate', 'close', 'minimize', 'drag', 'browse', 'launch', 'license', 'back'])
    .default('none'),
  animation: z.enum(['none', 'fade', 'rise', 'zoom']).default('none'),
  exit: z.enum(['none', 'fade', 'rise', 'zoom']).default('none'),
  shadow: z.boolean().default(false),
  locked: z.boolean().default(false),
  hidden: z.boolean().default(false),
  group: key.optional(),
  prop: z.record(key, z.string().max(4096)).default({}),
  anchor: z.enum(['start', 'center', 'end', 'stretch']).default('center'),
  src: z
    .union([
      image,
      z
        .string()
        .max(10_000_000)
        .regex(/^data:video\/mp4;base64,[A-Za-z0-9+/]+=*$/),
    ])
    .default(''),
  slides: z.array(image).max(10).default([]),
  hover: color.optional(),
  press: color.optional(),
  disabled: z.boolean().default(false),
})
export const pageSchema = z.strictObject({
  id: key,
  name,
  fill: color.default('#ffffff'),
  layers: z.array(layerSchema).max(200),
})
export const installationSchema = z
  .strictObject({
    mode: z.enum(['legacy', 'managed', 'custom']).default('managed'),
    scope: z.enum(['user', 'machine']).default('user'),
    script: z
      .string()
      .max(240)
      .regex(/^(?:[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.nsi$/u)
      .optional(),
    allowDowngrade: z.boolean().default(false),
    rollback: z.boolean().default(true),
    desktopShortcut: z.boolean().optional(),
    autoLaunch: z.boolean().optional(),
    hooks: z
      .string()
      .max(240)
      .regex(/^(?:[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.nsh$/u)
      .optional(),
    requires: z
      .array(z.enum(['webview2', 'vcRuntimeX64']))
      .max(2)
      .optional(),
    protocols: z
      .array(z.string().regex(/^[a-z][a-z0-9-]{2,39}$/))
      .max(8)
      .optional(),
    fileExtensions: z
      .array(z.string().regex(/^[a-z][a-z0-9]{1,15}$/))
      .max(12)
      .optional(),
  })
  .refine((v) => (v.mode === 'custom') === !!v.script && (v.mode !== 'legacy' || v.scope === 'user'))
export const projectSchema = z.strictObject({
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  installation: installationSchema.optional(),
  locale: z.enum(['zh-CN', 'en-US']).optional(),
  messages: z.record(z.string().min(1).max(8000), z.string().max(8000)).optional(),
  componentDefaults: z.record(z.string().regex(/^[a-z][a-z0-9_-]{0,23}$/), z.boolean()).optional(),
  theme: z
    .strictObject({
      font: z.enum(['system', 'yahei', 'segoe', 'arial']).optional(),
      radius: z.number().int().min(0).max(128).optional(),
      shadow: z.boolean().optional(),
      spacing: z.number().int().min(0).max(32).optional(),
      animation: z.enum(['none', 'fade', 'rise', 'zoom']).optional(),
    })
    .optional(),
  template: z.string().max(128),
  templateVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  app: z.strictObject({
    name,
    appId: z
      .string()
      .max(140)
      .regex(/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)+$/),
    version: z
      .string()
      .max(80)
      .regex(/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/),
  }),
  brand: z.strictObject({
    logo: image,
    background: image,
    primaryColor: z.string().regex(/^#[\da-fA-F]{6}$/),
  }),
  features: z.strictObject({
    customDirectory: z.boolean(),
    desktopShortcut: z.boolean(),
    autoLaunch: z.boolean(),
    license: z.string().max(200000),
  }),
  width: dim.min(360).max(1920),
  height: dim.min(280).max(1200),
  pages: z.array(pageSchema).min(1).max(48),
  flow: workflowSchema,
  targets: z
    .array(z.enum(['windows', 'macos', 'linux']))
    .min(1)
    .max(3),
  variables: z.record(key, z.string().max(2048)).default({}),
  library: z
    .array(
      z.strictObject({ name, version: z.number().int().positive(), layers: z.array(layerSchema).max(200) }),
    )
    .max(64)
    .default([]),
})
export type Project = z.infer<typeof projectSchema>
export type Page = z.infer<typeof pageSchema>
export type Layer = z.infer<typeof layerSchema>
export function parseProject(input: unknown): Project {
  const result = projectSchema.safeParse(input)
  if (!result.success)
    throw new Error(
      '工程字段无效 ' +
        result.error.issues
          .slice(0, 4)
          .map((i) => i.path.join('.'))
          .join('、'),
    )
  const project = result.data
  if (project.schemaVersion === 1 && project.installation) throw Error('使用安装策略前请升级到 v2 工程')
  const unique = (items: { id: string }[]) => new Set(items.map((i) => i.id)).size === items.length
  if (!unique(project.pages) || project.pages.some((p) => !unique(p.layers)))
    throw new Error('页面或图层标识重复')
  if (JSON.stringify(project).length > 24_000_000) throw new Error('工程超过 24 MB')
  return project
}
export function validateProject(project: Project, actions?: string[]) {
  try {
    parseProject(project)
  } catch (e) {
    return [(e as Error).message]
  }
  return validateWorkflow(project.flow, project.pages, actions)
}
export function uid() {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 16)
}
export { bindText } from './bind.ts'
