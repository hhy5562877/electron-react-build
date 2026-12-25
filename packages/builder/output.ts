import { lstat, readdir } from 'node:fs/promises'
import { join, relative, sep, isAbsolute } from 'node:path'

const reserved = /^(?:con|aux|prn|nul|com\d|lpt\d|node_modules|src|public|resources|optional)(?:\.|$)/i

export function validateOutput(value: string) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 200) throw Error('请输入有效的输出目录')
  const parts = value
    .replace(/^\.[\\/]/, '')
    .replace(/[\\/]$/, '')
    .split(/[\\/]/)
  for (const part of parts) {
    if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,99}$/u.test(part) || /[. ]$/.test(part) || reserved.test(part))
      throw Error('输出目录限应用内的相对路径，不能包含保留名称、隐藏目录或越级路径')
  }
  return parts.join(sep)
}

export function inside(dir: string, file: string) {
  const rel = relative(dir, file)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

export async function resolveOutput(projectDir: string, main: string, value: string) {
  const subdir = validateOutput(value)
  const output = join(projectDir, subdir)
  if (!inside(projectDir, output) || inside(output, join(projectDir, main)))
    throw Error('输出目录不能越界或包含应用入口')
  let current = projectDir
  for (const part of subdir.split(sep)) {
    current = join(current, part)
    const info = await lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined
      throw Error('无法检查输出目录')
    })
    if (!info) return output
    if (!info.isDirectory() || info.isSymbolicLink()) throw Error('输出目录必须是应用内的真实目录')
  }
  const entries = await readdir(output, { withFileTypes: true })
  if (entries.some((entry) => entry.isSymbolicLink() || /^(package\.json|\.git)$/i.test(entry.name)))
    throw Error('输出目录含链接或项目文件，请使用独立输出目录')
  return output
}
