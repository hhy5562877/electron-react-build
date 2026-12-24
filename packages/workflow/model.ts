import { z } from 'zod'

export const kindNames = {
  start: '开始',
  page: '显示页面',
  condition: '条件判断',
  check: '环境检测',
  install: '执行安装',
  dependency: '安装依赖',
  action: '扩展动作',
  dialog: '确认弹窗',
  end: '结束',
} as const

const keyPattern = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,79}$/
const key = z.string().regex(keyPattern)
const coordinate = z.number().min(-100_000).max(100_000)
const nodeSchema = z.strictObject({
  id: key,
  kind: z.enum(Object.keys(kindNames) as [keyof typeof kindNames]),
  label: z.string().max(80),
  x: coordinate,
  y: coordinate,
  pageId: key.optional(),
  key: key.optional(),
  message: z.string().max(500).optional(),
})

export const workflowSchema = z.strictObject({
  nodes: z.array(nodeSchema).max(128),
  edges: z
    .array(
      z.strictObject({
        source: key,
        target: key,
        branch: z.enum(['next', 'alternate']),
      }),
    )
    .max(256),
})

export type Workflow = z.infer<typeof workflowSchema>
export type FlowNode = Workflow['nodes'][number]
export type FlowEdge = Workflow['edges'][number]
export type FlowPage = { id: string; name: string }
export type FlowBranch = FlowEdge['branch']

export function outputs(kind: FlowNode['kind']): Partial<Record<FlowBranch, string>> {
  switch (kind) {
    case 'start':
      return { next: '继续' }
    case 'end':
      return {}
    case 'page':
      return { next: '主操作', alternate: '次操作' }
    case 'dialog':
      return { next: '确认', alternate: '取消' }
    case 'condition':
      return { next: '是', alternate: '否' }
    default:
      return { next: '成功', alternate: '失败' }
  }
}

export function defaultWorkflow(pages: readonly FlowPage[]): Workflow {
  const page = (id: string, x: number, y: number): FlowNode => ({
    id,
    x,
    y,
    kind: 'page',
    pageId: id,
    label: pages.find((item) => item.id === id)?.name ?? id,
  })
  const connect = (source: string, target: string, branch: FlowBranch = 'next') => ({
    source,
    target,
    branch,
  })
  return {
    nodes: [
      { id: 'start', x: 0, y: 0, kind: 'start', label: '启动安装程序' },
      page('welcome', 0, 110),
      page('options', 300, 110),
      { id: 'check', x: 0, y: 265, kind: 'check', label: '环境检测' },
      { id: 'install', x: 0, y: 420, kind: 'install', pageId: 'progress', label: '执行安装' },
      page('error', -300, 345),
      page('success', 0, 575),
      { id: 'end', x: 300, y: 575, kind: 'end', label: '结束安装' },
    ],
    edges: [
      connect('start', 'welcome'),
      connect('welcome', 'check'),
      connect('welcome', 'options', 'alternate'),
      connect('options', 'check'),
      connect('options', 'welcome', 'alternate'),
      connect('check', 'install'),
      connect('check', 'error', 'alternate'),
      connect('install', 'success'),
      connect('install', 'error', 'alternate'),
      connect('error', 'check'),
      connect('error', 'welcome', 'alternate'),
      connect('success', 'end'),
    ],
  }
}
