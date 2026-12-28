import type { Project } from '../schema/index.ts'

export function capabilities(p: Project) {
  const managed = p.installation ? p.installation.mode !== 'legacy' : p.schemaVersion === 2
  return {
    desktop: managed
      ? p.installation?.desktopShortcut !== false
      : p.features.desktopShortcut && p.installation?.desktopShortcut !== false,
    autoLaunch: managed && p.installation?.autoLaunch !== false,
    directory: p.features.customDirectory && p.installation?.scope !== 'machine',
  }
}

export function maintenanceAction(
  version: string,
  installed: string,
  allowDowngrade: boolean,
  recovery: boolean,
) {
  if (recovery) return '恢复安装'
  if (!installed) return ''
  const parts = installed.split('.').map(Number)
  const target = version.split('.').map(Number)
  if (!/^\d+\.\d+\.\d+$/.test(installed) || !/^\d+\.\d+\.\d+$/.test(version)) return ''
  for (let index = 0; index < 3; index++) {
    if (parts[index] < target[index]) return '立即升级'
    if (parts[index] > target[index]) return allowDowngrade ? '安装旧版本' : '已安装更高版本'
  }
  return '重新安装'
}

export const installationErrors: Record<string, string> = {
  '5': '系统拒绝了安装权限',
  '32': '请关闭应用后重试',
  '87': '当前安装选项无效',
  '112': '磁盘可用空间不足',
  '740': '请使用普通用户启动安装器',
  '1223': '已取消管理员授权',
  '1603': '安装未完成，请重试',
  '1618': '请先完成另一个安装任务',
  '1638': '请使用更新版本的安装包',
  '1150': '缺少运行依赖',
}
