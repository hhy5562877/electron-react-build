import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connect, type Webview } from './bridge.ts'
import { compileRuntime } from './compile.ts'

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
