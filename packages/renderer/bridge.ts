export type Webview = {
  postMessage: (cmd: string) => void
  addEventListener: (type: 'message', fn: (e: MessageEvent) => void) => void
  removeEventListener: (type: 'message', fn: (e: MessageEvent) => void) => void
}

interface State {
  type: 'state'
  phase: 'ready' | 'checking' | 'checked' | 'installing' | 'error' | 'success' | 'launch-error'
  stage: number
  operation: number
  path: string
  freeMB: number
  components: { id: string; label: string; selected: boolean }[]
  installedVersion: string
  autoLaunch: string
  desktopShortcut?: string
  uninstall: boolean
  recovering: boolean
  error: string
  code: string
}

export const stages = ['', '检查安装环境', '备份当前版本', '解压应用文件', '写入系统配置', '恢复上个版本']

function valid(data: State) {
  return (
    data?.type === 'state' &&
    typeof data.path === 'string' &&
    data.path.length <= 260 &&
    Number.isSafeInteger(data.freeMB) &&
    data.freeMB >= 0 &&
    Number.isSafeInteger(data.operation) &&
    ['ready', 'checking', 'checked', 'installing', 'error', 'success', 'launch-error'].includes(data.phase) &&
    Array.isArray(data.components) &&
    data.components.length <= 8 &&
    data.components.every(
      (c) =>
        c &&
        /^[a-z][a-z0-9_-]{0,23}$/.test(c.id) &&
        typeof c.label === 'string' &&
        typeof c.selected === 'boolean',
    )
  )
}

export function connect(web: Webview | undefined, update: (state: State) => void, signal: AbortSignal) {
  let sequence = 0
  let pending: { id: number; phase: State['phase']; resolve: (ok: boolean) => void } | undefined
  let start: (state: State | undefined) => void
  const ready = new Promise<State | undefined>((resolve) => {
    start = resolve
  })
  const listener = ({ data }: MessageEvent<State>) => {
    if (!valid(data) || data.operation !== sequence) return
    update(data)
    if (!sequence && data.phase === 'ready') start(data)
    if (pending?.id === data.operation && (pending.phase === data.phase || data.phase === 'error')) {
      pending.resolve(data.phase !== 'error')
      pending = undefined
    }
  }
  signal.addEventListener(
    'abort',
    () => {
      web?.removeEventListener('message', listener)
      pending?.resolve(false)
      start(undefined)
    },
    { once: true },
  )
  web?.addEventListener('message', listener)
  if (web) web.postMessage('ready')
  else start!(undefined)
  function request(command: string) {
    if (!web || signal.aborted || pending) return Promise.reject(Error('当前无法启动安装任务'))
    const id = ++sequence
    return new Promise<boolean>((resolve) => {
      pending = { id, phase: command === 'check' ? 'checked' : 'success', resolve }
      web.postMessage('#' + id + '|' + command)
    })
  }
  return { ready, request }
}
