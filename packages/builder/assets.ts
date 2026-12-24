import { readFile, realpath, stat } from 'node:fs/promises'
import { resolve, relative, isAbsolute, extname, sep } from 'node:path'
import { z } from 'zod'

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
  if (config.brand)
    for (const key of ['logo', 'background'] as const) {
      const image = config.brand[key]
      if (image?.startsWith('./')) config.brand[key] = await localAsset(dir, image, 'image')
    }
  const features = config.features
  if (features?.license?.startsWith('./'))
    features.license = await localAsset(dir, features.license, 'license')
  return config
}
