type Paint = string | CanvasGradient
export function brush(ctx: CanvasRenderingContext2D) {
  let seed = 315
  // Stable texture coordinates keep the editor and packed installer identical.
  const sample = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  function gradient(start: number, end: number, colors: string[], horizontal = false) {
    const g = horizontal
      ? ctx.createLinearGradient(start, 0, end, 0)
      : ctx.createLinearGradient(0, start, 0, end)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  function rect(x: number, y: number, w: number, h: number, color: Paint, radius = 0) {
    ctx.fillStyle = color
    if (!radius) return ctx.fillRect(x, y, w, h)
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, radius)
    ctx.fill()
  }
  function ellipse(x: number, y: number, rx: number, ry: number, color: Paint, angle = 0, line = 0) {
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2)
    finish(color, line)
  }
  function finish(color: Paint, line: number, path?: Path2D) {
    if (line) {
      ctx.strokeStyle = color
      ctx.lineWidth = line
      if (path) ctx.stroke(path)
      else ctx.stroke()
    } else {
      ctx.fillStyle = color
      if (path) ctx.fill(path)
      else ctx.fill()
    }
  }
  function path(data: string, color: Paint, line = 0) {
    finish(color, line, new Path2D(data))
  }
  function sky(...colors: string[]) {
    rect(0, 0, 720, 460, gradient(0, 460, colors))
  }
  return { ctx, sample, gradient, rect, path, ellipse, sky }
}
export type Brush = ReturnType<typeof brush>
