import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdtemp, open, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { WinPackager } from 'electron-builder'
import { channelKey, signChannel, type Release } from './channel.ts'
import { validateOnline, type Delivery } from './index.ts'

interface OnlineRequest {
  mode: Delivery
  config: unknown
  appId: string
  version: string
  name: string
  setup: string
  signer?: Pick<WinPackager, 'signIf' | 'getIconPath'>
}

const run = promisify(execFile)
const compiler = fileURLToPath(new URL('../../native/online-build.mjs', import.meta.url))
const opts = { timeout: 240_000, windowsHide: true, shell: false }

async function inspectSetup(request: OnlineRequest): Promise<Release> {
  const { appId, name, version, setup } = request
  if (
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(appId) ||
    !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(name) ||
    basename(setup) !== name + '-' + version + '-Setup.exe'
  )
    throw Error('在线安装包产品信息不匹配')
  const info = await lstat(setup)
  if (!info.isFile() || info.size < 64 || info.size > 2 ** 31) throw Error('离线安装器大小无效')
  const handle = await open(setup, 'r')
  try {
    const hash = createHash('sha256')
    const header = Buffer.alloc(2)
    if ((await handle.read(header, 0, 2, 0)).bytesRead !== 2 || header.toString() !== 'MZ')
      throw Error('请提供 Windows 安装程序')
    const stream = handle.createReadStream({ autoClose: false, start: 0, end: info.size - 1 })
    for await (const chunk of stream) hash.update(chunk)
    if (stream.bytesRead !== info.size) throw Error('安装器读取不完整')
    return { appId, name, version, size: info.size, sha256: hash.digest('hex') }
  } finally {
    await handle.close()
  }
}

export async function buildOnline(request: OnlineRequest): Promise<string[]> {
  const { setup, mode, version, name, signer } = request
  const { baseUrl, expiresInDays = 30, testOnly = false } = validateOnline(mode, request.config, version)
  const release = await inspectSetup(request)
  const channel =
    mode === 'fixed' ? undefined : signChannel(release, await channelKey(testOnly), expiresInDays)
  if (!testOnly && !signer) throw Error('在线安装包需要 Windows 代码签名')
  const output = dirname(setup)
  const staging = await mkdtemp(join(output, '.erb-online-'))
  const files: string[] = []
  try {
    const channelName = name + (testOnly ? '-test' : '') + '-stable.erb-channel'
    const icon = await signer?.getIconPath()
    for (const kind of mode === 'all' ? ['fixed', 'latest'] : [mode]) {
      const isLatest = kind === 'latest'
      const file = name + (isLatest ? '' : '-' + version) + (testOnly ? '-Test' : '') + '-WebSetup.exe'
      const target = join(staging, file)
      const config = [
        kind,
        testOnly ? 'test' : 'release',
        baseUrl,
        release.appId,
        name,
        version,
        release.size,
        release.sha256,
        isLatest ? channelName : '-',
        isLatest ? channel?.publicKey : '-',
      ]
      const configFile = join(staging, 'online.bin')
      await writeFile(configFile, config.join('\n') + '\n')
      try {
        await run(process.execPath, [compiler, configFile, target, ...(icon ? [icon] : [])], opts)
      } catch {
        throw Error('在线引导包编译失败，请检查 Windows C++ 工具链和图标')
      }
      if (!testOnly) {
        if (!(await signer!.signIf(target))) throw Error('在线引导包签名失败')
        try {
          await run(target, ['--verify-release', setup], opts)
        } catch {
          throw Error('在线引导包和完整安装包必须通过 Windows 验签，并使用同一发布证书')
        }
      }
      files.push(file)
    }
    if (channel) {
      await writeFile(join(staging, channelName), channel.body, { flag: 'wx' })
      files.push(channelName)
    }
    for (const file of files) await rename(join(staging, file), join(output, file))
    return files.map((file) => join(output, file))
  } finally {
    await rm(staging, { force: true, recursive: true, maxRetries: 3 })
  }
}
