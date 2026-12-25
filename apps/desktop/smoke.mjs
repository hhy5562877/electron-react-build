import { _electron as electron } from 'playwright'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const scratch = await mkdtemp(join(tmpdir(), 'erb-desktop-test-'))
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
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  assert.equal(await page.evaluate(() => window.studio.open()), null)
  await assert.rejects(
    page.evaluate(() => window.studio.build({}, 'unsupported')),
    /目标操作系统/,
  )
  if (portable) {
    await assert.rejects(
      page.evaluate((p) => window.studio.build(p, 'win'), initial),
      /ERB_WORKSPACE/,
    )
    await app.evaluate((_, path) => {
      process.env.ERB_WORKSPACE = path
    }, resolve('.'))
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
} finally {
  try {
    await app?.close()
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 })
  }
}
