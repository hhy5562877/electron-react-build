import { useEffect, useState, useRef, type CSSProperties } from 'react'
import { X, Minus, FolderOpen, Cloud, ChevronRight, Box, Image as Picture, Star } from 'lucide-react'
import type { Project, Layer } from '../schema/index.ts'
import { bindText } from '../schema/bind.ts'
import { translate } from '../schema/locale.ts'
import { layerTheme, resolveTheme, themeFont } from '../templates/theme.ts'
import { controls } from '../plugin-sdk/index.ts'
import { Scene } from './Scene.tsx'
import { Progress, Log } from './Progress.tsx'
declare const ERB_MOTION: boolean
export interface Session {
  logs?: string[]
  speed?: string
  eta?: string
  installedVersion?: string
  scope?: 'user' | 'machine'
  fields?: Record<string, string>
  setValue?(key: string, value: string): void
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
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => set((a) => (a + 1) % Math.max(1, layer.slides.length)), 2500)
    return () => clearInterval(id)
  }, [layer])
  return layer.slides[i] ? <img src={layer.slides[i]} /> : <Picture />
}
function MotionClip({ json, invalid }: { json: string; invalid: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [error, set] = useState(false)
  useEffect(() => {
    let disposed = false,
      clear = () => {}
    if ((typeof ERB_MOTION === 'undefined' || ERB_MOTION) && json)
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
            autoplay: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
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
      {error ? invalid : json ? '' : 'Lottie'}
    </div>
  )
}
type Item = {
  layer: Layer
  project: Project
  session?: Session
  state?: 'normal' | 'hover' | 'press' | 'disabled'
}
function Control({ layer: l, project: p, session: s }: Item) {
  const t = (v: string) => translate(p, v)
  const text = bindText(t(l.text), p),
    click = () => s?.onAction(l.action)
  const flag =
    l.type === 'agreement'
      ? 'agreed'
      : ['desktopShortcut', 'autoLaunch', 'purgeData'].includes(l.type)
        ? l.type
        : l.prop.key || l.id
  const checked = s?.values[flag] ?? (flag === 'agreed' || flag === 'desktopShortcut')
  switch (l.type) {
    case 'art':
      return p.brand.background ? (
        <img src={p.brand.background} />
      ) : (
        <Scene theme={l.prop.scene || p.template} detail={l.prop.surface === 'detail'} />
      )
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
      return (
        <input
          aria-label={l.name}
          disabled={l.disabled}
          placeholder={text}
          maxLength={256}
          value={s?.fields?.[flag] ?? ''}
          onChange={(e) => s?.setValue?.(flag, e.target.value)}
        />
      )
    case 'select':
      return (
        <select
          aria-label={l.name}
          disabled={l.disabled}
          value={s?.fields?.[flag] ?? text.split('|')[0]}
          onChange={(e) => s?.setValue?.(flag, e.target.value)}
        >
          {text.split('|').map((v, i) => (
            <option key={i}>{v}</option>
          ))}
        </select>
      )
    case 'video':
      return l.src ? (
        <video
          muted
          autoPlay={!window.matchMedia('(prefers-reduced-motion: reduce)').matches}
          loop
          src={l.src}
        />
      ) : (
        <Picture />
      )
    case 'carousel':
      return <Carousel layer={l} />
    case 'lottie':
      return (
        (typeof ERB_MOTION === 'undefined' || ERB_MOTION) && (
          <MotionClip json={l.text} invalid={t('动画无效')} />
        )
      )
    case 'path':
      return (
        <div className="erb-path">
          <span>{s?.path ?? 'C:\\Program Files\\' + p.app.name}</span>
          <button
            disabled={l.disabled || !p.features.customDirectory || p.installation?.scope === 'machine'}
            onClick={() => s?.onAction('browse')}
          >
            <FolderOpen size={17} />
            {t('浏览')}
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
            : t('可选数据组件')}
        </div>
      )
    case 'disk':
      return (
        <>
          {t('可用空间')}　
          {s?.freeMB != null ? (s.freeMB / 1024).toFixed(1) + ' GB' : s ? t('检测中') : '128 GB'}
        </>
      )
    case 'agreement':
    case 'purgeData':
    case 'desktopShortcut':
    case 'autoLaunch':
    case 'checkbox':
    case 'radio':
    case 'switch':
      if (l.type === 'agreement' && !p.features.license) return null
      return (
        <>
          <label>
            <input
              disabled={l.disabled}
              type={l.type === 'radio' ? 'radio' : 'checkbox'}
              role={l.type === 'switch' ? 'switch' : undefined}
              checked={checked}
              onChange={(e) => s?.toggle(flag, e.target.checked)}
            />
            {l.type === 'agreement' ? t('我已阅读并同意') : text}
          </label>
          {l.type === 'agreement' && (
            <button
              className="erb-agree"
              disabled={l.disabled}
              style={{
                color: /^#[a-fA-F0-9]{6}$/.test(l.prop.linkColor) ? l.prop.linkColor : 'var(--brand)',
              }}
              onClick={() => s?.onAction('license')}
            >
              {t('《用户协议》')}
            </button>
          )}
        </>
      )
    case 'license':
      return <div className="erb-terms">{t(p.features.license)}</div>
    case 'progress':
    case 'ring':
      return <Progress value={s?.progress ?? 55} ring={l.type === 'ring'} wave={l.prop.variant === 'wave'} />
    case 'version':
      return s?.installedVersion
        ? l.prop.variant === 'installed'
          ? t('当前版本') + ' ' + s.installedVersion
          : s.installedVersion + ' → ' + p.app.version
        : t('版本') + ' ' + p.app.version
    case 'scope':
      return t((s?.scope ?? p.installation?.scope) === 'machine' ? '所有用户' : '当前用户')
    case 'speed':
      return t('下载速度') + ' ' + (s?.speed ?? '—')
    case 'eta':
      return t('剩余时间') + ' ' + (s?.eta ?? '—')
    case 'status':
      return (
        <span className="erb-status" role="status">
          {s?.status || (s ? '' : t('操作状态'))}
        </span>
      )
    case 'log':
      return <Log items={s?.logs ?? (s?.status ? [s.status] : s ? [] : [t('安装日志')])} />
    case 'drag':
      return <div className="erb-drag" onMouseDown={() => s?.onAction('drag')} />
    case 'button':
    case 'close':
    case 'minimize':
      return (
        <button
          disabled={l.disabled}
          className="erb-button"
          aria-label={l.type === 'button' && text ? text : t(l.name)}
          onClick={click}
        >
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
  const { project: p, session: s } = props
  const l = resolveTheme(props.layer, p)
  const spacing = layerTheme(l, p)?.spacing
  const color = (v?: string) => (v === 'primary' ? p.brand.primaryColor : v)
  const outline = l.type === 'button' && l.prop.variant === 'outline'
  const style: CSSProperties = {
    color: outline ? p.brand.primaryColor : color(l.color),
    fontFamily: themeFont(l, p),
    fontSize: l.size,
    fontWeight: l.weight,
    opacity: l.opacity,
    backgroundColor: outline ? 'transparent' : color(l.fill),
    border: outline ? '1px solid var(--brand)' : undefined,
    textAlign: l.align,
    justifyContent: l.align === 'left' ? 'flex-start' : l.align === 'right' ? 'flex-end' : 'center',
    borderRadius: l.type === 'button' && l.prop.variant === 'pill' ? l.h / 2 : l.radius,
    boxShadow: l.shadow ? '0 5px 14px ' + p.brand.primaryColor + '35' : undefined,
    animation: s && l.animation !== 'none' ? 'erb-' + l.animation + ' .28s ease-out' : undefined,
    ...{
      '--brand': p.brand.primaryColor,
      '--hover': color(l.hover),
      '--press': color(l.press),
      '--erb-spacing': spacing === undefined ? undefined : spacing + 'px',
    },
  }
  return (
    <div
      className="erb-layer"
      style={style}
      data-theme={p.template}
      data-state={l.disabled ? 'disabled' : props.state}
      data-kind={l.type}
      data-variant={l.prop.variant}
    >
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
