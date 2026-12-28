import { useState, useEffect } from 'react'
import { Package, FolderSearch, ShieldCheck, X } from 'lucide-react'
import type { BuildSummary, Delivery, Target } from '../desktop/project-files.ts'
import type { Preflight } from '../desktop/preload.ts'
import { validateProject, type Project } from '../../packages/schema/index.ts'
import { actions } from '../../packages/plugin-sdk/index.ts'
import './installation.css'
const roles: Record<string, string> = {
  setup: '品牌安装包',
  nsis: '内部更新包',
  webSetup: '在线引导包',
  archive: '归档',
  channel: '渠道清单',
  blockmap: '更新映射',
  update: '更新元数据',
  installer: '平台安装包',
}

function size(value: number) {
  return value < 1024
    ? value + ' B'
    : value < 1048576
      ? (value / 1024).toFixed(1) + ' KiB'
      : (value / 1048576).toFixed(2) + ' MiB'
}

function Summary({ data }: { data: BuildSummary }) {
  return (
    <div className="build-summary">
      <p>
        {data.formats.join(' + ')} · {data.arch}
        <br />
        {data.outputDir}
      </p>
      {data.shellBytes !== undefined && (
        <div className="setting">
          安装外壳增量<span>{size(data.shellBytes)}</span>
        </div>
      )}
      {data.checks.map((c) => (
        <div className={'check-' + c.status} key={c.id}>
          {c.status === 'ok' ? '✓ ' : '！'}
          {c.message} {c.fix}
        </div>
      ))}
      {data.files.map((file) => (
        <div className="setting" key={file.name}>
          {file.role && roles[file.role]} · {file.name}
          <span>{size(file.size)}</span>
        </div>
      ))}
    </div>
  )
}

