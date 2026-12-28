// @ts-check
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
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
const npm = [
  join(dirname(node), 'node_modules/npm/bin/npm-cli.js'),
  join(dirname(node), '../lib/node_modules/npm/bin/npm-cli.js'),
  join(dirname(node), '../share/nodejs/npm/bin/npm-cli.js'),
].find((path) => existsSync(path))
assert.ok(npm, '请安装 Node.js 自带的 npm')
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')

/** @param {string} executable @param {boolean} useNpm */
async function testPackage(executable, useNpm) {
  const cwd = await mkdtemp(join(root, 'erb cli-'))
  const opts = { cwd, windowsHide: true, timeout: 420000, encoding: 'utf8' }
  const command = /\.[cm]?js$/i.test(executable) ? node : executable
  const prefix = command === node ? [executable] : []

  /** @param {string[]} args @param {boolean} [fail] */
  function erb(args, fail = false) {
    const result = spawnSync(
      command,
      [...prefix, 'exec', ...(useNpm ? ['--offline', '--'] : []), 'erb', ...args, '--json'],
      {
        ...opts,
        encoding: 'utf8',
      },
    )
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
      const pkg = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'))
      pkg.erb.build = { formats: ['zip'], output: 'release/studio-zip' }
      await writeFile(join(cwd, 'package.json'), JSON.stringify(pkg))
      const report = await page.evaluate(async (project) => {
        const messages = []
        const off = window.installation.onProgress((line) => messages.push(line))
        const plan = await window.installation.preflight(project, 'win', 'offline')
        const result = await window.installation.build(plan.id)
        off()
        return { result, messages, id: plan.id, notice: await window.installation.artifact('verify') }
      }, initial)
      assert.ok(report.messages.length > 0)
      assert.ok(report.result.files.some((f) => f.role === 'archive'))
      assert.match(report.notice, /已校验/)
      await assert.rejects(
        page.evaluate((id) => window.installation.build(id), report.id),
        /预检已失效/,
      )
      console.info('独立设计器打开业务工程并通过 IPC 构建通过')
    } finally {
      await app.close()
    }
  }

  async function exercise() {
    const fixture = JSON.parse(await readFile('examples/video/package.json', 'utf8'))
    fixture.devDependencies['electron-react-builder'] = 'file:./erb.tgz'
    fixture.build.appId = 'com.example.erb.cli'
    if (process.platform === 'win32') {
      const require = createRequire(import.meta.url)
      assert.equal(require('electron/package.json').version, fixture.devDependencies.electron)
      fixture.build.electronDist = dirname(require('electron'))
    }
    fixture.build.afterPack = './after-pack.cjs'
    fixture.build.extraResources = [{ from: 'index.html', to: 'business.html' }]
    await copyFile('scripts/fixtures/after-pack.cjs', join(cwd, 'after-pack.cjs'))
    await copyFile(archive, join(cwd, 'erb.tgz'))
    for (const file of ['index.html', 'main.cjs'])
      await copyFile(join('examples/video', file), join(cwd, file))
    await writeFile(join(cwd, 'package.json'), JSON.stringify(fixture))
    execFileSync(
      command,
      [
        ...prefix,
        'install',
        '--ignore-scripts',
        '--prefer-offline',
        ...(useNpm ? ['--no-audit', '--no-fund'] : []),
      ],
      {
        ...opts,
        stdio: 'inherit',
      },
    )
    const previewStart = performance.now()
    assert.equal(erb(['--version']).version, version)
    assert.equal(erb(['templates', 'list']).templates.length, 19)
    assert.equal(erb(['doctor']).version, version)
    await access(erb(['templates', 'preview', 'skyline']).output)
    assert.equal(
      erb(['validate', '-c', 'node_modules/electron-react-builder/examples/office/erb.json']).app.appId,
      'com.example.erb.office',
    )
    erb(['init'])
    assert.equal(erb(['doctor', '--strict', '--dir']).ready, true)
    assert.equal(erb(['inspect', '--win']).installation.mode, 'managed')
    assert.equal(erb(['migrate', '--dry-run']).dryRun, true)
    assert.ok(erb(['analyze']).baseBytes <= 250 * 1024)
    assert.equal(erb(['nsis', 'inspect']).mode, 'managed')
    assert.equal(erb(['nsis', 'validate']).validation, 'static')
    assert.equal(erb(['nsis', 'export']).files.length, 5)
    erb(['nsis', 'export'], true)
    erb(['init'], true)
    assert.equal(erb(['validate']).app.appId, fixture.build.appId)
    const preview = erb(['preview'])
    assert.ok((await readFile(preview.output, 'utf8')).includes(fixture.build.appId))
    const elapsed = Math.round(performance.now() - previewStart)
    console.info(`${useNpm ? 'npm' : 'pnpm'} 安装依赖后，首次生成业务预览耗时 ${elapsed} 毫秒`)
    assert.ok(elapsed <= 300_000, '安装依赖后首次生成预览超过 5 分钟')
    const child = JSON.parse(await readFile(join(cwd, 'erb.json'), 'utf8'))
    const preset = {
      version: '1.2.3',
      template: child.template,
      templateVersion: child.templateVersion,
      brand: { primaryColor: '#2D4B91' },
      theme: { radius: 8, spacing: 6 },
    }
    delete child.template
    delete child.templateVersion
    child.extends = { file: './brand.json', version: preset.version }
    child.theme = { radius: 0 }
    await writeFile(join(cwd, 'brand.json'), JSON.stringify(preset))
    await writeFile(join(cwd, 'product.json'), JSON.stringify(child))
    const product = erb(['inspect', '--win', '--project', 'product.json'])
    assert.equal(product.primaryColor, preset.brand.primaryColor)
    assert.equal(product.template, preset.template)
    assert.deepEqual(product.theme, { radius: 0, spacing: 6 })
    assert.equal(product.installation.mode, 'managed')
    const branded = erb(['preview', '--project', 'product.json'])
    assert.ok((await readFile(branded.output, 'utf8')).includes(preset.brand.primaryColor))
    const plan = erb(['--win', '--dry-run', '--format', 'nsis,zip'])
    assert.deepEqual(plan.formats, ['nsis', 'zip'])
    await assert.rejects(access(plan.outputDir))
    erb(['--win', '--arm64', '--dry-run'], true)
    execFileSync(
      node,
      [
        '--input-type=module',
        '-e',
        "import {build,doctor,analyze} from 'electron-react-builder'; if (!(await build({dryRun:true})).dryRun || !(await doctor({formats:['dir']})).ready || !(await analyze()).htmlBytes) process.exitCode=1",
      ],
      { ...opts, stdio: 'inherit' },
    )
    execFileSync(
      node,
      [
        '-e',
        "const api = require('electron-react-builder'); if (typeof api.build !== 'function' || typeof require('electron-react-builder/sdk').showOnboarding !== 'function') process.exitCode=1; api.previewMigration().then(result => { if (!result.dryRun) process.exitCode=1 })",
      ],
      { ...opts, stdio: 'inherit' },
    )
    await writeFile(
      join(cwd, 'client.mts'),
      [
        "import { doctor, inspect, previewMigration, analyze, prepareTools, build, type BuildRequest } from 'electron-react-builder'",
        "import { showOnboarding } from 'electron-react-builder/sdk'",
        "const options: BuildRequest = { formats: ['dir'] }",
        'const ready: boolean = (await doctor(options)).ready',
        'const report: number = (await analyze()).baseBytes',
        'const preview: true = (await previewMigration()).dryRun',
        'const product: string = (await inspect()).app.name',
        'const primaryColor: string = (await inspect()).primaryColor',
        'const radius: number | undefined = (await inspect()).theme.radius',
        'const cache: string = (await prepareTools()).archive',
        'const output: string = (await build(options)).outputDir',
        'const status: string = await showOnboarding()',
      ].join('\n'),
    )
    execFileSync(
      node,
      [tsc, '--noEmit', '--strict', '--target', 'es2022', '--module', 'nodenext', 'client.mts'],
      { ...opts, stdio: 'inherit' },
    )
    execFileSync(
      node,
      [
        '--input-type=module',
        '-e',
        "import {build,verifyManifest} from 'electron-react-builder';const result=await build({formats:['zip'],output:'release/api'});if (!(await verifyManifest(result.manifest)).count) process.exitCode=1",
      ],
      { ...opts, stdio: 'inherit' },
    )
    assert.ok(
      erb(['analyze', '--manifest', 'release/api/erb-manifest.json']).artifacts.some(
        (/** @type {{role:string}} */ item) => item.role === 'archive',
      ),
    )
    if (process.platform === 'win32' && !useNpm) {
      fixture.erb = { build: { formats: ['dir'], output: 'release/desktop' } }
      await writeFile(join(cwd, 'package.json'), JSON.stringify(fixture))
      await desktop(fixture.build.appId)
      fixture.erb = { installation: { mode: 'custom', script: 'installer/installer.nsi' } }
      await writeFile(join(cwd, 'package.json'), JSON.stringify(fixture))
      const dir = erb(['--dir', '-o', 'release/unpacked'])
      await access(join(dir.appOutDir, 'resources/erb/sdk.cjs'))
      await access(join(dir.appOutDir, 'resources/business.html'))
      assert.equal(await readFile(join(dir.appOutDir, 'resources/business-hook.txt'), 'utf8'), 'afterPack')
      const build = erb(['build', '--win', '--format', 'nsis,zip', '--progress'])
      assert.ok(build.shellBytes > 0 && build.shellBytes <= 768 * 1024)
      assert.ok(build.artifacts.some((/** @type {string} */ file) => file.endsWith('-Setup.exe')))
      assert.ok(build.artifacts.some((/** @type {string} */ file) => file.endsWith('.zip')))
      assert.equal(erb(['verify', '--manifest', build.manifest]).count, build.artifacts.length)
      console.info('外部项目目录构建、NSIS、品牌安装器、ZIP 与清单校验通过')
    }
    console.info(
      (useNpm ? 'npm' : 'pnpm') +
        ' 独立项目命令、配置、预览、TypeScript、ESM、CommonJS、Node API 构建与清单通过',
    )
  }

  try {
    await exercise()
  } finally {
    assert.equal(dirname(await realpath(cwd)), root)
    await rm(cwd, { recursive: true, force: true, maxRetries: 5 })
  }
}

await testPackage(npm, true)
await testPackage(manager, false)
