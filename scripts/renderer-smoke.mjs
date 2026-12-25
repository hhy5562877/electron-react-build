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
  assert.deepEqual(errors, [])
  console.log('独立 HTML 的 WebView2 组件选择、启动消息、首次引导关闭与完成通过')
} finally {
  await browser.close()
}
