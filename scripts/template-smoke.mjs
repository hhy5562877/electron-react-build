import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { createProject, templateNames } from '../packages/templates/index.ts'

const rebuild = process.argv.includes('--thumbnails')
const out = 'out/templates'
const thumbs = 'packages/editor/thumbnails'
const samples = []
await mkdir(out, { recursive: true })
if (rebuild) await mkdir(thumbs, { recursive: true })
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import { createRoot } from 'react-dom/client'
      import { flushSync } from 'react-dom'
      import { LayerView,position } from './packages/components/index.tsx'
      import { Installer } from './packages/renderer/Installer.tsx'
      import {visualIssues} from './packages/editor/visual.ts'
      import './packages/components/skin.css'
      window.check=p=>visualIssues(p,document.createElement('canvas').getContext('2d'))
      const root=createRoot(document.getElementById('root'))
      window.preview=project=>flushSync(()=>root.render(<Installer project={project} mode="preview"/>))
      window.renderPage=({project,page})=>flushSync(()=>root.render(
        <div style={{backgroundColor:page.fill,width:project.width,height:project.height}}>
          {page.layers.filter(l=>!l.hidden).map(l=>
            <div key={l.id} data-id={l.id} style={position(l)}>
              <LayerView project={project} layer={l}/>
            </div>)}
        </div>
      ))
    `,
  },
  jsx: 'automatic',
  bundle: true,
  minify: true,
  write: false,
  outdir: 'out',
  define: { ERB_MOTION: 'false', 'process.env.NODE_ENV': '"production"' },
})
// 两种语言使用相同的浏览器和缩放比例，隐藏随文案移动的复选框和箭头。
const maskText = `
  [data-id] * { -webkit-text-fill-color: transparent !important; }
  [data-id="link"] svg, [data-id="consent"] input { visibility: hidden !important; }
