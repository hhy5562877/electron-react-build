import type { Layer, Page } from '../schema/index.ts'
import { designs, type Design } from './catalog.ts'

type Make = (
  id: string,
  type: string,
  x: number,
  y: number,
  w: number,
  h: number,
  attrs?: Partial<Layer>,
) => Layer

function layout(id: Design, make: Make) {
  const [, , , radius, center] = designs[id]
  const dark = id === 'orbit'
  const ink = dark ? '#ffffff' : '#152944'
  const muted = dark ? '#d9e1ff' : '#40556d'
  const width = center === 360 ? 474 : center === 490 ? 374 : 330
  const row = (key: string, type: string, top: number, h: number, attrs: Partial<Layer> = {}, w = width) =>
    make(key, type, center - w / 2, top, w, h, { color: ink, ...attrs })
  const heading = (text: string, y: number, size = 25) =>
    row('title', 'text', y, 46, { name: '页面标题', text, size, weight: 700 })
  const primary = (text: string, y: number, action: Layer['action'] = 'next') =>
    row(
      'primary',
      'button',
      y,
      48,
      {
        name: text,
        action,
        text,
        radius,
        size: 17,
        weight: 600,
        color: '#ffffff',
        fill: 'primary',
        animation: 'rise',
        shadow: !['origin', 'classic', 'breeze'].includes(id),
      },
      center === 360 ? 254 : 240,
    )
  const link = (text: string, y: number, action: Layer['action'] = 'alternate') =>
    row('link', 'button', y, 30, { name: text, text, action, color: muted, size: 13, radius: 5 }, 140)
  const logo = (y: number, size = 68) => row('logo', 'logo', y, size, {}, size)
  const page = (key: string, name: string, layers: Layer[]): Page => ({
    id: key,
    name,
    fill: dark ? '#14132e' : '#ffffff',
    layers: [
      make('landscape', 'art', 0, 0, 720, 460, {
        name: designs[id][0] + '场景',
        anchor: 'stretch',
        locked: true,
        prop: { scene: id, surface: key === 'welcome' ? 'cover' : 'detail' },
      }),
      ...layers,
      make('drag', 'drag', 0, 0, 628, 38, { locked: true, anchor: 'start' }),
      make('minimize', 'minimize', 632, 5, 38, 34, { action: 'minimize', color: ink }),
      make('close', 'close', 673, 5, 38, 34, { action: 'close', color: ink }),
    ],
  })
  return { id, make, row, page, logo, heading, link, primary, muted, ink, width, center }
}
type Layout = ReturnType<typeof layout>

function cover({ id, row, page, logo, heading, primary, link, muted, center }: Layout) {
  const compact = id === 'breeze'
  const top = center === 360 && !['skyline', 'tide', 'orbit'].includes(id) ? 82 : 58
  const mark = logo(top, id === 'origin' ? 56 : 68)
  const title = heading('{{app.name}}', top + 78, 32)
  const tagline = row('subtitle', 'text', top + 129, 28, {
    name: '产品标语',
    text: '{{tagline}}',
    color: muted,
    size: 15,
  })
  const buttonTop = ['skyline', 'tide'].includes(id) ? 298 : 274
  if (compact) {
    Object.assign(mark, { x: 193, y: 111, w: 76, h: 76 })
    Object.assign(title, { x: 296, y: 109, w: 330, align: 'left' })
    Object.assign(tagline, { x: 296, y: 159, w: 330, align: 'left' })
  }
  return page('welcome', '欢迎页面', [
    mark,
    title,
    tagline,
    primary('立即安装', buttonTop),
    link('自定义安装', buttonTop + 57),
    row('consent', 'agreement', 406, 28, {
      size: 12,
      color: muted,
      prop: { linkColor: id === 'orbit' ? '#c4dfff' : 'primary' },
    }),
  ])
}

