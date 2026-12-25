import type { Layer } from '../schema/index.ts'

export function distribute(layers: Layer[], ids: string[], axis: 'x' | 'y') {
  const selected = layers.filter((l) => !l.locked && ids.includes(l.id)).sort((a, b) => a[axis] - b[axis])
  if (selected.length < 3) return layers
  const dim = axis === 'x' ? 'w' : 'h'
  const last = selected.at(-1)!
  const span = last[axis] + last[dim] - selected[0][axis]
  const gap = (span - selected.reduce((total, l) => total + l[dim], 0)) / (selected.length - 1)
  const positions = new Map<string, number>()
  let next = selected[0][axis]
  for (const l of selected) {
    if (next < -4096 || next > 4096) return layers
    positions.set(l.id, Math.round(next))
    next += l[dim] + gap
  }
  return layers.map((l) => (positions.has(l.id) ? { ...l, [axis]: positions.get(l.id)! } : l))
}
