import type { Brush } from './brush.ts'

export function valley({ sky, rect, path, ellipse, gradient, sample }: Brush) {
  sky('#f7fffc', '#eaf7f1')
  rect(0, 0, 267, 460, gradient(0, 460, ['#78cdc4', '#ffecbf', '#fff7da']))
  ellipse(162, 144, 45, 45, '#fff9d6')
  path('M0 142L32 113L98 183L155 165L196 182L267 147V460H0', '#8bc5aa')
  path('M0 185Q68 197 115 243L267 173V460H0', '#489e88')
  path('M0 163Q49 235 177 275L267 319V460H0', '#267b72')
  path('M0 384L267 230V460H0', '#15625d')
  path('M95 347Q222 361 84 384Q-38 405 151 460H262Q11 400 122 388Q247 362 95 347', '#77c4a6')
  for (let x = 0; x < 267; x += 3) {
    const y = 385 - 0.58 * x
    const h = sample() * x * 0.27 + 10
    path(`M${x} ${y - h} l-6 ${h + 4} h12Z`, '#15625d')
  }
}
export function summit({ sky, rect, path, ellipse, gradient }: Brush) {
  sky('#ffffff', '#fff6ef')
  rect(0, 0, 267, 460, gradient(0, 320, ['#a8c8e1', '#ffd4ad', '#e58c68']))
  ellipse(185, 121, 48, 48, '#ffe6bb')
  path('M0 227L40 166L88 207L124 116L185 202L211 177L267 241V460H0', '#fff3dc')
  path('M0 261L40 166L44 200L76 220L97 211L124 116L163 216L186 206L211 177L197 226L267 272V460H0', '#9e7680')
  path('M0 224L80 274L145 224L177 265L217 239L267 202V460H0', '#674f68')
  path('M0 278L47 310L89 302L162 350L267 277V460H0', '#393450')
  path('M0 357L76 398L267 329V460H0', '#27263d')
}
export function cascade({ sky, rect, path, ellipse, gradient, sample }: Brush) {
  sky('#effbff', '#ffffff')
  rect(0, 0, 267, 460, gradient(0, 460, ['#085f77', '#4aaeb1', '#12374a']))
  path('M0 74L58 115L75 301H0M267 25L195 109L186 280L267 225', '#1e5367')
  rect(75, 117, 115, 194, gradient(75, 190, ['#3996a1', '#d4ffff', '#ffffff', '#c2fafb', '#5dc0cd'], true))
  rect(0, 310, 267, 150, gradient(310, 460, ['#8ad1d2', '#0086a0', '#02495f']))
  for (let i = 0; i < 93; i++) {
    rect(75 + sample() * 110, 117, 2, 60 + sample() * 124, '#ffffff73')
    ellipse(57 + sample() * 153, 292 + sample() * 30, 10 + sample() * 26, 6 + sample() * 11, '#e0ffff47')
    rect(sample() * 235, 323 + sample() * 130, 5 + sample() * 44, 1, '#ffffff61')
  }
}
export function connect({ sky, rect, path, ellipse }: Brush) {
  sky('#f6f9ff', '#f3f6ff')
  rect(0, 0, 325, 460, '#284ccc')
  rect(35, 125, 261, 223, '#0c318e', 11)
  rect(31, 117, 261, 223, '#ffffff', 11)
  for (const x of [45, 55, 65]) ellipse(x, 130, 3, 3, '#97a4c2')
  rect(44, 147, 235, 48, '#eaf0ff', 6)
  for (const x of [70, 96, 122])
    ellipse(x, 171, 16, 16, x === 96 ? '#64c4ad' : x === 70 ? '#6877ef' : '#f6b064')
  rect(157, 164, 85, 5, '#4f679c', 2)
  rect(157, 176, 54, 4, '#a4b3d4', 2)
  for (const y of [215, 249, 283]) {
    rect(52, y, 19, 19, '#cef4e6', 5)
    path(`M57 ${y + 9}l4 4l6 -8`, '#179d7a', 2)
    rect(85, y + 4, 116, 5, '#7185b2', 2)
    rect(85, y + 13, 76, 3, '#d9e1f1', 1)
  }
  rect(208, 280, 100, 39, '#f8b54f', 7)
  rect(223, 298, 69, 5, '#fff8ed', 2)
}
export function navigator({ sky, rect, ellipse, path }: Brush) {
  sky('#ffffff', '#f6faff')
  rect(0, 0, 267, 460, '#0843a9')
  for (const r of [64, 95, 128, 156, 195, 248]) ellipse(133, 212, r, r, '#ffffff2b', 0, 1)
  path('M28 204L242 125L169 296L119 231Z', '#ffffff')
  path('M119 231L242 125L139 248L117 277Z', '#a2ceff')
  path('M139 248L158 277H117Z', '#6e96d9')
  path('M112 290L42 364M130 308L72 366M96 282L51 319', '#c4e2ff', 2)
}
