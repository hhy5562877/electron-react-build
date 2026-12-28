import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron as electron } from 'playwright'
import { loadProject } from '../packages/builder/project.ts'
import { compileHtml } from '../packages/renderer/compile.ts'

// 在本机 Electron 上调用与非 Windows 成品相同的 SDK，独立验证窗口交接。
const root = await realpath(tmpdir())
const dir = await mkdtemp(join(root, 'erb-onboarding-'))
const resources = join(dir, 'erb')
const profile = join(dir, 'profile')
const entry = join(dir, 'main.cjs')
const project = await loadProject(resolve('examples/video/erb.json'))
try {
  await mkdir(resources)
  await writeFile(
    join(resources, 'meta.json'),
    JSON.stringify({
      appId: project.app.appId,
      width: project.width,
      height: project.height,
    }),
  )
  await writeFile(join(resources, 'onboarding.html'), await compileHtml(project, 'onboarding'))
  await cp('examples/video/index.html', join(dir, 'index.html'))
  for (const name of ['runtime.cjs', 'preload.cjs'])
    await cp(join('packages/sdk', name), join(resources, name))
  const source = await readFile('examples/video/main.cjs', 'utf8')
  const fixture = source.replace(
    /if \(app\.isPackaged\) \{[^{}]+\}/,
    `
    await require('./erb/runtime.cjs').open({
      app: { isPackaged: true, whenReady: () => app.whenReady(), getPath: key => app.getPath(key) },
      BrowserWindow,
    }, 'linux', __dirname)
  `,
  )
  assert.notEqual(source, fixture)
  await writeFile(
    entry,
    fixture
      .replace('.catch(() => {', '.catch((error) => {')
      .replace(
        /dialog\.showErrorBox\(.+\)/,
        "require('node:fs').writeFileSync(require('node:path').join(__dirname,'startup.txt'), String(error.stack))",
      ),
  )
  for (const first of [true, false]) {
    const client = await electron.launch({ args: [entry, '--user-data-dir=' + profile], timeout: 15000 })
    try {
      client.context().setDefaultTimeout(10000)
      let page = await client.firstWindow({ timeout: 10000 })
      if (first) {
        await page.getByRole('checkbox').check()
        const [main] = await Promise.all([
          client.waitForEvent('window', { timeout: 10000 }),
          page.getByRole('button', { name: '开始使用' }).click(),
        ])
        page = main
      }
      await page.getByRole('heading', { name: '光帧视频' }).waitFor({ timeout: 10000 })
      assert.equal(await readFile(join(profile, 'erb-' + project.app.appId + '.done'), 'utf8'), 'completed')
    } catch (error) {
      console.error(await readFile(join(dir, 'startup.txt'), 'utf8').catch(() => ''))
      throw error
    } finally {
      await client.close()
    }
  }
  console.log('首次引导关闭后显示业务窗口，第二次启动跳过引导')
} finally {
  if (dirname(await realpath(dir)) === root) await rm(dir, { recursive: true, force: true, maxRetries: 4 })
}
