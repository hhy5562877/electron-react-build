import { useState, useEffect, useRef } from 'react'
import { type Project, type Layer, type Page, layerSchema, parseProject, uid } from '../schema/index.ts'
import { createProject, names } from '../templates/index.ts'
import { controls } from '../plugin-sdk/index.ts'
declare global {
  interface Window {
    studio?: {
      initial(): Promise<Project | null>
      open(): Promise<Project | null>
      save(p: Project): Promise<boolean>
      build(p: Project, t: 'win' | 'linux' | 'mac'): Promise<string | null>
    }
  }
}
const key = 'erb.studio.draft.v1'
function loadDraft() {
  try {
    const text = localStorage.getItem(key)
    if (text) return parseProject(JSON.parse(text))
  } catch {
    /* preserve unreadable drafts until next edit */
  }
  return createProject()
}
export function useEditor() {
  const [previewState, preview] = useState<'normal' | 'hover' | 'press' | 'disabled'>('normal')
  const [p, update] = useState(loadDraft),
    [pageId, view] = useState('welcome'),
    [ids, select] = useState<string[]>(['primary'])
  const back = useRef<Project[]>([]),
    ahead = useRef<Project[]>([]),
    clip = useRef<Layer[]>([])
  const [saved, setSaved] = useState(true),
    [notice, say] = useState('')
  const page = p.pages.find((a) => a.id === pageId) ?? p.pages[0]
  const selected = page.layers.filter((l) => ids.includes(l.id)),
    active = selected.at(-1)
  useEffect(() => preview('normal'), [pageId, ids])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => say(''), 3500)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    window.studio
      ?.initial()
      .then((v) => {
        if (v) replace(v)
      })
      .catch(() => say('启动工程无效'))
  }, [])
  useEffect(() => {
    if (saved) return
    const id = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify(p))
        setSaved(true)
      } catch {
        say('本地空间不足，请手动保存工程')
      }
    }, 350)
    return () => clearTimeout(id)
  }, [p, saved])
  function commit(next: Project) {
    if (p === next) return
    back.current = [...back.current.slice(-59), p]
    ahead.current = []
    update(next)
    setSaved(false)
  }
  function replace(next: Project) {
    commit(parseProject(next))
    view(next.pages[0].id)
    select([])
  }
  function go(id: string) {
    view(id)
    select([])
  }
  function editPage(patch: Partial<Page>) {
    commit({ ...p, pages: p.pages.map((a) => (a === page ? { ...a, ...patch } : a)) })
  }
  function setLayers(layers: Layer[]) {
    editPage({ layers })
  }
  function patch(change: Partial<Layer>, targets = ids) {
    setLayers(page.layers.map((l) => (targets.includes(l.id) ? { ...l, ...change } : l)))
  }
  function choose(id: string, shift = false) {
    const layer = page.layers.find((l) => l.id === id)
    const group = layer?.group ? page.layers.filter((l) => l.group === layer.group).map((l) => l.id) : [id]
    select(!shift ? group : ids.includes(id) ? ids.filter((i) => !group.includes(i)) : [...ids, ...group])
  }
  function add(type: string, x?: number, y?: number) {
    const name = names[type] ?? controls.get(type)?.name ?? '组件'
    const id = uid(),
      square = ['logo', 'image', 'icon', 'ring'].includes(type),
      button = type === 'button',
      w = square ? 80 : 200,
      h = square ? 80 : type === 'line' ? 2 : 40
    const l = layerSchema.parse({
      type,
      id,
      name,
      x: x ?? Math.round((p.width - w) / 2),
      y: y ?? Math.round((p.height - h) / 2),
      w,
      h,
      text: type === 'select' ? '选项一|选项二' : type === 'lottie' ? '' : name,
      fill: button ? 'primary' : ['line', 'shape'].includes(type) ? '#c9d3e3' : 'transparent',
      color: button ? '#ffffff' : '#132538',
      radius: button ? 6 : 0,
      action: button ? 'next' : ['close', 'minimize', 'drag'].includes(type) ? type : 'none',
    })
    setLayers([...page.layers, l])
    select([id])
  }
  function undo(redo = false) {
    const from = redo ? ahead : back,
      to = redo ? back : ahead
    const item = from.current.pop()
    if (item) {
      to.current.push(p)
      update(item)
      setSaved(false)
    }
  }
  function paste(list = clip.current, offset = 12) {
    if (!list.length) return
    const group = list.length > 1 ? uid() : undefined
    const copy = list.map((l) => ({ ...l, group, x: l.x + offset, y: l.y + offset, id: uid() }))
    setLayers([...page.layers, ...copy])
    select(copy.map((l) => l.id))
  }
  function reorder(front: boolean) {
    const rest = page.layers.filter((l) => !ids.includes(l.id))
    setLayers(front ? [...rest, ...selected] : [...selected, ...rest])
  }
  function remove() {
    setLayers(page.layers.filter((l) => !ids.includes(l.id) || l.locked))
    select([])
  }
  function group() {
    if (active) patch({ group: active.group ? undefined : uid() })
  }
  function shortcut(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) return
    const k = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey
    if (mod && k === 'z') undo(e.shiftKey)
    else if (mod && k === 'y') undo(true)
    else if (mod && k === 'a') select(page.layers.filter((l) => !l.locked && !l.hidden).map((l) => l.id))
    else if (mod && k === 'c') clip.current = selected
    else if (mod && k === 'v') paste()
    else if (mod && k === 'd') paste(selected)
    else if (mod && k === 'g') group()
    else if (k === 'delete' || k === 'backspace') remove()
    else if (k === 'escape') select([])
    else if (k.startsWith('arrow') && active) {
      const n = e.shiftKey ? 10 : 1
      setLayers(
        page.layers.map((l) =>
          ids.includes(l.id) && !l.locked
            ? {
                ...l,
                x: l.x + (k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0),
                y: l.y + (k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0),
              }
            : l,
        ),
      )
    } else return
    e.preventDefault()
  }
  return {
    p,
    previewState,
    preview,
    page,
    selected,
    ids,
    active,
    back,
    ahead,
    notice,
    saved,
    commit,
    replace,
    go,
    select,
    choose,
    editPage,
    setLayers,
    patch,
    add,
    undo,
    paste,
    remove,
    reorder,
    group,
    shortcut,
    say,
  }
}
export type Editor = ReturnType<typeof useEditor>
