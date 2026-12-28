import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
  copyFile,
  readdir,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'
import electron from 'electron'

const { name, version } = JSON.parse(await readFile('package.json', 'utf8'))
const source = resolve('release/cli', name + '-' + version + '.tgz')
const output = resolve('release/tools')
const filename = 'erb-tools-' + version + '-' + process.platform + '-' + process.arch + '.tgz'
const prefix = dirname(process.execPath)
const npm = ['node_modules', '../lib/node_modules', '../share/nodejs']
  .map((base) => join(prefix, base, 'npm/bin/npm-cli.js'))
  .find((path) => existsSync(path))
assert.ok(npm, '请使用带 npm 的 Node.js 24')
const root = await realpath(tmpdir())
const work = await mkdtemp(join(root, 'erb tools-'))
const opts = { windowsHide: true, timeout: 300000, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }

async function pack() {
  const sourceDir = join(work, 'source')
  await mkdir(sourceDir)
  await writeFile(join(sourceDir, 'package.json'), '{"private":true}')
  await copyFile(source, join(sourceDir, 'cli.tgz'))
  execFileSync(
    process.execPath,
    [npm, 'install', './cli.tgz', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'],
    { ...opts, cwd: sourceDir, stdio: 'inherit' },
  )
  const staging = join(work, 'staging')
  const modules = join(sourceDir, 'node_modules')
  await rename(join(modules, name), staging)
  await rename(modules, join(staging, 'node_modules'))
  const manifest = join(staging, 'package.json')
  const pkg = JSON.parse(await readFile(manifest, 'utf8'))
  assert.equal(pkg.name, name)
  assert.equal(pkg.version, version)
  pkg.os = [process.platform]
  pkg.cpu = [process.arch]
  pkg.private = true
  pkg.bundleDependencies = Object.keys(pkg.dependencies)
  delete pkg.devDependencies
  delete pkg.scripts
  await writeFile(manifest, JSON.stringify(pkg, null, 2) + '\n')
  const [result] = JSON.parse(
    execFileSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', work], {
      ...opts,
      cwd: staging,
    }),
  )
  for (const dep of pkg.bundleDependencies) assert.ok(result.bundled.includes(dep), '缺少运行依赖 ' + dep)
  const bundle = join(work, result.filename)
  const data = await readFile(bundle)
  assert.ok(data.length <= 128 * 1024 * 1024)
  const digest = createHash('sha256').update(data).digest('hex')
  return { bundle, digest }
}

async function verify(bundle, digest) {
  const user = join(work, 'profile')
  const cache = join(work, 'npm-empty')
  await mkdir(user)
  await mkdir(cache)
  const entry = join(work, 'desktop.cjs')
  await build({
    entryPoints: ['apps/desktop/toolset.ts'],
    outfile: entry,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    bundle: true,
    external: ['electron'],
    footer: {
      js: [
        'const api=module.exports',
        "const desktop=require('electron')",
        "const strict=require('node:assert/strict')",
        'desktop.app.whenReady().then(async()=>{',
        'desktop.dialog.showOpenDialog=async()=>({filePaths:[process.env.ERB_ARCHIVE],canceled:false})',
        "await strict.rejects(api.prepare(null,'import','0'.repeat(64)),/校验失败/)",
        "strict.equal(await api.prepare(null,'import',process.env.ERB_HASH),process.env.ERB_VERSION)",
        "strict.equal(await api.prepare(null,'import',process.env.ERB_HASH),process.env.ERB_VERSION)",
        'strict.equal(await api.resolveTools(process.env.ERB_FIXTURE),process.env.ERB_CLI_ROOT)',
        'desktop.app.exit(0)',
        '}).catch(e=>{console.error(e);desktop.app.exit(1)})',
      ].join('\n'),
    },
  })
  const fixture = join(work, 'fixture')
  // 模拟业务项目中仍然安装旧版工具，确保按需回退到新导入的工具。
  await mkdir(join(fixture, 'node_modules', name), { recursive: true })
  await writeFile(
    join(fixture, 'node_modules', name, 'package.json'),
    JSON.stringify({ name, version: '0.0.1' }),
  )
  const cliRoot = join(user, 'tools', version, 'node_modules', name)
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => !/^npm_config_|^ERB_WORKSPACE$|^ELECTRON_RUN_AS_NODE$/i.test(key),
      ),
    ),
    npm_config_cache: cache,
    npm_config_offline: 'true',
    npm_config_registry: 'http://127.0.0.1:1/',
    ERB_ARCHIVE: bundle,
    ERB_HASH: digest,
    ERB_VERSION: version,
    ERB_FIXTURE: fixture,
    ERB_CLI_ROOT: cliRoot,
  }
  assert.deepEqual(await readdir(cache), [])
  execFileSync(electron, [entry, '--user-data-dir=' + user], { ...opts, cwd: work, env, stdio: 'inherit' })
  const cli = join(cliRoot, 'lib/cli/index.js')
  const run = (...args) =>
    JSON.parse(execFileSync(process.execPath, [cli, ...args, '--json'], { ...opts, cwd: fixture, env })).data
  assert.equal(run('--version').version, version)
  assert.ok(run('templates', 'list').templates.some((t) => t.id === 'skyline'))
  const preview = run('templates', 'preview', 'skyline')
  assert.ok((await readFile(preview.output, 'utf8')).includes('id="root"'))
  console.info('空 npm 缓存通过离线导入、摘要拒绝、版本回退、重复导入及预览')
}

async function publish(file, data) {
  const temporary = join(output, '.' + randomUUID() + '.tmp')
  try {
    await writeFile(temporary, data, { flag: 'wx' })
    await rename(temporary, join(output, file))
  } finally {
    await rm(temporary, { force: true })
  }
}

try {
  const { bundle, digest } = await pack()
  await verify(bundle, digest)
  await mkdir(output, { recursive: true })
  assert.equal(await realpath(output), output)
  await publish(filename, await readFile(bundle))
  await publish(filename + '.sha256', digest + '  ' + filename + '\n')
  console.info(join(output, filename), digest)
} finally {
  assert.equal(dirname(await realpath(work)), root)
  await rm(work, { recursive: true, force: true, maxRetries: 4 })
}