`
async function compareWelcome(tab, id, chinese, english, original) {
  const result = await tab.evaluate(
    async (images) => {
      const canvas = document.createElement('canvas')
      canvas.width = innerWidth
      canvas.height = innerHeight
      const { width, height } = canvas
      const c = canvas.getContext('2d', { willReadFrequently: true })
      async function pixels(data) {
        const img = new Image()
        img.src = 'data:image/png;base64,' + data
        await img.decode()
        c.drawImage(img, 0, 0)
        return c.getImageData(0, 0, width, height).data
      }
      const [zh, en, visible] = await Promise.all(images.map(pixels))
      const diff = (a, b, i) =>
        Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]))
      let changed = 0
      for (let i = 0; i < en.length; i += 4) if (diff(zh, en, i) > 16) changed++
      const text = {}
      for (const key of ['title', 'subtitle', 'primary', 'link', 'consent']) {
        const layer = document.querySelector('[data-id="' + key + '"]')
        const r = layer.getBoundingClientRect()
        const icon = layer.querySelector('input,svg')?.getBoundingClientRect()
        let ink = 0
        for (let y = Math.floor(r.top); y < r.bottom; y++)
          for (let x = Math.floor(r.left); x < r.right; x++) {
            if (
              icon &&
              x >= icon.left - 1 &&
              x <= icon.right + 1 &&
              y >= icon.top - 1 &&
              y <= icon.bottom + 1
            )
              continue
            if (diff(visible, en, (y * width + x) * 4) > 24) ink++
          }
        text[key] = { label: layer.innerText.trim(), ink }
      }
      return { changedRatio: changed / (width * height), text }
    },
    [chinese, english, original].map((buf) => buf.toString('base64')),
  )
  assert.ok(result.changedRatio < 0.001, id + ' 中英文非文字区域变化过大 ' + result.changedRatio)
  for (const [key, { label, ink }] of Object.entries(result.text))
    assert.ok(label && ink >= 32, id + '/' + key + ' 英文内容不可见')
  assert.equal(result.text.title.label, 'Cloud')
  assert.equal(result.text.primary.label, 'Install')
  assert.equal(result.text.link.label, 'Options')
  assert.match(result.text.consent.label, /I agree to the\s*User agreement/)
  return result
}

async function keyboard(tab, project) {
  await tab.evaluate((p) => window.preview(p), project)
  const consent = tab.getByRole('checkbox', { name: 'I agree to the' })
  const options = tab.getByRole('button', { name: 'Options', exact: true })
  const install = tab.getByRole('button', { name: 'Install', exact: true })
  async function reach(control, key = 'Tab') {
    for (let n = 0; n < 8; n++) {
      await tab.keyboard.press(key)
      if (await control.evaluate((el) => el.matches(':focus-visible'))) return
    }
    assert.fail(project.template + ' 键盘焦点未到达 ' + control)
  }
  assert.equal(await consent.isChecked(), false)
  await reach(install)
  await reach(consent)
  await tab.keyboard.press('Space')
  assert.ok(await consent.isChecked(), project.template + ' 未通过空格确认协议')
  await reach(options, 'Shift+Tab')
  await tab.keyboard.press('Enter')
  await tab.locator('.erb-path').waitFor({ state: 'visible', timeout: 3000 })
}

const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
try {
  const tab = await browser.newPage({
    viewport: { width: 720, height: 460 },
    reducedMotion: 'reduce',
    deviceScaleFactor: 2,
  })
  const errors = []
  tab.on('pageerror', (err) => errors.push(err.message))
  await tab.setContent('<style>body{margin:0}</style><div id="root"></div>')
  await tab.addStyleTag({ content: bundle.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await tab.addScriptTag({ content: bundle.outputFiles.find((f) => f.path.endsWith('.js')).text })
  let count = 0
  const snapshots = []
  const english = []
  for (const id of Object.keys(templateNames)) {
    const project = createProject(id)
    let chinese
    for (const locale of ['zh-CN', 'en-US']) {
      project.locale = locale
      if (locale === 'en-US') {
        project.app.name = 'Cloud'
        project.features.license = 'Software License Agreement'
      }
      for (const page of project.pages) {
        const problems = await tab.evaluate(
          (input) => {
            window.renderPage(input)
            const list = []
            for (const layer of document.querySelectorAll('[data-id]>.erb-layer')) {
              const canvas = layer.querySelector('canvas')
              if (canvas && !canvas.getContext('2d').getImageData(50, 50, 1, 1).data[3])
                list.push('blank canvas')
              if (layer.scrollWidth > layer.clientWidth + 1 || layer.scrollHeight > layer.clientHeight + 1)
                list.push(layer.parentElement.dataset.id)
            }
            if (
              input.project.locale === 'en-US' &&
              /\p{Script=Han}/u.test(document.getElementById('root').innerText)
            )
              list.push('untranslated')
            return list
          },
          { project: { ...project, pages: [] }, page },
        )
        assert.deepEqual(
          problems,
          [],
          locale + '/' + id + '/' + page.id + ' 越界或空白 ' + problems.join(','),
        )
        count++
        if (page.id === 'welcome') {
          const image = await tab.screenshot({
            scale: 'css',
            path: out + '/' + id + (locale === 'en-US' ? '-en' : '') + '.png',
          })
          const masked = await tab.screenshot({ scale: 'css', style: maskText })
          if (locale === 'en-US') {
            const visual = await compareWelcome(tab, id, chinese, masked, image)
            await keyboard(tab, project)
            english.push({ id, ...visual, keyboard: true })
            continue
          }
          chinese = masked
          if (!rebuild) {
            const baseline = await readFile(thumbs + '/' + id + '.webp')
            const delta = await tab.evaluate(
              async ([before, after]) => {
                const canvas = document.createElement('canvas')
                canvas.width = 360
                canvas.height = 230
                const c = canvas.getContext('2d')
                async function pixels(src) {
                  const img = new Image()
                  img.src = src
                  await img.decode()
                  c.drawImage(img, 0, 0, 360, 230)
                  return c.getImageData(0, 0, 360, 230).data
                }
                const a = await pixels(before),
                  b = await pixels(after)
                let diff = 0
                for (let i = 0; i < a.length; i += 4)
                  diff +=
                    Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
                return diff / (360 * 230 * 3)
              },
              [
                'data:image/webp;base64,' + baseline.toString('base64'),
                'data:image/png;base64,' + image.toString('base64'),
              ],
            )
            snapshots.push({ id, delta })
            assert.ok(delta < 7, id + ' 欢迎页与基准图差异过大 ' + delta)
          }
          if (rebuild) {
            samples.push({
              id,
              label: templateNames[id],
              src: 'data:image/png;base64,' + image.toString('base64'),
            })
            const data = await tab.evaluate(
              async (src) => {
                const image = new Image()
                image.src = src
                await image.decode()
                const canvas = document.createElement('canvas')
                canvas.width = 360
                canvas.height = 230
                canvas.getContext('2d').drawImage(image, 0, 0, 360, 230)
                return canvas.toDataURL('image/webp', 0.88).split(',')[1]
              },
              'data:image/png;base64,' + image.toString('base64'),
            )
            await writeFile(thumbs + '/' + id + '.webp', Buffer.from(data, 'base64'))
          }
        }
      }
    }
  }
  await writeFile(out + '/regression.json', JSON.stringify({ count, snapshots, english }, null, 2))
  assert.equal(count, 396)
  assert.equal(english.length, 19)
  const long = createProject()
  long.variables.tagline = 'Long product name '.repeat(20)
  const issues = await tab.evaluate((p) => window.check(p), long)
  assert.ok(issues.some((i) => i.message.includes('裁切') && i.page === 'welcome'))
  if (rebuild) {
    await mkdir('doc/images', { recursive: true })
    const sheet = await tab.evaluate(async (samples) => {
      const canvas = document.createElement('canvas')
      canvas.width = 2400
      canvas.height = 2260
      const c = canvas.getContext('2d')
      c.fillStyle = '#f2f5fa'
      c.fillRect(0, 0, canvas.width, canvas.height)
      c.fillStyle = '#152944'
      c.font = 'bold 48px Microsoft YaHei'
      c.fillText('ERB     /     安装器模板', 60, 88)
      for (const [i, sample] of samples.entries()) {
        const x = 60 + (i % 4) * 582
        const y = 145 + Math.floor(i / 4) * 420
        const img = new Image()
        img.src = sample.src
        await img.decode()
        c.drawImage(img, x, y, 540, 345)
        c.fillStyle = '#152944'
        c.font = 'bold 24px Microsoft YaHei'
        c.fillText(sample.label, x, y + 385)
        c.fillStyle = '#53647f'
        c.font = '24px Consolas'
        c.fillText(sample.id, x + 180, y + 385)
      }
      return canvas.toDataURL().split(',')[1]
    }, samples)
    await writeFile('doc/images/templates.png', Buffer.from(sheet, 'base64'))
  }
  assert.deepEqual(errors, [])
  console.log(
    Object.keys(templateNames).length +
      ' 套模板，' +
      count / 2 +
      ' 页中英文双语、2× DPI 和长文案校验通过，英文欢迎页视觉与键盘通过 ' +
      english.length +
      ' 套',
  )
} finally {
  await browser.close()
}
