import { _electron as electron } from 'playwright'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const scratch = await realpath(await mkdtemp(join(tmpdir(), 'erb-desktop-test-')))
const portable = process.argv.includes('--portable')
let app
try {
  const project = resolve('examples', 'office', 'erb.json')
  const file = join(scratch, '演示 工程.erb')
  app = await electron.launch({
    executablePath: portable ? resolve('release', 'studio', 'win-unpacked', 'ERB Studio.exe') : undefined,
    env: { ...process.env, ERB_WORKSPACE: '' },
    args: [...(portable ? [] : ['.']), '--project', project, '--user-data-dir=' + scratch],
    timeout: 20_000,
  })
  const page = await app.firstWindow({ timeout: 10_000 })
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1
  })
  await page.waitForLoadState('domcontentloaded')
  const initial = await page.evaluate(() => window.studio.initial())
  assert.equal(initial.app.appId, 'com.example.erb.office')
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, file)
  assert.equal(await page.evaluate((project) => window.studio.save(project), initial), true)
  assert.deepEqual(await page.evaluate(() => window.studio.open()), initial)
  const record = await page.evaluate(() => window.studio.document('open'))
  assert.equal(record.file, file)
  const edited = { ...initial, app: { ...initial.app, name: '测试工程' } }
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => {
      throw Error('不应再次另存为')
    }
  })
  const saved = await page.evaluate(({ id, p }) => window.studio.write(id, p, false), {
    id: record.id,
    p: edited,
  })
  assert.equal(JSON.parse(await readFile(file, 'utf8')).app.name, '测试工程')
  await writeFile(file, JSON.stringify(initial))
  await assert.rejects(
    page.evaluate(({ id, p }) => window.studio.write(id, p, false), { id: saved.id, p: edited }),
    /外部/,
  )
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), initial)
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  assert.equal(await page.evaluate(() => window.studio.open()), null)
  await assert.rejects(
    page.evaluate(() => window.studio.build({}, 'unsupported')),
    /目标操作系统/,
  )
  if (portable) {
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    }, scratch)
    await assert.rejects(
      page.evaluate((p) => window.studio.build(p, 'win'), initial),
      /ERB_WORKSPACE/,
    )
    await app.evaluate((_, path) => {
      process.env.ERB_WORKSPACE = path
    }, resolve('.'))
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
    })
    assert.equal(await page.evaluate((p) => window.studio.build(p, 'win'), initial), null)
  }
  page.setDefaultTimeout(6_000)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, scratch)
  await page.getByTitle('安装策略', { exact: true }).click()
  await page.getByRole('button', { name: 'NSIS 脚本' }).click()
  await page.getByRole('button', { name: '导出全部脚本' }).click()
  await page.getByText(/已导出至/).waitFor()
  const script = await readFile(join(scratch, 'installer.nsi'), 'utf8')
  for (const name of ['installer.nsi', 'guards.nsh', 'transaction.nsh', 'install.nsh', 'uninstall.nsh']) {
    assert.deepEqual(
      await readFile(join(scratch, name)),
      await readFile(resolve('packages', 'nsis', 'templates', name)),
    )
  }
  await assert.rejects(
    page.evaluate(() => window.installation.exportNsis()),
    /导出失败/,
  )
  await page.locator('.script-controls input').setInputFiles({
    name: 'change.nsi',
    mimeType: 'text/plain',
    buffer: Buffer.from('; custom\n' + script),
  })
  await page.locator('.nsis-source .added').filter({ hasText: 'custom' }).waitFor()
  await page.getByRole('button', { name: '安装与升级' }).click()
  await page.getByLabel('脚本模式').selectOption('managed')
  await page.getByRole('button', { name: '保存策略' }).click()
  await app.evaluate(
    ({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    },
    resolve('examples', 'office'),
  )
  if (process.platform === 'win32') {
    await assert.rejects(
      page.evaluate((p) => window.installation.preflight(p, 'win', 'bogus'), initial),
      /不支持的分发方式/,
    )
    await assert.rejects(
      page.evaluate(() => window.installation.preflight({}, 'win', 'offline')),
      /工程校验失败/,
    )
    await page.getByRole('button', { name: '构建', exact: true }).click()
    await page.getByRole('button', { name: '选择目录并预检' }).click()
    await page.getByRole('button', { name: '确认构建' }).waitFor({ timeout: 30000 })
    await page.getByRole('button', { name: '关闭', exact: true }).last().click()
    await assert.rejects(
      page.evaluate(() => window.installation.build('unknown')),
      /预检已失效/,
    )
  }
  console.log('安装策略、NSIS 预览、差异、导出与预检通过')
  await page.getByRole('button', { name: '流程', exact: true }).click()
  await page.locator('.react-flow__node[data-id=check]').click()
  await page.locator('.wf-port-next select').selectOption('')
  await page.locator('.wf-validation.has-issues').waitFor()
  const output = page.locator('.react-flow__node[data-id=check] .source[data-handleid=next]')
  await output.dragTo(page.locator('.react-flow__node[data-id=install] .target[data-handleid=top]'))
  await page.locator('.wf-validation:not(.has-issues)').waitFor()
  await page.locator('.wf-tools .wf-dialog').click()
  await page.locator('.wf-validation.has-issues').waitFor()
  await page.locator('.wf-delete').click()
  await page.locator('.wf-validation:not(.has-issues)').waitFor()
  console.log('桌面 IPC 与流程图验证通过')
  const other = join(scratch, '视频设计.erb')
  const business = resolve('examples', 'video')
  await app.evaluate(
    ({ dialog }, { file, other, business }) => {
      dialog.showOpenDialog = async (_parent, opts) => ({
        canceled: false,
        filePaths: [opts.properties.includes('openDirectory') ? business : file],
      })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: other })
    },
    { file, other, business },
  )
  await page.getByTitle('打开工程', { exact: true }).click()
  await page.locator('.file-state').filter({ hasText: '演示 工程.erb' }).waitFor()
  await page.getByRole('button', { name: '快速配置' }).click()
  await page.getByLabel('应用名称', { exact: true }).fill('办公工程草稿')
  await page.getByRole('button', { name: '读取 Electron 应用' }).click()
  const id = 'com.example.erb-video-demo'
  await page.locator('.quick-form input[value="' + id + '"]').waitFor()
  await page.getByTitle('保存工程', { exact: true }).click()
  await page.locator('.file-state').filter({ hasText: '文件已载入' }).waitFor()
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), initial, '切换应用不能覆盖原文件')
  assert.equal(JSON.parse(await readFile(other, 'utf8')).app.appId, id)
  assert.ok(await page.getByTitle('撤销', { exact: true }).isDisabled())
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByTitle('打开工程', { exact: true }).click()
  await page.locator('.file-state').filter({ hasText: '演示 工程.erb' }).waitFor()
  assert.equal(await page.getByLabel('应用名称', { exact: true }).inputValue(), '办公工程草稿')
  console.log('快速配置切换应用、另存、撤销隔离和原工程草稿恢复通过')

  const secondDir = await mkdtemp(join(scratch, 'office-'))
  const secondFile = join(secondDir, '分支设计.erb')
  const secondApp = { ...initial.app, name: '同标识分支', version: '7.0.1' }
  await writeFile(
    join(secondDir, 'package.json'),
    JSON.stringify({
      name: 'office-branch',
      productName: secondApp.name,
      version: secondApp.version,
      build: { appId: secondApp.appId },
    }),
  )
  await app.evaluate(
    ({ dialog }, { dir, target }) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target })
    },
    { dir: secondDir, target: secondFile },
  )
  await page.getByRole('button', { name: '读取 Electron 应用' }).click()
  await page.locator('.quick-form input[value="7.0.1"]').waitFor()
  await page.keyboard.press('Control+s')
  await page.locator('.file-state').filter({ hasText: '文件已载入' }).waitFor()
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), initial, '同标识跨目录不得覆盖原工程')
  assert.deepEqual(JSON.parse(await readFile(secondFile, 'utf8')).app, secondApp)
  assert.ok(await page.getByTitle('撤销', { exact: true }).isDisabled())

  const invalid = structuredClone(initial)
  const missing = join(scratch, '缺少扩展.erb')
  Object.assign(
    invalid.flow.nodes.find((n) => n.kind === 'check'),
    { kind: 'action', key: 'unregistered' },
  )
  await writeFile(missing, JSON.stringify(invalid))
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, missing)
  await page.getByTitle('打开工程', { exact: true }).click()
  await page.locator('.file-state').filter({ hasText: '缺少扩展.erb' }).waitFor()
  await page.getByRole('button', { name: '安装选项', exact: true }).click()
  assert.ok(await page.getByRole('button', { name: '交互预览' }).isDisabled())
  assert.ok(await page.getByRole('button', { name: '构建安装包' }).isDisabled())
  await page.locator('.quick-form [role=alert]').filter({ hasText: '请绑定已注册动作' }).waitFor()

  await app.evaluate(
    ({ dialog }, { secondDir, secondFile }) => {
      dialog.showOpenDialog = async (_parent, opts) => ({
        canceled: false,
        filePaths: [opts.properties.includes('openDirectory') ? secondDir : secondFile],
      })
      dialog.showSaveDialog = async () => {
        throw Error('同目录应用应原位保存')
      }
    },
    { secondDir, secondFile },
  )
  await page.getByTitle('打开工程', { exact: true }).click()
  await page.locator('.file-state').filter({ hasText: '分支设计.erb' }).waitFor()
  await page.getByRole('button', { name: '选择应用', exact: true }).click()
  await page.getByLabel('应用名称', { exact: true }).fill('准备重新读取')
  await page.getByRole('button', { name: '读取 Electron 应用' }).click()
  await page.locator('.quick-form input[value="同标识分支"]').waitFor()
  await page.getByLabel('应用名称', { exact: true }).fill('分支原位保存')
  await page.keyboard.press('Control+s')
  await page.locator('.file-state').filter({ hasText: '文件已载入' }).waitFor()
  assert.equal(JSON.parse(await readFile(secondFile, 'utf8')).app.name, '分支原位保存')
  console.log('同标识跨目录另存、同目录原位保存与快速配置未注册动作拦截通过')
} finally {
  try {
    await app?.close()
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 })
  }
}
