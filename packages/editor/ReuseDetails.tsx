import type { reuseReport } from '../templates/reuse.ts'

export function ReuseDetails({ report }: { report: ReturnType<typeof reuseReport> }) {
  return (
    <div className="reuse-details">
      {report.details.map((d, i) => (
        <span key={i} title={d}>
          {d}
        </span>
      ))}
      {report.blocked && <strong>没有匹配内容或引用无效</strong>}
      {!!report.skipped.length && (
        <details>
          <summary>跳过或冲突 · {report.skipped.length}</summary>
          <ul>
            {report.skipped.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
