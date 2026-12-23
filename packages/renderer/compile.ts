import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { parseProject, validateProject, type Project } from '../schema/index.ts'
import { actions } from '../plugin-sdk/index.ts'
import '../plugin-sdk/extensions.tsx'
import type { Runtime } from './Installer.tsx'
export async function compileHtml(input: Project, mode: Runtime = 'preview'): Promise<string> {
  const project = parseProject(input),
    errors = validateProject(project, [...actions.keys()])
  if (errors.length) throw Error(errors.join('；'))
  const result = await build({
    entryPoints: [fileURLToPath(new URL('./standalone.tsx', import.meta.url))],
    bundle: true,
    minify: true,
    write: false,
    outdir: 'out',
    define: { ERB_MODE: JSON.stringify(mode), 'process.env.NODE_ENV': '"production"' },
    target: 'chrome105',
    jsx: 'automatic',
  })
  const file = (ext: string) => result.outputFiles.find((f) => f.path.endsWith(ext))!.text
  const data = JSON.stringify(project).replaceAll('<', '\\u003c')
  const css = file('.css'),
    js = file('.js').replace(/<\/script/gi, '<\\/script')
  return (
    "<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'\"><title>ERB</title><style>body{margin:0;overflow:hidden}#root{position:absolute;top:50%;left:50%}" +
    css +
    '</style><div id="root"></div><script type="application/json" id="data">' +
    data +
    '</script><script>' +
    js +
    '</script></html>'
  )
}
