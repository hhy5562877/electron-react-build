import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  access,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { _electron as electron } from 'playwright'

const platform = process.platform
const cli = JSON.parse(await readFile('package.json', 'utf8'))
const root = await realpath(tmpdir())
const work = await mkdtemp(join(root, 'erb-distribution-'))
const run = (command, args, options) =>
  execFileSync(command, args, { timeout: 120000, windowsHide: true, ...options })
async function one(dir, suffix) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(suffix))
  assert.equal(files.length, 1, '请保留一个 ' + suffix + ' 产物')
  return join(dir, files[0])
}
async function macBinary(folder) {
  const app = await one(folder, '.app')
  const executable = run(
    '/usr/libexec/PlistBuddy',
    ['-c', 'Print :CFBundleExecutable', join(app, 'Contents', 'Info.plist')],
    { encoding: 'utf8' },
  ).trim()
  assert.equal(basename(executable), executable)
  return join(app, 'Contents', 'MacOS', executable)
}
async function open(file, profile, exercise) {
  console.log('启动窗口', basename(file), profile)
  const app = await electron.launch({
    executablePath: file,
    args: ['--user-data-dir=' + join(work, profile)],
    timeout: 45000,
  })
  try {
    app.context().setDefaultTimeout(20000)
    const page = await app.firstWindow({ timeout: 20000 })
    await page.waitForLoadState('domcontentloaded')
    console.log('已载入窗口', basename(page.url()))
    await exercise(app, page)
  } finally {
    await app.close()
  }
}
async function studio() {
  const parent = 'release/studio'
  const candidates = (await readdir(parent)).filter(
    (f) =>
      f.startsWith('candidate-' + platform + '-' + process.arch + '-') &&
      (!process.argv[2] || f === basename(process.argv[2])),
  )
  const output = join(parent, candidates.length === 1 ? candidates[0] : '')
  assert.equal(candidates.length, 1, '请在独立的发行目录中验证一个候选版本')
  const manifest = JSON.parse(await readFile(join(output, 'studio-manifest.json'), 'utf8'))
  assert.equal(manifest.platform, platform)
  assert.equal(manifest.arch, process.arch)
  assert.equal(manifest.version, cli.version)
  assert.equal(manifest.artifacts.length, platform === 'win32' ? 1 : 2)
  for (const a of manifest.artifacts) {
    assert.equal(a.name, basename(a.name))
    const file = join(output, a.name)
    const hash = createHash('sha256')
    for await (const part of createReadStream(file)) hash.update(part)
    assert.equal(hash.digest('hex'), a.sha256)
    assert.equal((await stat(file)).size, a.size)
  }
  const dir = join(work, 'studio')
  await mkdir(dir)
  let file
  if (platform === 'win32') {
    run('tar.exe', ['-xf', await one(output, '.zip'), '-C', dir])
    file = join(dir, 'ERB Studio.exe')
    if (process.env.ERB_REQUIRE_SIGNATURE === '1')
      run(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "if ((Get-AuthenticodeSignature -LiteralPath './ERB Studio.exe').Status -ne 'Valid') { exit 1 }",
        ],
        { cwd: dir },
      )
  } else if (platform === 'darwin') {
    run('ditto', ['-x', '-k', await one(output, '.zip'), dir])
    file = await macBinary(dir)
    if (process.env.ERB_REQUIRE_SIGNATURE === '1') {
      const app = await one(dir, '.app')
      run('codesign', ['--verify', '--deep', '--strict', app])
      run('spctl', ['--assess', '--type', 'execute', app])
    }
  } else {
    run('dpkg-deb', ['--extract', await one(output, '.deb'), dir])
    const installed = await one(join(dir, 'opt'), '')
    file = join(installed, 'erb-studio')
  }
  const resources =
    platform === 'darwin' ? join(dirname(file), '../Resources') : join(dirname(file), 'resources')
  const notices = await readFile(join(resources, 'THIRD-PARTY-NOTICES.txt'), 'utf8')
  for (const pkg of ['electron@', 'react@', 'react-moveable@', 'zod@']) assert.ok(notices.includes(pkg))
  for (const name of ['LICENSE.electron.txt', 'LICENSES.chromium.html']) {
    const path = join(platform === 'darwin' ? resources : dirname(file), name)
    assert.ok((await stat(path)).size > 0, name + ' 为空')
  }
  await open(file, 'designer', async (app, page) => {
    assert.equal(await app.evaluate(({ app }) => app.getVersion()), cli.version)
    await page
      .locator('.paper canvas, .quick-preview canvas, .app canvas')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 })
    await page.screenshot({ path: join(output, 'studio.png') })
  })
  console.log('Studio 发行包解压、体积、哈希、许可及真实窗口通过')
}
async function exerciseOnboarding(file, profile) {
  await open(file, profile, async (app, page) => {
    assert.equal(await app.evaluate(({ app }) => app.getVersion()), '1.0.0')
    await page.getByRole('checkbox').check()
    const [next] = await Promise.all([
      app.waitForEvent('window', { timeout: 20000 }),
      page.getByRole('button', { name: '开始使用' }).click(),
    ])
    await next.getByRole('heading', { name: '光帧视频' }).waitFor({ timeout: 20000 })
  })
  await checkInstalled(file, profile, '1.0.0')
}

