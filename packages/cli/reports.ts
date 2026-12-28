import { join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { z } from 'zod'
import { resolveConfig, type ConfigOptions } from '../builder/config.ts'
import { packageErb, readJson } from '../builder/project.ts'
import { verifyManifest } from '../builder/artifacts.ts'
import { compileHtml, compileRuntime } from '../renderer/compile.ts'
import { parseProject } from '../schema/index.ts'

export async function previewMigration(options: ConfigOptions = {}) {
  const { file, project, projectDir } = await resolveConfig(options)
  const manifest = join(projectDir, 'package.json')
  const pkg = existsSync(manifest)
    ? z.object({ erb: packageErb.optional() }).parse(await readJson(manifest, 1_000_000))
    : undefined
  const appPolicy = pkg?.erb?.installation
  if (appPolicy && project.installation && JSON.stringify(appPolicy) !== JSON.stringify(project.installation))
    throw Error('工程和 package.json 的安装策略冲突')
  const from = project.schemaVersion
  const mode = appPolicy?.mode ?? project.installation?.mode ?? (from === 1 ? 'legacy' : 'managed')
  const patch: { schemaVersion?: 2; installation?: { mode: typeof mode } } =
    from === 1 ? { schemaVersion: 2, ...(!appPolicy && { installation: { mode } }) } : {}
  parseProject({ ...project, ...patch })
  return {
    file,
    dryRun: true as const,
    from,
    to: 2 as const,
    mode,
    patch,
    warnings:
      mode === 'legacy'
        ? ['保留 legacy 以便原位升级。托管脚本不接管无归属标记的旧目录，切换引擎须先备份数据并卸载旧版。']
        : [],
  }
}

const artifactInfo = z.object({
  app: z.object({ appId: z.string(), version: z.string() }),
  target: z.enum(['win', 'mac', 'linux']),
  artifacts: z.array(z.object({ path: z.string(), role: z.string(), size: z.number().int().positive() })),
})

export async function analyze(options: ConfigOptions & { manifest?: string } = {}) {
  const { project } = await resolveConfig(options)
  let artifacts: z.infer<typeof artifactInfo>['artifacts'] = []
  let mode: 'windows' | 'onboarding' = project.targets.includes('windows') ? 'windows' : 'onboarding'
  if (options.manifest !== undefined) {
    const file = resolve(options.cwd ?? process.cwd(), options.manifest)
    await verifyManifest(file)
    const report = artifactInfo.parse(await readJson(file, 256 * 1024))
    if (report.app.appId !== project.app.appId || report.app.version !== project.app.version)
      throw Error('清单与工程的应用标识或版本不一致')
    mode = report.target === 'win' ? 'windows' : 'onboarding'
    artifacts = report.artifacts
  }
  const result = { images: 0, video: 0, lottie: 0, duplicates: 0, unique: 0 }
  const assets = new Set<string>()
  function count(data: string, animation = false) {
    if (!data) return
    const type = animation ? 'lottie' : data.startsWith('data:video/') ? 'video' : 'images'
    const bytes = animation
      ? Buffer.byteLength(data)
      : Buffer.byteLength(data.slice(data.indexOf(',') + 1), 'base64')
    result[type] += bytes
    if (assets.has(data)) result.duplicates += bytes
    else {
      assets.add(data)
      result.unique += bytes
    }
  }
  count(project.brand.logo)
  count(project.brand.background)
  for (const { layers } of project.pages)
    for (const layer of layers) {
      count(layer.src)
      for (const slide of layer.slides) count(slide)
      if (layer.type === 'lottie') count(layer.text, true)
    }
  const runtime = await compileRuntime(mode)
  const baseBytes = Buffer.byteLength(runtime.js + runtime.css)
  const animation = project.pages.some((page) =>
    page.layers.some((layer) => layer.type === 'lottie' && !layer.hidden),
  )
  const animated = animation ? await compileRuntime(mode, true) : runtime
  const playerBytes = Buffer.byteLength(animated.js + animated.css) - baseBytes
  const htmlBytes = Buffer.byteLength(await compileHtml(project, mode))
  const size = (role: string) => artifacts.find((a) => a.role === role)?.size ?? 0
  const shellBytes = size('setup') && size('nsis') ? size('setup') - size('nsis') : undefined
  const suggestions = []
  if (result.images > 512 * 1024) suggestions.push('压缩图片并优先使用 WebP')
  if (result.video) suggestions.push('检查视频分辨率与码率，静态背景优先使用图片')
  if (result.duplicates) suggestions.push('检查多页重复素材并优先使用品牌变量')
  if (baseBytes > 250 * 1024) suggestions.push('基础运行时超过 250 KiB')
  if (shellBytes !== undefined && shellBytes > 800 * 1024) suggestions.push('安装外壳增量超过 800 KiB')
  if (artifacts.some((a) => a.role === 'webSetup' && a.size > 300 * 1024))
    suggestions.push('在线引导程序超过 300 KiB')
  return { mode, baseBytes, playerBytes, htmlBytes, mediaBytes: result, shellBytes, artifacts, suggestions }
}
