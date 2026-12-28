import { type Layer, type Project, parseProject, uid } from '../schema/index.ts'
import { validateWorkflow } from '../workflow/index.ts'
export type Part = 'template' | 'library' | 'page' | 'flow' | 'style' | 'theme'
export function copyAppearance(layer: Layer) {
  const { size, weight, radius, opacity, fill, color, hover, press, shadow } = layer
  return { size, weight, radius, opacity, fill, color, hover, press, shadow }
}
function matchStyles(source: Project, dest: Project) {
  const samplePages = new Map(source.pages.map((page) => [page.id, page]))
  const matched: { layer: Layer; match: Layer }[] = []
  const skipped: string[] = []
  const pages: { page: Project['pages'][number]; fill: string }[] = []
  for (const page of dest.pages) {
    const sample = samplePages.get(page.id)
    if (!sample) {
      skipped.push(page.name + ' · 缺少同名页面标识，跳过 ' + page.layers.length + ' 层')
      continue
    }
    const byId = new Map(sample.layers.map((layer) => [layer.id, layer]))
    const before = matched.length
    for (const layer of page.layers) {
      const match = byId.get(layer.id)
      if (!match || match.type !== layer.type) {
        skipped.push(page.name + ' / ' + layer.name + ' · ' + (match ? '类型不同' : '无匹配标识'))
        continue
      }
      matched.push({ layer, match })
    }
    if (matched.length > before) pages.push({ page, fill: sample.fill })
  }
  return { matched, skipped, pages }
}
function styleProject(source: Project, dest: Project) {
  const { matched, pages } = matchStyles(source, dest)
  if (!matched.length) throw Error('没有可匹配的图层，请改用品牌主题或复制页面')
  dest.brand.primaryColor = source.brand.primaryColor
  for (const { page, fill } of pages) page.fill = fill
  for (const { layer, match } of matched) {
    Object.assign(layer, copyAppearance(match))
    if (match.hover === undefined) delete layer.hover
    if (match.press === undefined) delete layer.press
    if (layer.type === 'art') layer.prop.scene = match.prop.scene ?? source.template
    if (match.prop.variant) layer.prop.variant = match.prop.variant
    else delete layer.prop.variant
    if (layer.type === 'agreement') layer.prop.linkColor = match.prop.linkColor ?? 'primary'
  }
  return parseProject(dest)
}
export function changes(source: Project, dest: Project) {
  const byId = new Map(dest.pages.map((p) => [p.id, p]))
  const incoming = new Set(source.pages.map((p) => p.id))
  const pages = source.pages
    .filter((p) => JSON.stringify(p) !== JSON.stringify(byId.get(p.id)))
    .map((p) => p.name)
  const removed = dest.pages.filter((p) => !incoming.has(p.id)).map((p) => p.name)
  const flow = JSON.stringify(source.flow) !== JSON.stringify(dest.flow)
  return { pages, removed, flow }
}
export function reuse(source: Project, dest: Project, mode: Part, id?: string) {
  const out = structuredClone(dest)
  if (mode === 'theme') {
    out.brand.primaryColor = source.brand.primaryColor
    out.theme = source.theme
    return parseProject(out)
  }
  if (mode === 'style') return styleProject(source, out)
  if (mode === 'page') {
    const page = source.pages.find((p) => p.id === id)
    if (!page) throw Error('请选择要复制的页面')
    out.pages.push({ ...page, id: uid() })
  } else if (mode === 'flow') {
    if (validateWorkflow(source.flow, dest.pages).length) throw Error('目标工程缺少流程引用的页面或流程无效')
    out.flow = source.flow
  } else if (mode === 'template') {
    out.template = source.template
    out.templateVersion = source.templateVersion
    out.width = source.width
    out.height = source.height
    out.flow = source.flow
    out.pages = source.pages
  }
  if (mode === 'template' || mode === 'library') {
    const groups = new Map(dest.library.map((c) => [c.name, c]))
    for (const c of source.library) {
      const existing = groups.get(c.name)
      if (!existing || existing.version < c.version) groups.set(c.name, c)
    }
    out.library = [...groups.values()]
  }
  out.variables = { ...source.variables, ...dest.variables }
  return parseProject(out)
}

export function reuseReport(source: Project, dest: Project, mode: Part, id?: string) {
  const skipped: string[] = [],
    details: string[] = []
  let total = 0,
    matched = 0
  const flowErrors = mode === 'flow' ? validateWorkflow(source.flow, dest.pages) : []
  if (mode === 'style') {
    const styles = matchStyles(source, dest)
    total = dest.pages.reduce((n, p) => n + p.layers.length, 0)
    matched = styles.matched.length
    skipped.push(...styles.skipped)
    details.push('匹配 ' + matched + ' / ' + total + ' 个图层')
  }
  if (mode === 'template') {
    const diff = changes(source, dest)
    details.push(
      '新增或修改　' + (diff.pages.join('、') || '无'),
      '移除　' + (diff.removed.join('、') || '无'),
    )
    if (source.template === dest.template && source.templateVersion !== dest.templateVersion)
      details.push('模板版本　' + dest.templateVersion + ' → ' + source.templateVersion)
  }
  if (mode === 'style' || mode === 'theme')
    details.push('品牌色　' + dest.brand.primaryColor + ' → ' + source.brand.primaryColor)
  if (mode === 'theme') {
    const names = { font: '字体', spacing: '控件间距', shadow: '投影', animation: '入场动画', radius: '圆角' }
    for (const key of Object.keys(names) as (keyof typeof names)[]) {
      const old = dest.theme?.[key],
        next = source.theme?.[key]
      if (old !== next) details.push(names[key] + '　' + (old ?? '默认') + ' → ' + (next ?? '默认'))
    }
  }
  if (mode === 'flow' || mode === 'template')
    details.push('流程　' + (JSON.stringify(source.flow) !== JSON.stringify(dest.flow) ? '替换' : '无变化'))
  skipped.push(...flowErrors)
  if (mode === 'page') {
    const page = source.pages.find((p) => p.id === id)
    if (page) details.push('新增 ' + page.name + ' · ' + page.layers.length + ' 层')
  }
  if (mode === 'library' || mode === 'template') {
    const local = new Map(dest.library.map((c) => [c.name, c.version]))
    for (const c of source.library) {
      const v = local.get(c.name)
      if (v !== undefined && v >= c.version)
        skipped.push(c.name + ' · 保留本地 v' + v + '，来源 v' + c.version)
      else {
        matched++
        details.push(c.name + ' · ' + (v ? 'v' + v + ' → ' : '新增 ') + 'v' + c.version)
      }
    }
    if (mode === 'library') details.unshift('可导入 ' + matched + ' / ' + source.library.length + ' 个组件组')
  }
  if (mode !== 'style' && mode !== 'theme') {
    for (const key of Object.keys(source.variables))
      if (Object.hasOwn(dest.variables, key) && source.variables[key] !== dest.variables[key])
        skipped.push('保留当前变量 ' + key)
  }
  const blocked = (mode === 'style' && !matched) || (mode === 'library' && !matched) || flowErrors.length > 0
  return { matched, total, details, skipped, blocked }
}
