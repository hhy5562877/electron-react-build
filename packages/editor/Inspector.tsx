import { useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowUpToLine,
  ArrowDownToLine,
  ChevronDown,
  Copy,
  Trash2,
  Upload,
  SquareMousePointer,
  Lock,
  Unlock,
  AlignStartVertical,
  AlignEndVertical,
  AlignCenterVertical,
  AlignStartHorizontal,
  AlignEndHorizontal,
  AlignCenterHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  Paintbrush,
  ClipboardPaste,
} from 'lucide-react'
import type { Editor } from './useEditor.ts'
import { type Layer, type Project } from '../schema/index.ts'
import { controls } from '../plugin-sdk/index.ts'
import { names } from '../templates/index.ts'
import { copyAppearance } from '../templates/reuse.ts'
import { alignLayers, distribute } from './arrange.ts'
import { variantControls } from '../templates/theme.ts'
import { DesignSystem } from './DesignSystem.tsx'
import './design.css'
import { designIds, designs } from '../templates/catalog.ts'
export function Asset({
  name,
  accept = 'image/png,image/jpeg,image/webp',
  change,
  editor: e,
}: {
  name: string
  accept?: string
  change: (s: string) => void
  editor: Editor
}) {
  return (
    <label className="asset">
      <Upload size={14} />
      {name}
      <input
        hidden
        type="file"
        accept={accept}
        onChange={(ev) => {
          const f = ev.target.files?.[0]
          ev.target.value = ''
          if (!f) return
          if (f.size > 5500000 || !accept.split(',').includes(f.type)) {
            e.say('格式不符或文件超过 5.5 MB')
            return
          }
          const r = new FileReader()
          r.onload = () => change(String(r.result))
          r.onerror = () => e.say('文件无法读取')
          r.readAsDataURL(f)
        }}
      />
    </label>
  )
}
function NumberBox({
  label,
  n,
  min = -4096,
  max = 4096,
  on,
}: {
  label: string
  n: number
  min?: number
  max?: number
  on: (n: number) => void
}) {
  const [draft, type] = useState<string>()
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        aria-label={label}
        value={draft ?? n}
        min={min}
        max={max}
        onChange={(ev) => type(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') ev.currentTarget.blur()
          if (ev.key === 'Escape') type(undefined)
        }}
        onBlur={() => {
          const v = Number(draft)
          if (draft && Number.isInteger(v) && v >= min && v <= max && v !== n) on(v)
          type(undefined)
        }}
      />
    </label>
  )
}
export function Swatch({
  label,
  v,
  on,
  primary,
}: {
  label: string
  v: string
  on: (v: string) => void
  primary?: string
}) {
  const color = v === 'primary' ? primary! : v === 'transparent' ? '#ffffff' : v
  return (
    <div className="setting">
      <span>{label}</span>
      <div className="tint">
        <input type="color" value={color} aria-label={label} onChange={(ev) => on(ev.target.value)} />
        <span>{v === 'transparent' ? '透明' : color.toUpperCase()}</span>
      </div>
      {primary && (
        <select
          className="color-mode"
          title="颜色绑定"
          value={v === 'primary' || v === 'transparent' ? v : 'other'}
          onChange={(ev) => on(ev.target.value === 'other' ? color : ev.target.value)}
        >
          <option value="other">自定</option>
          <option value="primary">品牌</option>
          <option value="transparent">透明</option>
        </select>
      )}
    </div>
  )
}
const animations = { none: '无', fade: '淡化', rise: '上移', zoom: '缩放' }
const events = {
  none: '无',
  next: '主操作',
  alternate: '次操作',
  close: '关闭窗口',
  minimize: '最小化',
  drag: '拖动',
  browse: '选择目录',
  launch: '启动应用',
  license: '打开协议',
  back: '同意并返回',
}
function Options<T extends string>({
  label,
  value,
  list,
  on,
}: {
  label: string
  value: T
  list: Record<T, string>
  on: (s: T) => void
}) {
  return (
    <label className="setting">
      {label}
      <select value={value} onChange={(ev) => on(ev.target.value as T)}>
        {Object.keys(list).map((k) => (
          <option key={k} value={k}>
            {list[k as T]}
          </option>
        ))}
      </select>
    </label>
  )
}
function PageSettings({ e }: { e: Editor }) {
  const { p, page } = e
  function size(k: 'width' | 'height', n: number) {
    const dx = n - p[k],
      axis = k === 'width' ? 'x' : 'y',
      dim = k === 'width' ? 'w' : 'h'
    e.commit({
      ...p,
      [k]: n,
      pages: p.pages.map((a) => ({
        ...a,
        layers: a.layers.map((l) => ({
          ...l,
          [axis]: l[axis] + (l.anchor === 'center' ? Math.round(dx / 2) : l.anchor === 'end' ? dx : 0),
          [dim]: l.anchor === 'stretch' ? Math.max(1, l[dim] + dx) : l[dim],
        })),
      })),
    })
  }
  return (
    <section>
      <h4>页面设置</h4>
      <input
        className="full"
        aria-label="页面名称"
        value={page.name}
        maxLength={80}
        onChange={(ev) => e.editPage({ name: ev.target.value })}
      />
      <Swatch label="背景" v={page.fill} on={(fill) => e.editPage({ fill })} />
      <h4>画布尺寸</h4>
      <div className="pair">
        <NumberBox label="W" n={p.width} min={360} max={1920} on={(n) => size('width', n)} />
        <NumberBox label="H" n={p.height} min={280} max={1200} on={(n) => size('height', n)} />
      </div>
    </section>
  )
}
export function Inspector({ e }: { e: Editor }) {
  const [interaction, tab] = useState(false)
  const [design, showDesign] = useState(false)
  const [toCanvas, setTarget] = useState(false)
  const [style, copy] = useState<ReturnType<typeof copyAppearance>>()
  const { p, active: l } = e
  const multi = e.selected.length > 1
  const editable = e.selected.filter((a) => !a.locked)
  const patch = (
    change: Partial<Layer>,
    targets = multi && change.locked === undefined ? editable.map((a) => a.id) : e.ids,
  ) => e.patch(change, targets)
  const property = (k: string, v: string) =>
    e.setLayers(
      e.page.layers.map((a) =>
        e.ids.includes(a.id) && (!multi || !a.locked) ? { ...a, prop: { ...a.prop, [k]: v } } : a,
      ),
    )
  const field = (
    key: 'x' | 'y' | 'w' | 'h' | 'size' | 'radius' | 'rotation',
    label: string,
    min?: number,
    max?: number,
  ) => <NumberBox label={label} n={l![key]} min={min} max={max} on={(v) => patch({ [key]: v })} />
  const tint = (k: 'fill' | 'color' | 'hover' | 'press', label: string) => (
    <Swatch
      label={label}
      v={l![k] ?? 'transparent'}
      primary={p.brand.primaryColor}
      on={(v) => patch({ [k]: v })}
    />
  )
  function align(i: number) {
    e.setLayers(alignLayers(e.page.layers, e.ids, i, toCanvas || editable.length < 2 ? p : undefined))
  }
  return (
    <aside className="right side">
      <nav className="tabs">
        <button
          className={!design && !interaction ? 'on' : ''}
          onClick={() => {
            showDesign(false)
            tab(false)
          }}
        >
          设计
        </button>
        <button
          className={!design && interaction ? 'on' : ''}
          onClick={() => {
            showDesign(false)
            tab(true)
          }}
        >
          交互
        </button>
        <button className={design ? 'on' : ''} onClick={() => showDesign(true)}>
          主题与检查
        </button>
      </nav>
      <div className="scroller">
        {design ? (
          <DesignSystem
            e={e}
            select={() => {
              showDesign(false)
              tab(false)
            }}
          />
        ) : !l ? (
          <PageSettings e={e} />
        ) : (
          <>
            <section>
              <h4>
                <SquareMousePointer />
                {e.selected.length > 1
                  ? '已选择 ' + e.selected.length + ' 个图层'
                  : (names[l.type] ?? l.name)}
                <b />
                <button title="锁定或解锁" onClick={() => patch({ locked: !l.locked })}>
                  {l.locked ? <Lock /> : <Unlock />}
                </button>
                <button title="复制图层" onClick={() => e.paste(e.selected)}>
                  <Copy />
                </button>
                <button title="删除图层" onClick={e.remove}>
                  <Trash2 />
                </button>
              </h4>
              {interaction ? (
                <>
                  <Options
                    label="点击事件"
                    value={l.action}
                    list={events}
                    on={(action) => patch({ action })}
                  />
                  <Options
                    label="入场动画"
                    value={l.animation}
                    list={animations}
                    on={(animation) => patch({ animation })}
                  />
                  <Options label="退场动画" value={l.exit} list={animations} on={(exit) => patch({ exit })} />
                  {tint('hover', '悬停')}
                  {tint('press', '按下')}
                  {variantControls.includes(l.type) && (
                    <Options
                      label="状态预览"
                      value={e.previewState}
                      list={{ normal: '默认', hover: '悬停', press: '按下', disabled: '禁用' }}
                      on={e.preview}
                    />
                  )}
                  <label className="setting">
                    禁用
                    <input
                      type="checkbox"
                      checked={l.disabled}
                      onChange={(ev) => patch({ disabled: ev.target.checked })}
                    />
                  </label>
                  {!multi && (
                    <label>
                      条件变量
                      <input
                        className="full"
                        value={l.prop.key ?? ''}
                        onChange={(ev) => property('key', ev.target.value)}
                      />
                    </label>
                  )}
                </>
              ) : (
                <>
                  {editable.length > 1 && (
                    <Options
                      label="对齐基准"
                      value={toCanvas ? 'canvas' : 'selection'}
                      list={{ selection: '当前选区', canvas: '画布' }}
                      on={(v) => setTarget(v === 'canvas')}
                    />
                  )}
                  <div className="align">
                    {[
                      AlignStartVertical,
                      AlignCenterVertical,
                      AlignEndVertical,
                      AlignStartHorizontal,
                      AlignCenterHorizontal,
                      AlignEndHorizontal,
                    ].map((I, i) => (
                      <button
                        key={i}
                        title={['左对齐', '水平居中', '右对齐', '顶端对齐', '垂直居中', '底端对齐'][i]}
                        onClick={() => align(i)}
                      >
                        <I />
                      </button>
                    ))}
                  </div>
                  <div className="align">
                    <button
                      title="水平等间距"
                      disabled={e.selected.filter((a) => !a.locked).length < 3}
                      onClick={() => e.setLayers(distribute(e.page.layers, e.ids, 'x'))}
                    >
                      <AlignHorizontalSpaceAround />
                    </button>
                    <button
                      title="垂直等间距"
                      disabled={e.selected.filter((a) => !a.locked).length < 3}
                      onClick={() => e.setLayers(distribute(e.page.layers, e.ids, 'y'))}
                    >
                      <AlignVerticalSpaceAround />
                    </button>
                    <button
                      title="复制样式"
                      onClick={() => {
                        copy(copyAppearance(l))
                        e.say('已复制样式')
                      }}
                    >
                      <Paintbrush />
                    </button>
                    <button
                      title="粘贴样式"
                      disabled={!style}
                      onClick={() =>
                        style &&
                        patch(
                          style,
                          e.selected.filter((a) => !a.locked).map((a) => a.id),
                        )
                      }
                    >
                      <ClipboardPaste />
                    </button>
                  </div>
                  {e.selected.length === 1 && l.type === 'art' && (
                    <Options
                      label="背景场景"
                      value={l.prop.scene ?? ''}
                      list={{
                        '': '跟随模板',
                        ...Object.fromEntries(designIds.map((id) => [id, designs[id][0]])),
                      }}
                      on={(value) => property('scene', value)}
                    />
                  )}
                  {e.selected.length === 1 && l.type === 'progress' && (
                    <Options
                      label="进度样式"
                      value={l.prop.variant ?? 'solid'}
                      list={{ solid: '标准', wave: '波浪' }}
                      on={(value) => property('variant', value)}
                    />
                  )}
                  {!multi && ['path', 'input', 'select'].includes(l.type) && (
                    <Options
                      label="输入样式"
                      value={l.prop.variant ?? 'solid'}
                      list={{ solid: '边框', tint: '浅底', line: '底线' }}
                      on={(value) => property('variant', value)}
                    />
                  )}
                  {!multi && l.type === 'agreement' && (
                    <Options
                      label="协议链接"
                      value={l.prop.variant ?? 'solid'}
                      list={{ solid: '文字', underline: '下划线' }}
                      on={(value) => property('variant', value)}
                    />
                  )}
                  {e.selected.length === 1 && l.type === 'button' && (
                    <Options
                      label="按钮样式"
                      value={l.prop.variant ?? 'solid'}
                      list={{ solid: '标准', outline: '描边', pill: '胶囊' }}
                      on={(value) => property('variant', value)}
                    />
                  )}
                  {p.theme && (
                    <Options
                      label="主题样式"
                      value={l.prop.theme ?? 'inherit'}
                      list={{ inherit: '跟随主题', local: '独立设置' }}
                      on={(value) => property('theme', value)}
                    />
                  )}
                  <div className="pair">
                    {field('x', 'X')}
                    {field('y', 'Y')}
                    {field('w', 'W', 1)}
                    {field('h', 'H', 1)}
                    {field('rotation', '旋转', -360, 360)}
                    {field('radius', '圆角', 0, 1024)}
                  </div>
                </>
              )}
            </section>
            {!interaction && (
              <>
                <section>
                  <h4>
                    <ChevronDown />
                    内容
                  </h4>
                  {multi ? (
                    <small>批量编辑 · {editable.length} 个可用图层</small>
                  ) : ['video', 'image', 'carousel', 'logo', 'art'].includes(l.type) ? (
                    <Asset
                      editor={e}
                      name="导入素材"
                      accept={l.type === 'video' ? 'video/mp4' : undefined}
                      change={(src) =>
                        l.type === 'art' || l.type === 'logo'
                          ? e.commit({
                              ...p,
                              brand: { ...p.brand, [l.type === 'logo' ? 'logo' : 'background']: src },
                            })
                          : patch(l.type === 'carousel' ? { slides: [...l.slides, src] } : { src })
                      }
                    />
                  ) : (
                    <textarea
                      aria-label="文本内容"
                      className="full"
                      maxLength={8000}
                      value={l.text}
                      onChange={(ev) => patch({ text: ev.target.value })}
                    />
                  )}
                  {!multi &&
                    Object.entries(controls.get(l.type)?.fields ?? {}).map(([k, v]) => (
                      <label key={k}>
                        {v}
                        <input
                          className="full"
                          value={l.prop[k] ?? ''}
                          onChange={(ev) => property(k, ev.target.value)}
                        />
                      </label>
                    ))}
                  <div className="pair">
                    {field('size', '字号', 8, 256)}
                    <select
                      aria-label="字重"
                      value={l.weight}
                      onChange={(ev) => patch({ weight: Number(ev.target.value) })}
                    >
                      {[300, 400, 500, 600, 650, 700, 800].map((n, i) => (
                        <option key={n} value={n}>
                          {['细体', '常规', '中等', '半粗', '中粗', '粗体', '加粗'][i]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="align segmented">
                    {[AlignLeft, AlignCenter, AlignRight].map((I, i) => (
                      <button
                        key={i}
                        className={l.align === ['left', 'center', 'right'][i] ? 'on' : ''}
                        title={['左', '中', '右'][i]}
                        onClick={() => patch({ align: (['left', 'center', 'right'] as const)[i] })}
                      >
                        <I />
                      </button>
                    ))}
                  </div>
                </section>
                <section>
                  <h4>
                    <ChevronDown />
                    外观
                  </h4>
                  {tint('fill', '填充')}
                  {tint('color', '文字')}
                  <label className="setting">
                    不透明度
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={Math.round(l.opacity * 100)}
                      onChange={(ev) => patch({ opacity: Number(ev.target.value) / 100 })}
                    />
                    {Math.round(l.opacity * 100)}%
                  </label>
                  <label className="setting">
                    投影
                    <input
                      type="checkbox"
                      checked={l.shadow}
                      onChange={(ev) => patch({ shadow: ev.target.checked })}
                    />
                  </label>
                </section>
                <section>
                  <h4>
                    图层
                    <b />
                    <button title="置顶" onClick={() => e.reorder(true)}>
                      <ArrowUpToLine />
                    </button>
                    <button title="置底" onClick={() => e.reorder(false)}>
                      <ArrowDownToLine />
                    </button>
                  </h4>
                  {!multi && (
                    <input
                      aria-label="图层名称"
                      className="full"
                      maxLength={80}
                      value={l.name}
                      onChange={(ev) => patch({ name: ev.target.value })}
                    />
                  )}
                  <Options
                    label="布局约束"
                    value={l.anchor}
                    list={{ start: '起始', center: '居中', end: '末端', stretch: '拉伸' }}
                    on={(anchor) => patch({ anchor })}
                  />
                </section>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
