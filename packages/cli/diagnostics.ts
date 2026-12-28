import { createRequire } from 'node:module'
import { existsSync, statSync } from 'node:fs'
import { join, resolve, isAbsolute } from 'node:path'
import { z } from 'zod'
import { resolveTarget, targets } from '../builder/targets.ts'
import { readJson } from '../builder/project.ts'
import { inspect, type BuildRequest } from './build.ts'
import { currentPlatform, version } from './runtime.ts'
import { listTemplates } from './tools.ts'

interface SDK {
  version: string
  archive: string
  sha256: string
  url: string
  state: 'ready' | 'missing' | 'invalid'
}

function nativeTools(): Promise<{
  prepareSdk(from?: string): SDK
  sdkStatus(): SDK
  toolchain(dir: string, withWebview: boolean): { rc: string; cl: string }
}> {
  return import(new URL('../../native/build.mjs', import.meta.url).href)
}

export async function prepareTools(options: { from?: string } = {}) {
  const input = z
    .strictObject({
      from: z
        .string()
        .min(1)
        .max(32767)
        .regex(/^[^\0\r\n]+$/)
        .optional(),
    })
    .safeParse(options)
  if (!input.success) throw Error('请检查工具归档路径')
  return (await nativeTools()).prepareSdk(input.data.from ? resolve(input.data.from) : undefined)
}

interface Check {
  id: string
  status: 'ok' | 'warning' | 'error'
  message: string
  fix?: string
}

export async function doctor(options: BuildRequest = {}) {
  const checks: Check[] = []
  const check = (id: string, ok: boolean, text: string, fix: string, optional = false) => {
    checks.push({
      id,
      status: ok ? 'ok' : optional ? 'warning' : 'error',
      message: text,
      ...(!ok && { fix }),
    })
  }
  check(
    'node',
    Number(process.versions.node.split('.')[0]) >= 24,
    'Node.js ' + process.version,
    '请安装 Node.js 24 或更高版本',
  )
  let plan: Awaited<ReturnType<typeof inspect>> | undefined
  try {
    plan = await inspect(options)
    check('project', true, '工程和应用入口通过构建预检', '')
    const require = createRequire(join(plan.projectDir, 'package.json'))
    let electron = false
    try {
      electron = !!require.resolve('electron/package.json')
    } catch {
      // Electron 版本固定时打包器也可下载运行时，但缺少项目依赖会使 Studio 无法启动。
    }
    check('electron', electron, '业务项目 Electron 依赖', '在业务目录安装 package.json 声明的 Electron')
  } catch (error) {
    const message =
      error instanceof Error && !('code' in error) ? error.message.slice(0, 350) : '工程、入口或目录无效'
    check('project', false, message, '在业务目录运行 erb init，检查应用入口、安装配置和构建目标')
  }
  const selected = plan ?? resolveTarget(options.target ?? currentPlatform(), options.arch, options.formats)
  const { target, formats } = selected
  const host = targets[target].host === process.platform
  check('host', host, '目标系统 ' + target + ' / ' + selected.arch, '请切换至目标操作系统的构建机')
  let windows: { toolchain: boolean; rc?: string; cl?: string; message?: string; sdk: SDK } | undefined
  if (formats.includes('nsis') && host) {
    const native = await nativeTools()
    const sdk = native.sdkStatus()
    try {
      const { rc, cl } = native.toolchain(process.cwd(), false)
      windows = { toolchain: true, rc, cl, sdk }
    } catch {
      windows = { toolchain: false, message: '请安装 MSVC x64 和 Windows SDK', sdk }
    }
    check(
      'msvc',
      windows.toolchain,
      'MSVC x64 与 Windows SDK',
      '安装 Visual Studio C++ x64 Build Tools 和 Windows SDK',
    )
    const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
    check('tar', existsSync(join(system32, 'tar.exe')), '系统 tar.exe', '请安装系统 tar.exe')
    if (sdk.state !== 'ready')
      check(
        'curl',
        existsSync(join(system32, 'curl.exe')),
        '系统 curl.exe',
        '恢复系统 curl.exe 或离线导入 SDK',
      )
    check(
      'webview2',
      sdk.state === 'ready',
      'WebView2 SDK ' + sdk.version + ' · ' + sdk.state,
      '运行 erb tools prepare 或 erb tools import --from <SDK 归档>',
    )
  }
  if (plan && target !== 'linux' && !formats.includes('dir')) {
    const pkg = z
      .object({
        build: z
          .object({
            forceCodeSigning: z.boolean().optional(),
            win: z
              .object({
                signtoolOptions: z
                  .object({
                    certificateFile: z.string().optional(),
                    certificateSubjectName: z.string().optional(),
                    certificateSha1: z.string().optional(),
                    sign: z.unknown().optional(),
                  })
                  .optional(),
                azureSignOptions: z.unknown().optional(),
              })
              .optional(),
            mac: z.object({ identity: z.string().nullable().optional() }).optional(),
          })
          .optional(),
        erb: z.object({ distribution: z.object({ testOnly: z.boolean().optional() }).optional() }).optional(),
      })
      .parse(await readJson(join(plan.projectDir, 'package.json'), 1_000_000))
    const online = plan.delivery && plan.delivery !== 'offline' && !pkg.erb?.distribution?.testOnly
    const signtool = pkg.build?.win?.signtoolOptions
    const configured = !!(
      process.env.CSC_LINK ||
      (target === 'win'
        ? process.env.WIN_CSC_LINK ||
          signtool?.certificateFile ||
          signtool?.certificateSubjectName ||
          signtool?.certificateSha1 ||
          signtool?.sign ||
          pkg.build?.win?.azureSignOptions
        : pkg.build?.mac?.identity)
    )
    check(
      'signing',
      configured,
      '代码签名配置（证书有效性需实测）',
      '请配置目标系统的签名证书或签名服务',
      !online && !pkg.build?.forceCodeSigning,
    )
    if (online && plan.delivery !== 'fixed') {
      const key = process.env.ERB_CHANNEL_KEY_FILE
      check(
        'channel',
        !!key && isAbsolute(key) && statSync(key, { throwIfNoEntry: false })?.isFile() === true,
        '在线渠道密钥文件',
        '在受控环境配置 ERB_CHANNEL_KEY_FILE',
      )
    }
  }
  return {
    version,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    templates: listTemplates().length,
    target,
    targetArch: selected.arch,
    formats,
    windows,
    checks,
    ready: !checks.some((check) => check.status === 'error'),
  }
}
