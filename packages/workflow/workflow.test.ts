import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkflow, runWorkflow, validateWorkflow, type Workflow, type WorkflowHost } from './index.ts'

const pages = ['welcome', 'options', 'progress', 'success', 'error'].map((id) => ({ id, name: id }))

function fixture() {
  const calls: string[] = []
  const host: WorkflowHost = {
    pages,
    actions: ['dependencyA'],
    page: async (id) => {
      calls.push(id)
      return 'next'
    },
    perform: async (node) => {
      calls.push(node.kind)
      return true
    },
    condition: (key) => key === 'agreed',
  }
  return { host, calls, flow: defaultWorkflow(pages) }
}

test('默认快速安装依次经过检测、安装和完成', async () => {
  const { host, calls, flow } = fixture()
  await runWorkflow(flow, host)
  assert.deepEqual(calls, ['welcome', 'check', 'install', 'success'])
})

test('自定义选项及失败重试回到环境检测', async () => {
  const { host, calls, flow } = fixture()
  let fail = true
  host.page = async (id) => {
    calls.push(id)
    return id === 'welcome' ? 'alternate' : 'next'
  }
  host.perform = async (node) => {
    calls.push(node.kind)
    if (node.kind === 'install' && fail) {
      fail = false
      return false
    }
    return true
  }
  await runWorkflow(flow, host)
  assert.deepEqual(calls, ['welcome', 'options', 'check', 'install', 'error', 'check', 'install', 'success'])
})

test('取消时不再进入后续动作', async () => {
  const { host, calls, flow } = fixture()
  const controller = new AbortController()
  host.page = async () => {
    controller.abort()
    return 'next'
  }
  await assert.rejects(runWorkflow(flow, host, controller.signal), { name: 'AbortError' })
  assert.deepEqual(calls, [])
})

test('条件分支和可信依赖执行前检查注册信息', async () => {
  const { host, calls, flow } = fixture()
  Object.assign(
    flow.nodes.find((n) => n.id === 'check')!,
    { kind: 'condition', key: 'agreed' },
  )
  Object.assign(
    flow.nodes.find((n) => n.id === 'install')!,
    { kind: 'dependency', key: 'dependencyA' },
  )
  await assert.rejects(runWorkflow(flow, { ...host, actions: [] }), /已注册动作/)
  assert.deepEqual(calls, [])
  await runWorkflow(flow, host)
  assert.deepEqual(calls, ['welcome', 'dependency', 'success'])
})

test('运行期间的工程编辑不改变已校验的执行快照', async () => {
  const { host, calls, flow } = fixture()
  host.page = async () => {
    flow.edges.length = 0
    return 'next'
  }
  await runWorkflow(flow, host)
  assert.deepEqual(calls, ['check', 'install'])
})

test('自动循环和无交互即安装都会阻止运行', () => {
  const { flow } = fixture()
  flow.edges.find((e) => e.source === 'start')!.target = 'check'
  flow.edges.find((e) => e.source === 'install' && e.branch === 'alternate')!.target = 'check'
  const errors = validateWorkflow(flow, pages)
  assert.match(errors.join(' '), /用户交互/)
  assert.match(errors.join(' '), /循环/)
})

test('缺少必要出口、无效页面、重复连线、孤立节点及额外命令均被拒绝', () => {
  const { flow } = fixture()
  const broken: Workflow = structuredClone(flow)
  broken.edges.pop()
  broken.edges.push(broken.edges[0])
  const errors = validateWorkflow(
    broken,
    pages.filter((p) => p.id !== 'welcome'),
  ).join(' ')
  assert.match(errors, /缺少/)
  assert.match(errors, /有效页面/)
  assert.match(errors, /每个分支/)
  assert.match(errors, /无法到达/)
  assert.notDeepEqual(validateWorkflow({ ...flow, command: 'unsupported' }, pages), [])
})

test('拒绝来自错误宿主的隐式非布尔值', async () => {
  const { flow, host } = fixture()
  host.perform = async () => 'false' as unknown as boolean
  await assert.rejects(runWorkflow(flow, host), /动作响应无效/)
})
