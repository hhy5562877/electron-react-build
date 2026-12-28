import { useMemo } from 'react'
import { Palette, RotateCcw, ScanText, TriangleAlert, Check } from 'lucide-react'
import type { Editor } from './useEditor.ts'
import type { Project } from '../schema/index.ts'
import { visualIssues } from './visual.ts'

const choices = {
  font: { system: '系统字体', yahei: '微软雅黑', segoe: 'Segoe UI', arial: 'Arial' },
  animation: { none: '关闭', fade: '淡化', rise: '上移', zoom: '缩放' },
  shadow: { true: '开启', false: '关闭' },
}
export function DesignSystem({ e, select }: { e: Editor; select: () => void }) {
  const { p } = e,
    theme = p.theme ?? {}
  const issues = useMemo(
    () => visualIssues(p, document.createElement('canvas').getContext('2d') ?? undefined),
    [p],
  )
  function update(k: keyof NonNullable<Project['theme']>, value: string) {
    const draft = { ...theme }
    if (value === '') delete draft[k]
    else
      Object.assign(draft, {
        [k]: k === 'radius' || k === 'spacing' ? Number(value) : k === 'shadow' ? value === 'true' : value,
      })
    e.commit({ ...p, theme: Object.keys(draft).length ? draft : undefined })
  }
  return (
    <>
      <section className="theme-panel">
        <h4>
          <Palette />
          设计变量
          <b />
          <button
            title="清除主题覆盖"
            disabled={!p.theme}
            onClick={() => e.commit({ ...p, theme: undefined })}
          >
            <RotateCcw />
          </button>
        </h4>
        <label className="setting">
          品牌色<span>{p.brand.primaryColor.toUpperCase()}</span>
          <input
            type="color"
            value={p.brand.primaryColor}
            onChange={(ev) => e.commit({ ...p, brand: { ...p.brand, primaryColor: ev.target.value } })}
          />
        </label>
        {(['font', 'animation', 'shadow'] as const).map((key) => (
          <label className="setting" key={key}>
            {{ font: '字体', animation: '控件入场', shadow: '投影' }[key]}
            <select value={String(theme[key] ?? '')} onChange={(ev) => update(key, ev.target.value)}>
              <option value="">图层默认</option>
              {Object.entries(choices[key]).map(([value, name]) => (
                <option value={value} key={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ))}
        {(['radius', 'spacing'] as const).map((key) => (
          <label className="setting" key={key}>
            {key === 'radius' ? '控件圆角' : '控件间距'}
            <input
              type="number"
              placeholder="图层默认"
              min={0}
              max={key === 'radius' ? 128 : 32}
              value={theme[key] ?? ''}
              onChange={(ev) => {
                if (ev.target.validity.valid) update(key, ev.target.value)
              }}
            />
          </label>
        ))}
      </section>
      <section className="visual-report">
        <h4>
          <ScanText />
          视觉检查 <small>{issues.length} 项</small>
        </h4>
        {!issues.length && (
          <p>
            <Check size={14} />
            未发现明显问题
          </p>
        )}
        {issues.map((issue, i) => (
          <button
            key={i}
            onClick={() => {
              e.go(issue.page)
              if (issue.layer) e.select([issue.layer])
              select()
            }}
          >
            <TriangleAlert />
            <span>
              {issue.message}
              <small>{issue.name}</small>
            </span>
          </button>
        ))}
      </section>
    </>
  )
}
