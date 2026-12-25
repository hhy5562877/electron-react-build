// @ts-check
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, mkdirSync, mkdtempSync, openSync, closeSync, readSync,
  readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { cache, compile, electronGuid } from './build.mjs'

/** @param {string | undefined} input @param {string} suffix @param {number} max */
function source(input, suffix, max) {
  if (!input || extname(input).toLowerCase() !== suffix) throw new Error('缺少有效的 ' + suffix + ' 文件。')
  const file = resolve(input)
  const stat = statSync(file)
  if (!stat.isFile() || stat.size < 1 || stat.size > max) throw new Error(suffix + ' 文件大小不符合要求。')
  return file
}

/** @param {string} file */
function checkExecutable(file) {
  const fd = openSync(file, 'r')
  try {
    const header = Buffer.alloc(64)
    if (readSync(fd, header) !== 64 || header.readUInt16LE() !== 0x5a4d ||
      readSync(fd, header, 0, 4, header.readUInt32LE(60)) !== 4 || header.readUInt32LE() !== 0x4550) {
      throw new Error('内包不是有效的 Windows PE 文件。')
    }
  } finally { closeSync(fd) }
}

/** @param {string} name */
function validName(name) {
  return /^[\p{L}\p{N}][\p{L}\p{N}_. -]{0,79}$/u.test(name) &&
    !/(?:[. ]$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$))/i.test(name)
}

/** @param {string | undefined} manifest */
function componentLines(manifest) {
  if (!manifest) return []
  const data = JSON.parse(readFileSync(source(manifest, '.json', 8192), 'utf8'))
  if (!Array.isArray(data) || data.length > 8) throw new Error('可选组件清单超限。')
  const ids = new Set()
  return data.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !/^[a-z][a-z0-9_-]{0,23}$/.test(entry.id) ||
      typeof entry.label !== 'string' || !/^[\p{L}\p{N} _().（）-]{1,40}$/u.test(entry.label) ||
      typeof entry.selected !== 'boolean' || ids.has(entry.id)) throw new Error('可选组件清单无效。')
    ids.add(entry.id)
    return [entry.id, entry.label, Number(entry.selected)].join('\t')
  })
}

async function main() {
  if (process.platform !== 'win32') throw new Error('需要 Windows x64 构建环境。')
  const str = /** @type {const} */ ({ type: 'string' })
  const { values: args } = parseArgs({ options: {
    html: str, installer: str, out: str, 'app-id': str, exe: str, width: str, height: str,
    'product-dir': str, guid: str, icon: str, components: str, required: str,
    uninstall: {type:'boolean'}, machine:{type:'boolean'}, managed:{type:'boolean'}
  } })
  const html = source(args.html, '.html', 32 * 1024 ** 2)
  if (args.uninstall && (args.installer || args.machine || !args.managed)) throw Error('卸载界面配置无效')
  const installer = args.uninstall ? undefined : source(args.installer, '.exe', 1024 ** 3)
  const required = args.required ?? '1'
  if (!/^[1-9]\d{0,6}$/.test(required) || (args.machine && !args.managed)) throw Error('空间或安装范围无效')
  const appId = args['app-id'] ?? ''
  const exe = args.exe ?? ''
  const stem = exe.slice(0, -4)
  const folder = args['product-dir'] ?? stem
  const guid = args.guid ?? electronGuid(appId)
  const width = args.width ?? '720'
  const height = args.height ?? '460'
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(appId) ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(guid) ||
    !/\.exe$/i.test(exe) || !validName(stem) || !validName(folder)) throw new Error('无效的产品标识或文件名。')
  if (![width, height].every(n => /^\d{3,4}$/.test(n) && +n >= 240 && +n <= 2400)) {
    throw new Error('窗口尺寸须为 240 到 2400 之间的整数。')
  }
  if (!args.out || extname(args.out).toLowerCase() !== '.exe' ||
    resolve(args.out).toLowerCase() === installer?.toLowerCase()) throw new Error('输出须为独立的 EXE 文件。')
  const output = resolve(args.out)
  mkdirSync(cache, { recursive: true })
  const dir = mkdtempSync(resolve(cache, 'build-'))
  try {
    const payload = resolve(dir, 'inner.exe')
    const resources = ['101 RCDATA "config.bin"', '102 RCDATA "ui.html"']
    if (installer) {
      copyFileSync(installer, payload)
      checkExecutable(payload)
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(payload)) hash.update(chunk)
      writeFileSync(resolve(dir, 'hash.bin'), hash.digest())
      resources.push('103 RCDATA "inner.exe"', '104 RCDATA "hash.bin"')
    }
    const config = [guid, exe, folder, width, height, required, Number(!!args.machine),
      Number(!!args.managed), Number(!!args.uninstall), ...componentLines(args.components)].join('\n')
    writeFileSync(resolve(dir, 'config.bin'), config, 'utf16le')
    const page = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(html))
    writeFileSync(resolve(dir, 'ui.html'), page)
    if (args.icon) {
      copyFileSync(source(args.icon, '.ico', 4 * 1024 ** 2), resolve(dir, 'icon.ico'))
      resources.push('1 ICON "icon.ico"')
    }
    writeFileSync(resolve(dir, 'payload.rc'), resources.join('\r\n') + '\r\n')
    compile(dir)
    mkdirSync(dirname(output), { recursive: true })
    copyFileSync(resolve(dir, 'Setup.exe'), output)
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) }
}

main().catch(error => {
  console.error('[native] ' + (error instanceof Error ? error.message : '构建失败'))
  process.exitCode = 1
})
