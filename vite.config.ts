import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  server: { watch: { ignored: ['**/.cache/**', '**/release/**', '**/out/**'] } },
  build: {
    target: 'chrome115',
    rollupOptions: { output: { manualChunks: { moveable: ['react-moveable'] } } },
  },
  esbuild: { jsx: 'automatic' },
})
