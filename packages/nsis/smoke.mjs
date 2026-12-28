// @ts-check
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { copyFile, mkdir, mkdtemp, realpath, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { Arch, Platform, build } from 'electron-builder'
import { createWindowsPackager, resolveNsis, stageNsis, exportNsis } from './index.ts'
import { stageComponents, readComponents } from '../builder/components.ts'
import { toolchain } from '../../native/build.mjs'

if (process.platform !== 'win32') throw Error('仅支持 Windows 测试')
const work = await realpath(await mkdtemp(join(tmpdir(), 'erb-nsis-')))
const guid = randomUUID()
const name = 'erb-check-' + guid.slice(0, 12)
const ext = 'erb' + guid.slice(0, 8)
const scheme = 'HKCU\\Software\\Classes\\' + name
const fileType = 'HKCU\\Software\\Classes\\ERB.' + guid + '.' + ext
const target = join(work, '中文 目录', name)
const app = join(target, name + '.exe')
const probe = join(work, 'busy-test.exe')
const uninstaller = join(target, 'Uninstall ' + name + '.exe')
const desktop = spawnSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetFolderPath("DesktopDirectory")',
  ],
  { encoding: 'utf8', windowsHide: true, timeout: 15000 },
)
assert.equal(desktop.status, 0)
const shortcut = join(desktop.stdout.trim(), name + '.lnk')
const reg = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/reg.exe')
const key = 'HKCU\\Software\\' + guid
const transaction = 'HKCU\\Software\\ERB\\Transactions\\' + guid
const arp = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\' + guid

/** @param {string} key @param {string} field */
function value(key, field) {
  const result = spawnSync(reg, ['query', key, '/v', field, '/reg:64'], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 10000,
  })
  assert.ifError(result.error)
  if (result.status === 1) return ''
  assert.equal(result.status, 0)
  return result.stdout.split('REG_SZ').at(-1)?.trim() ?? ''
}

function forgetDesktopChoice() {
  const result = spawnSync(reg, ['delete', key, '/v', 'ERB_DesktopShortcut', '/f', '/reg:64'], {
    windowsHide: true,
    timeout: 10000,
  })
  assert.equal(result.status, 0)
}

/** @param {string} dir @param {'failure'|'interrupt'|'native'} fixture */
async function instrument(dir, fixture) {
  await exportNsis(dir)
  const section = join(dir, 'install.nsh')
  let source = await readFile(section, 'utf8')
  if (fixture === 'failure') {
    source = source.replace('Call erbRegister', 'Call erbRegister\n  SetErrors')
  } else if (fixture === 'interrupt') {
    for (const [stage, statement] of [
      ['staging', 'Call erbBegin'],
      ['between', 'Rename "$erbDestination" "$erbBackup"'],
      ['switched', 'Rename "$erbStage" "$erbDestination"'],
      ['registered', 'Call erbRegister'],
      ['claimed', '!insertmacro erbAfterRegister'],
      ['committed', 'WriteRegStr SHELL_CONTEXT "${ERB_TX}" Phase "committed"'],
    ]) {
      assert.ok(source.includes(statement))
      source = source.replace(
        statement,
        [
          statement,
          '${StdUtils.GetParameter} $9 "pause" ""',
          '${If} $9 == "' + stage + '"',
          '  WriteRegStr HKCU "${ERB_TX}" Checkpoint "' + stage + '"',
          '  Sleep 20000',
          '${EndIf}',
        ].join('\n'),
      )
    }
  } else {
    const main = join(dir, 'installer.nsi')
    const script = await readFile(main, 'utf8')
    await writeFile(
      main,
      script
        .replace(
          '!insertmacro MUI_PAGE_DIRECTORY',
          '!define MUI_PAGE_CUSTOMFUNCTION_SHOW SmokeNext\n!insertmacro MUI_PAGE_DIRECTORY',
        )
        .replace(
          '!insertmacro MUI_PAGE_FINISH',
          '!define MUI_PAGE_CUSTOMFUNCTION_SHOW SmokeNext\n!insertmacro MUI_PAGE_FINISH',
        ),
    )
    source += [
      '',
      'Function SmokeNext',
      '  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" SmokeNative "1"',
      "  System::Call 'user32::PostMessageW(p $HWNDPARENT, i 273, p 1, p 0)'",
      'FunctionEnd',
      '',
    ].join('\n')
  }
  await writeFile(section, source)
}