export default function Build({
  project: p,
  close,
  change,
  file,
}: {
  project: Project
  close: () => void
  change: () => void
  file?: string
}) {
  const preferred = navigator.platform.startsWith('Mac')
    ? 'macos'
    : navigator.platform.startsWith('Linux')
      ? 'linux'
      : 'windows'
  const first = p.targets.includes(preferred) ? preferred : p.targets[0]
  const [target, choose] = useState<Target>(
    ({ windows: 'win', linux: 'linux', macos: 'mac' } as const)[first],
  )
  const [delivery, setDelivery] = useState<Delivery>('offline')
  const [plan, setPlan] = useState<Preflight>()
  const [result, setResult] = useState<BuildSummary>()
  const [busy, start] = useState(false)
  const [notice, say] = useState('')
  const [logs, log] = useState<string[]>([])
  const [digest, hash] = useState('')
  const [elapsed, time] = useState(0)
  useEffect(() => window.installation?.onProgress((s) => log((rows) => [...rows.slice(-49), s])), [])
  useEffect(() => {
    if (!busy) return
    const t = Date.now()
    time(0)
    const id = setInterval(() => time(Math.floor((Date.now() - t) / 1000)), 500)
    return () => clearInterval(id)
  }, [busy])
  async function run(fn: () => Promise<string>) {
    start(true)
    say('处理中…')
    try {
      say(await fn())
    } catch (err) {
      say((err as Error).message.replace(/^.*Error: /, ''))
    } finally {
      start(false)
    }
  }
  const args =
    target === 'win' && (plan ?? result)?.formats.includes('nsis')
      ? {
          offline: ' --offline',
          all: ' --all-installers',
          fixed: ' --online fixed',
          latest: ' --online latest',
        }[delivery]
      : ''
  const command = file
    ? 'npx --no-install erb build --project ' +
      JSON.stringify(file.replaceAll('\\', '/')) +
      ' --app-dir . --' +
      target +
      args
    : ''
  const errors = validateProject(p, [...actions.keys()])
  const mode = p.installation?.mode ?? (p.schemaVersion === 1 ? 'legacy' : 'managed')
  function clear() {
    setPlan(undefined)
    setResult(undefined)
    say('')
  }
  async function submit() {
    if (!window.installation) return
    start(true)
    log([])
    clear()
    try {
      if (plan) {
        say('正在构建…')
        setResult(await window.installation.build(plan.id))
        say('构建完成')
      } else {
        say('正在预检…')
        const next = await window.installation.preflight(p, target, target === 'win' ? delivery : undefined)
        if (next) setPlan(next)
        say(next ? '预检通过 · ' + next.components + ' 个可选组件' : '已取消')
      }
    } catch (error) {
      say((error as Error).message.replace(/^.*Error: /, ''))
    } finally {
      start(false)
    }
  }
  return (
    <div className="dialog" role="dialog" aria-label="构建安装包" aria-busy={busy}>
      <h3>
        构建安装包
        <b />
        <button disabled={busy} title="关闭" onClick={close}>
          <X />
        </button>
      </h3>
      <div className="setting">
        应用
        <span>
          {p.app.name}　v{p.app.version}
        </span>
      </div>
      <div className="setting">
        应用标识<span>{p.app.appId}</span>
      </div>
      <div className="setting">
        工程文件<span>{size(new Blob([JSON.stringify(p) + '\n']).size)}</span>
      </div>
      <label className="setting">
        目标平台
        <select
          disabled={busy}
          value={target}
          onChange={(ev) => {
            clear()
            choose(ev.target.value as Target)
          }}
        >
          {p.targets.includes('windows') && <option value="win">Windows · EXE</option>}
          {p.targets.includes('macos') && <option value="mac">macOS · DMG + ZIP</option>}
          {p.targets.includes('linux') && <option value="linux">Linux · AppImage</option>}
        </select>
      </label>
      {target === 'win' && (
        <>
          <label className="setting">
            分发方式
            <select
              disabled={busy}
              value={delivery}
              onChange={(ev) => {
                clear()
                setDelivery(ev.target.value as Delivery)
              }}
            >
              <option value="offline">离线完整包</option>
              <option value="fixed">在线 · 固定版本</option>
              <option value="latest">在线 · 最新版本</option>
              <option value="all">全部安装包</option>
            </select>
          </label>
          <div className="setting">
            安装策略
            <button disabled={busy} onClick={change}>
              <ShieldCheck />
              {{ managed: 'ERB 托管', legacy: '兼容旧版', custom: '自管脚本' }[mode]}
            </button>
          </div>
        </>
      )}
      {(errors.length > 0 || !window.installation) && <p>{errors[0] ?? '请在桌面设计器中构建'}</p>}
      {window.installation && !plan && !result && (
        <details className="build-extras">
          <summary>准备构建工具</summary>
          <button
            disabled={busy}
            onClick={() =>
              run(async () =>
                (await window.installation!.prepare('download', '')) ? 'CLI 已就绪' : '已取消',
              )
            }
          >
            从 npm 下载
          </button>
          <input
            disabled={busy}
            placeholder="工具归档 SHA-256"
            title="请选择与当前系统、架构和版本一致的 erb-tools 归档"
            aria-label="CLI 校验值"
            value={digest}
            onChange={(ev) => hash(ev.target.value.trim())}
          />
          <button
            disabled={busy || !/^[0-9a-f]{64}$/i.test(digest)}
            onClick={() =>
              run(async () =>
                (await window.installation!.prepare('import', digest)) ? 'CLI 已就绪' : '已取消',
              )
            }
          >
            离线导入
          </button>
        </details>
      )}
      {notice && (
        <p role="status">
          {notice} · {elapsed} 秒
        </p>
      )}
      {!!logs.length && (
        <ol className="build-log" aria-live="polite">
          {logs.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
      {plan && (
        <>
          <p>{plan.appDir}</p>
          {plan.testOnly && delivery !== 'offline' && <p>本机测试分发，禁止用于正式发布。</p>}
          <Summary data={plan} />
        </>
      )}
      {result && (
        <>
          <Summary data={result} />
          <div className="actions">
            <button disabled={busy} onClick={() => run(() => window.installation!.artifact('folder'))}>
              打开目录
            </button>
            {!!result.files.length && (
              <button disabled={busy} onClick={() => run(() => window.installation!.artifact('verify'))}>
                校验产物
              </button>
            )}
            {result.files.some((f) => f.role === 'setup') && (
              <button disabled={busy} onClick={() => run(() => window.installation!.artifact('launch'))}>
                启动安装器
              </button>
            )}
          </div>
        </>
      )}
      {(result || plan) && (
        <button
          title={command || '请保存当前完整工程'}
          disabled={busy || !command}
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(command)
              return '已复制，请在业务目录执行'
            })
          }
        >
          复制构建命令
        </button>
      )}
      <div className="actions">
        <button disabled={busy} onClick={close}>
          关闭
        </button>
        {plan && (
          <button disabled={busy} onClick={clear}>
            重新选择
          </button>
        )}
        <button className="solid" onClick={submit} disabled={busy || !window.installation || !!errors.length}>
          {plan ? (
            <>
              <Package />
              确认构建
            </>
          ) : (
            <>
              <FolderSearch />
              选择目录并预检
            </>
          )}
        </button>
      </div>
    </div>
  )
}
