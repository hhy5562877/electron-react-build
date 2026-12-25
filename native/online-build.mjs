// @ts-check
import { execFileSync } from 'node:child_process'
import { copyFileSync, lstatSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, extname, isAbsolute, join } from 'node:path'
import { root, toolchain } from './build.mjs'

function build() {
  const [source, output, icon] = process.argv.slice(2)
  if (
    process.platform !== 'win32' ||
    !isAbsolute(source) ||
    !isAbsolute(output) ||
    dirname(output) !== dirname(source) ||
    extname(output) !== '.exe' ||
    extname(source) !== '.bin'
  )
    throw Error('请指定在线引导配置及输出路径')
  const input = lstatSync(source)
  if (!input.isFile() || input.size > 4096) throw Error('在线引导配置无效')
  const cwd = mkdtempSync(join(dirname(output), 'obj-'))
  try {
    const { cl, rc, flags, link } = toolchain(cwd, false)
    const opts = {
      cwd,
      shell: false,
      windowsHide: true,
      timeout: 180000,
      stdio: /** @type {const} */ ('inherit'),
    }
    copyFileSync(source, join(cwd, 'online.bin'))
    let resources = '101 RCDATA "online.bin"\r\n'
    if (icon) {
      const file = lstatSync(icon)
      if (!file.isFile() || extname(icon).toLowerCase() !== '.ico' || file.size > 4 * 1024 ** 2)
        throw Error('应用图标无效')
      copyFileSync(icon, join(cwd, 'brand.ico'))
      resources += '1 ICON "brand.ico"\r\n'
    }
    writeFileSync(join(cwd, 'online.rc'), resources)
    execFileSync(rc, ['/nologo', '/fo', 'online.res', 'online.rc'], opts)
    execFileSync(
      cl,
      [
        ...flags,
        join(root, 'online.cpp'),
        join(root, 'online-trust.cpp'),
        join(root, 'online-transfer.cpp'),
        'online.res',
        '/Fe:WebSetup.exe',
        ...link,
        'winhttp.lib',
        'crypt32.lib',
        'wintrust.lib',
        'comdlg32.lib',
      ],
      opts,
    )
    copyFileSync(join(cwd, 'WebSetup.exe'), output)
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}

try {
  build()
} catch {
  console.error('[online] Windows 在线引导包编译失败')
  process.exitCode = 1
}