/** @param {string} version @param {'user'|'machine'} [scope] @param {'failure'|'interrupt'|'native'} [fixture] */
async function make(version, scope = 'user', fixture, withAssociations = true) {
  const dir = join(work, version + scope)
  const packed = join(dir, 'packed')
  await mkdir(join(packed, 'resources/erb'), { recursive: true })
  await mkdir(join(dir, 'optional'))
  if (fixture === 'interrupt') {
    const tc = toolchain(work, false)
    const source = fileURLToPath(new URL('./busy-test.cpp', import.meta.url))
    const built = spawnSync(tc.cl, [...tc.flags, source, '/Fe:busy-test.exe', ...tc.link], {
      cwd: work,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 30000,
    })
    assert.ifError(built.error)
    assert.equal(built.status, 0, built.stdout + built.stderr)
    await copyFile(probe, join(packed, name + '.exe'))
  } else await writeFile(join(packed, name + '.exe'), version)
  await writeFile(join(packed, 'resources/erb/meta.json'), '{}')
  await writeFile(join(dir, 'optional/samples.txt'), version)
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({
      name,
      version,
      description: 'ERB smoke test',
      author: 'HHY',
      main: 'index.js',
    }),
  )
  if (fixture) await instrument(join(dir, 'scripts'), fixture)
  await writeFile(
    join(dir, 'hooks.nsh'),
    [
      '!macro erbPreflight',
      '  ${StdUtils.GetParameter} $0 "missing-runtime" "0"',
      '  ${If} $0 == 1',
      '    SetErrors',
      '  ${EndIf}',
      '!macroend',
      '!macro erbAfterRegister',
      '  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" HookVersion "${VERSION}"',
      '  ${StdUtils.GetParameter} $0 "abort-registration" "0"',
      '  ${If} $0 == 1',
      '    SetErrors',
      '  ${EndIf}',
      '!macroend',
      '',
    ].join('\n'),
  )
  const plan = await resolveNsis(
    /** @type {import('../schema/index.ts').Project} */ ({
      installation: {
        mode: fixture ? 'custom' : 'managed',
        scope,
        rollback: true,
        protocols: withAssociations ? [name] : [],
        fileExtensions: withAssociations ? [ext] : [],
        hooks: 'hooks.nsh',
        requires: scope === 'machine' ? ['vcRuntimeX64', 'webview2'] : [],
        allowDowngrade: false,
        script: fixture ? 'scripts/installer.nsi' : undefined,
      },
      app: { version },
      features: { autoLaunch: false, desktopShortcut: false },
    }),
    dir,
  )
  const components = await stageComponents(
    dir,
    await readComponents(dir, [
      { id: 'samples', label: 'Test', file: 'optional/samples.txt', selected: false },
    ]),
  )
  const include = await stageNsis(plan, dir, components?.include, join(packed, name + '.exe'))
  await build({
    projectDir: dir,
    publish: 'never',
    prepackaged: packed,
    targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
    platformPackagerFactory: (info) => createWindowsPackager(info, plan),
    config: {
      appId: 'org.example.' + name,
      electronVersion: '45.6.1',
      productName: name,
      directories: { output: join(dir, 'out') },
      nsis: {
        include,
        guid,
        oneClick: false,
        perMachine: scope === 'machine',
        allowToChangeInstallationDirectory: scope !== 'machine',
        artifactName: 'test.exe',
        runAfterFinish: false,
        createDesktopShortcut: true,
        createStartMenuShortcut: scope === 'machine',
      },
    },
  })
  return join(dir, 'out/test.exe')
}

