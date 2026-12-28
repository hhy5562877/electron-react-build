import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, readFile, writeFile, realpath, mkdir, access, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { analyze, doctor, inspect, prepareTools, previewMigration } from './api.ts'
import { createProject } from '../templates/index.ts'

const cli = fileURLToPath(new URL('./index.ts', import.meta.url))
async function fixture(t: import('node:test').TestContext) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'erb-check-')))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const pkg = {
    name: 'report-app',
    version: '1.2.3',
    main: 'main.cjs',
    devDependencies: { electron: '45.6.1' },
    erb: { build: { target: 'win', formats: ['zip'] } },
  }
  await writeFile(join(cwd, 'package.json'), JSON.stringify(pkg))
  await writeFile(join(cwd, 'main.cjs'), '')
  return cwd
}

test('交互式创建选择模板和取消后均遵守文件保存约束', async (t) => {
  const cwd = await fixture(t)
  const args = ['--import', 'tsx', cli, 'init', '--interactive', '--app-dir', cwd]
  const canceled = spawnSync(process.execPath, args, { input: 'modern\n\nn\n', encoding: 'utf8' })
  assert.equal(canceled.status, 1)
  const file = join(cwd, 'erb.json')
  await assert.rejects(access(file))
  const yes = spawnSync(process.execPath, args, { input: 'modern\n\ny\n', encoding: 'utf8' })
  assert.equal(yes.status, 0, yes.stderr)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).template, 'modern')
  const repeat = spawnSync(process.execPath, args, { input: 'skyline\n\ny\n', encoding: 'utf8' })
  assert.equal(repeat.status, 1)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).template, 'modern')
})

test('诊断返回可修复问题，严格模式保留报告，zip 忽略 NSIS 工具链', async (t) => {
  const cwd = await fixture(t)
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', cli, 'doctor', '--app-dir', cwd, '--strict', '--json', '--win', '--format', 'zip'],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 1)
  const report = JSON.parse(result.stdout)
  assert.equal(report.code, 'ERB_DOCTOR_FAILED')
  assert.equal(report.data.ready, false)
  assert.equal(report.data.checks.find((item: { id: string }) => item.id === 'project').status, 'error')
  assert.ok(
    report.data.checks.every((item: { status: string; fix?: string }) => item.status === 'ok' || item.fix),
  )
  assert.equal(report.data.windows, undefined)
})

test('迁移预览保持旧引擎，inspect 使用有效构建设置，analyze 计算重复素材字节', async (t) => {
  const cwd = await fixture(t)
  const project = createProject('modern')
  project.schemaVersion = 1
  project.installation = undefined
  project.app.version = '1.2.3'
  project.brand.logo = project.brand.background = 'data:image/png;base64,YWJj'
  const file = join(cwd, 'erb.json')
  const body = JSON.stringify(project)
  await writeFile(file, body)
  const migration = await previewMigration({ cwd })
  assert.equal(migration.patch.installation?.mode, 'legacy')
  assert.equal(migration.patch.schemaVersion, 2)
  assert.ok(migration.warnings.length)
  const defaults = await inspect({ cwd })
  assert.deepEqual(defaults.formats, ['zip'])
  assert.equal(defaults.installation, undefined)
  assert.equal((await inspect({ cwd, formats: ['nsis'] })).installation?.mode, 'legacy')
  const checks = await doctor({ cwd })
  assert.equal(checks.windows, undefined)
  assert.equal(checks.checks.find((item) => item.id === 'electron')?.status, 'error')
  const report = await analyze({ cwd })
  assert.ok(report.mediaBytes.duplicates >= 3)
  assert.equal(report.playerBytes, 0)
  assert.ok(report.baseBytes <= 250 * 1024 && report.htmlBytes > report.baseBytes)
  assert.equal(await readFile(file, 'utf8'), body)
  await assert.rejects(access(join(cwd, 'release')))
})

test('错误的离线 SDK 导入不会创建或破坏已有缓存', async (t) => {
  const cwd = await fixture(t)
  const invalid = join(cwd, 'invalid.zip')
  await writeFile(invalid, 'bad')
  await assert.rejects(prepareTools({ from: invalid }), /校验失败/)
  const isolated = join(cwd, 'native')
  await mkdir(isolated)
  await writeFile(join(isolated, 'smoke.mjs'), '')
  await copyFile(new URL('../../native/build.mjs', import.meta.url), join(isolated, 'build.mjs'))
  const exercise = [
    "import assert from 'node:assert/strict'",
    "import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'",
    "import {sdkStatus, prepareSdk, cache} from './native/build.mjs'",
    "assert.equal(sdkStatus().state,'missing')",
    'mkdirSync(cache)',
    "writeFileSync(sdkStatus().archive, 'old')",
    "assert.equal(sdkStatus().state,'invalid')",
    "assert.throws(()=>prepareSdk('invalid.zip'),/校验失败/)",
    "assert.equal(readFileSync(sdkStatus().archive,'utf8'),'old')",
  ].join('\n')
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', exercise], {
    cwd,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
})
