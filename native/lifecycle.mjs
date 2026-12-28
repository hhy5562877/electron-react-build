// @ts-check
import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { cache, electronGuid, root, toolchain } from './build.mjs'
import electron from 'electron'

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('本测试只支持 Windows x64。')
const name = 'erb-test-' + randomBytes(8).toString('hex')
const appId = 'org.example.' + name
const guid = electronGuid(appId)
const powershell = join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32/WindowsPowerShell/v1.0/powershell.exe',
)
const key = 'HKCU\\Software\\' + guid
const uninstallKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\' + guid
const example = resolve(root, '../examples/video')
const cli = resolve(root, '../packages/cli/index.ts')
mkdirSync(cache, { recursive: true })
const parent = realpathSync(cache)
const work = mkdtempSync(join(parent, 'lifecycle-'))
const target = join(work, '测试 安装', name)
const program = join(target, name + '.exe')
const uninstall = join(target, 'Uninstall ' + name + '.exe')

/** @param {string} path @param {string} field */
function registered(path, field) {
  // reg.exe 的重定向输出依赖系统代码页，英文系统会丢失中文安装目录。
  const query = [
    "$ErrorActionPreference = 'Stop'",
    '$value = [Microsoft.Win32.Registry]::GetValue($env:ERB_TEST_KEY, $env:ERB_TEST_FIELD, $null)',
    'if ($null -ne $value) { [Console]::Write([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes([string]$value))) }',
  ].join('; ')
  const result = execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', query], {
    env: {
      ...process.env,
      ERB_TEST_KEY: path.replace(/^HKCU\\/, 'HKEY_CURRENT_USER\\'),
      ERB_TEST_FIELD: field,
    },
    windowsHide: true,
    encoding: 'ascii',
    timeout: 15000,
  })
  return Buffer.from(result, 'base64').toString('utf16le')
}

/** @param {string} version */
function build(version) {
  const dir = join(work, version)
  mkdirSync(dir)
  const project = JSON.parse(readFileSync(join(example, 'erb.json'), 'utf8'))
  project.app = { appId, name, version }
  const pkg = JSON.parse(readFileSync(join(example, 'package.json'), 'utf8'))
  pkg.name = name
  pkg.version = version
  const dist = dirname(electron)
  if (readFileSync(join(dist, 'version'), 'utf8').trim() === pkg.devDependencies.electron) {
    pkg.build.electronDist = dist
  }
  pkg.erb = {
    components: [
      { id: 'samples', label: '示例数据', file: 'optional/samples.txt', selected: false },
      { id: 'music', label: '音乐列表', file: 'optional/music.json', selected: true },
    ],
  }
  mkdirSync(join(dir, 'optional'))
  writeFileSync(join(dir, 'optional/samples.txt'), version)
  writeFileSync(join(dir, 'optional/music.json'), '[]')
  const config = join(dir, 'erb.json')
  writeFileSync(config, JSON.stringify(project))
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg))
  for (const entry of ['main.cjs', 'index.html']) copyFileSync(join(example, entry), join(dir, entry))
  execFileSync(process.execPath, ['--import', 'tsx', cli, 'build', '--project', config, '--win'], {
    cwd: resolve(root, '..'),
    stdio: 'inherit',
    windowsHide: true,
    timeout: 420000,
  })
  const prefix = join(dir, 'release/win', name + '-' + version)
  const entries = JSON.parse(readFileSync(join(dir, 'release/win/erb-manifest.json'), 'utf8')).artifacts
  const shell =
    entries.find(/** @param {{role: string}} item */ (item) => item.role === 'setup').size -
    entries.find(/** @param {{role: string}} item */ (item) => item.role === 'nsis').size
  assert.ok(shell > 0 && shell <= 800 * 1024, '安装外壳增量超出 800 KiB')
  return { outer: prefix + '-Setup.exe', inner: prefix + '-nsis.exe' }
}

