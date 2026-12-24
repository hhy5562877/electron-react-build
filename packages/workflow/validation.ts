import { kindNames, outputs, workflowSchema, type Workflow, type FlowNode, type FlowPage } from './model.ts'

function nodeIssues(node: FlowNode, pages?: readonly FlowPage[], actions?: readonly string[]) {
  const problems: string[] = []
  const { kind, pageId, key } = node
  if (!node.label.trim()) problems.push('请填写名称')
  if (kind === 'page' || kind === 'install') {
    if (!pageId || (pages && !pages.some((page) => page.id === pageId))) problems.push('请关联有效页面')
  }
  if (kind === 'condition' && !key) problems.push('请指定判断变量')
  if (kind === 'action' || kind === 'dependency') {
    if (!key || (actions && !actions.includes(key))) problems.push('请绑定已注册动作')
  }
  if (kind === 'dialog' && !node.message?.trim()) problems.push('请填写弹窗内容')
  return problems.map((problem) => (node.label.trim() || kindNames[kind]) + ' · ' + problem)
}

function reachable(initial: string[], links: Map<string, string[]>, stop = new Set<string>()) {
  const seen = new Set<string>()
  const stack = [...initial]
  while (stack.length) {
    const id = stack.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    if (!stop.has(id)) stack.push(...(links.get(id) ?? []))
  }
  return seen
}

function pathIssues({ nodes, edges }: Workflow) {
  const problems: string[] = []
  const links = new Map<string, string[]>()
  const reverse = new Map<string, string[]>()
  const start = nodes.filter((node) => node.kind === 'start').map((node) => node.id)
  const end = nodes.filter((node) => node.kind === 'end').map((node) => node.id)
  if (start.length !== 1) problems.push('流程必须有且只有一个开始节点')
  if (!end.length) problems.push('流程缺少结束节点')
  if (problems.length) return problems

  for (const { source, target } of edges) {
    links.set(source, [...(links.get(source) ?? []), target])
    reverse.set(target, [...(reverse.get(target) ?? []), source])
  }
  const interactive = new Set(
    nodes.filter((node) => node.kind === 'page' || node.kind === 'dialog').map((n) => n.id),
  )
  const visited = reachable(start, links)
  const canExit = reachable(end, reverse)
  const automatic = reachable(start, links, interactive)
  for (const node of nodes) {
    const { id, kind, label } = node
    if (!visited.has(id)) problems.push(label + ' · 从开始节点无法到达')
    else if (!canExit.has(id)) problems.push(label + ' · 无法到达结束节点')
    if (automatic.has(id) && ['install', 'dependency', 'action'].includes(kind)) {
      problems.push(label + ' · 执行前需要用户交互')
    }
    if (!interactive.has(id) && reachable(links.get(id) ?? [], links, interactive).has(id)) {
      problems.push(label + ' · 存在无需交互的循环')
    }
  }
  return problems
}

export function validateWorkflow(
  input: unknown,
  pages?: readonly FlowPage[],
  actions?: readonly string[],
): string[] {
  const parsed = workflowSchema.safeParse(input)
  if (!parsed.success) return ['流程格式无效，请检查节点属性和数量']
  const { nodes, edges } = parsed.data
  const problems = nodes.flatMap((node) => nodeIssues(node, pages, actions))
  const byId = new Map(nodes.map((node) => [node.id, node]))
  if (byId.size !== nodes.length) problems.push('流程节点标识重复')
  const connected = new Set<string>()
  for (const { source, branch, target } of edges) {
    const from = byId.get(source)
    const to = byId.get(target)
    if (!from || !to || !outputs(from.kind)[branch] || to.kind === 'start' || source === target) {
      problems.push('存在无效连线')
    }
    const port = source + ':' + branch
    if (connected.has(port)) problems.push('每个分支仅允许指向一个节点')
    connected.add(port)
  }
  for (const node of nodes) {
    for (const [branch, description] of Object.entries(outputs(node.kind))) {
      if (node.kind === 'page' && branch === 'alternate') continue
      if (!connected.has(node.id + ':' + branch))
        problems.push(node.label + ' · 缺少「' + description + '」连线')
    }
  }
  return [...new Set([...problems, ...pathIssues(parsed.data)])]
}
