import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connect, type Webview } from './bridge.ts'
import { compileRuntime } from './compile.ts'
import { capabilities, maintenanceAction } from './lifecycle.ts'
import { createProject } from '../templates/index.ts'

test('安装维护依据数字版本和未完成事务判断', () => {
  assert.equal(maintenanceAction('1.10.0', '', false, false), '')
  assert.equal(maintenanceAction('1.10.0', '1.2.0', false, false), '立即升级')
  assert.equal(maintenanceAction('1.10.0', '1.10.0', false, false), '重新安装')
  assert.equal(maintenanceAction('1.10.0', '2.0.0', false, false), '已安装更高版本')
  assert.equal(maintenanceAction('1.10.0', '2.0.0', true, false), '安装旧版本')
  assert.equal(maintenanceAction('1.10.0', '2.0.0', false, true), '恢复安装')
})

test('托管快捷方式和自启默认值不影响可用性，旧版隐藏未实现能力', () => {
  const p = createProject('skyline')
  p.features.desktopShortcut = p.features.autoLaunch = p.features.customDirectory = false
  p.installation = { scope: 'user', mode: 'managed', rollback: true, allowDowngrade: false }
  assert.deepEqual(capabilities(p), { desktop: true, autoLaunch: true, directory: false })
  p.installation.desktopShortcut = p.installation.autoLaunch = false
  assert.deepEqual(capabilities(p), { desktop: false, autoLaunch: false, directory: false })
  delete p.installation
  p.schemaVersion = 1
  assert.deepEqual(capabilities(p), { desktop: false, autoLaunch: false, directory: false })
})

test('检查结果需要匹配当前操作，过期成功消息不能覆盖检查失败', async () => {
  const messages: string[] = []
  const listeners = new Set<(event: MessageEvent) => void>()
  const web: Webview = {
    postMessage: (cmd) => messages.push(cmd),
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
  }
  const controller = new AbortController()
  const received: string[] = []
  const bridge = connect(web, (s) => received.push(s.phase), controller.signal)
  function emit(operation: number, phase: string) {
    const data = { type: 'state', operation, phase, path: 'C:\\test', freeMB: 4096, components: [] }
    for (const fn of listeners) fn(new MessageEvent('message', { data }))
  }
  emit(0, 'ready')
  await bridge.ready
  const check = bridge.request('check')
  emit(0, 'checked')
  emit(1, 'checking')
  await assert.rejects(bridge.request('install'))
  emit(1, 'error')
  assert.equal(await check, false)
  const retry = bridge.request('check')
  emit(1, 'error')
  emit(2, 'checked')
  assert.equal(await retry, true)
  const install = bridge.request('1|install')
  emit(2, 'success')
  controller.abort()
  assert.equal(await install, false)
  assert.deepEqual(messages, ['ready', '#1|check', '#2|check', '#3|1|install'])
  assert.deepEqual(received, ['ready', 'checking', 'error', 'checked'])
})

test('基础渲染器控制在 250 KiB 内，动画工程单独加载播放器', async () => {
  const base = await compileRuntime('windows')
  const animated = await compileRuntime('windows', true)
  assert.ok(Buffer.byteLength(base.js + base.css) <= 250 * 1024)
  assert.ok(animated.js.length > base.js.length + 100000)
})
