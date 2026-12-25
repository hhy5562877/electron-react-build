import type { FlowNode, FlowPage, Workflow, FlowBranch } from './model.ts'

export interface WorkflowHost {
  pages?: readonly FlowPage[]
  actions?: readonly string[]
  page: (pageId: string) => Promise<FlowBranch>
  condition: (key: string) => boolean
  perform: (node: FlowNode) => Promise<boolean>
}

async function step(node: FlowNode, host: WorkflowHost): Promise<FlowBranch> {
  if (node.kind === 'start') return 'next'
  if (node.kind === 'page') {
    const response = await host.page(node.pageId!)
    if (response !== 'next' && response !== 'alternate') throw new Error('页面响应无效')
    return response
  }
  const result = node.kind === 'condition' ? host.condition(node.key!) : await host.perform({ ...node })
  if (typeof result !== 'boolean') throw new Error('动作响应无效')
  return result ? 'next' : 'alternate'
}

export async function executeWorkflow(input: Workflow, host: WorkflowHost, signal?: AbortSignal): Promise<void> {
  const { nodes, edges } = input
  let current = nodes.find((node) => node.kind === 'start')!
  while (current.kind !== 'end') {
    signal?.throwIfAborted()
    const branch = await step(current, host)
    signal?.throwIfAborted()
    const paths = edges.filter((edge) => edge.source === current.id)
    const link = paths.find((edge) => edge.branch === branch) ?? paths.find((edge) => edge.branch === 'next')!
    current = nodes.find((node) => node.id === link.target)!
  }
}
