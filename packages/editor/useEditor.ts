import { useState, useEffect, useRef } from 'react'
import { type Project, type Layer, type Page, layerSchema, parseProject, uid } from '../schema/index.ts'
import { createProject, names } from '../templates/index.ts'
import { controls } from '../plugin-sdk/index.ts'
import { draft, type DocumentRef, type OpenDocument } from './drafts.ts'
interface BusinessApp {
  directory: string
  app: Project['app']
  logo: string
  components: { id: string; label: string; selected: boolean }[]
  placeholder: boolean
}
declare global {
  interface Window {
    studio?: {
      initial(): Promise<Project | null>
      document(action: 'open' | 'initial'): Promise<OpenDocument | null>
      chooseApp(): Promise<BusinessApp | null>
      write(id: string | undefined, p: Project, as: boolean): Promise<DocumentRef | null>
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
  const [doc, setDoc] = useState<DocumentRef>()
  const [business, setBusiness] = useState<BusinessApp>()
  const [keyName, setKey] = useState('untitled')
  const [dirty, setDirty] = useState(false)
  const [ready, setReady] = useState(false)
  const latest = useRef(p)
  latest.current = p
  const pending = useRef(false)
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
    async function bootstrap() {
      const initial = await window.studio?.document('initial')
      if (initial) await switchFile(initial.project, initial.file, initial)
      else {
        const last = localStorage.getItem('erb.lastDraft')
        const recovered = await draft(last || 'untitled')
        if (recovered) {
          update(parseProject(recovered.project))
          setKey(last || 'untitled')
          setDirty(true)
          say('已恢复本地草稿，请另存为或打开原文件')
        }
      }
    }
    bootstrap()
      .catch((err) => say('恢复失败 · ' + err.message))
      .finally(() => setReady(true))
  }, [])
  useEffect(() => {
    if (saved || !ready) return
    const id = setTimeout(() => {
      void flush()
        .then(() => {
          if (latest.current === p) setSaved(true)
        })
        .catch(() => say('草稿保存失败，请手动保存工程'))
    }, 200)
    return () => clearTimeout(id)
  }, [p, saved, ready, keyName])
  useEffect(() => {
    const guard = (ev: BeforeUnloadEvent) => {
      if (!saved) {
        ev.preventDefault()
        ev.returnValue = true
      }
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [saved])
  async function flush() {
    if (saved) return
    await draft(keyName, { project: p, revision: doc?.revision })
    localStorage.setItem('erb.lastDraft', keyName)
  }
  async function switchFile(
    next: Project,
    key: string = crypto.randomUUID(),
    record?: DocumentRef,
    app?: BusinessApp,
  ) {
    if (pending.current) throw Error('文件操作进行中')
    pending.current = true
    try {
      await flush()
      const recovery = await draft(key).catch(() => {
        say('无法读取本地草稿')
        return undefined
      })
      const restore =
        !!recovery &&
        window.confirm(
          (recovery.revision !== record?.revision ? '原文件已更新，恢复后请另存。' : '') +
            '恢复「' +
            recovery.project.app.name +
            '」未保存的草稿？',
        )
      const project = parseProject(restore ? recovery.project : next)
      setBusiness(app)
      setDoc(
        record && {
          ...record,
          compact: record.compact || (restore && recovery.revision !== record.revision),
        },
      )
      setKey(key)
      back.current = []
      ahead.current = []
      clip.current = []
      setSaved(!app || restore)
      setDirty(restore || !!app)
      update(project)
      view(project.pages[0].id)
      select([])
    } finally {
      pending.current = false
    }
  }
  async function readBusiness(app: BusinessApp) {
    const appKey = 'app:' + app.directory + ':' + app.app.appId
    // 直接打开工程时尚未绑定应用，只有同目录的同标识应用才能沿用原文件。
    const directory = business?.directory ?? doc?.file.replace(/[\\/][^\\/]+$/, '')
    const same = app.app.appId === p.app.appId && (directory === app.directory || keyName === appKey)
    const next = {
      ...p,
      app: app.app,
      brand: { ...p.brand, logo: app.logo || p.brand.logo },
      componentDefaults: same ? p.componentDefaults : undefined,
    }
    if (same) {
      setBusiness(app)
      commit(next)
    } else {
      await switchFile(next, appKey, undefined, app)
    }
  }
  async function write(as = false) {
    if (!window.studio || pending.current) return
    pending.current = true
    try {
      const next = await window.studio.write(doc?.id, parseProject(p), as || !!doc?.compact)
      if (!next) return
      setDoc(next)
      setKey(next.file)
      setDirty(latest.current !== p)
      setSaved(latest.current === p)
      await draft(keyName, null).catch(() => say('旧草稿未能清除'))
      if (keyName !== next.file) await draft(next.file, null)
      if (localStorage.getItem('erb.lastDraft') === keyName) localStorage.removeItem('erb.lastDraft')
      if (localStorage.getItem(key)) localStorage.removeItem(key)
      say('工程已保存 · ' + next.file)
    } finally {
      pending.current = false
    }
  }
  function commit(next: Project) {
    if (p === next) return
    back.current = [...back.current.slice(-59), p]
    ahead.current = []
    update(next)
    setDirty(true)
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
      setDirty(true)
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
    ready,
    dirty,
    doc,
    readBusiness,
    parts: business?.app.appId === p.app.appId ? business.components : [],
    switchFile,
    write,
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
