import { useEffect, useRef } from 'react'

export function Progress({ value, ring, wave }: { value: number; ring: boolean; wave: boolean }) {
  const known = Number.isFinite(value) && value >= 0 && value <= 100
  const props = {
    role: 'progressbar',
    'aria-label': '进度',
    'aria-valuenow': known ? value : undefined,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
  }
  if (ring)
    return (
      <div {...props} className="erb-ring">
        <div
          className={known ? '' : 'erb-spinning'}
          style={known ? { background: 'conic-gradient(var(--brand) ' + value + '%,#eaf0ff 0)' } : {}}
        />
        {known ? Math.round(value) + '%' : '…'}
      </div>
    )
  if (!wave && known) return <progress aria-label="进度" max={100} value={value} />
  return (
    <div {...props} className="erb-bar">
      <div className={known ? 'erb-wave' : 'erb-busy'} style={known ? { width: value + '%' } : {}} />
    </div>
  )
}

export function Log({ items }: { items?: string[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = items?.at(-1)
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [latest])
  return (
    <div tabIndex={0} ref={ref} className="erb-log" role="log">
      {items?.slice(-100).join('\n')}
    </div>
  )
}
