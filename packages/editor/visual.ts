import type { Layer, Project } from '../schema/index.ts'
import { bindText } from '../schema/bind.ts'
import { translate } from '../schema/locale.ts'
import { themeFont } from '../templates/theme.ts'

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function visualIssues(p: Project, measure?: Pick<CanvasRenderingContext2D, 'font' | 'measureText'>) {
  const issues: { page: string; layer?: string; name: string; message: string }[] = []
  const color = (v: string) => (v === 'primary' ? p.brand.primaryColor : v)
  for (const page of p.pages) {
    const add = (message: string, l?: Layer) =>
      issues.push({ page: page.id, layer: l?.id, name: page.name + (l ? ' / ' + l.name : ''), message })
    if (
      p.flow.nodes.some((n) => n.kind === 'page' && n.pageId === page.id) &&
      !page.layers.some(
        (l) =>
          !l.disabled &&
          !l.hidden &&
          l.opacity > 0 &&
          l.type === 'button' &&
          ['next', 'alternate', 'launch', 'back'].includes(l.action) &&
          l.x < p.width &&
          l.y < p.height &&
          l.x + l.w > 0 &&
          l.y + l.h > 0,
      )
    )
      add('缺少可用的流程操作')
    for (const l of page.layers) {
      if (l.hidden) continue
      const angle = (l.rotation * Math.PI) / 180
      const dx = (Math.abs(Math.cos(angle)) * l.w + Math.abs(Math.sin(angle)) * l.h - l.w) / 2
      const dy = (Math.abs(Math.sin(angle)) * l.w + Math.abs(Math.cos(angle)) * l.h - l.h) / 2
      if (
        l.x - dx < -0.01 ||
        l.y - dy < -0.01 ||
        l.x + l.w + dx > p.width + 0.01 ||
        l.y + l.h + dy > p.height + 0.01
      )
        add('图层超出画布', l)
      if (l.type === 'button' && (l.action === 'none' || l.opacity === 0))
        add(l.action === 'none' ? '按钮没有绑定操作' : '按钮完全透明', l)
      if (
        !['button', 'text', 'input', 'checkbox', 'desktopShortcut', 'autoLaunch', 'agreement'].includes(
          l.type,
        )
      )
        continue
      const t = (text: string) => translate(p, text)
      const label =
        l.type === 'agreement'
          ? p.features.license
            ? t('我已阅读并同意') + t('《用户协议》')
            : ''
          : bindText(t(l.text), p)
      if (!label) continue
      if (measure) {
        measure.font =
          l.weight + ' ' + l.size + 'px ' + (themeFont(l, p) ?? '"Segoe UI", "Microsoft YaHei",sans-serif')
        const available = l.w - (l.action === 'alternate' || !['text', 'button'].includes(l.type) ? 20 : 0)
        const lines = label
          .split('\n')
          .reduce(
            (n, line) => n + Math.max(1, Math.ceil(measure.measureText(line).width / Math.max(available, 1))),
            0,
          )
        if (lines * l.size * 1.35 > l.h + 1) add('文字可能裁切', l)
      }
      const outline = l.prop.variant === 'outline'
      const fg = color(outline ? 'primary' : l.color)
      let bg = color(l.fill)
      if (bg === 'transparent' || outline) {
        const index = page.layers.indexOf(l)
        const under = page.layers
          .slice(0, index)
          .reverse()
          .find(
            (a) =>
              !a.hidden &&
              a.x < l.x + l.w &&
              a.x + a.w > l.x &&
              a.y < l.y + l.h &&
              a.y + a.h > l.y &&
              (['art', 'image', 'video'].includes(a.type) || a.fill !== 'transparent'),
          )
        if (under && under.type !== 'shape') continue
        bg = color(under?.fill ?? page.fill)
      }
      if (fg === 'transparent') {
        add('文字完全透明', l)
        continue
      }
      if (bg === 'transparent') continue
      const a = luminance(fg),
        b = luminance(bg)
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      if (ratio < (l.size >= 24 || (l.weight >= 700 && l.size >= 19) ? 3 : 4.5))
        add('对比度偏低 · ' + ratio.toFixed(2) + '∶1', l)
    }
  }
  return issues
}