/** @param {string} exe @param {string[]} args */
function execute(exe, args) {
  assert.equal(realpathSync(exe), exe)
  assert.ok(!lstatSync(exe).isSymbolicLink())
  execFileSync(exe, args, { cwd: work, windowsHide: true, timeout: 120000 })
}

/** @param {string} exe */
async function checkWelcome(exe) {
  const tc = toolchain(work, false)
  execFileSync(
    tc.cl,
    [...tc.flags, join(root, 'window-test.cpp'), '/Fe:window-test.exe', ...tc.link, 'gdi32.lib'],
    { cwd: work, windowsHide: true, timeout: 30000 },
  )
  const child = spawn(exe, [], {
    cwd: work,
    stdio: 'ignore',
    env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: join(work, 'profile') },
  })
  const closed = once(child, 'close')
  try {
    assert.ok(child.pid)
    const probe = spawnSync(join(work, 'window-test.exe'), [String(child.pid)], {
      cwd: work,
      windowsHide: true,
      timeout: 32000,
    })
    assert.ifError(probe.error)
    assert.equal(probe.status, 0, '安装器窗口检查失败，阶段 ' + probe.status)
    const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(5000) })
    assert.equal(code, 0)
    console.info('真实安装器欢迎页显示与最小化恢复通过')
  } finally {
    if (child.exitCode === null) child.kill()
    await closed
  }
}

function checkOwner() {
  assert.equal(realpathSync(target), target)
  assert.equal(realpathSync(program), program)
  assert.equal(realpathSync(uninstall), uninstall)
  assert.equal(registered(key, 'InstallLocation'), target)
  assert.ok(registered(uninstallKey, 'UninstallString').startsWith('"' + uninstall + '"'))
}

/** @param {string} version */
function checkChoices(version) {
  const dir = join(target, 'resources/erb-components')
  assert.equal(readFileSync(join(dir, 'samples.txt'), 'utf8'), version)
  assert.equal(existsSync(join(dir, 'music.json')), false)
  assert.equal(registered(key, 'ERB_samples'), '1')
  assert.equal(registered(key, 'ERB_music'), '0')
}

async function removeDemo() {
  checkOwner()
  execute(uninstall, ['/currentuser', '/S'])
  for (
    let i = 0;
    i < 120 &&
    (existsSync(program) ||
      existsSync(uninstall) ||
      registered(uninstallKey, 'DisplayVersion') ||
      registered(key, 'InstallLocation'));
    i++
  )
    await sleep(250)
  assert.equal(existsSync(program), false)
  assert.equal(existsSync(uninstall), false)
  assert.equal(registered(uninstallKey, 'DisplayVersion'), '')
  assert.equal(registered(key, 'InstallLocation'), '')
  console.info('卸载与注册表清理通过')
}

let started = false
try {
  const first = build('1.0.0')
  const second = build('1.0.1')
  assert.equal(registered(key, 'InstallLocation'), '')
  assert.equal(registered(uninstallKey, 'DisplayVersion'), '')
  await checkWelcome(first.outer)
  mkdirSync(target, { recursive: true })
  assert.equal(realpathSync(target), target)
  assert.deepEqual(readdirSync(target), [])
  started = true
  execute(first.outer, ['/S', '--no-desktop-shortcut', '--components=samples', '/D=' + target])
  checkOwner()
  checkChoices('1.0.0')
  assert.equal(registered(uninstallKey, 'DisplayVersion'), '1.0.0')
  console.info('外壳静默安装至中文带空格目录通过')
  execute(second.inner, ['--updated', '/S', '--no-desktop-shortcut'])
  checkOwner()
  checkChoices('1.0.1')
  assert.equal(registered(uninstallKey, 'DisplayVersion'), '1.0.1')
  console.info('NSIS 原位升级 1.0.0 → 1.0.1 通过')
} finally {
  if (started && (existsSync(program) || registered(key, 'InstallLocation'))) await removeDemo()
  assert.equal(dirname(realpathSync(work)), parent)
  assert.equal(realpathSync(work), work)
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
}
