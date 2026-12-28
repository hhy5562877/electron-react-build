import { useEffect, useState, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Box,
  FolderOpen,
  Save,
  ChevronDown,
  Undo2,
  Redo2,
  Play,
  Package,
  PenTool,
  Workflow,
  CloudCheck,
  Settings2,
  X,
  RotateCcw,
  FilePlus2,
  CheckCircle2,
  ShieldCheck,
  WandSparkles,
} from 'lucide-react'
import { useEditor } from '../../packages/editor/useEditor.ts'
import { Canvas } from '../../packages/editor/Canvas.tsx'
import { Left } from '../../packages/editor/Left.tsx'
import { Inspector } from '../../packages/editor/Inspector.tsx'
import { parseProject, validateProject } from '../../packages/schema/index.ts'
import { actions } from '../../packages/plugin-sdk/index.ts'
import { createProject } from '../../packages/templates/index.ts'
import { Installer, type Scenario } from '../../packages/renderer/Installer.tsx'
import { Settings } from './Settings.tsx'
import { Reuse } from './Reuse.tsx'
import type { Project } from '../../packages/schema/index.ts'
import './style.css'
const Flow = lazy(() => import('../../packages/workflow/WorkflowEditor.tsx'))
const Installation = lazy(() => import('./Installation.tsx'))
const Build = lazy(() => import('./Build.tsx'))
const Quick = lazy(() => import('./Quick.tsx'))
function Studio() {
  const e = useEditor(),
    { p, say } = e
  const [source, setSource] = useState<Project>()
  const [panel, switchPanel] = useState('canvas')
  const [quick, setQuick] = useState(false)
  const [flow, view] = useState(false),
    [modal, show] = useState(''),
    [menu, toggle] = useState(false)
  const [scenario, test] = useState<Scenario>('ok'),
    [count, reset] = useState(0)
  const problems = validateProject(p, [...actions.keys()])
  function dismiss() {
    show('')
    toggle(false)
  }
  async function save(as = false) {
    try {
      const output = parseProject(p)
      if (window.studio) {
        await e.write(as)
        return
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: 'application/json' }))
      a.download = 'installer.erb'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 3000)
    } catch (err) {
      say((err as Error).message)
    }
  }
  async function open(merge = false) {
    function read(project: Project) {
      if (merge) {
        setSource(project)
        show('reuse')
      }
    }
    try {
      if (window.studio) {
        if (merge) {
          const project = await window.studio.open()
          if (project) read(project)
        } else {
          const record = await window.studio.document('open')
          if (record) await e.switchFile(record.project, record.file, record)
        }
        return
      }
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.erb,.json'
      input.onchange = async () => {
        try {
          const file = input.files?.[0]
          if (!file) return
          if (file.size > 25_000_000) throw Error('工程文件太大')
          const loaded = parseProject(JSON.parse(await file.text()))
          if (merge) read(loaded)
          else await e.switchFile(loaded, 'browser:' + file.name + ':' + file.lastModified + ':' + file.size)
        } catch {
          say('请导入有效的完整 ERB 工程')
        }
      }
      input.click()
    } catch (err) {
      say((err as Error).message)
    }
  }
  useEffect(() => {
    function key(ev: KeyboardEvent) {
      if (ev.key === 'Escape' && !document.querySelector('.dialog[aria-busy="true"]')) {
        dismiss()
        return
      }
      if (modal) return
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault()
        void save(ev.shiftKey)
      } else if (!flow && !quick) e.shortcut(ev)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const close = () => show('')
  if (!e.ready) return <div role="status">正在载入工程…</div>
  return (
    <div className="app" onClick={() => menu && toggle(false)}>
      <header className="toolbar">
        <div className="tools">
          <div className="mark">
            <Box size={22} strokeWidth={2.4} />
          </div>
          <strong>ERB</strong>
          <i />
          <button
            className="project"
            onClick={(ev) => {
              ev.stopPropagation()
              toggle(!menu)
            }}
          >
            <span>{p.app.name}</span>
            <ChevronDown size={14} />
          </button>
          <CloudCheck size={16} className={e.saved ? '' : 'accent'}>
            <title>本地草稿</title>
          </CloudCheck>
          <i />
          <button title="撤销" onClick={() => e.undo()} disabled={!e.back.current.length}>
            <Undo2 />
          </button>
          <button title="重做" disabled={!e.ahead.current.length} onClick={() => e.undo(true)}>
            <Redo2 />
          </button>
        </div>
        {menu && (
          <div className="menu">
            <button onClick={() => e.switchFile(createProject()).catch((err) => say(err.message))}>
              <FilePlus2 />
              新建工程
            </button>
            <button onClick={() => open()}>
              <FolderOpen />
              打开工程
            </button>
            <button onClick={() => save(true)}>
              <Save />
              另存为
            </button>
            <button onClick={() => open(true)}>
              <Workflow />
              复用工程
            </button>
            <button onClick={() => show('settings')}>
              <Settings2 />
              品牌与应用
            </button>
            <button onClick={() => show('installation')}>
              <ShieldCheck />
              安装策略
            </button>
          </div>
        )}
        <nav className="modes">
          <button className={quick ? 'on' : ''} onClick={() => setQuick(true)}>
            <WandSparkles />
            快速配置
          </button>
          <button
            className={!flow && !quick ? 'on' : ''}
            onClick={() => {
              setQuick(false)
              view(false)
            }}
          >
            <PenTool />
            设计
          </button>
          <button
            className={flow && !quick ? 'on' : ''}
            onClick={() => {
              setQuick(false)
              view(true)
            }}
          >
            <Workflow />
            流程
          </button>
        </nav>
        <div className="tools end">
          <button title="打开工程" onClick={() => open()}>
            <FolderOpen />
          </button>
          <button title="保存工程" onClick={() => save()}>
            <Save />
          </button>
          <button title="品牌与应用" onClick={() => show('settings')}>
            <Settings2 />
          </button>
          <button title="安装策略" onClick={() => show('installation')}>
            <ShieldCheck />
          </button>
          <i />
          <button className="outline" onClick={() => (problems.length ? say(problems[0]) : show('preview'))}>
            <Play />
            预览
          </button>
          <button className="solid" onClick={() => show('build')}>
            <Package />
            构建
          </button>
        </div>
      </header>
      {quick ? (
        <Suspense fallback={<div>加载配置…</div>}>
          <Quick editor={e} show={show} />
        </Suspense>
      ) : flow ? (
        <Suspense fallback={<div>加载流程…</div>}>
          <Flow
            value={p.flow}
            pages={p.pages}
            actions={[...actions.keys()]}
            variables={[
              'agreed',
              'desktopShortcut',
              'autoLaunch',
              ...p.pages.flatMap((x) => x.layers.filter((l) => l.prop.key).map((l) => l.prop.key)),
            ]}
            onChange={(value) => e.commit({ ...p, flow: value })}
          />
        </Suspense>
      ) : (
        <>
          <div className={'surface mobile-' + panel}>
            <Left e={e} />
            <Canvas e={e} />
            <Inspector e={e} />
          </div>
          <nav className="mobile-nav tabs">
            {['left', 'canvas', 'right'].map((key, i) => (
              <button key={key} className={key === panel ? 'on' : ''} onClick={() => switchPanel(key)}>
                {['页面与组件', '画布', '属性'][i]}
              </button>
            ))}
          </nav>
        </>
      )}
      <footer>
        <CheckCircle2 size={13} color={problems.length ? '#d46b08' : '#199e73'} />
        {problems[0] ?? '工程校验通过'}
        <b />
        <span className="file-state" title={e.doc?.file}>
          {e.doc?.file.split(/[\\/]/).pop()} {e.doc?.compact ? '· 另存完整工程 ' : ''}
          {!e.saved ? '草稿待保存' : e.dirty ? '草稿已保存 · 文件未保存' : e.doc ? '文件已载入' : '本地工程'}
        </span>
        <i />v{p.app.version}
      </footer>
      {modal && (
        <div
          className="backdrop"
          onMouseDown={(ev) => {
            if (ev.target === ev.currentTarget && modal !== 'build') close()
          }}
        >
          {modal === 'preview' ? (
            <div className="preview">
              <div className="preview-bar">
                <strong>交互预览</strong>
                <small>
                  {scenario === 'download' || scenario === 'network'
                    ? '原生下载模拟'
                    : scenario === 'uninstall'
                      ? '确认后由原生接管'
                      : '模拟操作'}
                </small>
                <b />
                <select
                  aria-label="模拟场景"
                  value={scenario}
                  onChange={(ev) => test(ev.target.value as typeof scenario)}
                >
                  <option value="ok">正常安装</option>
                  <option value="upgrade">升级安装</option>
                  <option value="reinstall">同版重装</option>
                  <option value="downgrade">降级限制</option>
                  <option value="busy">程序占用</option>
                  <option value="network">网络中断</option>
                  <option value="launch-failed">启动失败</option>
                  <option value="uninstall">卸载应用</option>
                  <option value="recovery">中断恢复</option>
                  <option value="rollback">失败回滚</option>
                  <option value="download">在线下载</option>
                  <option value="disk">磁盘不足</option>
                  <option value="error">安装失败</option>
                  <option value="denied">权限拒绝</option>
                </select>
                <button title="重播" onClick={() => reset(count + 1)}>
                  <RotateCcw />
                </button>
                <button title="退出预览" onClick={close}>
                  <X />
                </button>
              </div>
              <div
                style={{
                  zoom: Math.min(1, (window.innerWidth - 20) / p.width, (window.innerHeight - 90) / p.height),
                }}
              >
                <Installer key={scenario + count} project={p} scenario={scenario} onDone={close} />
              </div>
            </div>
          ) : modal === 'reuse' && source ? (
            <Reuse source={source} e={e} close={close} />
          ) : modal === 'installation' || modal === 'build' ? (
            <Suspense fallback={<div className="dialog">加载中…</div>}>
              {modal === 'build' ? (
                <Build
                  project={p}
                  file={!e.dirty && !e.doc?.compact ? e.doc?.file : undefined}
                  close={close}
                  change={() => show('installation')}
                />
              ) : (
                <Installation editor={e} close={close} />
              )}
            </Suspense>
          ) : (
            <Settings editor={e} close={close} />
          )}
        </div>
      )}
      {e.notice && (
        <div role="status" className="notice">
          {e.notice}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Studio />)
