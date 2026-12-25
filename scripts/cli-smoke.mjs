// @ts-check
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFile, mkdtemp, readFile, rm, writeFile, realpath, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

const root = await realpath(tmpdir())
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const archive = resolve('release/cli/electron-react-builder-' + version + '.tgz')
const node = process.execPath
const manager = process.env.npm_execpath || join(dirname(node), 'node_modules', 'corepack', 'dist', 'pnpm.js')
assert.ok(
  isAbsolute(manager) && /^pnpm(?:-native)?(?:\.[cm]?js|\.exe)?$/i.test(basename(manager)),
  '请通过 pnpm test:cli 执行',
)
await access(manager)
const cwd = await mkdtemp(join(root, 'erb cli-'))
const opts = { cwd, windowsHide: true, timeout: 420000, encoding: 'utf8' }
const command = /\.[cm]?js$/i.test(manager) ? node : manager
const prefix = command === node ? [manager] : []

/** @param {string[]} args @param {boolean} [fail] */
function erb(args, fail = false) {
  const result = spawnSync(command, [...prefix, 'exec', 'erb', ...args, '--json'], {
    ...opts,
    encoding: 'utf8',
  })
  assert.ifError(result.error)
  assert.equal(result.status, fail ? 1 : 0, result.stderr.slice(-1000) + result.stdout.slice(-1000))
  const response = JSON.parse(result.stdout.trim())
  assert.equal(response.result, !fail)
  assert.ok(response.request_id)
  return response.data
}

/** @param {string} appId */
async function desktop(appId) {
  const installed = await realpath(join(cwd, 'node_modules', 'electron-react-builder'))
  const app = await electron.launch({
    cwd: installed,
    args: [
      installed,
      '--project',
      join(cwd, 'erb.json'),
      '--user-data-dir=' + join(cwd, '.erb-build', 'profile'),
    ],
    timeout: 30000,
  })
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    await page.waitForLoadState('domcontentloaded')
    const initial = await page.evaluate(() => window.studio.initial())
    assert.equal(initial.app.appId, appId)
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, cwd)
    const output = await page.evaluate((project) => window.studio.build(project, 'win'), initial)
    assert.equal(output, join(cwd, 'release', 'desktop'))
    await access(join(output, 'win-unpacked', 'resources', 'erb', 'sdk.cjs'))
    console.info('独立设计器打开业务工程并通过 IPC 构建通过')
  } finally {
    await app.close()
  }
}

async function exercise() {
  const fixture = JSON.parse(await readFile('examples/video/package.json', 'utf8'))
  fixture.devDependencies['electron-react-builder'] = 'file:./erb.tgz'
  fixture.build.appId = 'com.example.erb.cli'
  fixture.build.afterPack = './after-pack.cjs'
  fixture.build.extraResources = [{ from: 'index.html', to: 'business.html' }]
  await copyFile('scripts/fixtures/after-pack.cjs', join(cwd, 'after-pack.cjs'))
  await copyFile(archive, join(cwd, 'erb.tgz'))
  for (const file of ['index.html', 'main.cjs']) await copyFile(join('examples/video', file), join(cwd, file))
  await writeFile(join(cwd, 'package.json'), JSON.stringify(fixture))
  execFileSync(command, [...prefix, 'install', '--ignore-scripts', '--prefer-offline'], {
    ...opts,
    stdio: 'inherit',
  })
  assert.equal(erb(['--version']).version, version)
  assert.equal(erb(['templates', 'list']).templates.length, 19)
  assert.equal(erb(['doctor']).version, version)
  await access(erb(['templates', 'preview', 'skyline']).output)
  assert.equal(
    erb(['validate', '-c', 'node_modules/electron-react-builder/examples/office/erb.json']).app.appId,
    'com.example.erb.office',
  )
  erb(['init'])
  assert.equal(erb(['nsis', 'inspect']).mode, 'managed')
  assert.equal(erb(['nsis', 'validate']).validation, 'static')
  assert.equal(erb(['nsis', 'export']).files.length, 5)
  erb(['nsis', 'export'], true)
  erb(['init'], true)
  assert.equal(erb(['validate']).app.appId, fixture.build.appId)
  const preview = erb(['preview'])
  assert.ok((await readFile(preview.output, 'utf8')).includes(fixture.build.appId))
  const plan = erb(['--win', '--dry-run', '--format', 'nsis,zip'])
  assert.deepEqual(plan.formats, ['nsis', 'zip'])
  await assert.rejects(access(plan.outputDir))
  erb(['--win', '--arm64', '--dry-run'], true)
  execFileSync(
    node,
    [
      '--input-type=module',
      '-e',
      "import {build} from 'electron-react-builder'; if (!(await build({dryRun:true})).dryRun) process.exitCode=1",
    ],
    { ...opts, stdio: 'inherit' },
  )
  execFileSync(
    node,
    [
      '-e',
      "const api = require('electron-react-builder'); if (typeof api.build !== 'function' || typeof require('electron-react-builder/sdk').showOnboarding !== 'function') process.exitCode=1",
    ],
    { ...opts, stdio: 'inherit' },
  )
  if (process.platform === 'win32') {
    fixture.erb = { build: { formats: ['dir'], output: 'release/desktop' } }
    await writeFile(join(cwd, 'package.json'), JSON.stringify(fixture))
    await desktop(fixture.build.appId)
    fixture.erb = { installation: { mode: 'custom', script: 'installer/installer.nsi' } }
    await writeFile(join(cwd, 'package.json'), JSON.stringify(fixture))
    const dir = erb(['--dir', '-o', 'release/unpacked'])
    await access(join(dir.appOutDir, 'resources/erb/sdk.cjs'))
    await access(join(dir.appOutDir, 'resources/business.html'))
    assert.equal(await readFile(join(dir.appOutDir, 'resources/business-hook.txt'), 'utf8'), 'afterPack')
    const build = erb(['build', '--win', '--format', 'nsis,zip'])
    assert.ok(build.shellBytes > 0 && build.shellBytes <= 768 * 1024)
    assert.ok(build.artifacts.some((/** @type {string} */ file) => file.endsWith('-Setup.exe')))
    assert.ok(build.artifacts.some((/** @type {string} */ file) => file.endsWith('.zip')))
    assert.equal(erb(['verify', '--manifest', build.manifest]).count, build.artifacts.length)
    console.info('外部项目目录构建、NSIS、品牌安装器、ZIP 与清单校验通过')
  }
  console.info('独立安装包命令、配置、预览、JSON 及 Node API 通过')
}

try {
  await exercise()
} finally {
  assert.equal(dirname(await realpath(cwd)), root)
  await rm(cwd, { recursive: true, force: true, maxRetries: 5 })
}
