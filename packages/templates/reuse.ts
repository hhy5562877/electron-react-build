import { type Project, parseProject, uid } from '../schema/index.ts'
import { validateWorkflow } from '../workflow/index.ts'
export type Part = 'template' | 'library' | 'page' | 'flow'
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
