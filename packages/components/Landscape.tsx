import { useLayoutEffect, useRef } from 'react'

// Deterministic bitmap shared by the canvas, thumbnails and installer.
function paint(c: CanvasRenderingContext2D) {
  let seed = 61
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  c.scale(2, 2)
  function gradient(y1: number, y2: number, a: string, b: string) {
    const g = c.createLinearGradient(0, y1, 0, y2)
    g.addColorStop(0, a)
    g.addColorStop(1, b)
    return g
  }
  c.fillStyle = gradient(0, 210, '#90caff', '#f6fbff')
  c.fillRect(0, 0, 720, 320)
  for (const [x, y, w] of [
    [50, 89, 132],
    [643, 50, 99],
    [705, 108, 180],
    [145, 143, 96],
    [411, 173, 40],
  ]) {
    c.fillStyle = gradient(y - 32, y + 12, '#ffffffd0', '#ffffff00')
    c.beginPath()
    for (let j = 0; j < 45; j++) {
      const a = rnd() * 2 - 1,
        r = (1 - Math.abs(a)) * rnd() * 27 + 7
      c.moveTo(x + a * w + r * 1.55, y)
      c.ellipse(x + a * w, y + rnd() * 7, r * 1.55, r, 0, 0, Math.PI * 2)
    }
    c.fill()
  }
  function mountain(y: number, amp: number, start: string, end: string, trees: number, phase: number) {
    const heights: number[] = []
    let offset = 0
    c.beginPath()
    c.moveTo(0, 248)
    for (let x = 0; x <= 720; x++) {
      offset = offset * 0.96 + rnd() * 2 - 1
      const d = Math.abs(x - 360) / 360
      const point =
        y -
        amp * d -
        (Math.sin(x * 0.031 + phase) * 11 + Math.cos(x * 0.062) * 4) * d -
        Math.sin(x * 0.012 + phase) * 5 +
        offset
      heights.push(point)
      c.lineTo(x, point)
    }
    c.lineTo(720, 247)
    c.lineTo(0, 247)
    c.fillStyle = gradient(y - amp - 10, 248, start, end)
    c.fill()
    if (trees)
      for (let x = 0; x <= 720; x += 2) {
        const h = (0.25 + rnd() * 0.85) * trees * Math.pow(Math.abs(x - 360) / 360, 2)
        const bottom = heights[x] + 4
        if (bottom > 247 || h < 2) continue
        c.beginPath()
        for (let j = 1; j < 5; j++) {
          c.moveTo(x, bottom - h + (j - 1) * h * 0.17)
          c.lineTo(x - h * j * 0.043, bottom - h + j * h * 0.24)
          c.lineTo(x + h * j * 0.043, bottom - h + j * h * 0.24)
        }
        c.fill()
      }
  }
  mountain(224, 117, '#79afe7', '#e0f4ff', 0, 0)
  mountain(231, 90, '#4b8ad5', '#aedfff', 0, 2)
  mountain(238, 72, '#2566b0', '#79c1ed', 11, 4)
  mountain(260, 82, '#114780', '#3a8eca', 28, 1)
  mountain(290, 76, '#123768', '#16689b', 58, 2)
  c.fillStyle = gradient(247, 318, '#8fcef8', '#eefaff')
  c.fillRect(0, 247, 720, 73)
  for (let i = 0; i < 700; i++) {
    const y = 247 + rnd() * 60,
      x = rnd() * 720
    c.fillStyle = Math.abs(x - 360) > 190 + rnd() * 180 ? '#2267a52a' : '#ffffff66'
    c.fillRect(x, y, 3 + rnd() * 42, 0.25 + rnd() * 1.2)
  }
  for (const [x, y, r] of [
    [513, 95, 7],
    [539, 86, 5],
    [527, 113, 4],
    [555, 101, 3],
  ]) {
    c.beginPath()
    c.moveTo(x - r, y - 3)
    c.quadraticCurveTo(x - 2, y - 3, x, y + 1)
    c.quadraticCurveTo(x + 2, y - 3, x + r, y - 4)
    c.strokeStyle = '#386394'
    c.lineWidth = 1.25
    c.stroke()
  }
  c.fillStyle = gradient(251, 319, '#ffffff00', '#ffffff')
  c.fillRect(0, 251, 720, 69)
}
export function Landscape({ theme }: { theme: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (ctx) {
      ctx.resetTransform()
      paint(ctx)
    }
  }, [])
  return (
    <canvas
      width="1440"
      height="640"
      ref={ref}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        filter:
          theme === 'creative'
            ? 'hue-rotate(158deg)'
            : theme === 'professional'
              ? 'hue-rotate(-45deg)'
              : 'none',
      }}
    />
  )
}
