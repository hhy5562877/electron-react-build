import { useEffect, useState, useRef, type CSSProperties } from 'react'
import { X, Minus, FolderOpen, Cloud, ChevronRight, Box, Image as Picture, Star } from 'lucide-react'
import { bindText, type Project, type Layer } from '../schema/index.ts'
import { controls } from '../plugin-sdk/index.ts'
import { Landscape } from './Landscape.tsx'
export interface Session {
  components?: { id: string; label: string; selected: boolean }[]
  path: string
  freeMB?: number
  progress: number
  status: string
  values: Record<string, boolean>
  onAction: (action: Layer['action']) => void
  toggle: (key: string, v: boolean) => void
}
function Carousel({ layer }: { layer: Layer }) {
  const [i, set] = useState(0)
  useEffect(() => {
    const id = setInterval(() => set((a) => (a + 1) % Math.max(1, layer.slides.length)), 2500)
    return () => clearInterval(id)
  }, [layer])
  return layer.slides[i] ? <img src={layer.slides[i]} /> : <Picture />
}
function MotionClip({ json }: { json: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [error, set] = useState(false)
  useEffect(() => {
    let disposed = false,
      clear = () => {}
    if (json)
      void import('lottie-web/build/player/lottie_light')
        .then(({ default: lottie }) => {
          if (disposed || !ref.current) return
          const data = JSON.parse(json)
          if (data.assets?.some((a: { p?: string }) => a.p)) throw Error()
          const anim = lottie.loadAnimation({
            container: ref.current,
            renderer: 'svg',
            animationData: data,
            loop: true,
            autoplay: true,
          })
          clear = () => anim.destroy()
        })
        .catch(() => set(true))
    return () => {
      disposed = true
      clear()
    }
  }, [json])
  return (
    <div style={{ width: '100%', height: '100%' }} ref={ref}>
      {error ? '动画无效' : json ? '' : 'Lottie'}
    </div>
  )
}
type Item = { layer: Layer; project: Project; session?: Session }
function Control({ layer: l, project: p, session: s }: Item) {
  const text = bindText(l.text, p),
    click = () => s?.onAction(l.action)
  const flag =
    l.type === 'agreement'
      ? 'agreed'
      : ['desktopShortcut', 'autoLaunch'].includes(l.type)
        ? l.type
        : l.prop.key || l.id
  const checked = s?.values[flag] ?? (flag === 'agreed' || flag === 'desktopShortcut')
  switch (l.type) {
    case 'art':
      return p.brand.background ? <img src={p.brand.background} /> : <Landscape theme={p.template} />
    case 'logo':
      return p.brand.logo ? (
        <img style={{ objectFit: 'contain' }} src={p.brand.logo} />
      ) : (
        <div className="erb-logo">
          <Cloud size="74%" color="white" fill="white" />
          <span />
        </div>
      )
    case 'image':
      return l.src ? <img src={l.src} /> : <Picture />
    case 'icon':
      return l.prop.icon === 'star' ? <Star size={l.size} /> : <Box size={l.size} />
    case 'input':
      return <input placeholder={text} maxLength={256} />
    case 'select':
      return (
        <select>
          {text.split('|').map((v, i) => (
            <option key={i}>{v}</option>
          ))}
        </select>
      )
    case 'video':
      return l.src ? <video muted autoPlay loop src={l.src} /> : <Picture />
    case 'carousel':
      return <Carousel layer={l} />
    case 'lottie':
      return <MotionClip json={l.text} />
    case 'path':
      return (
        <div className="erb-path">
          <span>{s?.path ?? 'C:\\Program Files\\' + p.app.name}</span>
          <button disabled={!p.features.customDirectory} onClick={() => s?.onAction('browse')}>
            <FolderOpen size={17} />
            浏览
          </button>
        </div>
      )
    case 'modules':
      return (
        <div className="erb-modules">
          {s
            ? s.components?.map(({ id, label, selected }) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    checked={s.values['component.' + id] ?? selected}
                    onChange={(ev) => s.toggle('component.' + id, ev.target.checked)}
                  />
                  {label}
                </label>
              ))
            : '可选数据组件'}
        </div>
      )
    case 'disk':
      return (
        <>可用空间　{s?.freeMB != null ? (s.freeMB / 1024).toFixed(1) + ' GB' : s ? '检测中' : '128 GB'}</>
      )
    case 'agreement':
    case 'desktopShortcut':
    case 'autoLaunch':
    case 'checkbox':
    case 'radio':
    case 'switch':
      return (
        <>
          <label>
            <input
              type={l.type === 'radio' ? 'radio' : 'checkbox'}
              role={l.type === 'switch' ? 'switch' : undefined}
              checked={checked}
              onChange={(e) => s?.toggle(flag, e.target.checked)}
            />
            {l.type === 'agreement' ? '我已阅读并同意' : text}
          </label>
          {l.type === 'agreement' && (
            <button className="erb-agree" onClick={() => s?.onAction('license')}>
              《用户协议》
            </button>
          )}
        </>
      )
    case 'license':
      return <div className="erb-terms">{p.features.license}</div>
    case 'progress':
      return <progress max={100} value={s?.progress === -1 ? undefined : (s?.progress ?? 55)} />
    case 'ring':
      return (
        <div
          style={{
            aspectRatio: 1,
            height: '100%',
            background:
              'conic-gradient(var(--brand) ' +
              (s?.progress === -1 ? 30 : (s?.progress ?? 55)) +
              '%,#eaf0ff 0)',
            borderRadius: '50%',
            maskImage: 'radial-gradient(transparent 54%,black 55%)',
          }}
        />
      )
    case 'status':
    case 'log':
      return <>{s?.status || '正在安装应用…'}</>
    case 'drag':
      return <div className="erb-drag" onMouseDown={() => s?.onAction('drag')} />
    case 'button':
    case 'close':
    case 'minimize':
      return (
        <button disabled={l.disabled} className="erb-button" aria-label={l.name} onClick={click}>
          {l.type === 'close' ? (
            <X size={18} />
          ) : l.type === 'minimize' ? (
            <Minus size={18} />
          ) : (
            <>
              {text}
              {l.action === 'alternate' && <ChevronRight size={14} />}
            </>
          )}
        </button>
      )
    default: {
      const Ext = controls.get(l.type)?.render
      return Ext ? <Ext project={p} layer={l} onAction={click} /> : <>{text}</>
    }
  }
}
export function LayerView(props: Item) {
  const { layer: l, project: p, session: s } = props
  const color = (v?: string) => (v === 'primary' ? p.brand.primaryColor : v)
  const style: CSSProperties = {
    color: color(l.color),
    fontSize: l.size,
    fontWeight: l.weight,
    opacity: l.opacity,
    backgroundColor: color(l.fill),
    textAlign: l.align,
    justifyContent: l.align === 'left' ? 'flex-start' : l.align === 'right' ? 'flex-end' : 'center',
    borderRadius: l.radius,
    boxShadow: l.shadow ? '0 5px 14px ' + p.brand.primaryColor + '35' : undefined,
    animation: s && l.animation !== 'none' ? 'erb-' + l.animation + ' .28s ease-out' : undefined,
    ...{ '--brand': p.brand.primaryColor, '--hover': color(l.hover), '--press': color(l.press) },
  }
  return (
    <div className="erb-layer" style={style}>
      <Control {...props} />
    </div>
  )
}
export function position(l: Layer): CSSProperties {
  return {
    position: 'absolute',
    left: l.x,
    top: l.y,
    width: l.w,
    height: l.h,
    transform: 'rotate(' + l.rotation + 'deg)',
  }
}
