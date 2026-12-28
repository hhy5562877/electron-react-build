// @ts-check
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  lstatSync,
  mkdirSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('.', import.meta.url))
export const cache = existsSync(join(root, 'smoke.mjs'))
  ? join(root, '.cache')
  : join(homedir(), '.cache', 'electron-react-builder')
const version = '1.0.3967.48'
const digest = 'c66357ac7f324ec9bcafe5241706a023b4122d8c22300c31de4b0eb220db689e'
const archive = join(cache, 'webview2-' + version + '.zip')
const tools = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
const url =
  'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' +
  version +
  '/microsoft.web.webview2.' +
  version +
  '.nupkg'

/** @param {string} appId */
export function electronGuid(appId) {
  // UUID v5 namespace used by electron-builder. This identifies a registry key only.
  const bytes = createHash('sha1')
    .update(Buffer.from('50e065bc313411e69bab38c9862bdaf3', 'hex'))
    .update(appId)
    .digest()
    .subarray(0, 16)
  bytes[6] = (bytes[6] & 15) | 80
  bytes[8] = (bytes[8] & 63) | 128
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

/** @param {string} file @param {string[]} argv @param {string} cwd */
function run(file, argv, cwd) {
  execFileSync(file, argv, { cwd, windowsHide: true, stdio: 'inherit', timeout: 240000 })
}

/** @param {string} file */
function sdkBytes(file) {
  const info = lstatSync(file)
  if (!info.isFile() || info.size > 32 * 1024 * 1024) throw Error('WebView2 SDK 归档文件无效')
  const bytes = readFileSync(file)
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('WebView2 SDK 校验失败，请重新执行 erb tools prepare')
  return bytes
}

export function sdkStatus() {
  const sdk = { version, archive, sha256: digest, url }
  try {
    sdkBytes(archive)
    return { ...sdk, state: 'ready' }
  } catch (error) {
    return {
      ...sdk,
      state: error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'missing' : 'invalid',
    }
  }
}

/** @param {string} [from] */
export function prepareSdk(from) {
  if (!from) {
    const current = sdkStatus()
    if (current.state === 'ready') return current
  }
  mkdirSync(cache, { recursive: true, mode: 0o700 })
  const temp = join(cache, randomUUID() + '.zip')
  try {
    if (from) {
      writeFileSync(temp, sdkBytes(from), { flag: 'wx', mode: 0o600 })
    } else {
      const curl = process.platform === 'win32' ? join(tools, 'curl.exe') : 'curl'
      try {
        run(
          curl,
          [
            '-q',
            '-fsSL',
            '--proto',
            '=https',
            '--max-time',
            '150',
            '--max-filesize',
            '33554432',
            '-o',
            temp,
            url,
          ],
          cache,
        )
      } catch {
        throw Error('无法下载 WebView2 SDK，请检查网络、curl 或改用 erb tools import --from <归档>')
      }
    }
    sdkBytes(temp)
    renameSync(temp, archive)
    const result = sdkStatus()
    if (result.state !== 'ready') throw Error('无法校验写入的 WebView2 SDK')
    return result
  } finally {
    rmSync(temp, { force: true })
  }
}

/** @param {string} dir */
function webviewSdk(dir) {
  if (sdkStatus().state === 'invalid') throw Error('WebView2 SDK 校验失败，请执行 erb tools prepare')
  prepareSdk()
  run(
    join(tools, 'tar.exe'),
    [
      '-xf',
      archive,
      'build/native/include/WebView2.h',
      'build/native/x64/WebView2LoaderStatic.lib',
      'LICENSE.txt',
      'NOTICE.txt',
    ],
    dir,
  )
  return join(dir, 'build/native')
}

/** @param {string} folder @param {string} required */
function latest(folder, required) {
  const name = readdirSync(folder)
    .filter((v) => /^\d+(\.\d+)+$/.test(v))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .find((v) => existsSync(join(folder, v, required)))
  if (!name) throw new Error('缺少编译工具 ' + required)
  return name
}

/** @param {string} dir @param {boolean} [withWebview] */
export function toolchain(dir, withWebview = true) {
  const programFiles = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const locator = join(programFiles, 'Microsoft Visual Studio/Installer/vswhere.exe')
  const vs = execFileSync(
    locator,
    [
      '-latest',
      '-products',
      '*',
      '-requires',
      'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
      '-property',
      'installationPath',
      '-utf8',
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 },
  ).trim()
  if (!vs) throw new Error('请安装 Visual Studio C++ x64 Build Tools。')
  const tools = join(vs, 'VC/Tools/MSVC')
  const vc = join(tools, latest(tools, 'bin/Hostx64/x64/cl.exe'))
  const kits = join(programFiles, 'Windows Kits/10')
  const sdk = latest(join(kits, 'bin'), 'x64/rc.exe')
  const headers = ['ucrt', 'um', 'shared', 'winrt'].map((sub) => join(kits, 'Include', sdk, sub))
  const libraries = ['ucrt', 'um'].map((sub) => join(kits, 'Lib', sdk, sub, 'x64'))
  const lib = []
  if (withWebview) {
    const wv = webviewSdk(dir)
    headers.push(join(wv, 'include'))
    lib.push(join(wv, 'x64/WebView2LoaderStatic.lib'))
  }
  return {
    rc: join(kits, 'bin', sdk, 'x64/rc.exe'),
    cl: join(vc, 'bin/Hostx64/x64/cl.exe'),
    flags: [
      '/nologo',
      '/std:c++17',
      '/utf-8',
      '/W4',
      '/WX',
      '/EHsc',
      '/MT',
      '/O2',
      '/GS',
      '/guard:cf',
      '/DUNICODE',
      '/D_UNICODE',
      '/DWIN32_LEAN_AND_MEAN',
      '/DNOMINMAX',
      '/X',
      ...[join(vc, 'include'), ...headers].map((dir) => '/I' + dir),
    ],
    link: [
      '/link',
      '/SUBSYSTEM:WINDOWS',
      '/DYNAMICBASE',
      '/NXCOMPAT',
      '/guard:cf',
      '/OPT:REF',
      ...[join(vc, 'lib/x64'), ...libraries].map((dir) => '/LIBPATH:' + dir),
      ...lib,
      'user32.lib',
      'shell32.lib',
      'advapi32.lib',
      'ole32.lib',
      'uuid.lib',
      'shlwapi.lib',
      'version.lib',
      'bcrypt.lib',
      'oleaut32.lib',
    ],
  }
}

/** @param {string} dir */
export function compile(dir) {
  const { rc, cl, flags, link } = toolchain(dir)
  run(rc, ['/nologo', '/fo', 'payload.res', 'payload.rc'], dir)
  run(
    cl,
    [...flags, join(root, 'host.cpp'), join(root, 'installer.cpp'), 'payload.res', '/Fe:Setup.exe', ...link],
    dir,
  )
}
