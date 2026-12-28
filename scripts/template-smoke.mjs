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
      import {visualIssues} from './packages/editor/visual.ts'
      import './packages/components/skin.css'
      window.check=p=>visualIssues(p,document.createElement('canvas').getContext('2d'))
      const root=createRoot(document.getElementById('root'))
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
  for (const id of Object.keys(templateNames)) {
    const project = createProject(id)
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
          if (locale === 'en-US') continue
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
  await writeFile(out + '/regression.json', JSON.stringify({ count, snapshots }, null, 2))
  assert.equal(count, 396)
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
    Object.keys(templateNames).length + ' 套模板，' + count / 2 + ' 页中英文双语、2× DPI 和长文案校验通过',
  )
} finally {
  await browser.close()
}
