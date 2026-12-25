import { execFile } from 'node:child_process'
import { mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { WinPackager } from 'electron-builder'
import type { Project } from '../schema/index.ts'

interface Host {
  project: Project
  name: string
  page: string
  managed: boolean
  machine: boolean
}

async function folderBytes(dir: string): Promise<number> {
  let size = 0
  for (const file of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, file.name)
    if (file.isFile()) size += (await stat(path)).size
    else if (file.isDirectory()) size += await folderBytes(path)
    else throw Error('不支持链接类型的应用资源')
  }
  return size
}

export async function packHost(
  { project, name, page, managed, machine }: Host,
  signer: WinPackager,
  out: string,
  payload?: { inner: string; manifest?: string; requiredMB: number },
) {
  const args = [
    fileURLToPath(new URL('../../native/pack.mjs', import.meta.url)),
    '--html',
    page,
    '--out',
    out,
    '--app-id',
    project.app.appId,
    '--exe',
    name + '.exe',
    '--width',
    String(project.width),
    '--height',
    String(project.height),
  ]
  if (payload) args.push('--installer', payload.inner, '--required', String(payload.requiredMB))
  else args.push('--uninstall')
  if (machine) args.push('--machine')
  if (managed) args.push('--managed')
  if (payload?.manifest) args.push('--components', payload.manifest)
  const guid = signer.config.nsis?.guid
  if (guid) args.push('--guid', guid)
  const icon = await signer.getIconPath()
  if (icon) args.push('--icon', icon)
  try {
    await promisify(execFile)(process.execPath, args, { windowsHide: true, shell: false, timeout: 300_000 })
  } catch (cause) {
    throw Error('Windows 安装界面封装失败，请检查 C++ 工具链、资源与文件大小', { cause })
  }
  if (!(await signer.signIf(out)) && signer.config.forceCodeSigning) throw Error('安装器外壳签名失败')
}

export async function wrapWindows(
  host: Host,
  signer: WinPackager,
  outputDir: string,
  artifacts: string[],
  appOutDir: string,
  manifest: string | undefined,
  extraBytes: number,
) {
  const label = host.name + '-' + host.project.app.version
  const inner = artifacts.find((path) => basename(path) === label + '-nsis.exe')
  if (!inner) throw new Error('未生成标准 NSIS 安装包')
  const setup = join(outputDir, label + '-Setup.exe')
  const staging = await mkdtemp(join(outputDir, '.erb-sign-'))
  try {
    const pending = join(staging, basename(setup))
    const requiredMB = Math.ceil(((await folderBytes(appOutDir)) + extraBytes) / 1048576) + 32
    await packHost(host, signer, pending, { inner, manifest, requiredMB })
    const shellBytes = (await stat(pending)).size - (await stat(inner)).size
    await rename(pending, setup)
    return { setup, shellBytes }
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 3 })
  }
}
