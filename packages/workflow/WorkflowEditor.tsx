import { useMemo, useRef, useState } from 'react'
import { ReactFlow, Background, Controls, type ReactFlowInstance, type XYPosition } from '@xyflow/react'
import { Plus } from 'lucide-react'
import { kindNames, outputs, type FlowBranch, type FlowNode } from './model.ts'
import { diagramEdges, diagramNodes, edgeId, nodeTypes, symbols, type DiagramNode } from './graph.tsx'
import { Inspector, type EditorProps } from './Inspector.tsx'
import '@xyflow/react/dist/style.css'
import './workflow.css'

const kinds = Object.keys(kindNames) as FlowNode['kind'][]
const defaults = ['agreed', 'desktopShortcut', 'autoLaunch']
const dragType = 'application/erb-flow-kind'
const coords = (p: XYPosition) => ({ x: Math.round(p.x), y: Math.round(p.y) })

export default function WorkflowEditor(props: EditorProps) {
  const { value, onChange, pages, variables = defaults, actions = [] } = props
  const [active, select] = useState('')
  const diagram = useRef<ReactFlowInstance<DiagramNode> | null>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: string; position: XYPosition }>()
  const nodes = useMemo(() => diagramNodes(value, active), [value, active])
  const edges = useMemo(() => diagramEdges(value, active), [value, active])

  function add(kind: FlowNode['kind'], at?: XYPosition) {
    if (!diagram.current || !canvas.current || value.nodes.length >= 128) return
    if (kind === 'start' && value.nodes.some((n) => n.kind === 'start')) return
    const rect = canvas.current.getBoundingClientRect()
    const point = diagram.current.screenToFlowPosition(
      at ?? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
    )
    const node: FlowNode = {
      id: crypto.randomUUID(),
      ...coords({ x: point.x - 94, y: point.y - 34 }),
      label: kindNames[kind],
      kind,
    }
    while (value.nodes.some((n) => Math.abs(n.x - node.x) < 30 && Math.abs(n.y - node.y) < 30)) {
      node.x += 32
      node.y += 32
    }
    if (kind === 'page') node.pageId = pages[0]?.id
    if (kind === 'install') node.pageId = 'progress'
    if (kind === 'condition') node.key = variables[0]
    if (kind === 'action' || kind === 'dependency') node.key = actions[0]
    onChange({ ...value, nodes: [...value.nodes, node] })
    select(node.id)
  }

  function remove() {
    if (!active) return
    onChange({
      nodes: value.nodes.filter((node) => node.id !== active),
      edges: value.edges.filter(
        (edge) => edgeId(edge) !== active && edge.source !== active && edge.target !== active,
      ),
    })
    select('')
  }

  function connect(source: string, branch: FlowBranch, target: string) {
    const from = value.nodes.find((n) => n.id === source)
    if (!from || !outputs(from.kind)[branch] || source === target) return
    const next = value.edges.filter((edge) => edge.source !== source || edge.branch !== branch)
    if (target) next.push({ source, branch, target })
    onChange({ ...value, edges: next })
  }

  return (
    <div
      className="wf-editor"
      onKeyDown={(e) => {
        if (e.key === 'Delete' && (e.target as HTMLElement).closest('.wf-canvas')) {
          e.stopPropagation()
          remove()
        }
      }}
    >
      <aside className="wf-tools">
        <h3>节点库</h3>
        {kinds.map((kind) => {
          const Icon = symbols[kind]
          const disabled =
            value.nodes.length >= 128 || (kind === 'start' && value.nodes.some((n) => n.kind === 'start'))
          return (
            <button
              className={'wf-' + kind}
              key={kind}
              title={kindNames[kind]}
              disabled={disabled}
              draggable={!disabled}
              onDragStart={(e) => e.dataTransfer.setData(dragType, kind)}
              onClick={() => add(kind)}
            >
              <span className="wf-symbol">
                <Icon size={16} />
              </span>
              {kindNames[kind]}
              <Plus size={14} />
            </button>
          )
        })}
      </aside>
      <div
        ref={canvas}
        className="wf-canvas"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(dragType)) e.preventDefault()
        }}
        onDrop={(e) => {
          e.preventDefault()
          const kind = kinds.find((item) => item === e.dataTransfer.getData(dragType))
          if (kind) add(kind, { x: e.clientX, y: e.clientY })
        }}
      >
        <ReactFlow<DiagramNode>
          nodes={drag ? nodes.map((n) => (n.id === drag.id ? { ...n, position: drag.position } : n)) : nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onInit={(instance) => {
            diagram.current = instance
          }}
          onNodeClick={(_, n) => select(n.id)}
          onPaneClick={() => select('')}
          onEdgeClick={(_, edge) => select(edge.id)}
          onNodeDragStart={(_, n) => select(n.id)}
          onNodeDrag={(_, n) => setDrag({ id: n.id, position: n.position })}
          onNodeDragStop={(_, n) => {
            onChange({
              ...value,
              nodes: value.nodes.map((item) =>
                item.id === n.id ? { ...item, ...coords(n.position) } : item,
              ),
            })
            setDrag(undefined)
          }}
          onConnect={(c) => connect(c.source, c.sourceHandle as FlowBranch, c.target)}
          isValidConnection={(c) => c.source !== c.target}
          deleteKeyCode={null}
          multiSelectionKeyCode={null}
          edgesReconnectable={false}
          nodeExtent={[
            [-100000, -100000],
            [100000, 100000],
          ]}
          translateExtent={[
            [-99000, -99000],
            [99000, 99000],
          ]}
          fitView
          fitViewOptions={{ padding: 0.14, maxZoom: 1.15 }}
          minZoom={0.15}
          maxZoom={2.5}
        >
          <Background gap={20} size={1.15} color="#c5cfdd" />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div>
      <Inspector
        {...props}
        actions={actions}
        variables={variables}
        active={active}
        connect={connect}
        onRemove={remove}
      />
    </div>
  )
}
