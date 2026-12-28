import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { help, parseCommand } from './args.ts'

test('无参数默认构建，未指定的选项保留给业务配置和宿主平台', () => {
  const defaults = parseCommand([])
  assert.equal(defaults.command, 'build')
  assert.deepEqual(defaults, parseCommand(['build']))
  assert.ok(Object.values(defaults.build).every((value) => value === undefined))
  const { config, build, json } = parseCommand([
    '-c',
    '安装 工程.erb',
    '--projectDir=app',
    '-w',
    '--x64',
    '--format=nsis,zip',
    '-o',
    'output/win',
    '--publish',
    'never',
    '--dry-run',
    '--json',
  ])
  assert.deepEqual(config, { project: '安装 工程.erb', appDir: 'app' })
  assert.deepEqual(build, {
    target: 'win',
    arch: 'x64',
    formats: ['nsis', 'zip'],
    output: 'output/win',
    dryRun: true,
  })
  assert.equal(json, true)
  assert.equal(parseCommand(['--format', 'zip', '--arm64']).build.target, undefined)
  assert.deepEqual(parseCommand(['-l', '--arm64', '--dir']).build.formats, ['dir'])
  assert.equal(parseCommand(['-m', '--format', 'dmg,zip']).build.target, 'mac')
})

test('工程命令、模板、清单与帮助使用各自的选项', () => {
  assert.equal(parseCommand(['init', '--template', 'modern']).template, 'modern')
  for (const command of ['studio', 'validate', 'preview']) {
    const parsed = parseCommand([command, '--project', 'ui.json', '--app-dir', 'example'])
    assert.deepEqual(parsed.config, { project: 'ui.json', appDir: 'example' })
  }
  assert.equal(parseCommand(['verify', '--manifest', 'erb-manifest.json']).manifest, 'erb-manifest.json')
  assert.equal(parseCommand(['verify', '-h']).help, true)
  assert.equal(parseCommand(['-v']).version, true)
})

test('拒绝重复选项和冲突组合，包括短选项和同义参数', () => {
  for (const args of [
    ['-w', '--win'],
    ['-c', 'a.json', '--config', 'b.json'],
    ['-c', 'a.json', '--project', 'a.json'],
    ['--app-dir', 'a', '--projectDir', 'b'],
    ['--json', '--json'],
    ['--x64', '--arm64'],
    ['-w', '-m'],
    ['--dir', '--format=zip'],
    ['--format=dir,zip'],
    ['--help', '--version'],
    ['--format=zip,zip'],
    ['--format=appimage,AppImage'],
    ['--format=dmg,nsis'],
    ['--arm64', '--win'],
    ['--arm64', '--format=nsis'],
    ['-w', '--format=deb'],
  ])
    assert.throws(() => parseCommand(args), Error, args.join(' '))
})

test('拒绝未知命令、越权选项、无效参数值和未支持的发布模式', () => {
  for (const args of [
    ['constructor'],
    ['__proto__'],
    ['unknown'],
    ['--unknown'],
    ['verify'],
    ['init', '--win'],
    ['preview', '--template=modern'],
    ['verify', '--config=a.json'],
    ['build', 'extra'],
    ['--json=true'],
    ['--publish=always'],
    ['--project=   '],
    ['--project', 'a\n.json'],
    ['--config'],
    ['--project', 'x'.repeat(4097)],
    ['--format=zip,'],
    ['--format=oops'],
    ['--output=../app'],
    ['--output=src'],
    ['--output=C:\\out'],
  ])
    assert.throws(() => parseCommand(args), Error, args.join(' '))
})

function runJson(args: string[], status: number) {
  const cli = fileURLToPath(new URL('./index.ts', import.meta.url))
  const result = spawnSync(process.execPath, ['--import', 'tsx', cli, ...args, '--json'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, status, result.stderr)
  const response = JSON.parse(result.stdout)
  assert.equal(response.result, status === 0)
  assert.equal(response.code, status === 0 ? 'OK' : 'ERB_ERROR')
  assert.ok(response.request_id)
  return response
}

test('分发参数互斥，模板和脚本子命令限制输入', () => {
  assert.equal(parseCommand(['--online', 'fixed']).build.delivery, 'fixed')
  assert.equal(parseCommand(['--online', 'latest']).build.delivery, 'latest')
  assert.equal(parseCommand(['--all-installers']).build.delivery, 'all')
  assert.equal(parseCommand(['--offline']).build.delivery, 'offline')
  for (const args of [
    ['--online', 'x'],
    ['--offline', '--online', 'latest'],
    ['--online', 'fixed', '--all-installers'],
    ['nsis', 'validate', '-o', 'test'],
    ['templates', 'preview'],
    ['templates', 'list', 'xxx'],
  ])
    assert.throws(() => parseCommand(args))
})

test('真实 CLI 在帮助、重复参数和未知参数情况下均只输出一个 JSON 响应', () => {
  assert.equal(runJson(['--help'], 0).data.help, help)
  for (const options of [['--win', '-w'], ['--not-recognized']]) {
    const response = runJson(options, 1)
    assert.equal(response.data, null)
    assert.ok(response.message)
  }
})

test('诊断与迁移参数只能用于对应命令，迁移强制预览', () => {
  assert.equal(parseCommand(['doctor', '--strict', '--win', '--format', 'zip']).strict, true)
  assert.equal(parseCommand(['init', '--interactive']).interactive, true)
  assert.equal(parseCommand(['build', '--progress']).progress, true)
  assert.equal(parseCommand(['tools', 'import', '--from', 'sdk.zip']).from, 'sdk.zip')
  assert.equal(parseCommand(['tools', 'prepare']).sub, 'prepare')
  assert.equal(parseCommand(['migrate', '--dry-run']).command, 'migrate')
  for (const args of [
    ['migrate'],
    ['tools'],
    ['tools', 'import'],
    ['tools', 'prepare', '--from', 'sdk.zip'],
    ['doctor', '--dry-run'],
    ['build', '--strict'],
    ['init', '--interactive', '--json'],
  ])
    assert.throws(() => parseCommand(args))
})
