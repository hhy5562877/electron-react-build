import { useState, useRef, useLayoutEffect, useEffect, type PointerEvent } from 'react'
import Moveable from 'react-moveable'
import {
  MousePointer2,
  Hand,
  Type,
  Square,
  Image as Picture,
  Minus,
  Plus,
  Scan,
  Monitor,
  Magnet,
  SquareMousePointer,
} from 'lucide-react'
import { LayerView, position } from '../components/index.tsx'
import { controls } from '../plugin-sdk/index.ts'
import { names } from '../templates/index.ts'
import type { Layer } from '../schema/index.ts'
import type { Editor } from './useEditor.ts'

export function Canvas({ e }: { e: Editor }) {
  const { page, p } = e
  const viewport = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLDivElement>(null)
  const [scale, zoom] = useState(1),
    [hand, pan] = useState(false),
    [snap, toggle] = useState(true)
  const [scroll, move] = useState([0, 0]),
    [rect, draw] = useState<number[]>()
  const [targets, target] = useState<HTMLElement[]>([])
  const dragging = useRef(new Map<string, Partial<Layer>>())
  function fit() {
    const el = viewport.current!
    zoom(Math.max(0.2, Math.min(1, (el.clientWidth - 84) / p.width, (el.clientHeight - 190) / p.height)))
    move([0, 0])
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(fit)
    observer.observe(viewport.current!)
    return () => observer.disconnect()
  }, [p.width, p.height])
  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      if (
        ev.metaKey ||
        ev.ctrlKey ||
        ev.altKey ||
        ev.shiftKey ||
        ev.defaultPrevented ||
        document.querySelector('.backdrop') ||
        (ev.target as HTMLElement).closest('input,textarea,select,[contenteditable]')
      )
        return
      switch (ev.key.toLowerCase()) {
        case '0':
          fit()
          break
        case '1':
          zoom(1)
          move([0, 0])
          break
        case 'v':
          pan(false)
          break
        case 'h':
          pan(true)
          break
        case 's':
          toggle((a) => !a)
          break
        default:
          return
      }
      ev.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [p.width, p.height])
  useLayoutEffect(() => {
    target(
      Array.from(frame.current!.querySelectorAll<HTMLElement>('.editable')).filter((a) =>
        e.ids.includes(a.dataset.id!),
      ),
    )
  }, [page, e.ids, scale])
  function transform(el: HTMLElement | SVGElement, delta: Partial<Layer>) {
    const id = el.getAttribute('data-id')!,
      l = page.layers.find((a) => a.id === id)!
    const base = { ...l, ...delta }
    const next = {
      x: Math.round(base.x),
      y: Math.round(base.y),
      w: Math.min(4096, Math.max(4, Math.round(base.w))),
      h: Math.min(4096, Math.max(4, Math.round(base.h))),
      rotation: Math.round(base.rotation) % 360,
    }
    Object.assign(el.style, {
      left: next.x + 'px',
      top: next.y + 'px',
      width: next.w + 'px',
      height: next.h + 'px',
      transform: 'rotate(' + next.rotation + 'deg)',
    })
    dragging.current.set(id, next)
  }
  function end() {
    if (!dragging.current.size) return
    e.setLayers(page.layers.map((l) => ({ ...l, ...dragging.current.get(l.id) })))
    dragging.current.clear()
  }
  function start(ev: PointerEvent) {
    if (
      !hand &&
      ev.button !== 1 &&
      (ev.target as HTMLElement).closest('.editable,.moveable-control-box,button')
    )
      return
    const [a, b] = [ev.clientX, ev.clientY],
      box = frame.current!.getBoundingClientRect(),
      moving = hand || ev.button === 1
    if (!moving) e.select([])
    function onmove(evt: globalThis.PointerEvent) {
      if (moving) {
        move([scroll[0] + evt.clientX - a, scroll[1] + evt.clientY - b])
        return
      }
      const left = Math.min(a, evt.clientX),
        top = Math.min(b, evt.clientY),
        w = Math.abs(a - evt.clientX),
        h = Math.abs(b - evt.clientY)
      draw([(left - box.x) / scale, (top - box.y) / scale, w / scale, h / scale])
      if (w + h < 4) return
      e.select(
        page.layers
          .filter((l) => {
            const x = l.x * scale + box.x,
              y = l.y * scale + box.y
            return (
              !l.hidden &&
              !l.locked &&
              x < left + w &&
              y < top + h &&
              x + l.w * scale > left &&
              y + l.h * scale > top
            )
          })
          .map((l) => l.id),
      )
    }
    window.addEventListener('pointermove', onmove)
    window.addEventListener(
      'pointerup',
      () => {
        window.removeEventListener('pointermove', onmove)
        draw(undefined)
      },
      { once: true },
    )
  }
  function adjust(n: number) {
    zoom(Math.min(2.5, Math.max(0.2, Number((scale + n).toFixed(2)))))
  }
  return (
    <main
      className="stage"
      ref={viewport}
      onPointerDown={start}
      onWheel={(ev) => {
        if (ev.ctrlKey) adjust(ev.deltaY > 0 ? -0.1 : 0.1)
      }}
      style={{ cursor: hand ? 'grab' : 'default' }}
    >
      <div
        className="paper"
        style={{
          width: p.width,
          height: p.height,
          background: page.fill,
          transform: 'translate(' + scroll[0] + 'px,' + scroll[1] + 'px) scale(' + scale + ')',
        }}
        ref={frame}
        onDragOver={(ev) => ev.preventDefault()}
        onDrop={(ev) => {
          ev.preventDefault()
          const kind = ev.dataTransfer.getData('application/erb-control')
          if (!Object.hasOwn(names, kind) && !controls.has(kind)) return
          const box = frame.current!.getBoundingClientRect()
          e.add(
            kind,
            Math.round((ev.clientX - box.left) / scale) - 32,
            Math.round((ev.clientY - box.top) / scale) - 16,
          )
        }}
      >
        <div className="caption">
          <Monitor size={15} />
          {page.name}
          <span>
            {p.width} × {p.height}
          </span>
        </div>
        <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
          {page.layers
            .filter((l) => !l.hidden)
            .map((l) => (
              <div
                className={l.locked ? 'frozen' : 'editable'}
                key={l.id}
                data-id={l.id}
                style={{ ...position(l), pointerEvents: l.locked || hand ? 'none' : 'auto' }}
                onPointerDown={(ev) => {
                  if (!e.ids.includes(l.id) || ev.shiftKey) e.choose(l.id, ev.shiftKey)
                }}
              >
                <LayerView layer={l} project={p} state={e.ids.includes(l.id) ? e.previewState : undefined} />
              </div>
            ))}
        </div>
        {rect && (
          <div
            style={{
              position: 'absolute',
              left: rect[0],
              top: rect[1],
              width: rect[2],
              height: rect[3],
              background: '#2563eb12',
              border: '1px solid #2563eb',
            }}
          />
        )}
        {!hand && targets.length > 0 && (
          <Moveable
            key={targets.map((t) => t.dataset.id).join('/')}
            target={targets.length === 1 ? targets[0] : targets}
            zoom={1 / scale}
            origin={false}
            draggable
            resizable
            rotatable
            throttleDrag={1}
            throttleRotate={1}
            snappable={snap}
            snapGap={snap}
            elementSnapDirections={{
              left: true,
              top: true,
              right: true,
              bottom: true,
              center: true,
              middle: true,
            }}
            horizontalGuidelines={[0, p.height / 2, p.height]}
            verticalGuidelines={[0, p.width / 2, p.width]}
            elementGuidelines={Array.from(
              frame.current?.querySelectorAll<HTMLElement>('.editable') ?? [],
            ).filter((t) => !targets.includes(t))}
            snapDirections={{ left: true, top: true, right: true, bottom: true, center: true, middle: true }}
            onDrag={(d) => transform(d.target, { x: d.left, y: d.top })}
            onDragGroup={(d) => d.events.forEach((a) => transform(a.target, { x: a.left, y: a.top }))}
            onResize={(d) => transform(d.target, { x: d.drag.left, y: d.drag.top, w: d.width, h: d.height })}
            onResizeGroup={(d) =>
              d.events.forEach((a) =>
                transform(a.target, { x: a.drag.left, y: a.drag.top, w: a.width, h: a.height }),
              )
            }
            onRotate={(d) => transform(d.target, { rotation: d.beforeRotate })}
            onRotateGroup={(d) =>
              d.events.forEach((a) =>
                transform(a.target, { rotation: a.beforeRotate, x: a.drag.left, y: a.drag.top }),
              )
            }
            onDragEnd={end}
            onDragGroupEnd={end}
            onResizeEnd={end}
            onResizeGroupEnd={end}
            onRotateEnd={end}
            onRotateGroupEnd={end}
          />
        )}
      </div>
      <div className="palette" onPointerDown={(ev) => ev.stopPropagation()}>
        <button className={!hand ? 'solid' : ''} title="选择" onClick={() => pan(false)}>
          <MousePointer2 />
        </button>
        <button className={hand ? 'solid' : ''} title="平移" onClick={() => pan(true)}>
          <Hand />
        </button>
        <i />
        <button title="添加矩形" onClick={() => e.add('shape')}>
          <Square />
        </button>
        <button title="添加文本" onClick={() => e.add('text')}>
          <Type />
        </button>
        <button title="添加图片" onClick={() => e.add('image')}>
          <Picture />
        </button>
        <button title="添加按钮" onClick={() => e.add('button')}>
          <SquareMousePointer />
        </button>
        <i />
        <button
          title="吸附辅助线"
          aria-pressed={snap}
          onClick={() => toggle(!snap)}
          className={snap ? 'accent' : ''}
        >
          <Magnet />
        </button>
      </div>
      <div className="zoom" onPointerDown={(ev) => ev.stopPropagation()}>
        <button title="缩小" onClick={() => adjust(-0.1)}>
          <Minus />
        </button>
        <button title="实际尺寸" onClick={() => zoom(1)}>
          {Math.round(scale * 100)}%
        </button>
        <button title="放大" onClick={() => adjust(0.1)}>
          <Plus />
        </button>
        <i />
        <button title="适应窗口" onClick={fit}>
          <Scan />
        </button>
      </div>
    </main>
  )
}
