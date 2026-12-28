import { layerSchema, parseProject, type Layer, type Page, type Project } from '../schema/index.ts'
import { defaultWorkflow } from '../workflow/index.ts'
import { templates, defineTemplate } from '../plugin-sdk/index.ts'
import '../plugin-sdk/extensions.tsx'
import { designs, designIds, type Design } from './catalog.ts'
import { designPages } from './designPages.ts'

export const templateNames: Record<string, string> = {
  ...Object.fromEntries(designIds.map((id) => [id, designs[id].slice(0, 2).join(' · ')])),
  modern: '湖光 · 清新',
  minimal: '留白 · 极简',
  enterprise: '蓝图 · 企业',
  creative: '暮色 · 创意',
  professional: '山岚 · 专业',
}
export const names: Record<string, string> = {
  text: '文本',
  button: '按钮',
  image: '图片',
  logo: '品牌标志',
  shape: '矩形',
  line: '分隔线',
  icon: '图标',
  art: '风景插画',
  checkbox: '复选框',
  radio: '单选框',
  input: '输入框',
  select: '下拉框',
  switch: '开关',
  path: '安装目录',
  disk: '可用空间',
  agreement: '用户协议',
  desktopShortcut: '桌面快捷方式',
  autoLaunch: '开机启动',
  modules: '可选数据组件',
  progress: '进度条',
  ring: '环形进度',
  status: '阶段状态',
  log: '安装日志',
  speed: '下载速度',
  eta: '预计剩余时间',
  version: '版本信息',
  scope: '安装范围',
  purgeData: '清理安装器数据',
  video: '视频',
  carousel: '轮播图',
  lottie: 'Lottie',
  close: '关闭',
  minimize: '最小化',
  drag: '拖动区域',
  license: '协议正文',
}
const make = (
  id: string,
  type: string,
  x: number,
  y: number,
  w: number,
  h: number,
  attrs: Partial<Layer> = {},
): Layer => layerSchema.parse({ id, type, x, y, w, h, name: names[type] ?? type, ...attrs })
const heading = (text: string, y: number, attrs: Partial<Layer> = {}) =>
  make('title', 'text', 80, y, 560, 40, { name: '页面标题', text, size: 25, weight: 650, ...attrs })
const primary = (text: string, y: number, action: Layer['action'] = 'next') =>
  make('primary', 'button', 232, y, 256, 46, {
    name: text,
    text,
    action,
    fill: 'primary',
    color: '#ffffff',
    size: 17,
    radius: 8,
    weight: 600,
    shadow: true,
    animation: 'rise',
  })
const link = (text: string, y: number, action: Layer['action'] = 'alternate') =>
  make('link', 'button', 280, y, 160, 28, { text, action, name: text, color: '#52647c', size: 13 })
