import { useRef, useState, useEffect } from 'react'
import { type Project, type Layer } from '../schema/index.ts'
import { runWorkflow, type FlowBranch, type WorkflowHost } from '../workflow/index.ts'
import { LayerView, position, type Session } from '../components/index.tsx'
import { actions } from '../plugin-sdk/index.ts'
import '../plugin-sdk/extensions.tsx'
import '../components/skin.css'

export type Runtime = 'windows' | 'preview' | 'onboarding'
type Scenario = 'ok' | 'disk' | 'error' | 'denied'
type Webview = {
  postMessage: (cmd: string) => void
  addEventListener: (type: 'message', fn: (e: MessageEvent) => void) => void
  removeEventListener: (type: 'message', fn: (e: MessageEvent) => void) => void
}
const env = window as Window & {
  chrome?: { webview?: Webview }
  erbOnboarding?: { done: () => void; dismiss: () => void; minimize: () => void }
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
export function Installer({
  project: p,
  mode = 'preview',
  scenario = 'ok',
  onDone,
}: {
  project: Project
  mode?: Runtime
  scenario?: Scenario
  onDone?: () => void
}) {
  const web = mode === 'windows' ? env.chrome?.webview : undefined
  const [page, setPage] = useState('welcome'),
    [terms, showTerms] = useState(false),
    [note, notify] = useState(''),
    [status, report] = useState('')
  const [path, setPath] = useState('C:\\Users\\User\\AppData\\Local\\Programs\\' + p.app.name)
  const [freeMB, space] = useState<number | undefined>(web ? undefined : scenario === 'disk' ? 10 : 128000)
  const [progress, advance] = useState(-1),
    [finished, finish] = useState(false),
    [leaving, leave] = useState(false)
  const [values, set] = useState<Record<string, boolean>>({
    agreed: !p.features.license,
    desktopShortcut: p.features.desktopShortcut,
    autoLaunch: p.features.autoLaunch,
  })
  const latest = useRef(values)
  latest.current = values
  const modules = useRef<Session['components']>(
    mode === 'preview' ? [{ id: 'sample', label: '示例素材', selected: true }] : [],
  )
  const respond = useRef<((branch: FlowBranch) => void) | undefined>(),
    done = useRef<((ok: boolean) => void) | undefined>()
  const toggle = (key: string, v: boolean) => {
    latest.current = { ...latest.current, [key]: v }
    set(latest.current)
    notify('')
  }
  const close = () => {
    if (web) web.postMessage('close')
    else if (mode === 'onboarding') env.erbOnboarding?.done()
    else if (onDone) onDone()
    else finish(true)
  }
  const [dialog, ask] = useState(''),
    reply = useRef<(ok: boolean) => void>()
  const current = p.pages.find((a) => a.id === (terms ? 'license' : page))
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal
    let failed = false
    const listener = ({ data }: MessageEvent) => {
      if (data?.type !== 'state') return
      if (Array.isArray(data.components)) modules.current = data.components
      setPath(data.path)
      space(data.freeMB)
      if (data.phase === 'error') {
        report(data.error)
        notify(data.error)
      }
      if (['success', 'error'].includes(data.phase)) {
        done.current?.(data.phase === 'success')
        done.current = undefined
      }
    }
    web?.addEventListener('message', listener)
    web?.postMessage('ready')
    const install = async (pageId?: string) => {
      setPage(pageId ?? 'progress')
      report('正在安装应用…')
      advance(-1)
      if (mode === 'windows') {
        if (!web) throw Error('安装宿主不可用')
        const selected = modules.current
          ?.filter((c) => latest.current['component.' + c.id] ?? c.selected)
          .map((c) => c.id)
        const command = latest.current.desktopShortcut ? 'install' : 'install-no-desktop'
        return new Promise<boolean>((resolve) => {
          done.current = resolve
          web.postMessage(command + (modules.current?.length ? ':' + selected?.join(',') : ''))
        })
      }
      for (let i = 0; i <= 100; i += 5) {
        signal.throwIfAborted()
        advance(i)
        await wait(80)
      }
      if (!failed && (scenario === 'error' || scenario === 'denied')) {
        failed = true
        report(scenario === 'denied' ? '系统拒绝了安装权限' : '模拟安装失败，请重试')
        return false
      }
      return true
    }
    const host: WorkflowHost = {
      pages: p.pages,
      actions: [...actions.keys()],
      page: (id) =>
        new Promise((resolve) => {
          setPage(id)
          leave(false)
          respond.current = resolve
        }),
      condition: (key) => latest.current[key] === true,
      perform: async (n) => {
        if (n.kind === 'check') {
          if (scenario === 'disk' && !failed) {
            failed = true
            report('磁盘可用空间不足')
            return false
          }
          web?.postMessage('check')
          return true
        }
        if (n.kind === 'install') return install(n.pageId)
        if (n.kind === 'dialog')
          return new Promise((resolve) => {
            ask(n.message || n.label)
            reply.current = resolve
          })
        const handler = actions.get(n.key ?? '')
        if (!handler) throw Error('扩展未注册')
        return handler.run({ project: p, values: { ...latest.current }, simulation: mode === 'preview' })
      },
    }
    if (mode !== 'onboarding')
      void runWorkflow(p.flow, host, signal)
        .then(() => {
          if (!signal.aborted) close()
        })
        .catch((e) => {
          if (!signal.aborted) notify(e.message)
        })
    return () => {
      controller.abort()
      web?.removeEventListener('message', listener)
    }
  }, [p, mode, scenario])
  function act(action: Layer['action']) {
    if (leaving) return
    if (action === 'close') {
      if (mode === 'onboarding') env.erbOnboarding?.dismiss()
      else close()
      return
    }
    if (action === 'minimize' && mode === 'onboarding') {
      env.erbOnboarding?.minimize()
      return
    }
    if (action === 'license') {
      showTerms(true)
      return
    }
    if (action === 'back') {
      showTerms(false)
      toggle('agreed', true)
      return
    }
    if (action === 'browse' && !web) {
      setPath('D:\\Apps\\' + p.app.name)
      return
    }
    if (['browse', 'minimize', 'drag'].includes(action)) {
      web?.postMessage(action)
      return
    }
    if (action === 'launch') {
      if (web) web.postMessage('launch')
      else close()
      return
    }
    if (action !== 'next' && action !== 'alternate') return
    if (
      action === 'next' &&
      page === 'welcome' &&
      p.features.license &&
      !latest.current.agreed &&
      current?.layers.some((l) => l.type === 'agreement' && !l.hidden)
    ) {
      notify('请先阅读并同意用户协议')
      return
    }
    if (mode === 'onboarding') {
      close()
      return
    }
    const cb = respond.current
    if (!cb) return
    if (
      page === 'welcome' &&
      action === 'alternate' &&
      p.features.license &&
      !latest.current.agreed &&
      current?.layers.some((l) => l.type === 'agreement' && !l.hidden)
    ) {
      notify('请先阅读并同意用户协议')
      return
    }
    respond.current = undefined
    notify('')
    const animated = current?.layers.some((l) => l.exit !== 'none')
    if (animated) leave(true)
    setTimeout(
      () => {
        leave(false)
        cb(action)
      },
      animated ? 210 : 0,
    )
  }
  const session: Session = {
    path,
    freeMB,
    progress,
    status,
    values,
    toggle,
    onAction: act,
    components: modules.current,
  }
  const message = dialog || note
  function dismiss(ok: boolean) {
    if (dialog) {
      reply.current?.(ok)
      ask('')
    }
    notify('')
  }
  return (
    <div
      style={{
        width: p.width,
        height: p.height,
        overflow: 'hidden',
        position: 'relative',
        background: current?.fill ?? 'white',
        fontFamily: 'sans-serif',
      }}
    >
      {finished ? (
        <div style={{ padding: 32 }}>预览已结束</div>
      ) : (
        current?.layers
          .filter((l) => !l.hidden)
          .map((l) => {
            if (
              page === 'welcome' &&
              l.id === 'link' &&
              (!p.features.customDirectory || mode === 'onboarding')
            )
              return null
            const layer = mode === 'onboarding' && l.id === 'primary' ? { ...l, text: '开始使用' } : l
            return (
              <div
                key={current.id + '-' + l.id}
                style={{
                  ...position(l),
                  animation:
                    leaving && l.exit !== 'none' ? 'erb-' + l.exit + ' .21s ease-in reverse' : undefined,
                }}
              >
                <LayerView project={p} layer={layer} session={session} />
              </div>
            )
          })
      )}
      {message && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            background: '#10182644',
          }}
        >
          <div
            style={{ padding: 24, maxWidth: '70%', background: 'white', borderRadius: 8, color: '#14212f' }}
          >
            <p>{message}</p>
            {dialog && <button onClick={() => dismiss(false)}>取消</button>}{' '}
            <button onClick={() => dismiss(true)}>确定</button>
          </div>
        </div>
      )}
    </div>
  )
}
