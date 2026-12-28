import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject } from '../templates/index.ts'
import { packMedia, unpackMedia } from './media.ts'
import { compileHtml } from './compile.ts'
import { translate } from '../schema/locale.ts'

test('离线资源仅写入一次，解包保留页面及用户文本', async () => {
  const p = createProject()
  const logo = 'data:image/png;base64,' + 'A'.repeat(1024)
  p.brand.logo = logo
  p.pages[0].layers[0].slides = [logo, logo]
  p.variables.literal = '0'
  p.locale = 'en-US'
  const packed = packMedia(p)
  assert.equal(packed.media.filter((s) => s === logo).length, 1)
  assert.deepEqual(unpackMedia(packed), p)
  const html = await compileHtml(p)
  assert.equal(html.split(logo).length, 2)
  assert.ok(html.includes('lang="en-US"'))
  assert.equal(translate(p, '立即安装'), 'Install')
  assert.equal(translate({ ...p, messages: { 立即安装: 'Start' } }, '立即安装'), 'Start')
})
