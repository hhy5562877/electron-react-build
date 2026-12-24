import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const { open } = createRequire(import.meta.url)('./runtime.cjs') as {
  open: (electron: unknown, platform: string, resources: string) => Promise<string>
}

const noop = () => {}
function mockHost(dir: string, channel: string) {
  const app = { isPackaged: true, whenReady: async () => {}, getPath: () => dir }
  class BrowserWindow extends EventEmitter {
    private url = ''
    private destroyed = false
    webContents = Object.assign(new EventEmitter(), {
      mainFrame: {},
      ipc: new EventEmitter(),
      getURL: () => this.url,
      setWindowOpenHandler: noop,
      session: { setPermissionCheckHandler: noop, setPermissionRequestHandler: noop },
    })
    async loadFile(file: string) {
      this.url = pathToFileURL(file).href
    }
    show() {
      const { ipc, mainFrame } = this.webContents
      ipc.emit('erb:onboarding-done', { senderFrame: {} })
      ipc.emit(channel, { senderFrame: mainFrame })
      ipc.emit(channel, { senderFrame: mainFrame })
    }
    isDestroyed() {
      return this.destroyed
    }
    destroy() {
      this.destroyed = true
      this.emit('closed')
    }
  }
  return { app, BrowserWindow }
}

test('首次引导拒绝跨帧完成事件，关闭后可继续，完成后按应用隔离', { timeout: 5000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'erb-sdk-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const complete = mockHost(dir, 'erb:onboarding-done')
  const close = mockHost(dir, 'erb:onboarding-dismiss')
  await mkdir(join(dir, 'erb'))
  const meta = (appId: string) =>
    writeFile(join(dir, 'erb', 'meta.json'), JSON.stringify({ appId, width: 720, height: 460 }))
  assert.equal(await open(complete, 'win32', dir), 'skipped')
  await meta('com.example.video')
  assert.equal(await open(close, 'darwin', dir), 'dismissed')
  assert.equal(await open(complete, 'darwin', dir), 'completed')
  assert.equal(await open(complete, 'darwin', dir), 'skipped')
  await meta('com.example.office')
  assert.equal(await open(complete, 'linux', dir), 'completed')
  await meta('../broken')
  await assert.rejects(open(complete, 'linux', dir), /配置/)
})
