// @ts-check
import { build } from 'esbuild'
import { chmod, copyFile, mkdir, writeFile } from 'node:fs/promises'
import { compileRuntime } from '../packages/renderer/compile.ts'

async function bundle() {
  await mkdir('lib/renderer', { recursive: true })
  for (const mode of /** @type {const} */ (['windows', 'preview', 'onboarding'])) {
    for (const lottie of [false, true]) {
      const runtime = await compileRuntime(mode, lottie)
      await writeFile('lib/renderer/' + mode + (lottie ? '-lottie' : '') + '.json', JSON.stringify(runtime))
    }
  }
  await build({
    entryPoints: ['packages/cli/index.ts', 'packages/cli/api.ts'],
    outdir: 'lib/cli',
    platform: 'node',
    format: 'esm',
    target: 'node24',
    bundle: true,
    jsx: 'automatic',
    packages: 'external',
    define: { ERB_PREBUILT: 'true' },
  })
  await chmod('lib/cli/index.js', 0o755)
  await copyFile('packages/cli/api.d.ts', 'lib/cli/api.d.ts')
}

bundle().catch(() => {
  console.error('ERB CLI 编译失败，请检查依赖和输出权限')
  process.exitCode = 1
})
