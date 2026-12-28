import { readFile, realpath, stat } from 'node:fs/promises'
import { resolve, relative, isAbsolute, extname, sep, dirname } from 'node:path'
import { z } from 'zod'
import { projectSchema } from '../schema/index.ts'

const local = z
  .string()
  .max(512)
  .regex(/^\.\/(?:[\p{L}\p{N} _.-]+\/)*[\p{L}\p{N} _.-]+$/u)

export async function localAsset(dir: string, ref: string, kind: 'image' | 'license' | 'package') {
  if (!local.safeParse(ref).success || ref.split('/').includes('..'))
    throw Error('素材需要使用工程内 ./ 相对路径')
  const base = await realpath(dir)
  const file = await realpath(resolve(base, ref)).catch(() => {
    throw Error('未找到工程素材')
  })
  const part = relative(base, file)
  const limit = kind === 'image' ? 5_999_900 : kind === 'license' ? 600_000 : 1_000_000
  if (isAbsolute(part) || part.startsWith('..' + sep) || part === '..') throw Error('素材不在工程内')
  const info = await stat(file)
  if (!info.isFile() || info.size > limit) throw Error('素材类型或大小无效')
  const ext = extname(file).toLowerCase()
  if (kind === 'license' || kind === 'package') {
    if (kind === 'package' ? part !== 'package.json' : !['.md', '.txt'].includes(ext))
      throw Error('请检查版本或协议文件扩展名')
    return new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file))
  }
  if (!['.png', '.jpeg', '.jpg', '.webp'].includes(ext)) throw Error('仅支持 PNG、JPEG 或 WebP 图片')
  const bytes = await readFile(file)
  const type = ext === '.jpg' ? 'jpeg' : ext.slice(1)
  const supported = {
    png: bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    jpeg: bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
    webp: bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP',
  }
  if (!supported[type as keyof typeof supported]) throw Error('图片内容与扩展名不符')
  return 'data:image/' + type + ';base64,' + bytes.toString('base64')
}

const version = projectSchema.shape.templateVersion
const reference = z.strictObject({
  file: local.refine((path) => path.endsWith('.json') && !path.split('/').includes('..')),
  version,
})
const layout = z.object({
  template: projectSchema.shape.template.min(1).optional(),
  templateVersion: version.optional(),
  theme: projectSchema.shape.theme,
})
const presetImage = z.union([z.literal(''), local])
const preset = layout
  .extend({
    version,
    extends: reference.optional(),
    brand: projectSchema.shape.brand
      .partial()
      .extend({
        background: presetImage.optional(),
        logo: presetImage.optional(),
      })
      .optional(),
  })
  .strict()

type Design = Pick<z.infer<typeof preset>, 'template' | 'templateVersion' | 'brand' | 'theme'>
function mergeDesign(parent: Design, child: Design) {
  if ((child.template === undefined) !== (child.templateVersion === undefined))
    throw Error('模板名称和模板版本必须一同指定')
  return {
    template: child.template ?? parent.template,
    templateVersion: child.templateVersion ?? parent.templateVersion,
    brand: { ...parent.brand, ...child.brand },
    theme: parent.theme || child.theme ? { ...parent.theme, ...child.theme } : undefined,
  }
}

async function resolveImages(brand: Design['brand'], dir: string) {
  if (!brand) return
  for (const key of ['logo', 'background'] as const) {
    const image = brand[key]
    if (image?.startsWith('./')) brand[key] = await localAsset(dir, image, 'image')
  }
}

async function loadDesign(
  dir: string,
  ref: z.infer<typeof reference>,
  seen = new Set<string>(),
): Promise<Design> {
  if (seen.size >= 8) throw Error('设计模板继承最多 8 层')
  const file = resolve(await realpath(dir), ref.file)
  if (seen.has(file)) throw Error('设计模板循环引用 ' + ref.file)
  seen.add(file)
  let raw: unknown
  try {
    const info = await stat(file)
    if ((await realpath(file)) !== file || !info.isFile() || info.size > 65536) throw Error()
    raw = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    throw Error('无法读取设计模板 ' + ref.file + '，请检查工程路径、JSON 和文件大小')
  }
  const parsed = preset.safeParse(raw)
  if (!parsed.success) throw Error('设计模板字段无效 ' + ref.file)
  const design = parsed.data
  if (design.version !== ref.version)
    throw Error('设计模板 ' + ref.file + ' 锁定 ' + ref.version + '，实际为 ' + design.version)
  const base = dirname(file)
  const parent = design.extends ? await loadDesign(base, design.extends, seen) : {}
  await resolveImages(design.brand, base)
  return mergeDesign(parent, design)
}

const source = z
  .object({
    app: z
      .object({ versionSource: z.literal('package.json').optional(), version: z.string().optional() })
      .loose(),
    brand: z.object({ background: z.string().optional(), logo: z.string().optional() }).loose().optional(),
    features: z.object({ license: z.string().optional() }).loose().optional(),
  })
  .loose()

export async function resolveAssets(raw: unknown, dir: string) {
  if (!raw || typeof raw !== 'object' || 'pages' in raw) return raw
  const parsed = source.safeParse(raw)
  if (!parsed.success) throw Error('请检查应用版本、品牌图片与协议设置')
  const config = parsed.data
  if (config.app.versionSource) {
    if (config.app.version !== undefined) throw Error('不能同时指定 version 和 versionSource')
    const text = await localAsset(dir, './package.json', 'package')
    try {
      config.app.version = z.object({ version: z.string() }).parse(JSON.parse(text)).version
    } catch {
      throw Error('package.json 缺少可用版本')
    }
    delete config.app.versionSource
  }
  await resolveImages(config.brand, dir)
  if (config.extends !== undefined) {
    const ref = reference.safeParse(config.extends)
    const child = layout.safeParse(config)
    if (!ref.success || !child.success) throw Error('请检查设计模板路径、锁定版本与主题')
    const parent = await loadDesign(dir, ref.data)
    Object.assign(config, mergeDesign(parent, { ...child.data, brand: config.brand }))
    delete config.extends
  }
  const features = config.features
  if (features?.license?.startsWith('./'))
    features.license = await localAsset(dir, features.license, 'license')
  return config
}
