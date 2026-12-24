import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFile, mkdir, access } from 'node:fs/promises'
import { dirname, join, resolve, extname } from 'node:path'
import { loadProject, checkProject, createInstaller, type Target } from '../builder/index.ts'
import { createProject } from '../templates/index.ts'
import { compileHtml } from '../renderer/compile.ts'

const help = `用法 pnpm erb <命令> [选项]
  init      [--template modern] [--project erb.json]
  studio    [--project path]
  validate  [--project path]
  preview   [--project path]
  build     --win|--linux|--mac [--project path] [--app-dir path] [--dry-run]`

async function main() {
  const str = { type: 'string' } as const,
    flag = { type: 'boolean' } as const
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      project: str,
      'app-dir': str,
      template: str,
      win: flag,
      mac: flag,
      linux: flag,
      'dry-run': flag,
      help: flag,
    },
  })
  const [command] = positionals
  if (values.help || !command) {
    console.log(help)
    return
  }
  if (positionals.length !== 1 || !['init', 'studio', 'validate', 'preview', 'build'].includes(command))
    throw new Error(help)
  const file = resolve(values.project ?? 'erb.json')
  if (!['.json', '.erb'].includes(extname(file).toLowerCase())) throw new Error('请选择 .json 或 .erb 文件')
  if (command === 'init') {
    const project = createProject(values.template)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify(project, null, 2) + '\n', { flag: 'wx' })
    console.log(file)
    return
  }
  if (command === 'studio') {
    const root = fileURLToPath(new URL('../../', import.meta.url))
    try {
      await access(join(root, 'dist', 'main.cjs'))
    } catch {
      throw new Error('请先运行 pnpm build')
    }
    const args = [join(root, 'node_modules', 'electron', 'cli.js'), '.']
    if (values.project) args.push('--project', file)
    await promisify(execFile)(process.execPath, args, { cwd: root, windowsHide: true, shell: false })
    return
  }
  const project = await loadProject(file)
  checkProject(project)
  if (command === 'validate') {
    console.log('工程校验通过')
    return
  }
  if (command === 'preview') {
    const output = join(dirname(file), '.erb-build', 'preview.html')
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, await compileHtml(project, 'preview'))
    console.log(output)
    return
  }
  const targets = (['win', 'mac', 'linux'] as Target[]).filter((t) => values[t])
  if (targets.length !== 1) throw new Error('请选择一个目标平台 --win、--mac 或 --linux')
  const result = await createInstaller({
    project,
    projectDir: resolve(values['app-dir'] ?? dirname(file)),
    target: targets[0],
    dryRun: values['dry-run'],
    onProgress: (message) => console.log(message),
  })
  console.log(JSON.stringify(result))
}

main().catch((err) => {
  const code = err?.code
  const message =
    code === 'EEXIST'
      ? '文件已存在，初始化不会覆盖原文件'
      : code === 'ENOENT'
        ? '未找到应用目录、入口或依赖'
        : err instanceof Error && !code
          ? err.message.slice(0, 600)
          : '命令失败，请检查输入与构建环境'
  console.error('ERB · ' + message)
  process.exitCode = 1
})
