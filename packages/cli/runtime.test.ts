import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { initProject } from '../builder/config.ts'
import { studioLaunch } from './runtime.ts'

test('Studio 自动打开应用工程，优先使用该项目的 Electron，不吞掉配置错误', async (t) => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'erb studio-')))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  assert.equal((await studioLaunch({ cwd })).project, undefined)
  const appDir = join(cwd, 'example')
  const electronDir = join(appDir, 'node_modules', 'electron')
  await mkdir(electronDir, { recursive: true })
  const electron = join(electronDir, 'cli.js')
  await writeFile(electron, '')
  const project = await initProject({ cwd: appDir, template: 'enterprise' })
  const auto = await studioLaunch({ cwd: appDir })
  assert.equal(auto.project?.template, 'enterprise')
  assert.equal(auto.electron, electron)
  assert.equal(auto.file, project)
  assert.equal(auto.projectDir, appDir)
  assert.equal(auto.inline, false)
  assert.deepEqual(await studioLaunch({ cwd, project }), auto)
  const pkg = join(appDir, 'package.json')
  await writeFile(
    pkg,
    JSON.stringify({
      erb: { project: { ...auto.project, app: { ...auto.project!.app, name: '内联工程' } } },
    }),
  )
  const inline = await studioLaunch({ cwd: appDir })
  assert.equal(inline.project?.app.name, '内联工程')
  assert.equal(inline.inline, true)
  assert.equal(inline.file, pkg)
  await writeFile(pkg, JSON.stringify({ erb: { project: 'missing.erb' } }))
  await assert.rejects(studioLaunch({ cwd: appDir }), /未找到/)
})
