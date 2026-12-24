import { useState } from 'react'
import {
  Files,
  Plus,
  Layers,
  Box,
  Component,
  Image,
  SquareMousePointer,
  Settings2,
  FileText,
  Loader,
  CircleCheck,
  TriangleAlert,
  Eye,
  EyeOff,
  Lock,
  Folder,
  Type,
  Square,
  MousePointer2,
  X,
  Minus,
  GripVertical,
  LayoutPanelTop,
  ChevronDown,
  Copy,
  Trash2,
  PanelTop,
  SquareCheck,
  Star,
} from 'lucide-react'
import { names, templateNames, applyTemplate, createProject } from '../templates/index.ts'
import { templates, controls } from '../plugin-sdk/index.ts'
import { uid } from '../schema/index.ts'
import { LayerView, position } from '../components/index.tsx'
import type { Editor } from './useEditor.ts'
const icons: Record<string, typeof Box> = {
  welcome: PanelTop,
  options: Settings2,
  license: FileText,
  progress: Loader,
  success: CircleCheck,
  error: TriangleAlert,
  logo: Box,
  art: Image,
  text: Type,
  button: SquareMousePointer,
  drag: GripVertical,
  close: X,
  minimize: Minus,
  image: Image,
  agreement: SquareCheck,
  icon: Star,
}
const sections = ['页面与图层', '组件库', '模板']
export function Left({ e }: { e: Editor }) {
  const [tab, show] = useState(0)
  const { p, page, selected } = e
  function add(copy = false) {
    const id = uid(),
      name = copy ? page.name + ' 副本' : '新页面 ' + (p.pages.length + 1)
    e.commit({ ...p, pages: [...p.pages, { id, name, fill: page.fill, layers: copy ? page.layers : [] }] })
    e.go(id)
  }
  function save() {
    const name = selected[0].name + ' · ' + (p.library.length + 1)
    e.commit({ ...p, library: [...p.library, { name, version: 1, layers: selected }] })
    show(1)
  }
  return (
    <aside className="left side">
      <nav className="tabs">
        {sections.map((t, i) => (
          <button key={t} className={tab === i ? 'on' : ''} onClick={() => show(i)}>
            {t}
          </button>
        ))}
      </nav>
      <div className="scroller">
        {tab === 0 ? (
          <>
            <section>
              <h4>
                <ChevronDown />
                页面 <small>{p.pages.length}</small>
                <b />
                <button title="复制页面" onClick={() => add(true)}>
                  <Copy />
                </button>
                <button title="添加页面" onClick={() => add()}>
                  <Plus />
                </button>
              </h4>
              {p.pages.map((item) => {
                const Icon = icons[item.id] ?? Files
                return (
                  <div
                    className={'row ' + (item === page ? 'chosen' : '')}
                    key={item.id}
                    onClick={() => e.go(item.id)}
                  >
                    <Icon />
                    <span>{item.name}</span>
                    {!icons[item.id] && (
                      <button
                        title="删除页面"
                        onClick={(ev) => {
                          ev.stopPropagation()
                          if (p.pages.length > 1) e.commit({ ...p, pages: p.pages.filter((a) => a !== item) })
                        }}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                )
              })}
            </section>
            <section>
              <h4>
                <ChevronDown />
                图层 <b />
                <button
                  title="组合或取消组合"
                  disabled={selected.length < 2 && !e.active?.group}
                  onClick={e.group}
                >
                  <Folder />
                </button>
                <button title="保存为组件组" disabled={!selected.length} onClick={save}>
                  <Component />
                </button>
              </h4>
              {[...page.layers].reverse().map((l) => {
                const Icon = l.group ? Layers : (icons[l.type] ?? Square)
                return (
                  <div
                    key={l.id}
                    draggable
                    onDragStart={(ev) => ev.dataTransfer.setData('application/erb-layer', l.id)}
                    onDragOver={(ev) => ev.preventDefault()}
                    onDrop={(ev) => {
                      const source = page.layers.find(
                        (a) => a.id === ev.dataTransfer.getData('application/erb-layer'),
                      )
                      if (!source || l === source) return
                      const layers = page.layers.filter((a) => a !== source)
                      layers.splice(page.layers.indexOf(l), 0, source)
                      e.setLayers(layers)
                    }}
                    onClick={(ev) => e.choose(l.id, ev.shiftKey)}
                    className={
                      'row layer-row ' + (e.ids.includes(l.id) ? 'chosen ' : '') + (l.hidden ? 'muted' : '')
                    }
                  >
                    <Icon />
                    <span>{l.name}</span>
                    <button
                      className={l.locked ? '' : 'quiet'}
                      title={l.locked ? '解锁' : '锁定'}
                      onClick={(ev) => {
                        ev.stopPropagation()
                        e.patch({ locked: !l.locked }, [l.id])
                      }}
                    >
                      <Lock />
                    </button>
                    <button
                      title={l.hidden ? '显示' : '隐藏'}
                      onClick={(ev) => {
                        ev.stopPropagation()
                        e.patch({ hidden: !l.hidden }, [l.id])
                      }}
                    >
                      {l.hidden ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                )
              })}
            </section>
          </>
        ) : tab === 1 ? (
          <section>
            {!!p.library.length && (
              <>
                <h4>
                  <Component />
                  我的组件
                </h4>
                {p.library.map((c, i) => (
                  <div className="row" key={i}>
                    <button title="插入组件组" onClick={() => e.paste(c.layers, 0)}>
                      {c.name} v{c.version}
                    </button>
                    <button
                      title="用所选图层更新版本"
                      disabled={!selected.length}
                      onClick={() =>
                        e.commit({
                          ...p,
                          library: p.library.map((item) =>
                            item === c ? { ...item, version: item.version + 1, layers: selected } : item,
                          ),
                        })
                      }
                    >
                      <Copy />
                    </button>
                    <button
                      title="删除组件组"
                      onClick={() => e.commit({ ...p, library: p.library.filter((item) => item !== c) })}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </>
            )}
            <h4>
              <Box />
              内置组件
            </h4>
            <div className="catalog">
              {[...Object.entries(names), ...[...controls].map(([key, v]) => [key, v.name])].map(
                ([type, name]) => {
                  const Icon = icons[type] ?? MousePointer2
                  return (
                    <button
                      key={type}
                      draggable
                      onClick={() => e.add(type)}
                      onDragStart={(ev) => ev.dataTransfer.setData('application/erb-control', type)}
                    >
                      <Icon />
                      {name}
                    </button>
                  )
                },
              )}
            </div>
          </section>
        ) : (
          <section>
            <h4>
              <LayoutPanelTop />
              安装模板
            </h4>
            {[...templates.keys()].map((k) => (
              <Template
                key={k}
                id={k}
                choose={() => {
                  e.replace(applyTemplate(k, p))
                  show(0)
                }}
              />
            ))}
          </section>
        )}
      </div>
    </aside>
  )
}
function Template({ id, choose }: { id: string; choose: () => void }) {
  const sample = createProject(id),
    [confirm, set] = useState(false)
  return (
    <div className="preset">
      <div
        className="preset-action"
        role="button"
        tabIndex={0}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') set(!confirm)
        }}
        onClick={() => set(!confirm)}
      >
        <div
          className="mini"
          aria-hidden="true"
          ref={(element) => {
            if (element) element.inert = true
          }}
        >
          <div
            style={{
              width: sample.width,
              height: sample.height,
              transform: 'scale(' + 188 / sample.width + ')',
              transformOrigin: '0 0',
            }}
          >
            {sample.pages[0].layers.map((l) => (
              <div key={l.id} style={position(l)}>
                <LayerView layer={l} project={sample} />
              </div>
            ))}
          </div>
        </div>
        <span>{templateNames[id] ?? id}</span>
        <small>v{sample.templateVersion}</small>
      </div>
      {confirm && (
        <button className="solid" onClick={choose}>
          替换页面与流程
        </button>
      )}
    </div>
  )
}
