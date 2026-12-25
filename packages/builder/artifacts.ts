import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, rename, unlink, type FileHandle } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import { projectSchema } from '../schema/index.ts'
import { targets } from './targets.ts'

const filename = 'erb-manifest.json'
const maxBytes = 256 * 1024
const pathSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine((path) =>
    path
      .split('/')
      .every(
        (part) =>
          /^[\p{L}\p{N}_+-][\p{L}\p{N}\p{M}_+. ()-]{0,254}$/u.test(part) &&
          !/[. ]$/.test(part) &&
          !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part),
      ),
  )

const metadata = z
  .strictObject({
    schemaVersion: z.literal(1),
    app: projectSchema.shape.app,
    target: z.enum(['win', 'mac', 'linux']),
    arch: z.enum(['x64', 'arm64']),
    formats: z.array(z.string().max(16)).min(1).max(3),
  })
  .refine(
    (data) =>
      (data.target !== 'win' || data.arch === 'x64') &&
      new Set(data.formats).size === data.formats.length &&
      data.formats.every(
        (format) => format !== 'dir' && targets[data.target].allowed.some((f) => f === format),
      ),
  )
const schema = metadata.safeExtend({
  artifacts: z
    .array(
      z.strictObject({
        path: pathSchema,
        role: z.enum(['setup', 'nsis', 'archive', 'installer', 'blockmap', 'update', 'webSetup', 'channel']),
        size: z.number().int().positive(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .min(1)
    .max(128),
})
type Manifest = z.infer<typeof schema>
type Build = {
  outputDir: string
  target: string
  arch: string
  formats: readonly string[]
  artifacts: readonly string[]
}

function roleOf(path: string, requested: readonly string[]): Entry['role'] {
  const name = basename(path).toLowerCase()
  if (requested.includes('nsis') && name.endsWith('-websetup.exe')) return 'webSetup'
  if (requested.includes('nsis') && name.endsWith('-stable.erb-channel')) return 'channel'
  if (requested.includes('nsis') && name.endsWith('-setup.exe')) return 'setup'
  if (requested.includes('nsis') && name.endsWith('-nsis.exe')) return 'nsis'
  if (requested.includes('zip') && name.endsWith('.zip')) return 'archive'
  if (requested.some((f) => ['dmg', 'deb', 'AppImage'].includes(f) && name.endsWith('.' + f.toLowerCase())))
    return 'installer'
  if (name.endsWith('.blockmap')) return 'blockmap'
  if (/^[a-z0-9]+(?:-(?:mac|linux|arm64|x64))*\.yml$/.test(name)) return 'update'
  throw Error('产物名称与构建格式不匹配')
}

type Entry = Pick<Manifest['artifacts'][number], 'path' | 'role'>

function checkEntries(artifacts: Entry[], formats: readonly string[]) {
  const paths = new Set<string>()
  for (const item of artifacts) {
    const key = item.path.normalize().toLowerCase()
    if (paths.has(key)) throw Error('清单含重复文件')
    paths.add(key)
    if (roleOf(item.path, formats) !== item.role) throw Error('清单文件角色无效')
  }
  for (const format of formats) {
    const required = format === 'nsis' ? ['-setup.exe', '-nsis.exe'] : ['.' + format.toLowerCase()]
    if (required.some((suffix) => !artifacts.some((a) => a.path.toLowerCase().endsWith(suffix))))
      throw Error('清单缺少目标格式的安装包')
  }
}

async function directory(path: string) {
  if (!(await lstat(path)).isDirectory()) throw Error('无效的输出目录')
  return realpath(path)
}

async function readRegular<T>(path: string, read: (file: FileHandle, size: number) => Promise<T>) {
  const before = await lstat(path, { bigint: true })
  if (!before.isFile() || before.nlink !== 1n || (await realpath(path)) !== path)
    throw Error('清单和产物必须是普通文件')
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const info = await file.stat({ bigint: true })
    const size = Number(info.size)
    if (info.dev !== before.dev || info.ino !== before.ino || !Number.isSafeInteger(size) || size < 1)
      throw Error('文件大小或标识无效')
    const result = await read(file, size)
    const after = await file.stat({ bigint: true })
    if (after.size !== info.size || after.ctimeNs !== info.ctimeNs) throw Error('文件在校验时发生变化')
    return result
  } finally {
    await file.close()
  }
}

async function fingerprint(root: string, path: string) {
  return readRegular(join(root, path), async (file, size) => {
    const hash = createHash('sha256')
    const stream = file.createReadStream({ autoClose: false, end: size - 1 })
    for await (const chunk of stream) hash.update(chunk)
    if (stream.bytesRead !== size) throw Error('无法完整读取产物')
    return { size, sha256: hash.digest('hex') }
  })
}

async function save(root: string, data: Manifest) {
  const final = join(root, filename)
  const old = await lstat(final).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (old && (!old.isFile() || old.nlink !== 1)) throw Error('清单路径冲突')
  const temp = join(root, '.erb-' + randomUUID() + '.tmp')
  const body = JSON.stringify(data, null, 2) + '\n'
  if (Buffer.byteLength(body) > maxBytes) throw Error('清单过大')
  const file = await open(temp, 'wx')
  try {
    try {
      await file.writeFile(body)
    } finally {
      await file.close()
    }
    await rename(temp, final)
    return final
  } catch {
    await unlink(temp)
    throw Error('无法保存产物清单')
  }
}

export async function writeManifest(build: Build, app: Manifest['app']): Promise<string> {
  try {
    const { outputDir, target, arch, formats, artifacts } = build
    const info = metadata.parse({ schemaVersion: 1, app, target, arch, formats })
    const files = z.array(z.string().min(1).max(4096)).min(1).max(128).parse(artifacts)
    const root = await directory(outputDir)
    const entries = files.map((input) => {
      if (input.split(/[\\/]/).includes('..')) throw Error('无效的产物路径')
      const local = isAbsolute(input) ? relative(outputDir, input) : input
      const path = pathSchema.parse(local.split(sep).join('/'))
      return { path, role: roleOf(path, info.formats) }
    })
    checkEntries(entries, info.formats)
    const data: Manifest = { ...info, artifacts: [] }
    for (const entry of entries) data.artifacts.push({ ...entry, ...(await fingerprint(root, entry.path)) })
    return await save(root, data)
  } catch {
    throw Error('产物清单生成失败，请检查构建格式、产物路径和输出目录权限')
  }
}

export async function verifyManifest(file: string): Promise<{ count: number }> {
  try {
    const absolute = resolve(file)
    if (basename(absolute) !== filename) throw Error('无效的清单文件名')
    const root = await directory(dirname(absolute))
    const data = await readRegular(join(root, filename), async (handle, size) => {
      if (size > maxBytes) throw Error('清单过大')
      const bytes = Buffer.alloc(size)
      if ((await handle.read(bytes)).bytesRead !== size) throw Error('清单读取不完整')
      return schema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
    })
    checkEntries(data.artifacts, data.formats)
    for (const item of data.artifacts) {
      const { size, sha256 } = await fingerprint(root, item.path)
      if (size !== item.size || sha256 !== item.sha256) throw Error('文件摘要不符')
    }
    return { count: data.artifacts.length }
  } catch {
    throw Error('产物校验失败，请检查 erb-manifest.json 及对应文件的路径、大小和 SHA-256')
  }
}
