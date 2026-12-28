import { chromium } from 'playwright'
import { createProject } from '../packages/templates/index.ts'
import { compileHtml } from '../packages/renderer/compile.ts'
import { mkdir, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const project = createProject()
const errors = []
try {
  await mkdir('out', { recursive: true })
  for (const mode of ['windows', 'onboarding']) {
    const file = 'out/' + mode + '.html'
    await writeFile(file, await compileHtml(project, mode))
    const page = await browser.newPage({ viewport: { width: 720, height: 460 } })
    page.setDefaultTimeout(5000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 120))
    })
    await page.addInitScript(() => {
      window.commands = []
      const bridge = new EventTarget()
      bridge.postMessage = (cmd) => {
        window.commands.push(cmd)
        const data = {
          type: 'state',
          operation: Number(cmd.match(/^#(\d+)/)?.[1] ?? 0),
          phase: cmd.includes('install') ? 'success' : cmd.endsWith('check') ? 'checked' : 'ready',
          path: 'D:/Example',
          freeMB: 4096,
          components: [{ id: 'samples', label: '示例文件', selected: true }],
        }
        setTimeout(() => bridge.dispatchEvent(new MessageEvent('message', { data })), 10)
      }
      Object.defineProperty(window.chrome, 'webview', { value: bridge })
      window.erbOnboarding = {
        done: () => window.commands.push('done'),
        dismiss: () => window.commands.push('dismiss'),
      }
    })
    await page.goto(pathToFileURL(file).href)
    await page.getByText('云屿网盘', { exact: true }).waitFor()
    await page.waitForTimeout(340)
    await page.screenshot({ path: 'out/' + mode + '.png' })
    if (mode === 'windows') {
      await page.getByRole('checkbox').check()
      await page.getByText('自定义安装').click()
      await page.getByLabel('示例文件').uncheck()
      await page.getByLabel('创建桌面快捷方式').uncheck()
      await page.getByText('开始安装').click()
      await page.getByText('立即体验').click()
      assert.deepEqual(await page.evaluate(() => window.commands), [
        'ready',
        '#1|check',
        '#2|0|install-no-desktop:',
        'launch',
      ])
    } else {
      await page.getByRole('button', { name: '关闭', exact: true }).click()
      await page.getByRole('checkbox').check()
      await page.getByText('开始使用').click()
      assert.deepEqual(await page.evaluate(() => window.commands), ['dismiss', 'done'])
    }
    await page.close()
  }
  const maintenance = createProject('skyline')
  maintenance.features.customDirectory = false
  maintenance.features.license = ''
  maintenance.features.desktopShortcut = false
  maintenance.app.version = '1.10.0'
  const filename = 'out/maintenance.html'
  await writeFile(filename, await compileHtml(maintenance, 'windows'))
  for (const [installedVersion, action] of [
    ['', '立即安装'],
    ['1.2.0', '立即升级'],
    ['1.10.0', '重新安装'],
    ['2.0.0', '已安装更高版本'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 720, height: 460 } })
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(3500)
    await page.addInitScript((installedVersion) => {
      const bridge = new EventTarget()
      window.commands = []
      bridge.postMessage = (cmd) => {
        window.commands.push(cmd)
        if (cmd === 'open-directory') return
        const data = {
          type: 'state',
          operation: Number(cmd.match(/^#(\d+)/)?.[1] ?? (cmd === 'launch' ? 2 : 0)),
          phase:
            cmd === 'launch'
              ? 'launch-error'
              : cmd.includes('install')
                ? 'success'
                : cmd.endsWith('check')
                  ? 'checked'
                  : 'ready',
          installedVersion,
          autoLaunch: '1',
          desktopShortcut: '1',
          path: 'D:/Example',
          freeMB: 4096,
          components: [],
        }
        setTimeout(() => bridge.dispatchEvent(new MessageEvent('message', { data })), 10)
      }
      Object.defineProperty(window.chrome, 'webview', { value: bridge })
    }, installedVersion)
    await page.goto(pathToFileURL(filename).href)
    await page.getByText(action, { exact: true }).first().waitFor()
    if (!installedVersion) {
      await page.getByText('安装选项', { exact: true }).click()
      assert.ok(await page.getByLabel('创建桌面快捷方式').isChecked())
      assert.ok(await page.getByLabel('开机启动').isChecked())
      assert.ok(await page.getByText('浏览').isDisabled())
    } else if (installedVersion === '2.0.0') {
      assert.equal(await page.getByText('立即升级').count(), 0)
      assert.deepEqual(await page.evaluate(() => window.commands), ['ready'])
    } else {
      await page.getByRole('button', { name: action }).click()
      await page.getByText('立即体验').click()
      await page.getByText('打开安装目录').click()
      await page.getByText('重新启动').click()
      assert.deepEqual(await page.evaluate(() => window.commands), [
        'ready',
        '#1|check',
        '#2|1|install',
        'launch',
        'open-directory',
        'launch',
      ])
    }
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log('独立 HTML 的 WebView2 组件选择、启动消息、首次引导关闭与完成通过')
} finally {
  await browser.close()
}
