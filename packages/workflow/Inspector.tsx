import { CheckCircle2, CircleAlert, Trash2 } from 'lucide-react'
import { kindNames, outputs, type FlowNode, type FlowPage, type Workflow, type FlowBranch } from './model.ts'
import { edgeId } from './graph.tsx'
import { validateWorkflow } from './validation.ts'

export type EditorProps = {
  value: Workflow
  pages: readonly FlowPage[]
  actions?: readonly string[]
  variables?: readonly string[]
  onChange: (next: Workflow) => void
}

type Props = EditorProps & {
  active: string
  onRemove: () => void
  connect: (source: string, branch: FlowBranch, target: string) => void
}

function Properties({
  node,
  pages,
  value,
  onChange,
  actions,
  variables,
  connect,
}: Props & { node: FlowNode }) {
  const change = (patch: Partial<FlowNode>) =>
    onChange({
      ...value,
      nodes: value.nodes.map((item) => (node.id === item.id ? { ...node, ...patch } : item)),
    })
  const options = node.kind === 'condition' ? variables : actions
  return (
    <>
      <label>
        节点名称
        <input maxLength={80} value={node.label} onChange={(e) => change({ label: e.target.value })} />
      </label>
      {['page', 'install'].includes(node.kind) && (
        <label>
          {node.kind === 'page' ? '关联页面' : '进度页面'}
          <select value={node.pageId ?? ''} onChange={(e) => change({ pageId: e.target.value || undefined })}>
            <option value="">选择页面</option>
            {pages.map((page) => (
              <option key={page.id} value={page.id}>
                {page.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {['condition', 'dependency', 'action'].includes(node.kind) && (
        <label>
          {node.kind === 'condition' ? '判断变量' : '注册动作'}
          <select value={node.key ?? ''} onChange={(e) => change({ key: e.target.value || undefined })}>
            <option value="">请选择</option>
            {options?.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      )}
      {node.kind === 'dialog' && (
        <label>
          弹窗内容
          <textarea
            maxLength={500}
            value={node.message ?? ''}
            onChange={(e) => change({ message: e.target.value })}
          />
        </label>
      )}
      {node.kind !== 'end' && <h4>后续节点</h4>}
      {Object.entries(outputs(node.kind)).map(([branch, name]) => {
        const current = value.edges.find((e) => e.source === node.id && e.branch === branch)
        return (
          <label key={branch} className={'wf-port-' + branch}>
            {name}
            <select
              value={current?.target ?? ''}
              onChange={(e) => connect(node.id, branch as FlowBranch, e.target.value)}
            >
              <option value="">
                {node.kind === 'page' && branch === 'alternate' ? '跟随主操作' : '未连接'}
              </option>
              {value.nodes
                .filter((n) => n.id !== node.id && n.kind !== 'start')
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
            </select>
          </label>
        )
      })}
    </>
  )
}

export function Inspector(props: Props) {
  const { value, active, pages, actions, onRemove } = props
  const node = value.nodes.find((item) => item.id === active)
  const edge = value.edges.find((item) => edgeId(item) === active)
  const issues = validateWorkflow(value, pages, actions)
  const name = (id: string) => value.nodes.find((item) => item.id === id)?.label
  return (
    <aside className="wf-inspector">
      <h3>{node ? kindNames[node.kind] : edge ? '连线' : '安装流程'}</h3>
      {node && <Properties {...props} node={node} />}
      {edge && (
        <p>
          {name(edge.source)} → {name(edge.target)}
        </p>
      )}
      {!edge && !node && (
        <p>
          {value.nodes.length} 个节点 · {value.edges.length} 条连线
        </p>
      )}
      {(edge || node) && (
        <button className="wf-delete" onClick={onRemove}>
          <Trash2 size={15} />
          删除{edge ? '连线' : '节点'}
        </button>
      )}
      <div className={'wf-validation' + (issues.length ? ' has-issues' : '')} aria-live="polite">
        <b>
          {issues.length ? <CircleAlert size={16} /> : <CheckCircle2 size={16} />}
          {issues.length ? issues.length + ' 个流程问题' : '流程校验通过'}
        </b>
        {issues.map((issue) => (
          <p key={issue}>{issue}</p>
        ))}
      </div>
    </aside>
  )
}
