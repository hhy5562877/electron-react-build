import { useLayoutEffect } from 'react'
import {
  Handle,
  MarkerType,
  Position,
  useUpdateNodeInternals,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import {
  CirclePlay,
  FileStack,
  Split,
  ShieldCheck,
  Download,
  PackagePlus,
  Puzzle,
  MessageSquare,
  Flag,
} from 'lucide-react'
import { kindNames, outputs, type FlowEdge, type FlowNode, type Workflow } from './model.ts'

export const symbols = {
  start: CirclePlay,
  page: FileStack,
  condition: Split,
  check: ShieldCheck,
  install: Download,
  dependency: PackagePlus,
  action: Puzzle,
  dialog: MessageSquare,
  end: Flag,
}

export type DiagramNode = Node<{ item: FlowNode; primary: Position; secondary: Position }, 'step'>

function Step({ data: { item, primary, secondary } }: NodeProps<DiagramNode>) {
  const refresh = useUpdateNodeInternals()
  useLayoutEffect(() => refresh(item.id), [refresh, item.id, primary, secondary])
  const Icon = symbols[item.kind]
  const labels = outputs(item.kind)
  return (
    <div className={'wf-step wf-' + item.kind}>
      {item.kind !== 'start' &&
        [Position.Top, Position.Left, Position.Right].map((side) => (
          <Handle key={side} id={side} position={side} type="target" title="输入" />
        ))}
      <span className="wf-symbol">
        <Icon size={18} />
      </span>
      <span className="wf-title">
        <small>{kindNames[item.kind]}</small>
        <strong title={item.label}>{item.label || '未命名'}</strong>
      </span>
      {labels.next && <Handle type="source" id="next" position={primary} title={labels.next} />}
      {labels.alternate && (
        <Handle type="source" id="alternate" position={secondary} title={labels.alternate} />
      )}
    </div>
  )
}

export const nodeTypes = { step: Step }

function sideOf(origin: FlowNode, other?: FlowNode) {
  return other && other.x < origin.x ? Position.Left : Position.Right
}

export function diagramNodes({ nodes, edges }: Workflow, active: string): DiagramNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return nodes.map((item) => {
    const paths = edges.filter((edge) => edge.source === item.id)
    const next = byId.get(paths.find((edge) => edge.branch === 'next')?.target ?? '')
    const alternate = byId.get(paths.find((edge) => edge.branch === 'alternate')?.target ?? '')
    const secondary = sideOf(item, alternate)
    const horizontal = next && Math.abs(next.x - item.x) > 200 && next.y < item.y + 95
    const primary = horizontal && sideOf(item, next) !== secondary ? sideOf(item, next) : Position.Bottom
    return {
      id: item.id,
      type: 'step',
      position: { x: item.x, y: item.y },
      measured: { width: 188, height: 68 },
      data: { item, primary, secondary },
      selected: item.id === active,
      ariaLabel: item.label,
    }
  })
}

export function edgeId(edge: FlowEdge) {
  return edge.source + ':' + edge.branch
}

export function diagramEdges({ nodes, edges }: Workflow, active: string): Edge[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return edges.flatMap((edge) => {
    const from = byId.get(edge.source)
    const to = byId.get(edge.target)
    if (!from || !to) return []
    const selected = active === edgeId(edge)
    const alternate = edge.branch === 'alternate'
    const color = selected ? '#1149dc' : alternate ? '#cb7d35' : '#6388dc'
    const targetHandle = Math.abs(from.x - to.x) >= 220 ? sideOf(to, from) : Position.Top
    return [
      {
        id: edgeId(edge),
        source: from.id,
        target: to.id,
        type: 'smoothstep',
        selected,
        sourceHandle: edge.branch,
        targetHandle,
        label: from.kind === 'start' ? '' : outputs(from.kind)[edge.branch],
        labelStyle: { fill: selected ? '#1149dc' : alternate ? '#a55b1d' : '#355588', fontSize: 12 },
        labelBgStyle: { fill: '#f6f8fb' },
        style: { stroke: color, strokeWidth: selected ? 2.7 : 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
      },
    ]
  })
}
