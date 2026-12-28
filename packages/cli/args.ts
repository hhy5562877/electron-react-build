import { parseArgs } from 'node:util'
import { resolveTarget, targets, type Architecture, type Target } from '../builder/targets.ts'
import { validateOutput } from '../builder/output.ts'

export const help = `ERB · Electron 安装包设计与构建
用法  erb [命令] [选项]
  init [--interactive] [--template skyline]   创建工程，不覆盖已有文件
  templates list | preview <模板>      列出模板或生成预览
  nsis export [-o installer]           导出可接管的完整脚本目录
  nsis inspect | validate             查看或静态检查安装策略与脚本
  doctor [--strict]                   按构建目标检查环境，严格模式遇阻返回非零
  tools prepare                       下载并校验 WebView2 SDK
  tools import --from <文件>           导入离线 WebView2 SDK 原始归档
  inspect                             查看最终构建设置与安装策略
  migrate --dry-run                   预览工程升级与安装策略影响，不改写文件
  analyze [--manifest <路径>]          统计素材、运行时和已校验的产物体积
  studio                              打开可视化设计器
  validate                            校验工程和流程
  preview                             生成 .erb-build/preview.html
  build                               默认命令，省略平台时使用工程设置或本机平台
  verify    --manifest <路径>          校验发布清单及全部文件

工程选项
  -c, --config, --project <路径>       指定 .erb 或 .json 文件
  --app-dir, --projectDir <目录>       指定业务应用目录
  未指定工程时优先使用应用的 package.json 中的 erb.project，再查找 erb.json
构建选项
  -w, --win | -m, --mac | -l, --linux
  --x64 | --arm64                     Windows 仅支持 x64
  --format <列表>                      多个格式用英文逗号连接，替换默认格式
    Windows  nsis、zip               macOS  dmg、zip               Linux  AppImage、deb、zip
  --dir                               仅生成应用目录，不能与 --format 同时使用
  -o, --output <目录>                  应用内相对路径，默认 release/<平台>
  --dry-run                           预检配置，不写入构建产物
  --progress                          标准错误按行输出 ERB_PROGRESS 与 JSON 进度
  --offline | --online fixed | --online latest | --all-installers
  --publish never                     仅本地构建，不上传
通用选项
  --json                              标准输出仅返回 JSON，日志写入标准错误
  -h, --help    -v, --version

示例  erb init --template modern
      erb --win --format "nsis,zip" -o release/win
      erb build -c erb.json --dry-run --json
      erb verify --manifest release/win/erb-manifest.json`

const str = { type: 'string' } as const
const flag = { type: 'boolean' } as const
const project = ['config', 'project', 'app-dir', 'projectDir']
const targetOptions = [
  ...project,
  'win',
  'mac',
  'linux',
  'x64',
  'arm64',
  'format',
  'dir',
  'output',
  'offline',
  'online',
  'all-installers',
]
const commands = {
  templates: [],
  nsis: [...project, 'output'],
  doctor: [...targetOptions, 'strict'],
  tools: ['from'],
  migrate: [...project, 'dry-run'],
  inspect: targetOptions,
  analyze: [...project, 'manifest'],
  init: [...project, 'template', 'interactive'],
  studio: project,
  preview: project,
  validate: project,
  verify: ['manifest'],
  build: [...targetOptions, 'dry-run', 'publish', 'progress'],
}

// 没有显式选择平台时，只检查组合是否可行。实际平台由应用配置和本机系统决定。
function checkFormats(target: Target | undefined, arch: Architecture | undefined, formats?: string[]) {
  if (target) return resolveTarget(target, arch, formats)
  if (!formats) return
  const candidates = (Object.keys(targets) as Target[]).filter((key) => {
    const allowed: readonly string[] = targets[key].allowed
    return formats.every((format) => allowed.includes(format === 'appimage' ? 'AppImage' : format))
  })
  if (!candidates.length) throw Error('请检查 --format，多个格式须属于同一平台')
  return resolveTarget(candidates[0], candidates.length === 1 ? arch : undefined, formats)
}

