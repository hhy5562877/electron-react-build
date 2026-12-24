import type { ComponentType } from 'react'
import type { Project, Layer } from '../schema/index.ts'
export interface Control {
  id: string
  name: string
  fields: Record<string, string>
  render: ComponentType<{ layer: Layer; project: Project; onAction: () => void }>
}
export interface Action {
  id: string
  run: (ctx: {
    project: Project
    values: Readonly<Record<string, boolean>>
    simulation: boolean
  }) => Promise<boolean>
}
export interface Template {
  id: string
  version: string
  create: () => Project
}
export const controls = new Map<string, Control>()
export const actions = new Map<string, Action>()
export const templates = new Map<string, Template>()
function register<T extends { id: string }>(map: Map<string, T>, entry: T) {
  if (!/^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/.test(entry.id) || map.has(entry.id))
    throw new Error('扩展标识无效或冲突')
  map.set(entry.id, entry)
  return entry
}
export const defineComponent = (c: Control) => register(controls, c)
export const defineAction = (a: Action) => register(actions, a)
export const defineTemplate = (t: Template) => register(templates, t)
