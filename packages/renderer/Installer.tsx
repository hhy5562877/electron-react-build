import { useRef, useState, useEffect } from 'react'
import { type Project, type Layer } from '../schema/index.ts'
import { translate } from '../schema/locale.ts'
import { capabilities, maintenanceAction, installationErrors } from './lifecycle.ts'
import type { FlowBranch } from '../workflow/model.ts'
import { executeWorkflow, type WorkflowHost } from '../workflow/runtime.ts'
import { LayerView, position, type Session } from '../components/index.tsx'
import { actions } from '../plugin-sdk/index.ts'
import '../plugin-sdk/extensions.tsx'
import '../components/skin.css'

export type Runtime = 'windows' | 'preview' | 'onboarding'
import { connect, stages, type Webview } from './bridge.ts'
export type Scenario =
  | 'ok'
  | 'disk'
  | 'error'
  | 'denied'
  | 'upgrade'
  | 'uninstall'
  | 'rollback'
  | 'download'
  | 'recovery'
  | 'reinstall'
  | 'downgrade'
  | 'busy'
  | 'network'
  | 'launch-failed'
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
  const available = capabilities(p)
  const t = (text: string) => translate(p, text)
  const [maintenance, setMaintenance] = useState('')
  const [launchFailed, failLaunch] = useState(false)
  const [diagnosis, showDiagnosis] = useState('')
  const diagnostics = useRef<string[]>([])
  const record = (event: string) => {
    diagnostics.current = [...diagnostics.current.slice(-24), new Date().toISOString() + ' ' + event]
  }
  const copyDiagnostics = async () => {
    const lines = diagnostics.current.join('\n')
    try {
      await navigator.clipboard.writeText(lines)
      notify(t('诊断信息已复制'))
    } catch {
      showDiagnosis(lines)
    }
  }
  const [page, setPage] = useState('welcome'),
    [terms, showTerms] = useState(false),
    [note, notify] = useState(''),
    [status, report] = useState(''),
    [installedVersion, setVersion] = useState(''),
    [fields, setFields] = useState<Record<string, string>>({}),
    [logs, log] = useState<string[]>([])
  const [path, setPath] = useState(
    p.installation?.scope === 'machine'
      ? 'C:\\Program Files\\' + p.app.name
      : 'C:\\Users\\User\\AppData\\Local\\Programs\\' + p.app.name,
  )
  const [freeMB, space] = useState<number | undefined>(web ? undefined : scenario === 'disk' ? 10 : 128000)
  const [progress, advance] = useState(-1),
    [finished, finish] = useState(false),
    [leaving, leave] = useState(false)
  const [values, set] = useState<Record<string, boolean>>({
    purgeData: false,
    agreed: !p.features.license,
    desktopShortcut: available.desktop && p.features.desktopShortcut,
    autoLaunch: available.autoLaunch && p.features.autoLaunch,
  })
  const latest = useRef(values)
  latest.current = values
  const modules = useRef<Session['components']>(
    mode === 'preview' ? [{ id: 'sample', label: '示例素材', selected: true }] : [],
  )
  const respond = useRef<((branch: FlowBranch) => void) | undefined>()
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
    let failed = false,
      initialized = false
    const bridge = connect(
      web,
      (data) => {
        modules.current = data.components
        setPath(data.path)
        space(data.freeMB)
        record(data.phase + ' stage=' + Number(data.stage || 0) + ' code=' + Number(data.code || 0))
        if (!initialized && !data.operation && data.phase === 'ready') {
          initialized = true
          setVersion(data.installedVersion || '')
          if (available.autoLaunch && /^[10]$/.test(data.autoLaunch))
            toggle('autoLaunch', data.autoLaunch === '1')
          if (available.desktop && /^[10]$/.test(data.desktopShortcut ?? ''))
            toggle('desktopShortcut', data.desktopShortcut === '1')
        }
        if (data.phase === 'launch-error') failLaunch(true)
        if (data.phase === 'error') {
          const message =
            t(installationErrors[data.code] || data.error || '安装未完成，请重试') +
            (data.code ? ' (' + data.code + ')' : '')
          report(message)
          if (!data.operation || data.code === '161') notify(message)
        }
        if (data.phase === 'installing' || data.phase === 'checking') {
          const label = t(stages[data.stage] || '正在安装应用')
          report(label + '…')
          log((lines) => (lines.at(-1) === label ? lines : [...lines.slice(-19), label]))
        }
        if (data.phase === 'success') advance(100)
      },
      signal,
    )
    const install = async (pageId?: string) => {
      setPage(pageId ?? 'progress')
      report(t('正在安装应用') + '…')
      advance(-1)
      if (mode === 'windows') {
        if (!web) throw Error('安装宿主不可用')
        const selected = modules.current
          ?.filter((c) => latest.current['component.' + c.id] ?? c.selected)
          .map((c) => c.id)
        const command = available.desktop && latest.current.desktopShortcut ? 'install' : 'install-no-desktop'
        return bridge.request(
          Number(available.autoLaunch && latest.current.autoLaunch) +
            '|' +
            command +
            (modules.current?.length ? ':' + selected?.join(',') : ''),
        )
      }
      for (let i = 0; i <= 100; i += 5) {
        signal.throwIfAborted()
        advance(i)
        if (i % 25 === 0) {
          const label = ['检查安装环境', '备份当前版本', '解压应用文件', '写入系统配置', '完成'][i / 25]
          report(t(label))
          log((lines) => [...lines.slice(-19), t(label)])
        }
        await wait(80)
      }
      if (!failed && scenario === 'rollback') {
        failed = true
        report(t('升级失败，已恢复原版本'))
        return false
      }
      if (!failed && (scenario === 'error' || scenario === 'denied')) {
        failed = true
        report(t(scenario === 'denied' ? '系统拒绝了安装权限' : '模拟安装失败，请重试'))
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
          if ((scenario === 'disk' || scenario === 'busy') && !failed) {
            failed = true
            report(t(scenario === 'busy' ? '请关闭应用后重试' : '磁盘可用空间不足'))
            return false
          }
          return web ? bridge.request('check') : true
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
    async function run() {
      const initial = await bridge.ready
      signal.throwIfAborted()
      const has = (key: string) => p.pages.some((a) => a.id === key)
      if (initial?.uninstall || scenario === 'uninstall') {
        if (!has('uninstall')) {
          ask(t('确认卸载') + ' ' + p.app.name + '?')
          if (
            !(await new Promise<boolean>((resolve) => {
              reply.current = resolve
            }))
          )
            return close()
        } else if ((await host.page('uninstall')) !== 'next') return close()
        if (web) {
          web.postMessage(latest.current.purgeData ? 'remove-cache' : 'remove')
          return
        }
        setPage(has('uninstalling') ? 'uninstalling' : 'progress')
        report(t('正在卸载应用…'))
        await wait(1200)
        signal.throwIfAborted()
        if (has('uninstalled')) await host.page('uninstalled')
        return close()
      }
      if (scenario === 'download' || scenario === 'network') {
        setPage(has('download') ? 'download' : 'progress')
        report(t('正在下载应用…'))
        for (let i = 0; i <= 100; i += 5) {
          signal.throwIfAborted()
          if (i === 25 && scenario === 'network') {
            report(t('网络中断，请检查连接后重试'))
            if (has('error')) {
              if ((await host.page('error')) !== 'next') return close()
            } else {
              ask(t('网络中断，请检查连接后重试'))
              if (
                !(await new Promise<boolean>((resolve) => {
                  reply.current = resolve
                }))
              )
                return close()
            }
            setPage(has('download') ? 'download' : 'progress')
            report(t('正在下载应用…'))
          }
          advance(i)
          await wait(150)
        }
      }
      const version =
        initial?.installedVersion ||
        (scenario === 'reinstall'
          ? p.app.version
          : scenario === 'downgrade'
            ? '65535.65535.65535'
            : scenario === 'upgrade' || scenario === 'rollback'
              ? '0.0.0'
              : '')
      const recovery = !!initial?.recovering || scenario === 'recovery'
      const action = maintenanceAction(p.app.version, version, !!p.installation?.allowDowngrade, recovery)
      setMaintenance(action)
      setVersion(version)
      if (recovery) report(t('检测到上次安装中断。继续后将恢复安装状态并重试。'))
      const maintenancePage = recovery ? 'recovery' : 'upgrade'
      const workflowHost: WorkflowHost = {
        ...host,
        page: async (id) => {
          if (id === 'welcome' && action && has(maintenancePage)) {
            const result = await host.page(maintenancePage)
            if (result !== 'next') {
              close()
              controller.abort()
            }
            return 'next'
          }
          return host.page(id)
        },
      }
      await executeWorkflow(p.flow, workflowHost, signal)
      if (!signal.aborted) close()
    }
    if (mode !== 'onboarding')
      void run().catch((e) => {
        if (!signal.aborted) notify(e.message)
      })
    return () => controller.abort()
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
    if (action === 'browse' && !available.directory) return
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
      else if (scenario === 'launch-failed' && !launchFailed) failLaunch(true)
      else close()
      return
    }
    if (action !== 'next' && action !== 'alternate') return
    if (maintenance === '已安装更高版本') return close()
    if (
      page === 'welcome' &&
      p.features.license &&
      !latest.current.agreed &&
      current?.layers.some((l) => l.type === 'agreement' && !l.hidden)
    ) {
      notify(t('请先阅读并同意用户协议'))
      return
    }
    if (mode === 'onboarding') {
      close()
      return
    }
    const cb = respond.current
    if (!cb) return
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
    scope: p.installation?.scope ?? 'user',
    logs,
    installedVersion,
    fields,
    setValue: (key, value) => setFields((prev) => ({ ...prev, [key]: value.slice(0, 256) })),
    speed: page === 'download' ? '8.0 MB/s' : undefined,
    eta: page === 'download' ? Math.ceil((100 - progress) * 0.03) + ' s' : undefined,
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
        <div style={{ padding: 32 }}>{t('预览已结束')}</div>
      ) : (
        current?.layers
          .filter((l) => !l.hidden)
          .map((l) => {
            if (l.type === 'autoLaunch' && !available.autoLaunch) return null
            if (l.type === 'desktopShortcut' && !available.desktop) return null
            const intro = current.id === 'welcome'
            const blocked = maintenance === '已安装更高版本'
            let label = ''
            if (intro && l.id === 'link') {
              if (
                mode === 'onboarding' ||
                blocked ||
                (!available.directory &&
                  !available.desktop &&
                  !available.autoLaunch &&
                  !modules.current?.length)
              )
                return null
              if (!available.directory) label = '安装选项'
            }
            if (mode === 'onboarding' && l.id === 'primary') label = '开始使用'
            if (maintenance && (intro || current.id === 'upgrade' || current.id === 'recovery')) {
              if (l.id === 'primary') label = blocked ? '关闭' : maintenance
              if (current.id === 'upgrade' && l.id === 'title' && maintenance !== '立即升级')
                label = maintenance
              if (blocked && intro && l.id === 'primary') label = maintenance
              if (blocked && current.id === 'upgrade' && l.id === 'link') return null
            }
            if (current.id === 'success' && launchFailed) {
              if (l.id === 'description') label = '已安装，启动应用失败'
              if (l.action === 'launch') label = '重新启动'
              if (l.id === 'link' && web) label = '打开安装目录'
            }
            const layer = label ? { ...l, text: t(label), name: t(label) } : l
            return (
              <div
                key={current.id + '-' + l.id}
                style={{
                  ...position(l),
                  animation:
                    leaving && l.exit !== 'none' ? 'erb-' + l.exit + ' .21s ease-in reverse' : undefined,
                }}
              >
                <LayerView
                  project={p}
                  layer={layer}
                  session={
                    label === '打开安装目录'
                      ? { ...session, onAction: () => web?.postMessage('open-directory') }
                      : session
                  }
                />
              </div>
            )
          })
      )}
      {current?.id === 'error' && web && (
        <button
          style={{
            position: 'absolute',
            bottom: 12,
            right: 16,
            padding: 6,
            border: 0,
            background: 'transparent',
            color: current.layers.find((l) => l.type === 'status')?.color,
          }}
          onClick={copyDiagnostics}
        >
          {t('复制诊断信息')}
        </button>
      )}
      {(message || diagnosis) && (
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
            {diagnosis ? (
              <textarea
                readOnly
                autoFocus
                onFocus={(e) => e.target.select()}
                rows={8}
                cols={45}
                value={diagnosis}
              />
            ) : (
              <p>{message}</p>
            )}
            {dialog && <button onClick={() => dismiss(false)}>{t('取消')}</button>}{' '}
            <button
              onClick={() => {
                showDiagnosis('')
                dismiss(true)
              }}
            >
              {t('确定')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
