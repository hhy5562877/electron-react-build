import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { checkProject, createInstaller, expandProject, loadProject } from './index.ts'
import { localAsset, resolveAssets } from './assets.ts'
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'

const video = 'examples/video/erb.json'

test('本地素材只从项目读取，版本与协议展开为独立工程', async (t) => {
  const root = await mkdtemp(resolve(tmpdir(), 'erb-assets-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(resolve(root, 'assets'))
  await writeFile(resolve(root, 'assets/license.txt'), '示例协议')
  await writeFile(resolve(root, 'assets/logo.png'), '示例协议')
  await writeFile(resolve(root, 'package.json'), JSON.stringify({ version: '3.1.0' }))
  const config = JSON.parse(await readFile('examples/office/erb.json', 'utf8'))
  config.features = { license: './assets/license.txt' }
  const expanded = expandProject(await resolveAssets(config, root))
  assert.equal(expanded.features.license, '示例协议')
  assert.equal(expanded.app.version, '3.1.0')
  await assert.rejects(localAsset(root, './assets/logo.png', 'image'), /图片/)
  await assert.rejects(localAsset(root, './../license.txt', 'license'), /相对路径/)
  await assert.rejects(localAsset(root, './package.json', 'license'), /扩展名/)
})

test('两个应用复用模板，各自持有页面、品牌、应用 ID 及输出目录', async () => {
  const a = await loadProject(video)
  const b = await loadProject('examples/office/erb.json')
  checkProject(a)
  checkProject(b)
  assert.equal(a.template, b.template)
  assert.deepEqual(a.pages, b.pages)
  assert.notEqual(a.pages[0], b.pages[0])
  assert.notEqual(a.app.appId, b.app.appId)
  assert.notEqual(a.brand.primaryColor, b.brand.primaryColor)
  for (const target of ['win', 'linux', 'mac'] as const) {
    for (const [project, projectDir] of [
      [a, 'examples/video'],
      [b, 'examples/office'],
    ] as const) {
      const result = await createInstaller({ project, projectDir, target, dryRun: true })
      assert.deepEqual(result, {
        target,
        arch: target === 'mac' && process.arch === 'arm64' ? 'arm64' : 'x64',
        formats: { win: ['nsis'], linux: ['AppImage'], mac: ['dmg', 'zip'] }[target],
        outputDir: resolve(projectDir, 'release', target),
        artifacts: [],
      })
    }
  }
})

test('精简配置拒绝未锁定模板和无法识别的字段', async () => {
  const data = JSON.parse(await readFile(video, 'utf8'))
  assert.throws(() => expandProject({ ...data, templateVersion: '8.1.0' }), /版本/)
  assert.throws(() => expandProject({ ...data, foo: 1 }), /配置/)
  assert.throws(() => expandProject({ ...data, brand: { logo: '../file' } }), /配置/)
  await assert.rejects(loadProject('app.cjs'), /工程/)
})

test('构建不接受未注册控件、禁用平台或不同版本', async () => {
  const p = await loadProject(video)
  const build = () =>
    createInstaller({ project: p, projectDir: 'examples/video', target: 'win', dryRun: true })
  p.targets = ['macos']
  await assert.rejects(build(), /未启用/)
  p.targets = ['windows']
  p.app.version = '2.3.4'
  await assert.rejects(build(), /版本/)
  p.pages[0].layers[0].type = 'unknown'
  await assert.rejects(build(), /未注册组件/)
})