/** @param {string} path @param {string[]} args @param {number} [code] */
function execute(path, args, code = 0) {
  const result = spawnSync(path, args.includes('--native') ? args : ['/S', ...args], {
    cwd: work,
    windowsHide: true,
    windowsVerbatimArguments: true,
    timeout: 30000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, code, path + ' returned ' + result.status)
}

/** @param {string} installer @param {string} stage @param {string[]} extra */
async function interrupt(installer, stage, extra) {
  const temp = await mkdtemp(join(work, 'crash-'))
  const child = spawn(installer, ['/S', '--pause=' + stage, ...extra], {
    cwd: work,
    windowsHide: true,
    windowsVerbatimArguments: true,
    env: { ...process.env, TEMP: temp, TMP: temp },
  })
  const closed = once(child, 'close')
  try {
    for (let i = 0; i < 120 && child.exitCode === null; i++) {
      if (value(transaction, 'Checkpoint') === stage) return
      await sleep(50)
    }
    assert.fail('未到达中断点 ' + stage)
  } finally {
    if (child.exitCode === null) child.kill()
    await closed
  }
}

/** @param {string} setup */
async function retryWhileBusy(setup) {
  const running = spawn(app, [], { cwd: target, windowsHide: true })
  const exited = once(running, 'close')
  const wizard = spawn(setup, [], { cwd: work, windowsHide: true })
  const closed = once(wizard, 'close')
  /** @param {boolean} restore */
  function windowState(restore) {
    assert.ok(wizard.pid)
    const result = spawnSync(probe, [(restore ? '+' : '') + wizard.pid], {
      cwd: work,
      windowsHide: true,
      timeout: 25000,
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0, restore ? '安装窗口恢复失败' : '同一安装窗口未收到占用错误 32')
  }
  try {
    windowState(false)
    assert.equal(running.exitCode, null)
    assert.equal(value(transaction, 'Phase'), '')
    assert.equal(value(arp, 'DisplayVersion'), '1.0.3')
    assert.equal(value(key, 'ERB_Version'), '1.0.3')
    assert.deepEqual(await readFile(app), await readFile(probe))
    running.stdin.end('q')
    assert.equal((await exited)[0], 0)
    windowState(true)
    const [code] = await once(wizard, 'exit', { signal: AbortSignal.timeout(30000) })
    assert.equal(code, 0)
    assert.equal(value(transaction, 'Phase'), '')
    assert.equal(value(arp, 'DisplayVersion'), '1.0.4')
    assert.equal(await readFile(app, 'utf8'), '1.0.4')
    console.info('应用占用返回 32，退出应用后同窗重试成功，收到安装阶段 2、3、4')
  } finally {
    if (running.exitCode === null) running.kill()
    if (wizard.exitCode === null) wizard.kill()
    await Promise.all([exited, closed])
  }
}

/** @param {string} installer */
async function nativeWizard(installer) {
  const out = join(work, 'Setup.exe')
  const html = join(work, 'empty.html')
  await writeFile(
    html,
    [
      '<!doctype html><title>Test</title><script>',
      'const host = window.chrome.webview',
      'let blocked = false, hidden = false',
      'const stages = []',
      'document.addEventListener("visibilitychange", () => {',
      '  if (!blocked) return',
      '  if (document.hidden) hidden = true',
      '  else if (hidden) { blocked = false; host.postMessage("#2|install") }',
      '})',
      'host.addEventListener("message", ({data}) => {',
      '  if (data.phase === "ready") {',
      '    const expected = data.installedVersion === "1.0.3" ? "1" : "0"',
      '    host.postMessage(data.desktopShortcut !== expected ? "close" : expected === "1" ? "#1|install" : "install-no-desktop")',
      '  } else if (data.operation === 1 && data.phase === "error" && data.code === "32") {',
      '    blocked = true',
      '    host.postMessage("minimize")',
      '  } else if (data.operation === 2 && data.phase === "installing" && data.stage > 1) {',
      '    stages.push(data.stage)',
      '  } else if (data.phase === "error" || (data.phase === "success" &&',
      '             (data.operation === 0 || (data.operation === 2 && stages.join() === "2,3,4")))) host.postMessage("close")',
      '})',
      'host.postMessage("ready")',
      '</script>',
    ].join('\n'),
  )
  const pack = fileURLToPath(new URL('../../native/pack.mjs', import.meta.url))
  const result = spawnSync(
    process.execPath,
    [
      pack,
      '--managed',
      '--guid',
      guid,
      '--app-id',
      'org.example.' + name,
      '--exe',
      name + '.exe',
      '--html',
      html,
      '--installer',
      installer,
      '--out',
      out,
    ],
    { cwd: work, timeout: 90000, windowsHide: true, encoding: 'utf8' },
  )
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
  for (const selected of ['1', '0']) {
    forgetDesktopChoice()
    if (selected === '0') await rm(shortcut)
    if (selected === '1') await retryWhileBusy(out)
    else {
      const branded = spawnSync(out, [], { cwd: work, windowsHide: true, timeout: 30000 })
      assert.ifError(branded.error)
      assert.equal(branded.status, 0)
    }
    assert.equal(value(key, 'ERB_DesktopShortcut'), selected, '品牌页未识别旧版桌面快捷方式')
    assert.equal(value(key, 'SmokeNative'), '')
    if (selected === '1') assert.equal(await realpath(shortcut), shortcut)
    else await assert.rejects(realpath(shortcut))
  }
  execute(out, ['--native'])
  assert.equal(value(key, 'SmokeNative'), '1')
  assert.equal(await readFile(app, 'utf8'), '1.0.4')
  console.info('Setup.exe --native 原生向导升级通过')
}

try {
  const first = await make('1.0.0')
  const second = await make('1.0.1')
  const broken = await make('1.0.2', 'user', 'failure')
  const paused = await make('1.0.3', 'user', 'interrupt')
  const wizard = await make('1.0.4', 'user', 'native')
  const incompatible = await make('1.0.5', 'user', undefined, false)
  await make('1.0.0', 'machine')
  assert.equal(value(key, 'InstallLocation'), '')
  assert.equal(value(arp, 'DisplayVersion'), '')
  const occupied = join(work, 'occupied')
  await mkdir(occupied)
  await writeFile(join(occupied, 'preserve.txt'), 'untouched')
  execute(first, ['/D=' + occupied], 183)
  assert.equal(await readFile(join(occupied, 'preserve.txt'), 'utf8'), 'untouched')
  execute(first, ['--erb-samples=2', '/D=' + target], 87)
  execute(first, ['--missing-runtime=1', '/D=' + target], 1150)
  execute(first, ['--erb-desktop=2', '/D=' + target], 87)
  execute(first, ['--abort-registration=1', '/D=' + target], 1603)
  assert.equal(value(scheme, 'ERB_Owner'), '')
  assert.equal(value(fileType, 'ERB_Owner'), '')
  assert.equal(value(key, 'InstallLocation'), '')
  await interrupt(paused, 'claimed', ['/D=' + target])
  execute(incompatible, [], 87)
  assert.equal(value(transaction, 'Phase'), 'registering')
  assert.equal(value(scheme, 'ERB_Owner'), guid)
  assert.equal(value(fileType, 'ERB_Owner'), guid)
  execute(first, ['--missing-runtime=1'], 1150)
  assert.equal(value(transaction, 'Phase'), '')
  assert.equal(value(scheme, 'ERB_Owner'), '')
  assert.equal(value(fileType, 'ERB_Owner'), '')
  assert.equal(value(key, 'InstallLocation'), '')
  await assert.rejects(realpath(app))
  await interrupt(paused, 'staging', ['/D=' + target])
  execute(first, ['--erb-samples=1'])
  assert.equal(await readFile(app, 'utf8'), '1.0.0')
  assert.equal(value(key, 'ERB_samples'), '1')
  assert.equal(value(scheme, 'ERB_Owner'), guid)
  assert.equal(value(fileType, 'ERB_Owner'), guid)
  assert.equal(value(key, 'ERB_DesktopShortcut'), '0')
  assert.equal(value(key, 'HookVersion'), '1.0.0')
  execute(first, ['--erb-desktop=1'])
  assert.equal(value(key, 'ERB_DesktopShortcut'), '1')
  assert.equal(await realpath(shortcut), shortcut)
  forgetDesktopChoice()
  execute(second, ['--updated'])
  assert.equal(value(key, 'ERB_DesktopShortcut'), '1')
  assert.equal(await realpath(shortcut), shortcut)
  execute(second, ['--erb-desktop=0'])
  await assert.rejects(realpath(shortcut))
  execute(first, [], 1638)
  execute(broken, ['--erb-samples=0', '--erb-desktop=1'], 1603)
  assert.equal(value(key, 'ERB_DesktopShortcut'), '0')
  assert.equal(value(key, 'HookVersion'), '1.0.1')
  assert.equal(value(arp, 'DisplayVersion'), '1.0.1')
  assert.equal(value(key, 'ERB_Version'), '1.0.1')
  assert.equal(value(key, 'ERB_samples'), '1')
  assert.equal(await readFile(app, 'utf8'), '1.0.1')
  assert.equal(await readFile(join(target, 'resources/erb-components/samples.txt'), 'utf8'), '1.0.1')
  for (const stage of ['staging', 'between', 'switched', 'registered']) {
    await interrupt(paused, stage, ['--erb-samples=0'])
    if (stage === 'between') await assert.rejects(realpath(app))
    if (stage === 'registered') assert.equal(value(key, 'ERB_Version'), '1.0.3')
    execute(first, [], 1638)
    assert.equal(value(transaction, 'Phase'), '')
    assert.equal(value(key, 'ERB_Version'), '1.0.1')
    assert.equal(value(key, 'ERB_samples'), '1')
    assert.equal(await readFile(app, 'utf8'), '1.0.1')
    await assert.rejects(realpath(target + '.erb-new'))
    await assert.rejects(realpath(target + '.erb-old'))
    console.info('已恢复升级中断点 ' + stage)
  }
  await interrupt(paused, 'claimed', ['--erb-desktop=1'])
  execute(incompatible, [], 87)
  assert.equal(value(transaction, 'Phase'), 'registering')
  assert.equal(value(key, 'ERB_Version'), '1.0.3')
  execute(first, [], 1638)
  await interrupt(paused, 'committed', ['--erb-desktop=1'])
  execute(incompatible, [], 87)
  assert.equal(value(transaction, 'Phase'), 'committed')
  await assert.rejects(realpath(shortcut))
  execute(first, ['--no-desktop-shortcut'], 1638)
  assert.equal(value(transaction, 'Phase'), '')
  assert.equal(value(key, 'ERB_DesktopShortcut'), '1')
  assert.equal(await realpath(shortcut), shortcut)
  console.info('关联声明不匹配的恢复包已被拒绝，提交后中断已恢复桌面快捷方式')
  await nativeWizard(wizard)
} finally {
  if (value(key, 'InstallLocation')) {
    assert.equal(value(transaction, 'Phase'), '', '安装事务仍处于 ' + value(transaction, 'Phase'))
    assert.equal(await realpath(uninstaller), uninstaller)
    execute(uninstaller, ['/currentuser'])
    for (let i = 0; i < 80 && value(key, 'InstallLocation'); i++) await sleep(250)
    assert.equal(value(key, 'InstallLocation'), '')
    assert.equal(value(arp, 'DisplayVersion'), '')
    assert.equal(value(scheme, 'ERB_Owner'), '')
    assert.equal(value(fileType, 'ERB_Owner'), '')
    await assert.rejects(realpath(app))
    await assert.rejects(realpath(shortcut))
  }
  assert.equal(await realpath(work), work)
  await rm(work, { recursive: true, force: true, maxRetries: 4 })
}
console.info('NSIS 安装、升级、降级拦截、注册失败回滚、卸载和全机编译验证通过')
