import type { Layer } from '../schema/index.ts'

export function alignLayers(
  layers: Layer[],
  ids: string[],
  direction: number,
  canvas?: { width: number; height: number },
) {
  const selected = layers.filter((l) => ids.includes(l.id) && !l.locked)
  if (!selected.length) return layers
  const axis = direction < 3 ? 'x' : 'y',
    dim = direction < 3 ? 'w' : 'h'
  const start = canvas ? 0 : Math.min(...selected.map((l) => l[axis]))
  const end = canvas
    ? direction < 3
      ? canvas.width
      : canvas.height
    : Math.max(...selected.map((l) => l[axis] + l[dim]))
  return layers.map((l) =>
    selected.includes(l)
      ? {
          ...l,
          [axis]: Math.min(
            4096,
            Math.max(-4096, Math.round(start + ((end - start - l[dim]) * (direction % 3)) / 2)),
          ),
        }
      : l,
  )
}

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