function settings({ id, row, page, heading, primary, link, muted, width, center }: Layout) {
  const left = center - width / 2
  return [
    page('options', '安装选项', [
      heading(id === 'navigator' ? '安装设置 · 第 2 步' : '自定义安装', 43),
      row('path', 'path', 103, 40),
      row('disk', 'disk', 147, 24, { x: left, align: 'left', color: muted, size: 12 }, width - 100),
      row('scope', 'scope', 147, 24, { x: left + width - 100, align: 'right', color: muted, size: 12 }, 100),
      row('desktop', 'desktopShortcut', 187, 28, { x: left, text: '创建桌面快捷方式', align: 'left' }, 172),
      row('autoLaunch', 'autoLaunch', 187, 28, { x: left + 178, text: '开机启动', align: 'left' }, 124),
      row('modules', 'modules', 227, 56, { align: 'left' }),
      primary('开始安装', 308),
      link('返回', 369),
    ]),
    page('license', '用户协议', [
      heading('用户协议', 37),
      row('terms', 'license', 94, 258, { align: 'left', color: '#26374d', radius: 8 }),
      primary('我已阅读并同意', 375, 'back'),
    ]),
  ]
}

function progress({ id, row, page, heading, muted, center, width }: Layout, key: string, title: string) {
  const ring = ['orbit', 'origin', 'pure'].includes(id)
  const details =
    key === 'download'
      ? [
          row('speed', 'speed', 255, 24, { x: center - width / 2, align: 'left', size: 13 }, width / 2),
          row('eta', 'eta', 255, 24, { x: center, align: 'right', size: 13 }, width / 2),
        ]
      : []
  return page(key, title, [
    heading(title + ' {{app.name}}', 54),
    ring
      ? row('bar', 'ring', 115, 88, {}, 88)
      : row('bar', 'progress', 161, 10, { radius: 5, prop: { variant: id === 'tide' ? 'wave' : 'solid' } }),
    row('state', 'status', 213, 34, { color: muted }),
    ...details,
    row('log', 'log', 297, 98, { align: 'left', size: 12, color: muted, radius: 6 }),
  ])
}

function maintenance({ page, heading, row, primary, link, logo, muted }: Layout) {
  return [
    page('upgrade', '升级确认', [
      logo(56),
      heading('升级 {{app.name}}', 144),
      row('version', 'version', 206, 36, { color: muted }),
      primary('立即升级', 282),
      link('取消', 346),
    ]),
    page('uninstall', '卸载确认', [
      logo(52),
      heading('卸载 {{app.name}}', 135),
      row('version', 'version', 186, 28, { color: muted, prop: { variant: 'installed' } }),
      row('purgeData', 'purgeData', 227, 28, { text: '同时清理安装器数据' }),
      primary('确认卸载', 289),
      link('取消', 350),
    ]),
    page('uninstalled', '卸载完成', [
      logo(87),
      heading('卸载完成', 185),
      row('description', 'text', 239, 36, { text: '{{app.name}} 已卸载', color: muted }),
      primary('关闭', 313, 'close'),
    ]),
    page('recovery', '恢复安装', [
      heading('安装中断', 89),
      row('message', 'status', 164, 66, { color: muted }),
      primary('重新尝试', 274),
      link('取消', 338),
    ]),
  ]
}

export function designPages(id: Design, make: Make) {
  const controls = layout(id, make)
  const { logo, page, heading, row, primary, link, muted } = controls
  return [
    cover(controls),
    ...settings(controls),
    progress(controls, 'progress', '正在安装'),
    page('success', '安装完成', [
      logo(86),
      heading('安装完成', 177),
      row('description', 'text', 233, 30, { text: '{{app.name}} 已准备就绪', color: muted }),
      primary('立即体验', 301, 'launch'),
      link('关闭', 368, 'next'),
    ]),
    page('error', '异常提示', [
      heading('操作未完成', 87),
      row('message', 'status', 157, 82, { color: muted }),
      primary('重新尝试', 276),
      link('返回首页', 345),
    ]),
    ...maintenance(controls),
    progress(controls, 'uninstalling', '正在卸载'),
    progress(controls, 'download', '正在下载'),
  ]
}
