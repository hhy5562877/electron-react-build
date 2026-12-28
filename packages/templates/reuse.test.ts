import test from 'node:test'
import assert from 'node:assert/strict'
import { createProject, templateNames, applyTemplate } from './index.ts'
import { reuse, changes, reuseReport } from './reuse.ts'
import { resolveTheme } from './theme.ts'
import { visualIssues } from '../editor/visual.ts'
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
test('换肤不迁移 v1 或覆盖 v2 的安装策略、品牌和应用身份', () => {
  for (const schemaVersion of [1, 2] as const) {
    const project = createProject('modern')
    project.schemaVersion = schemaVersion
    if (schemaVersion === 2)
      project.installation = {
        mode: 'custom',
        scope: 'machine',
        script: 'scripts/custom.nsi',
        rollback: false,
        allowDowngrade: true,
      }
    project.app.appId = 'test.production'
    project.brand.primaryColor = '#123456'
    for (const id of Object.keys(templateNames)) {
      const result = parseProject(applyTemplate(id, project))
      assert.equal(result.schemaVersion, schemaVersion, id)
      assert.equal(result.template, id)
      for (const key of ['installation', 'app', 'features', 'brand', 'targets'] as const)
        assert.deepEqual(result[key], project[key], id + '/' + key)
    }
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
test('主题复用保留局部覆盖，视觉检查可定位隐藏操作和越界', () => {
  const a = createProject(),
    b = createProject('modern')
  a.theme = { font: 'arial', radius: 18, shadow: true, animation: 'fade', spacing: 6 }
  const p = reuse(a, b, 'theme')
  assert.deepEqual(p.theme, a.theme)
  assert.deepEqual(p.pages, b.pages)
  const cta = p.pages[0].layers.find((l) => l.id === 'primary')!
  assert.equal(resolveTheme(cta, p).radius, 18)
  cta.prop.theme = 'local'
  assert.equal(resolveTheme(cta, p).radius, cta.radius)
  cta.x = -20
  cta.action = 'none'
  cta.fill = cta.color
  p.pages[0].layers.find((l) => l.id === 'link')!.hidden = true
  const issues = visualIssues(p).filter((i) => i.page === 'welcome')
  for (const item of ['超出画布', '没有绑定', '对比度偏低', '缺少可用'])
    assert.ok(issues.some((i) => i.message.includes(item)))
})
test('零匹配和组件冲突在复用前说明，目标工程保持原样', () => {
  const a = createProject(),
    b = createProject('modern')
  a.pages.forEach((page) => (page.id = 'other-' + page.id))
  assert.equal(reuseReport(a, b, 'style').blocked, true)
  assert.throws(() => reuse(a, b, 'style'), /匹配/)
  a.library = [{ name: '已有组件', version: 1, layers: [] }]
  b.library = [{ name: '已有组件', version: 2, layers: [] }]
  const report = reuseReport(a, b, 'library')
  assert.equal(report.blocked, true)
  assert.match(report.skipped[0], /v2/)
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
