import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseProject, validateProject, type Project } from '../schema/index.ts'
import { actions } from '../plugin-sdk/index.ts'
import '../plugin-sdk/extensions.tsx'
import type { Runtime } from './Installer.tsx'
import { packMedia } from './media.ts'
declare const ERB_PREBUILT: boolean

export async function compileRuntime(mode: Runtime, lottie = false): Promise<{ js: string; css: string }> {
  if (!['preview', 'windows', 'onboarding'].includes(mode)) throw Error('不支持的页面类型')
  if (typeof ERB_PREBUILT !== 'undefined' && ERB_PREBUILT) {
    const file = new URL('../renderer/' + mode + (lottie ? '-lottie' : '') + '.json', import.meta.url)
    return JSON.parse(await readFile(file, 'utf8'))
  }
  const { build } = await import('esbuild')
  const result = await build({
    entryPoints: [fileURLToPath(new URL('./standalone.tsx', import.meta.url))],
    bundle: true,
    minify: true,
    write: false,
    outdir: 'out',
    define: {
      ERB_MOTION: JSON.stringify(lottie),
      ERB_MODE: JSON.stringify(mode),
      'process.env.NODE_ENV': '"production"',
    },
    target: 'chrome105',
    jsx: 'automatic',
  })
  const file = (ext: string) => result.outputFiles.find((f) => f.path.endsWith(ext))!.text
  return { css: file('.css'), js: file('.js') }
}

export async function compileHtml(input: Project, mode: Runtime = 'preview'): Promise<string> {
  const project = parseProject(input),
    errors = validateProject(project, [...actions.keys()])
  if (errors.length) throw Error(errors.join('；'))
  const payload = packMedia(project)
  const data = JSON.stringify(payload).replaceAll('<', '\\u003c')
  const runtime = await compileRuntime(
    mode,
    project.pages.some((page) => page.layers.some((layer) => layer.type === 'lottie' && !layer.hidden)),
  )
  const css = runtime.css,
    js = runtime.js.replace(/<\/script/gi, '<\\/script')
  return (
    '<!doctype html><html lang="' +
    (project.locale ?? 'zh-CN') +
    "\"><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'\"><title>ERB</title><style>body{margin:0;overflow:hidden}#root{position:absolute;top:50%;left:50%}" +
    css +
    '</style><div id="root"></div><script type="application/json" id="data">' +
    data +
    '</script><script>' +
    js +
    '</script></html>'
  )
}
