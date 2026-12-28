#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { parseCommand, help } from './args.ts'

const json = process.argv.slice(2).includes('--json')
const stdout = process.stdout.write.bind(process.stdout)
// electron-builder and its hooks may log directly to stdout. Reserve it for the CLI response.
if (json) process.stdout.write = process.stderr.write.bind(process.stderr)
const request_id = randomUUID()
function success(data: object, plain = JSON.stringify(data)) {
  stdout((json ? JSON.stringify({ result: true, code: 'OK', data, message: '', request_id }) : plain) + '\n')
}

async function main() {
  const args = parseCommand(process.argv.slice(2))
  if (args.help) return success({ help }, help)
  if (args.version) {
    const { version } = await import('./runtime.ts')
    return success({ version }, version)
  }
  const { initProject, build, verifyManifest, doctor, inspect, analyze, prepareTools, previewMigration } =
    await import('./api.ts')
  switch (args.command) {
    case 'templates': {
      const { listTemplates, templatePreview } = await import('./tools.ts')
      if (args.sub === 'list') {
        const templates = listTemplates()
        return success({ templates }, templates.map(({ id, name }) => id.padEnd(16) + name).join('\n'))
      }
      const output = await templatePreview(args.template!)
      return success({ output }, output)
    }
    case 'nsis': {
      const { nsisCommand } = await import('./tools.ts')
      return success(await nsisCommand(args.sub, args.config, args.build.output))
    }
    case 'doctor': {
      const report = await doctor({ ...args.config, ...args.build })
      const plain = [
        report.target + ' / ' + report.targetArch + ' · ' + report.formats.join(', '),
        ...report.checks.map(
          (item) => '[' + item.status + '] ' + item.message + (item.fix ? ' · ' + item.fix : ''),
        ),
        ...(report.windows ? ['SDK ' + report.windows.sdk.archive] : []),
      ].join('\n')
      if (args.strict && !report.ready) {
        stdout(
          (json
            ? JSON.stringify({
                result: false,
                code: 'ERB_DOCTOR_FAILED',
                data: report,
                message: '构建环境检查未通过',
                request_id,
              })
            : plain) + '\n',
        )
        process.exitCode = 1
        return
      }
      return success(report, plain)
    }
    case 'tools': {
      const result = await prepareTools({ from: args.from })
      return success(result, 'WebView2 SDK ' + result.version + ' 已校验 · ' + result.archive)
    }
    case 'inspect':
      return success(await inspect({ ...args.config, ...args.build }))
    case 'migrate':
      return success(await previewMigration(args.config))
    case 'analyze': {
      const report = await analyze({ ...args.config, manifest: args.manifest })
      const size = (n: number) => (n / 1024).toFixed(1) + ' KiB'
      return success(
        report,
        [
          '基础运行时 ' +
            size(report.baseBytes) +
            ' · 动画播放器 ' +
            size(report.playerBytes) +
            ' · 离线 HTML ' +
            size(report.htmlBytes),
          '图片 ' +
            size(report.mediaBytes.images) +
            ' · 视频 ' +
            size(report.mediaBytes.video) +
            ' · Lottie ' +
            size(report.mediaBytes.lottie),
          '去重后素材 ' +
            size(report.mediaBytes.unique) +
            ' · 重复素材 ' +
            size(report.mediaBytes.duplicates),
          ...(report.shellBytes !== undefined ? ['安装外壳增量 ' + size(report.shellBytes)] : []),
          ...report.artifacts.map((item) => item.path + ' · ' + size(item.size)),
          ...report.suggestions,
        ].join('\n'),
      )
    }
    case 'init': {
      const options = { ...args.config, template: args.template }
      if (args.interactive) {
        const { createInterface } = await import('node:readline')
        const { listTemplates } = await import('./tools.ts')
        const rl = createInterface({ input: process.stdin, output: process.stderr })
        const lines = rl[Symbol.asyncIterator]()
        const ask = async (label: string) => {
          process.stderr.write(label)
          const answer = await lines.next()
          if (answer.done) throw Error('已取消初始化')
          return answer.value.trim()
        }
        try {
          if (!options.template) {
            const list = listTemplates()
            process.stderr.write(
              list.map((t, i) => i + 1 + '. ' + t.name + ' (' + t.id + ')').join('\n') + '\n',
            )
            const value = await ask('选择模板编号或标识 [skyline] ')
            options.template = list[Number(value) - 1]?.id ?? (value || 'skyline')
          }
          if (!options.project)
            options.project = (await ask('新工程文件 [默认在应用目录创建 erb.json] ')) || undefined
          if (!['y', 'yes', '是'].includes((await ask('确认创建工程？[y/N] ')).toLowerCase()))
            throw Error('已取消初始化')
        } finally {
          rl.close()
        }
      }
      const file = await initProject(options)
      return success({ file }, file)
    }
    case 'verify': {
      const result = await verifyManifest(resolve(args.manifest!))
      return success(result, '产物校验通过，共 ' + result.count + ' 个文件')
    }
    case 'build': {
      const result = await build({
        ...args.config,
        ...args.build,
        onProgress: (message) =>
          console.error(args.progress ? 'ERB_PROGRESS ' + JSON.stringify({ message }) : message),
      })
      return success(result)
    }
    case 'studio': {
      const { studio } = await import('./runtime.ts')
      await studio(args.config)
      return success({}, '设计器已退出')
    }
    default: {
      const { resolveConfig } = await import('../builder/config.ts')
      const { file, project } = await resolveConfig(args.config)
      if (args.command === 'validate') return success({ file, app: project.app }, '工程校验通过')
      const { preview } = await import('./runtime.ts')
      const output = await preview(file, project)
      return success({ output }, output)
    }
  }
}

main().catch((error: unknown) => {
  const reason = (error as NodeJS.ErrnoException)?.code
  const message =
    reason === 'EEXIST'
      ? '文件已存在，初始化不会覆盖原文件'
      : reason === 'ENOENT'
        ? '未找到工程、应用入口或构建工具，请检查路径及依赖'
        : typeof reason === 'string' && reason.startsWith('ERR_PARSE_ARGS')
          ? '参数无效，请运行 erb --help 查看选项'
          : error instanceof Error && !reason && !error.message.includes('\n')
            ? error.message.slice(0, 400)
            : '命令失败，请检查工程、应用入口、构建工具及文件权限'
  if (json)
    stdout(JSON.stringify({ result: false, code: 'ERB_ERROR', message, data: null, request_id }) + '\n')
  else console.error('ERB · ' + message)
  process.exitCode = 1
})
