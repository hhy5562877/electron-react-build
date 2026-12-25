import { useLayoutEffect, useRef } from 'react'
import type { Design } from '../templates/catalog.ts'
import { Landscape } from './Landscape.tsx'
import { brush, type Brush } from './scenes/brush.ts'
import { orbit, skyline, tide } from './scenes/sky.ts'
import { afternoon, journey } from './scenes/characters.ts'
import { cascade, connect, navigator, summit, valley } from './scenes/panels.ts'

const scenes: Record<Design, (b: Brush) => void> = {
  orbit,
  skyline,
  tide,
  afternoon,
  journey,
  cascade,
  connect,
  navigator,
  summit,
  valley,
  classic: ({ rect }) => {
    rect(0, 0, 720, 460, '#ffffff')
    rect(0, 0, 720, 5, '#0054ac')
    rect(0, 388, 720, 72, '#f4f7fa')
  },
  pure: ({ sky, path }) => {
    sky('#faf7ff', '#ffffff')
    path('M0 145Q45 40 255 0H0 M720 285Q665 420 503 460H720', '#efe8ff')
    path('M0 173Q60 33 343 0 M720 255Q647 410 431 460', '#e4d8fb', 1.5)
  },
  breeze: ({ sky, path }) => {
    sky('#e7f5f3', '#ffffff')
    path('M0 250 Q256 160 428 224T720 204 V460H0', '#ffffff')
  },
  origin: ({ rect }) => rect(0, 0, 720, 460, '#ffffff'),
}
export function Scene({ theme, detail = false }: { theme: string; detail?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current?.getContext('2d')
    if (!c) return
    c.setTransform(2, 0, 0, 2, 0, 0)
    const b = brush(c)
    scenes[theme as Design](b)
    if (detail && ['skyline', 'tide'].includes(theme)) b.rect(0, 0, 720, 460, '#ffffffcd')
    if (detail && theme === 'orbit') b.rect(0, 0, 720, 460, '#11143280')
  }, [theme, detail])
  if (!Object.hasOwn(scenes, theme)) return <Landscape theme={theme} />
  return (
    <canvas
      width={1440}
      height={920}
      ref={ref}
      style={{ width: '100%', height: '100%' }}
      aria-hidden="true"
    />
  )
}
