import type { Brush } from './brush.ts'
const ink = '#24304b'
const skin = '#ffb485'

function face({ ellipse, path }: Brush) {
  path('M145 160 Q151 130 177 136 L180 156L185 162L180 164 Q181 180 163 177L157 193L139 179Z', skin)
  path('M144 171 Q117 138 149 127 Q177 117 186 142 Q178 150 164 144 L158 160 Q154 151 149 157 L151 169Z', ink)
  ellipse(173, 154, 1.8, 2.4, ink)
  ellipse(168, 162, 4, 2, '#f38469')
  path('M174 168 Q176 171 180 168', ink, 1.4)
}
export function journey(b: Brush) {
  const { path, rect, ellipse, sample } = b
  b.sky('#fff9e6', '#fff6eb')
  rect(0, 0, 325, 460, '#ffe2a0')
  ellipse(230, 96, 55, 55, '#fff8d5')
  path('M0 200 Q90 114 194 224 Q248 184 325 163 V460 H0', '#ffa669')
  path('M0 210 Q110 261 188 240 Q277 211 325 229 V460 H0', '#e37146')
  path('M0 253 Q70 250 125 300 Q231 256 325 251 V460 H0', '#357771')
  path('M0 325 Q147 320 325 284 V460 H0', '#1e5557')
  rect(0, 345, 325, 53, '#f8cf8f')
  for (let i = 0; i < 50; i++)
    ellipse(sample() * 321, 413 + sample() * 48, 1.8, 5, sample() > 0.5 ? '#ffd093' : '#729e6f', 0.7)
  ellipse(166, 371, 135, 5, '#6c46214d')
  for (const x of [94, 247]) {
    ellipse(x, 316, 52, 52, '#fff3d591')
    ellipse(x, 316, 52, 52, ink, 7)
    ellipse(x, 316, 46, 46, '#ffffff', 2)
    ellipse(x, 316, 6, 6, ink)
  }
  path('M247 316L216 232H239 M94 316L133 257H225L160 316H94 M160 316L124 232', '#fff6e1', 6)
  path('M113 236H145 M229 232H241', ink, 7)
  path('M144 229L191 256L174 302', ink, 20)
  path('M126 229L166 267L130 322', '#364f90', 24)
  path('M121 317L137 326L153 330L147 337L114 327Z M165 300L191 305L195 311H162Z', '#fffef1')
  face(b)
  path('M145 167 Q119 165 104 207 L73 219 Q80 239 103 229 L148 232 L162 181Z', '#f8512f')
  path('M137 186 L185 228 L229 230', skin, 12)
  path('M134 184L170 214', '#d43625', 21)
  path('M155 170Q86 128 47 162 Q69 179 103 155L145 179Z', '#fff7dd')
  path('M144 139Q107 143 108 120Q81 148 61 133Q79 99 111 113Z', ink)
}
export function afternoon(b: Brush) {
  const { rect, path, ellipse } = b
  b.sky('#fffbf8', '#fff2e7')
  rect(0, 0, 325, 460, '#f8d8bd')
  rect(38, 45, 247, 228, '#fff5d7', 18)
  rect(51, 57, 221, 204, '#8dd5cb', 12)
  ellipse(214, 110, 29, 29, '#fff7cf')
  path('M51 145L115 103L202 178L272 143V261H51Z', '#6ab0ac')
  rect(156, 55, 10, 205, '#fff5d7')
  rect(50, 175, 223, 10, '#fff5d7')
  rect(0, 326, 325, 134, '#b06e50')
  rect(48, 235, 232, 126, '#ae4939', 28)
  rect(35, 291, 260, 68, '#d96645', 24)
  rect(59, 300, 208, 42, '#ef9162', 17)
  face(b)
  ellipse(128, 130, 17, 18, ink)
  path('M145 174 Q96 170 98 278L179 278L164 185Z', '#fff8da')
  path('M117 267Q170 266 217 253L227 273L164 308H124 Q101 296 117 267Z', ink)
  path('M206 270L241 350M141 289L177 350', '#314672', 25)
  path('M164 339 L189 337 L205 361 H172Z M223 343 L248 337L266 361H235Z', '#fff3da')
  path('M139 205L177 225L213 198L221 235L185 255L149 238Z', '#408e78')
  path('M177 225L185 255', '#e9e8af', 3)
  path('M119 203L137 241L158 228 M215 227L225 222', skin, 12)
  ellipse(162, 395, 118, 19, '#df9b71')
  ellipse(77, 335, 28, 7, '#773c27')
  rect(65, 310, 25, 24, '#fff8da', 6)
  ellipse(92, 321, 7, 6, '#fff8da', 3, 3)
  path('M72 301Q66 297 72 291T72 282 M82 304Q78 299 83 294T83 287', '#fff5cc', 2)
}
