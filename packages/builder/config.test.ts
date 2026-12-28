import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { initProject, resolveConfig } from './config.ts'
import { application } from './project.ts'

const app = {
  name: 'example-app',
  version: '2.1.0',
  build: { productName: '示例工具', appId: 'org.example.test' },
  main: 'main.cjs',
  devDependencies: { electron: '45.6.1' },
}

async function fixture(t: TestContext) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'erb-config-')))
  t.after(() => rm(cwd, { force: true, recursive: true }))
  const save = (data: unknown, file = 'package.json') => writeFile(join(cwd, file), JSON.stringify(data))
  return { cwd, save }
}

test('初始化使用业务标识和品牌，精简配置跟随版本，不覆盖已有文件', async (t) => {
  const { cwd, save } = await fixture(t)
  await save(app)
  const file = await initProject({ cwd, template: 'enterprise' })
  assert.equal(file, join(cwd, 'erb.json'))
  const original = await readFile(file, 'utf8')
  assert.equal(JSON.parse(original).app.versionSource, 'package.json')
  await assert.rejects(initProject({ cwd }), { code: 'EEXIST' })
  assert.equal(await readFile(file, 'utf8'), original)
  await save({ ...app, version: '2.2.0' })
  const { project, projectDir } = await resolveConfig({ cwd })
  assert.equal(projectDir, cwd)
  assert.equal(project.template, 'enterprise')
  assert.deepEqual(project.app, { name: '示例工具', appId: 'org.example.test', version: '2.2.0' })
})

test('无应用清单时仍能初始化和读取完整设计工程', async (t) => {
  const { cwd } = await fixture(t)
  await assert.rejects(resolveConfig({ cwd }), /erb init/)
  const file = await initProject({ cwd })
  assert.ok(JSON.parse(await readFile(file, 'utf8')).pages)
  const result = await resolveConfig({ cwd })
  assert.equal(result.file, file)
  assert.deepEqual(result.build, {})
})

test('多级设计模板按版本继承，产品局部覆盖，精简工程与内联配置一致', async (t) => {
  const { cwd, save } = await fixture(t)
  const base = {
    version: '1.0.0',
    template: 'enterprise',
    templateVersion: '1.0.0',
    brand: { primaryColor: '#336699' },
    theme: { spacing: 6, radius: 10, shadow: true },
  }
  await mkdir(join(cwd, 'design'))
  await save(base, 'design/base.json')
  await save(
    {
      version: '3.0.0',
      extends: { file: './base.json', version: '1.0.0' },
      theme: { spacing: 8 },
    },
    'design/product.json',
  )
  const child = {
    schemaVersion: 1,
    extends: { file: './design/product.json', version: '3.0.0' },
    app: { name: '旧产品', appId: app.build.appId, versionSource: 'package.json' },
    theme: { radius: 0, shadow: false },
  }
  await save(app)
  await save(child, 'erb.json')
  const { project } = await resolveConfig({ cwd })
  assert.equal(project.schemaVersion, 1)
  assert.equal(project.installation, undefined)
  assert.equal(project.template, 'enterprise')
  assert.equal(project.app.appId, app.build.appId)
  assert.equal(project.app.version, app.version)
  assert.equal(project.brand.primaryColor, '#336699')
  assert.deepEqual(project.theme, { spacing: 8, radius: 0, shadow: false })
  assert.ok(!('extends' in project))
  await save({ ...app, erb: { project: child } })
  assert.deepEqual((await resolveConfig({ cwd })).project, project)
  await save({ ...base, brand: { primaryColor: '#224466' } }, 'design/base.json')
  assert.equal((await resolveConfig({ cwd })).project.brand.primaryColor, '#224466')
  assert.equal(project.brand.primaryColor, '#336699')
  await save({ ...base, version: '2.0.0' }, 'design/base.json')
  await assert.rejects(resolveConfig({ cwd }), /base.json.*1\.0\.0.*2\.0\.0/)
})

test('模板加载拒绝循环、越界、链接、隐式版本切换以及安装策略注入', async (t) => {
  const { cwd, save } = await fixture(t)
  const ref = { file: './base.json', version: '1.0.0' }
  const child = {
    schemaVersion: 2,
    template: 'modern',
    templateVersion: '1.0.0',
    app: { name: '产品', appId: app.build.appId, version: '1.0.0' },
    extends: ref,
  }
  await mkdir(join(cwd, 'app'))
  const read = () => resolveConfig({ cwd: join(cwd, 'app') })
  await save(child, 'app/erb.json')
  for (const bad of [
    { extends: ref },
    { installation: { mode: 'legacy' } },
    { template: 'modern' },
    { theme: { radius: -1 } },
  ]) {
    await save({ version: ref.version, ...bad }, 'app/base.json')
    await assert.rejects(read(), /模板/)
  }
  await save({ version: ref.version }, 'base.json')
  await symlink(cwd, join(cwd, 'app', 'link'), 'junction')
  for (const file of ['./../base.json', './link/base.json', 'https://example.invalid/template.json']) {
    await save({ ...child, extends: { ...ref, file } }, 'app/erb.json')
    await assert.rejects(read(), /模板/)
  }
})

