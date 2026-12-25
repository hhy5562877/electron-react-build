import test from 'node:test'
import assert from 'node:assert/strict'
import { createProject, templateNames } from './index.ts'
import { reuse, changes } from './reuse.ts'
import { parseProject, bindText, validateProject } from '../schema/index.ts'
import { compileHtml } from '../renderer/compile.ts'

test('19 套模板均可独立序列化和校验', () => {
  assert.equal(Object.keys(templateNames).length, 19)
  assert.equal(createProject().template, 'skyline')
  for (const name of Object.keys(templateNames)) {
    const project = createProject(name)
    assert.deepEqual(validateProject(project), [])
    assert.deepEqual(parseProject(JSON.parse(JSON.stringify(project))), project)
    assert.notEqual(project.pages, createProject(name).pages)
  }
})
test('跨工程替换保留应用身份与品牌，复制单页独立分配标识', () => {
  const a = createProject('modern'),
    b = createProject('enterprise')
  b.app.appId = 'test.other'
  b.brand.primaryColor = '#123abc'
  b.variables.tagline = '品牌文案'
  assert.deepEqual(changes(a, b).pages, ['欢迎页面'])
  const upgraded = reuse(a, b, 'template')
  assert.equal(upgraded.template, 'modern')
  assert.deepEqual(upgraded.app, b.app)
  assert.deepEqual(upgraded.brand, b.brand)
  assert.equal(bindText('{{tagline}}', upgraded), '品牌文案')
  const pages = reuse(a, b, 'page', 'welcome').pages
  assert.equal(pages.length, 7)
  assert.notEqual(pages.at(-1)!.id, 'welcome')
  assert.equal(b.pages.length, 6)
})
test('仅应用样式保留当前工程身份、几何、行为和策略', () => {
  const a = createProject('skyline'),
    b = createProject('orbit')
  const button = a.pages[0].layers.find((l) => l.id === 'primary')!
  Object.assign(button, { x: 50, text: '自定义', action: 'alternate', radius: 0, prop: { key: 'my-action' } })
  a.variables.note = '自定义'
  a.installation = { mode: 'managed', scope: 'machine', rollback: true, allowDowngrade: false }
  const styled = reuse(b, a, 'style')
  assert.equal(styled.brand.primaryColor, b.brand.primaryColor)
  assert.deepEqual(styled.variables, a.variables)
  assert.deepEqual(styled.installation, a.installation)
  assert.deepEqual(styled.flow, a.flow)
  assert.deepEqual(
    styled.pages[0].layers.find((l) => l.id === 'primary'),
    { ...button, radius: 24 },
  )
  assert.equal(button.radius, 0)
  assert.equal(styled.pages[0].layers[0].prop.scene, 'orbit')
})
test('新版模板包括维护和下载页，所有图层位于各自画布内', () => {
  const required = [
    'welcome',
    'options',
    'license',
    'progress',
    'success',
    'error',
    'upgrade',
    'uninstall',
    'uninstalling',
    'uninstalled',
    'download',
    'recovery',
  ]
  for (const id of Object.keys(templateNames)) {
    const project = createProject(id)
    if (project.templateVersion === '2.0.0')
      assert.deepEqual(project.pages.map((p) => p.id).sort(), required.slice().sort())
    for (const page of project.pages)
      for (const l of page.layers)
        assert.ok(
          l.x >= 0 && l.y >= 0 && l.x + l.w <= project.width && l.y + l.h <= project.height,
          id + '/' + page.id + '/' + l.id,
        )
  }
})
test('只升级更高版本组件组，拒绝缺目标页面的流程', () => {
  const a = createProject(),
    b = createProject()
  a.library = [{ name: '品牌按钮', version: 2, layers: a.pages[0].layers }]
  b.library = [{ name: '品牌按钮', version: 1, layers: [] }]
  assert.equal(reuse(a, b, 'library').library[0].version, 2)
  assert.equal(reuse(b, a, 'library').library[0].version, 2)
  b.pages.shift()
  assert.throws(() => reuse(a, b, 'flow'))
})
test('不接受未知版本、命令、重复标识和外部素材', () => {
  const p = createProject()
  assert.throws(() => parseProject({ ...p, schemaVersion: 11 }))
  assert.throws(() => parseProject({ ...p, command: 'external' }))
  assert.throws(() => parseProject({ ...p, pages: [p.pages[0], ...p.pages] }))
  assert.throws(() => parseProject({ ...p, brand: { ...p.brand, logo: 'https://example.invalid/logo.png' } }))
})
test('离线成品中的工程内容不能跳出 JSON 脚本元素', async () => {
  const p = createProject()
  p.variables.tagline = '</script><img src=x>'
  const html = await compileHtml(p, 'preview')
  assert.ok(!html.includes(p.variables.tagline))
  assert.ok(!html.includes('script src='))
  assert.equal(
    JSON.parse(html.match(/id="data">(.+?)<\/script>/s)![1]).variables.tagline,
    p.variables.tagline,
  )
})
