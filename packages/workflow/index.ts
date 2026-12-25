import { workflowSchema, type Workflow } from './model.ts'
import { validateWorkflow } from './validation.ts'
export * from './model.ts'
export { validateWorkflow } from './validation.ts'

import { executeWorkflow, type WorkflowHost } from './runtime.ts'
export type { WorkflowHost } from './runtime.ts'

export async function runWorkflow(input: Workflow, host: WorkflowHost, signal?: AbortSignal): Promise<void> {
  const problems = validateWorkflow(input, host.pages, host.actions)
  if (problems.length) throw new Error(problems.join('；'))
  return executeWorkflow(workflowSchema.parse(input), host, signal)
}
