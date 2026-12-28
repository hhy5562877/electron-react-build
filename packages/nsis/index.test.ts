import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { link, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProject } from '../templates/index.ts'
import { exportNsis, resolveNsis, stageNsis } from './index.ts'

async function fixture(run: (dir: string) => Promise<void>) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'erb-plan-')))
  try {
    await run(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('旧工程保留默认脚本，托管模式拒绝无效的 Windows 版本', async () => {
  const project = createProject()
  project.schemaVersion = 1
  delete project.installation
  assert.equal((await resolveNsis(project, '.')).mode, 'legacy')
  project.schemaVersion = 2
  assert.equal((await resolveNsis(project, '.')).mode, 'managed')
  for (const version of ['1.0.0-beta', '1.0.65536', '1.00.2']) {
    project.app.version = version
    await assert.rejects(resolveNsis(project, '.'), /版本号/)
  }
})

test('扩展脚本必须位于应用目录，禁止协议、扩展名冲突或预处理器指令', async () => {
  const project = createProject('skyline')
  const base = { mode: 'managed', scope: 'user', rollback: true, allowDowngrade: false } as const
  for (const protocols of [['https'], ['myapp', 'myapp'], ['$0'], ['${EVIL}']]) {
    project.installation = { ...base, protocols }
    await assert.rejects(resolveNsis(project, '.'), /协议/)
  }
  for (const fileExtensions of [['.txt'], ['exe'], ['ab', 'ab'], ['cmd']]) {
    project.installation = { ...base, fileExtensions }
    await assert.rejects(resolveNsis(project, '.'), /扩展名/)
  }
  for (const hooks of ['../hooks.nsh', 'installer.nsi', 'missing.nsh']) {
    project.installation = { ...base, hooks }
    await assert.rejects(resolveNsis(project, '.'), /脚本/)
  }
  project.installation = { ...base, mode: 'legacy', requires: ['webview2'] }
  await assert.rejects(resolveNsis(project, '.'), /旧版/)
})

test('全机脚本不包含 WebView 卸载程序，配置拒绝预处理器表达式', async () => {
  await fixture(async (dir) => {
    const project = createProject()
    project.installation = { mode: 'managed', scope: 'machine', allowDowngrade: false, rollback: true }
    const plan = await resolveNsis(project, dir)
    await assert.rejects(stageNsis(plan, dir, 'x"\n!system'), /路径/)
    await assert.rejects(stageNsis(plan, dir, '${NSISDIR}.nsh'), /路径/)
    const file = await stageNsis(plan, dir, undefined, 'uninstall.exe')
    const source = await readFile(file, 'utf8')
    assert.match(source, /ERB_ROLLBACK/)
    assert.doesNotMatch(source, /ERB_ALLOW_DOWNGRADE|ERB_UNINSTALL_UI/)
  })
})

test('导出完整脚本且拒绝覆盖，自管入口限定项目内普通文件', async () => {
  await fixture(async (dir) => {
    const project = createProject()
    const destination = join(dir, '脚本')
    const files = await exportNsis(destination)
    assert.equal(files.length, 5)
    await assert.rejects(exportNsis(destination), /同名文件/)
    project.installation = {
      mode: 'custom',
      scope: 'user',
      script: '脚本/installer.nsi',
      allowDowngrade: false,
      rollback: true,
    }
    assert.equal((await resolveNsis(project, dir)).script, files[0])
    await link(files[0], join(dir, 'hard.nsi'))
    for (const script of ['../a.nsi', '/a.nsi', 'missing.nsi', 'hard.nsi', '脚本/guards.nsh']) {
      project.installation.script = script
      await assert.rejects(resolveNsis(project, dir))
    }
  })
})