test('缺省标识取自应用包名，无效应用元数据不会留下工程文件', async (t) => {
  const { cwd, save } = await fixture(t)
  for (const invalid of [{ name: 'aux' }, { version: 'bad' }, { build: { appId: '-test.app' } }]) {
    await save({ ...app, ...invalid })
    await assert.rejects(initProject({ cwd }), /应用名称/)
  }
  await save({ ...app, build: undefined, productName: '应用名称' })
  await initProject({ cwd })
  const { project } = await resolveConfig({ cwd })
  assert.equal(project.app.name, '应用名称')
  assert.equal(project.app.appId, 'com.example.example-app')
})

test('内联配置从应用目录解析协议、版本、构建参数和可选组件', async (t) => {
  const { cwd, save } = await fixture(t)
  const build = { target: 'win', arch: 'x64', formats: ['nsis', 'zip'], output: 'artifacts/win' }
  const project = {
    schemaVersion: 1,
    template: 'modern',
    templateVersion: '1.0.0',
    app: { name: '内联应用', appId: app.build.appId, versionSource: 'package.json' },
    features: { license: './terms.txt' },
  }
  const components = [{ id: 'data', label: '样本', file: 'optional/data.txt', selected: true }]
  await save({ ...app, erb: { project, build, components } })
  await writeFile(join(cwd, 'main.cjs'), '')
  await writeFile(join(cwd, 'terms.txt'), '示例协议')
  await assert.rejects(initProject({ cwd }), /已配置/)
  const resolved = await resolveConfig({ cwd })
  assert.equal(resolved.file, join(cwd, 'package.json'))
  assert.equal(resolved.project.features.license, '示例协议')
  assert.equal(resolved.project.app.version, app.version)
  assert.deepEqual(resolved.build, build)
  assert.deepEqual((await application(cwd, resolved.project)).components, components)
})

test('包内路径相对应用解析，显式工程文件以工作目录为准并保留应用构建参数', async (t) => {
  const { cwd, save } = await fixture(t)
  await mkdir(join(cwd, 'app'))
  await save(app, 'app/package.json')
  const appDir = 'app'
  const one = await initProject({ cwd, appDir, project: 'app/design/one.erb' })
  const two = await initProject({ cwd, appDir, project: 'external/two.json', template: 'minimal' })
  const build = { target: 'linux' }
  await save({ ...app, erb: { project: './design/one.erb', build } }, 'app/package.json')
  assert.equal((await resolveConfig({ cwd, appDir })).file, one)
  const resolved = await resolveConfig({ cwd, appDir, project: 'external/two.json' })
  assert.equal(resolved.file, two)
  assert.equal(resolved.project.template, 'minimal')
  assert.equal(resolved.project.app.appId, app.build.appId)
  assert.equal(resolved.projectDir, join(cwd, 'app'))
  assert.deepEqual(resolved.build, build)
})

test('拒绝越界、链接、冲突与未知配置字段', async (t) => {
  const { cwd, save } = await fixture(t)
  await mkdir(join(cwd, 'app'))
  await mkdir(join(cwd, 'sibling'))
  await initProject({ cwd, project: 'sibling/app.erb' })
  await symlink(join(cwd, 'sibling'), join(cwd, 'app', 'linked'), 'junction')
  for (const project of [
    '../sibling/app.erb',
    'linked/app.erb',
    '/other.json',
    'C:\\outside.erb',
    'app.js',
  ]) {
    await save({ erb: { project } }, 'app/package.json')
    await assert.rejects(resolveConfig({ cwd, appDir: 'app' }), /路径|链接|工程/)
  }
  await initProject({ cwd })
  for (const build of [{ arch: 'ia32' }, { typo: 'a' }, { formats: ['bad'] }, { output: '../other' }]) {
    await save({ erb: { build } })
    await assert.rejects(resolveConfig({ cwd }))
  }
  await assert.rejects(initProject({ cwd, project: 'package.json' }), /工程/)
})
