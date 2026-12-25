export const targets = {
  win: { host: 'win32', id: 'windows', defaults: ['nsis'], allowed: ['nsis', 'zip', 'dir'] },
  mac: { host: 'darwin', id: 'macos', defaults: ['dmg', 'zip'], allowed: ['dmg', 'zip', 'dir'] },
  linux: { host: 'linux', id: 'linux', defaults: ['AppImage'], allowed: ['AppImage', 'deb', 'zip', 'dir'] },
} as const

export type Target = keyof typeof targets
export type Architecture = 'x64' | 'arm64'
export interface TargetPlan {
  target: Target
  arch: Architecture
  formats: string[]
}

export function resolveTarget(target: Target, arch?: Architecture, formats?: string[]): TargetPlan {
  if (typeof target !== 'string' || !Object.hasOwn(targets, target)) throw Error('不支持的构建平台')
  const spec = targets[target]
  const cpu = arch === undefined ? (target === 'mac' && process.arch === 'arm64' ? 'arm64' : 'x64') : arch
  if (cpu !== 'x64' && cpu !== 'arm64') throw Error('架构仅支持 x64 或 arm64')
  if (target === 'win' && cpu !== 'x64') throw Error('Windows 安装宿主仅支持 x64 架构')
  const requested = formats === undefined ? spec.defaults : formats
  if (!Array.isArray(requested) || !requested.length || requested.length > spec.allowed.length)
    throw Error('请指定有效的构建格式列表')
  const selected = new Set<string>()
  for (const value of requested) {
    const format = value === 'appimage' ? 'AppImage' : value
    if (typeof format !== 'string' || !spec.allowed.some((item) => item === format))
      throw Error(target + ' 平台仅支持以下格式 ' + spec.allowed.join('、'))
    if (selected.has(format)) throw Error('构建格式重复')
    selected.add(format)
  }
  if (selected.has('dir') && selected.size > 1) throw Error('dir 必须作为独立构建格式')
  return { target, arch: cpu, formats: [...selected] }
}
