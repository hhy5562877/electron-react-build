import { z } from 'zod'
import { createInstaller, type Target } from '../builder/index.ts'
import { resolveConfig, initProject } from '../builder/config.ts'
import { writeManifest, verifyManifest } from '../builder/artifacts.ts'
export { initProject, verifyManifest }
export { exportNsis } from '../nsis/index.ts'
export { listTemplates } from './tools.ts'

const pathOption = z
  .string()
  .min(1)
  .max(32767)
  .regex(/^[^\0\r\n]+$/)
  .optional()
const buildSchema = z.strictObject({
  project: pathOption,
  appDir: pathOption,
  cwd: pathOption,
  output: pathOption,
  target: z.enum(['win', 'linux', 'mac']).optional(),
  arch: z.enum(['x64', 'arm64']).optional(),
  formats: z.array(z.string().min(1).max(16)).min(1).max(4).optional(),
  dryRun: z.boolean().optional(),
  delivery: z.enum(['offline', 'fixed', 'latest', 'all']).optional(),
  onProgress: z.custom<(message: string) => void>((fn) => typeof fn === 'function').optional(),
})
export type BuildRequest = z.infer<typeof buildSchema>

function currentPlatform(): Target {
  switch (process.platform) {
    case 'win32':
      return 'win'
    case 'linux':
      return 'linux'
    case 'darwin':
      return 'mac'
    default:
      throw Error('不支持当前构建系统')
  }
}

export async function build(options: BuildRequest = {}) {
  const parsed = buildSchema.safeParse(options)
  if (!parsed.success) throw Error('构建参数无效，请检查参数名、平台、架构与格式')
  const { project: file, appDir, cwd, ...flags } = parsed.data
  const { project, projectDir, build: defaults } = await resolveConfig({ project: file, appDir, cwd })
  const target = flags.target ?? defaults.target ?? currentPlatform()
  const inherit = !defaults.target || defaults.target === target
  const result = await createInstaller({
    project,
    projectDir,
    target,
    arch: flags.arch ?? (inherit ? defaults.arch : undefined),
    formats: flags.formats ?? (inherit ? defaults.formats : undefined),
    output: flags.output ?? (inherit ? defaults.output : undefined),
    dryRun: flags.dryRun,
    delivery: flags.delivery ?? (inherit ? defaults.delivery : undefined),
    onProgress: flags.onProgress,
  })
  const manifest =
    flags.dryRun || result.formats.includes('dir') ? undefined : await writeManifest(result, project.app)
  return { ...result, dryRun: flags.dryRun ?? false, manifest }
}
