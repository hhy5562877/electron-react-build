import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Eye, Paintbrush, Replace, X } from 'lucide-react'
import { categories, designs, type Design } from '../templates/catalog.ts'
import { templateNames, applyTemplate, createProject } from '../templates/index.ts'
import { reuse, reuseReport } from '../templates/reuse.ts'
import { ReuseDetails } from './ReuseDetails.tsx'
import { templates } from '../plugin-sdk/index.ts'
import { Installer } from '../renderer/Installer.tsx'
import type { Project } from '../schema/index.ts'
import type { Editor } from './useEditor.ts'

const thumbs = import.meta.glob<string>('./thumbnails/*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
})

export function TemplateLibrary({ e, done }: { e: Editor; done: () => void }) {
  const [keyword, search] = useState('')
  const [category, filter] = useState('')
  const [selected, select] = useState('')
  const [preview, show] = useState<Project>()
  const close = () => show(undefined)
  useEffect(() => {
    if (!preview) return
    const intercept = (event: KeyboardEvent) => {
      event.stopImmediatePropagation()
      if (event.key === 'Escape') show(undefined)
    }
    window.addEventListener('keydown', intercept, true)
    return () => window.removeEventListener('keydown', intercept, true)
  }, [preview])
  const ids = [...templates.keys()].filter((id) => {
    const group = Object.hasOwn(designs, id) ? designs[id as Design][1] : '经典与扩展'
    return (
      (!category || category === group) &&
      ((templateNames[id] ?? '') + id).includes(keyword.trim().toLowerCase())
    )
  })
  function apply(id: string, styleOnly = false) {
    try {
      if (styleOnly) e.commit(reuse(createProject(id), e.p, 'style'))
      else {
        const next = applyTemplate(id, e.p)
        e.commit(next)
        e.go(next.pages[0].id)
      }
      done()
    } catch (err) {
      e.say((err as Error).message)
    }
  }
  return (
    <>
      <div className="preset">
        <input
          className="full"
          type="search"
          aria-label="搜索模板"
          placeholder="搜索模板"
          maxLength={80}
          value={keyword}
          onChange={(ev) => search(ev.target.value)}
        />
        <label className="setting">
          <select aria-label="模板分类" value={category} onChange={(ev) => filter(ev.target.value)}>
            <option value="">全部模板</option>
            {[...categories, '经典与扩展'].map((cat) => (
              <option key={cat}>{cat}</option>
            ))}
          </select>
          <small>{ids.length} 套</small>
        </label>
      </div>
      {ids.map((id) => {
        const thumb = thumbs['./thumbnails/' + id + '.webp']
        const active = selected === id
        const project = active ? createProject(id) : undefined
        const style = project && reuseReport(project, e.p, 'style')
        return (
          <div className="preset" key={id}>
            <div
              role="button"
              aria-expanded={active}
              tabIndex={0}
              className="preset-action"
              onClick={() => select(active ? '' : id)}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault()
                  select(active ? '' : id)
                }
              }}
            >
              {thumb && <img className="mini" alt="" src={thumb} loading="lazy" />}
              <span>{templateNames[id] ?? id}</span>
              <small>v{templates.get(id)?.version}</small>
            </div>
            {project && style && (
              <>
                <button onClick={() => show(createProject(id))}>
                  <Eye />
                  交互预览
                </button>
                <ReuseDetails report={style} />
                <button onClick={() => apply(id, true)} disabled={style.blocked}>
                  <Paintbrush />
                  仅应用样式
                </button>
                <ReuseDetails report={reuseReport(project, e.p, 'template')} />
                <button className="solid" onClick={() => apply(id)}>
                  <Replace />
                  替换页面与流程
                </button>
              </>
            )}
          </div>
        )
      })}
      {preview &&
        createPortal(
          <div
            className="backdrop"
            onMouseDown={(ev) => {
              if (ev.target === ev.currentTarget) close()
            }}
          >
            <div className="preview" role="dialog" aria-label="模板交互预览">
              <div className="preview-bar">
                <strong>{templateNames[preview.template] ?? preview.template}</strong>
                <b />
                <button onClick={close} title="退出预览">
                  <X />
                </button>
              </div>
              <div
                style={{
                  zoom: Math.min(
                    1,
                    (window.innerWidth - 20) / preview.width,
                    (window.innerHeight - 90) / preview.height,
                  ),
                }}
              >
                <Installer project={preview} onDone={close} />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
