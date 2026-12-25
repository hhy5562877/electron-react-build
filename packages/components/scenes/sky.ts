import type { Brush } from './brush.ts'

function balloon(
  { ctx, ellipse, path, rect, gradient }: Brush,
  x: number,
  y: number,
  size: number,
  tint: string,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size, size)
  path('M-10 42 L-5 61 H5 L10 42', '#705a4a', 1.6)
  rect(-6, 55, 12, 10, '#845449', 2)
  const outline = 'M-10 48 C-22 33 -39 16 -39 -5 A39 37 0 0 1 39 -5 C39 16 22 33 10 48Z'
  path(outline, tint)
  path(
    'M-8 48 C-33 8 -40 -31 0 -42 C-19 -30 -13 19 -3 48 M8 48 C33 8 40 -31 0 -42 C19 -30 13 19 3 48',
    '#fff1d4',
  )
  path(outline, gradient(-30, 30, ['#ffffff55', '#ffffff00', '#5c341e3d'], true))
  ellipse(0, 48, 10, 2, '#623939')
  ctx.restore()
}
function clouds({ ctx, ellipse, rect, sample, gradient }: Brush, x: number, y: number, scale: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  for (let k = 0; k < 3; k++) {
    const base = k * 42
    for (let i = 0; i < 23; i++) {
      const offset = sample() * 340 - 170
      const r = (1 - Math.abs(offset) / 245) * (32 + sample() * 62)
      const top = base - r * 0.4 + sample() * 20
      ellipse(offset, top, r * 1.24, r, gradient(top - r, top + r * 0.7, ['#ffffff', '#e9f6ff', '#9acafa00']))
    }
    rect(-186, base, 372, 84, gradient(base, base + 68, ['#e9f6ff00', '#ebf8ff']))
  }
  ctx.restore()
}
export function skyline(b: Brush) {
  b.sky('#65b5fb', '#a7dafa', '#d7f3ff', '#9ad3f9')
  b.path('M-20 118 Q260 140 603 -35 Q263 147 -20 122', '#ffffff8c')
  for (const [x, y, s] of [
    [38, 154, 0.73],
    [680, 180, 0.89],
    [271, 263, 0.5],
    [495, 232, 0.46],
    [104, 309, 1.09],
    [606, 324, 1.03],
    [325, 364, 1.34],
  ])
    clouds(b, x, y, s)
  b.rect(0, 329, 720, 131, b.gradient(329, 460, ['#edf8ff00', '#edf8ff', '#ffffff']))
  balloon(b, 570, 143, 0.86, '#fc7749')
  balloon(b, 115, 186, 0.47, '#367cea')
  balloon(b, 170, 216, 0.22, '#ff9854')
  b.path(
    'M195 92 q5 -1 10 4 q4 -6 10 -6 M222 81 q5 0 8 4 q3 -5 7 -6 M220 105 q4 0 7 3 q3 -4 7 -4',
    '#36698f',
    1.4,
  )
}
export function orbit({ ellipse, gradient, rect, sample, sky }: Brush) {
  sky('#0e102a', '#202057', '#42287e')
  for (let i = 0; i < 355; i++) {
    const r = sample() ** 4 * 1.7 + 0.2
    const x = sample() * 720,
      y = sample() * 460
    if (Math.abs(x - 360) > 142 || y < 65 || y > 227) ellipse(x, y, r, r, '#e6ebffae')
  }
  for (const scale of [1, 1.27, 1.56, 1.9])
    ellipse(363, 234, 259 * scale, 129 * scale, '#c2c5ff36', -0.47, 0.9)
  ellipse(50, 382, 121, 121, gradient(261, 417, ['#f6c9ff', '#917ce7', '#352975', '#1c1648']))
  ellipse(600, 113, 41, 41, gradient(72, 154, ['#ffdcc0', '#e3796d', '#732966']))
  ellipse(600, 113, 74, 12, '#ffcdadbc', -0.4, 3)
  ellipse(135, 94, 12, 12, gradient(82, 106, ['#dcf6ff', '#6287c0', '#304174']))
  rect(0, 370, 720, 90, gradient(370, 460, ['#21164200', '#1d193f']))
}
export function tide({ ctx, gradient, rect, sky, sample, path }: Brush) {
  sky('#b9edf4', '#fbffff', '#dcfdfc')
  ctx.save()
  ctx.translate(0, 40)
  path(
    'M0 184L36 168L94 177L131 172L178 191H0 M485 191L554 167L587 172L630 145L680 162L720 140V191',
    '#80c6d1',
  )
  rect(0, 188, 720, 272, gradient(188, 460, ['#329eaf', '#46c0c3', '#d0f5f0', '#ffffff']))
  for (let i = 0; i < 920; i++)
    rect(sample() * 720, 189 + sample() * 152, 3 + sample() * 27, 0.4 + sample(), '#ffffff42')
  for (let i = 0; i < 4; i++) {
    const y = 211 + i * 31
    path(
      `M0 ${y} C168 ${y + 104} 510 ${y - 38} 720 ${y + 26} V460H0`,
      ['#ffffff65', '#ffffff65', '#ffffffab', '#ffffff92'][i],
    )
  }
  path('M529 223H606L590 231H542Z', '#285474')
  path('M566 219V129L534 218Z', '#fffef9')
  path('M570 219V143L600 216Z', '#ff855a')
  ctx.restore()
  path('M129 96q9 1 15 8q6 -10 16 -10 M86 113q7 1 12 6q6 -7 12 -8 M156 136q4 0 8 3q3 -6 8 -6', '#498999', 2)
}