export function parseCommand(args: string[]) {
  const {
    values: v,
    positionals,
    tokens,
  } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: {
      config: { ...str, short: 'c' },
      project: str,
      template: str,
      from: str,
      interactive: flag,
      strict: flag,
      progress: flag,
      'app-dir': str,
      projectDir: str,
      win: { ...flag, short: 'w' },
      mac: { ...flag, short: 'm' },
      linux: { ...flag, short: 'l' },
      format: str,
      offline: flag,
      online: str,
      'all-installers': flag,
      dir: flag,
      output: { ...str, short: 'o' },
      publish: str,
      manifest: str,
      'dry-run': flag,
      arm64: flag,
      x64: flag,
      json: flag,
      help: { ...flag, short: 'h' },
      version: { ...flag, short: 'v' },
    },
  })
  const name = positionals[0] ?? 'build'
  const sub = positionals[1]
  const count =
    name === 'templates' ? (sub === 'preview' ? 3 : 2) : name === 'nsis' || name === 'tools' ? 2 : 1
  if (!Object.hasOwn(commands, name) || positionals.length > count)
    throw Error('命令或参数无效，请查看 erb --help')
  if (!v.help && !v.version) {
    if (v.interactive && v.json) throw Error('--interactive 不支持 --json')
    if (name === 'tools' && (!['prepare', 'import'].includes(sub) || (sub === 'import') !== !!v.from))
      throw Error('请指定 tools prepare 或 tools import --from <SDK 归档>')
    if (name === 'migrate' && !v['dry-run']) throw Error('迁移仅支持预览，请指定 migrate --dry-run')
    if (name === 'templates' && (!['list', 'preview'].includes(sub) || positionals.length !== count))
      throw Error('请指定 templates list 或 templates preview <模板>')
    if (
      name === 'nsis' &&
      (!['inspect', 'validate', 'export'].includes(sub) || (v.output && sub !== 'export'))
    )
      throw Error('请指定 nsis inspect、validate 或 export [-o 目录]')
    if (
      [v.online, v.offline, v['all-installers']].filter(Boolean).length > 1 ||
      (v.online !== undefined && v.online !== 'fixed' && v.online !== 'latest')
    )
      throw Error('请仅选一种安装包分发方式')
  }
  const delivery = v.offline
    ? ('offline' as const)
    : v['all-installers']
      ? ('all' as const)
      : v.online === 'fixed' || v.online === 'latest'
        ? v.online
        : undefined
  const command = name as keyof typeof commands
  const seen = new Set<string>()
  for (const token of tokens) {
    if (token.kind !== 'option') continue
    if (seen.has(token.name)) throw Error('选项重复 --' + token.name)
    seen.add(token.name)
    if (!['json', 'help', 'version', ...commands[command]].includes(token.name))
      throw Error('此命令不接受 --' + token.name)
    if (
      typeof token.value === 'string' &&
      (!token.value.trim() || token.value.length > 4096 || /[\x00-\x1f]/.test(token.value))
    )
      throw Error('参数值无效 --' + token.name)
  }
  if (v.help && v.version) throw Error('--help 和 --version 不能同时使用')
  if ((v.config && v.project) || (v['app-dir'] && v.projectDir)) throw Error('不能重复指定工程或应用目录')
  const platforms = (['win', 'mac', 'linux'] as const).filter((k) => v[k])
  if (platforms.length > 1 || (v.x64 && v.arm64)) throw Error('每次构建只能选择一个平台和一个架构')
  if (v.format && v.dir) throw Error('--dir 和 --format 不能同时使用')
  if (v.publish && v.publish !== 'never') throw Error('仅支持 --publish never，未执行发布操作')
  if (command === 'verify' && !v.manifest && !v.help && !v.version)
    throw Error('verify 需要 --manifest 指定清单')
  const arch: Architecture | undefined = v.x64 ? 'x64' : v.arm64 ? 'arm64' : undefined
  const formats = v.dir ? ['dir'] : v.format?.split(',')
  checkFormats(platforms[0], arch, formats)
  if (v.output) validateOutput(v.output)
  return {
    command,
    help: v.help,
    version: v.version,
    json: v.json,
    interactive: v.interactive,
    strict: v.strict,
    progress: v.progress,
    from: v.from,
    manifest: v.manifest,
    sub,
    template: v.template ?? positionals[2],
    config: { project: v.project ?? v.config, appDir: v['app-dir'] ?? v.projectDir },
    build: {
      target: platforms[0],
      arch,
      formats,
      output: v.output,
      dryRun: v['dry-run'],
      ...(delivery ? ({ delivery } as const) : {}),
    },
  }
}