async function checkInstalled(file, profile, version) {
  await open(file, profile, async (app, page) => {
    assert.equal(await app.evaluate(({ app }) => app.getVersion()), version)
    await page.getByRole('heading', { name: '光帧视频' }).waitFor({ timeout: 10000 })
  })
}

// 仅在一次性 GitHub Ubuntu 节点操作系统包，禁止替换机器原有应用。
async function systemDeb(upgrade) {
  assert.equal(platform, 'linux')
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.ERB_HOSTED_RUNNER, 'github-hosted')
  const id = 'erb-video-demo'
  const executable = '/usr/bin/' + id
  const query = () => spawnSync('dpkg-query', ['-W', '-f=${Status} ${Version}', id], { encoding: 'utf8' })
  const field = (file, key) => run('dpkg-deb', ['-f', file, key], { encoding: 'utf8' }).trim()
  const original = await realpath(await one('examples/video/release/linux', '.deb'))
  const versions = [
    [original, '1.0.0'],
    [upgrade, '1.0.1'],
  ]
  for (const [file, version] of versions) {
    assert.equal(field(file, 'Package'), id)
    assert.equal(field(file, 'Version'), version)
    assert.equal(field(file, 'Architecture'), process.arch === 'arm64' ? 'arm64' : 'amd64')
  }
  assert.equal(query().status, 1, '系统中已有示例包或查询失败')
  await assert.rejects(lstat(executable), { code: 'ENOENT' })
  const sudo = (...args) => run('sudo', ['-n', ...args], { stdio: 'inherit', timeout: 240000 })
  let binary
  try {
    for (const [file, version] of versions) {
      sudo('apt-get', 'install', '--no-install-recommends', '--no-remove', '-y', file)
      assert.equal(query().stdout, 'install ok installed ' + version)
      binary = await realpath(executable)
      assert.ok(binary.startsWith('/opt/') && basename(binary) === id)
      if (version === '1.0.0') await exerciseOnboarding(binary, 'deb')
      else await checkInstalled(binary, 'deb', version)
    }
  } finally {
    if (query().status === 0) sudo('dpkg', '--purge', id)
  }
  assert.equal(query().status, 1)
  for (const path of [binary, executable]) await assert.rejects(lstat(path), { code: 'ENOENT' })
  console.log('DEB 系统安装、首次引导、重复启动、升级至 1.0.1 和卸载通过')
}

async function onboarding() {
  const dir = join(work, 'application')
  await mkdir(dir)
  let file
  if (platform === 'darwin') {
    const mount = join(work, 'mount')
    await mkdir(mount)
    run('hdiutil', [
      'attach',
      await one('examples/video/release/mac', '.dmg'),
      '-mountpoint',
      mount,
      '-nobrowse',
      '-readonly',
    ])
    try {
      const bundle = await one(mount, '.app')
      run('ditto', [bundle, join(dir, basename(bundle))])
    } finally {
      run('hdiutil', ['detach', mount])
    }
    file = await macBinary(dir)
  } else {
    const image = await realpath(await one('examples/video/release/linux', '.AppImage'))
    run(image, ['--appimage-extract'], { cwd: dir, maxBuffer: 8 * 1024 * 1024 })
    file = join(dir, 'squashfs-root', 'erb-video-demo')
  }
  await exerciseOnboarding(file, 'video')
  const fixture = join(work, 'fixture')
  await mkdir(fixture)
  for (const filename of ['main.cjs', 'index.html', 'package.json', 'erb.json']) {
    const data = await readFile(join('examples/video', filename), 'utf8')
    if (filename.endsWith('.json')) {
      const config = JSON.parse(data)
      if (filename === 'erb.json') config.app.version = '1.0.1'
      else config.version = '1.0.1'
      await writeFile(join(fixture, filename), JSON.stringify(config))
    } else
      await writeFile(
        join(fixture, filename),
        filename === 'index.html' ? data.replace('v1.0.0', 'v1.0.1') : data,
      )
  }
  const { build } = await import('../lib/cli/api.js')
  const deb = platform === 'linux' && process.env.ERB_TEST_SYSTEM_DEB === '1'
  const upgraded = await build({
    appDir: fixture,
    project: join(fixture, 'erb.json'),
    formats: [deb ? 'deb' : 'dir'],
  })
  assert.equal(upgraded.arch, process.arch)
  assert.ok(upgraded.appOutDir)
  await rm(dir, { recursive: true })
  await cp(upgraded.appOutDir, dir, { recursive: true, verbatimSymlinks: true })
  const replaced = platform === 'darwin' ? await macBinary(dir) : join(dir, 'erb-video-demo')
  await checkInstalled(replaced, 'video', '1.0.1')
  await rm(dir, { recursive: true })
  await assert.rejects(access(replaced), { code: 'ENOENT' })
  console.log('示例首次引导、重复启动、升级到 1.0.1 后跳过引导和移除通过')
  if (deb) await systemDeb(await one(upgraded.outputDir, '.deb'))
}
try {
  await studio()
  if (platform !== 'win32') await onboarding()
} finally {
  if (dirname(await realpath(work)) === root) await rm(work, { recursive: true, force: true, maxRetries: 3 })
}