const page = (id: string, name: string, layers: Layer[]): Page => ({
  id,
  name,
  fill: '#ffffff',
  layers: [
    ...layers,
    make('drag', 'drag', 0, 0, 626, 32, { locked: true }),
    make('minimize', 'minimize', 634, 6, 36, 32, { action: 'minimize' }),
    make('close', 'close', 674, 6, 36, 32, { action: 'close' }),
  ],
})
function welcome(template: string) {
  const short = template === 'minimal',
    split = ['enterprise', 'professional'].includes(template)
  const creative = template === 'creative'
  const center = split ? 490 : 360
  const logo = make('logo', 'logo', center - 32, short ? 79 : 48, 64, 64)
  const title = heading('{{app.name}}', short ? 160 : 122, {
    name: '应用名称',
    x: center - 204,
    w: 408,
    size: 31,
    color: '#112941',
  })
  const line = make('subtitle', 'text', center - 198, short ? 209 : 168, 396, 27, {
    name: '产品标语',
    text: '{{tagline}}',
    size: 15,
    color: '#4b637b',
  })
  const art = make('landscape', 'art', 0, 0, split ? 265 : 720, split ? 460 : 320, {
    name: '背景插画',
    locked: true,
  })
  const agree = make('consent', 'agreement', center - 185, 405, 370, 28, { size: 12, color: '#718096' })
  const cta = primary('立即安装', split ? 262 : 304)
  const options = link('自定义安装', split ? 324 : 363)
  cta.x = center - 128
  options.x = center - 80
  if (short) {
    cta.y = 280
    options.y = 340
  }
  if (creative) {
    logo.y = 36
    title.y = 112
    line.y = 154
  }
  return page('welcome', '欢迎页面', [...(short ? [] : [art]), logo, title, line, cta, options, agree])
}
function pagesFor(template: string): Page[] {
  return [
    welcome(template),
    page('options', '安装选项', [
      heading('自定义安装', 42),
      make('path', 'path', 84, 109, 552, 38),
      make('disk', 'disk', 84, 151, 552, 26, { align: 'left', size: 13, color: '#687993' }),
      make('desktop', 'desktopShortcut', 84, 189, 220, 28, { text: '创建桌面快捷方式', align: 'left' }),
      make('modules', 'modules', 84, 228, 552, 56, { align: 'left' }),
      primary('开始安装', 306),
      link('返回', 372),
    ]),
    page('license', '用户协议', [
      heading('用户协议', 32),
      make('terms', 'license', 50, 90, 620, 264, { align: 'left' }),
      primary('我已阅读并同意', 382, 'back'),
    ]),
    page('progress', '安装进度', [
      make('logo', 'logo', 326, 88, 68, 68),
      heading('正在安装 {{app.name}}', 180),
      make('bar', 'progress', 110, 265, 500, 8, { radius: 6 }),
      make('state', 'status', 90, 289, 540, 32, { color: '#64748b' }),
    ]),
    page('success', '安装完成', [
      make('logo', 'logo', 322, 80, 76, 76),
      heading('安装完成', 187),
      make('description', 'text', 90, 233, 540, 30, { text: '{{app.name}} 已准备就绪', color: '#587087' }),
      primary('立即体验', 301, 'launch'),
      link('关闭', 370, 'next'),
    ]),
    page('error', '异常提示', [
      heading('暂时无法完成安装', 96),
      make('message', 'status', 60, 172, 600, 66, { color: '#b83d2a' }),
      primary('重新尝试', 276),
      link('返回首页', 349),
    ]),
  ]
}
function preset(template: string): Project {
  const design = Object.hasOwn(designs, template) ? (template as Design) : undefined
  const pages = design ? designPages(design, make) : pagesFor(template)
  return {
    schemaVersion: 2,
    template,
    templateVersion: design ? '2.0.0' : '1.0.0',
    width: 720,
    height: 460,
    app: { name: '云屿网盘', appId: 'com.example.yunyu', version: '1.0.0' },
    brand: {
      primaryColor: design
        ? designs[design][2]
        : template === 'creative'
          ? '#d44f3b'
          : template === 'professional'
            ? '#12635a'
            : '#2166f3',
      background: '',
      logo: '',
    },
    features: {
      customDirectory: true,
      desktopShortcut: true,
      autoLaunch: false,
      license: '用户协议\n\n请在发布前替换为产品的真实用户协议。',
    },
    pages,
    flow: defaultWorkflow(pages),
    targets: ['windows', 'macos', 'linux'],
    variables: { tagline: '让每一份美好，随时触手可及' },
    library: [],
  }
}
for (const id of Object.keys(templateNames))
  defineTemplate({ id, version: Object.hasOwn(designs, id) ? '2.0.0' : '1.0.0', create: () => preset(id) })
export function createProject(name = 'skyline'): Project {
  const template = templates.get(name.replace('@erb/template-', ''))
  if (!template) throw new Error('未找到指定模板')
  return parseProject(template.create())
}
export function applyTemplate(name: string, previous: Project) {
  const next = createProject(name)
  const old = templates.get(previous.template)?.create()
  return parseProject({
    ...previous,
    template: next.template,
    templateVersion: next.templateVersion,
    pages: next.pages,
    flow: next.flow,
    width: next.width,
    height: next.height,
    brand: {
      ...previous.brand,
      primaryColor:
        previous.brand.primaryColor === old?.brand.primaryColor
          ? next.brand.primaryColor
          : previous.brand.primaryColor,
    },
    variables: { ...next.variables, ...previous.variables },
  })
}
