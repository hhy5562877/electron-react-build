import { build } from 'esbuild'
import { cp } from 'node:fs/promises'

await build({
  entryPoints: ['apps/desktop/main.ts', 'apps/desktop/preload.ts'],
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  bundle: true,
  jsx: 'automatic',
  external: ['electron'],
  define: { 'process.env.NODE_ENV': '"production"' },
})
await cp('packages/nsis/templates', 'dist/nsis', { recursive: true })
