import { z } from 'zod'
import { createInstaller } from '../builder/index.ts'
import { resolveConfig } from '../builder/config.ts'
import { currentPlatform } from './runtime.ts'
import { application } from '../builder/project.ts'
import { resolveNsis } from '../nsis/index.ts'
import { writeManifest } from '../builder/artifacts.ts'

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

async function resolveBuild(options: BuildRequest) {
  const parsed = buildSchema.safeParse(options)
  if (!parsed.success) throw Error('构建参数无效，请检查参数名、平台、架构与格式')
  const { project: file, appDir, cwd, ...flags } = parsed.data
  const {
    file: source,
    project,
    projectDir,
    build: defaults,
  } = await resolveConfig({ project: file, appDir, cwd })
  const target = flags.target ?? defaults.target ?? currentPlatform()
  const inherit = !defaults.target || defaults.target === target
  return {
    file: source,
    input: {
      project,
      projectDir,
      target,
      arch: flags.arch ?? (inherit ? defaults.arch : undefined),
      formats: flags.formats ?? (inherit ? defaults.formats : undefined),
      output: flags.output ?? (inherit ? defaults.output : undefined),
      dryRun: flags.dryRun,
      delivery: flags.delivery ?? (inherit ? defaults.delivery : undefined),
      onProgress: flags.onProgress,
    },
  }
}

export async function inspect(options: BuildRequest = {}) {
  const { file, input } = await resolveBuild(options)
  const plan = await createInstaller({ ...input, dryRun: true })
  const { project, projectDir } = input
  const app = await application(projectDir, project)
  const installation = plan.formats.includes('nsis')
    ? await resolveNsis({ ...project, installation: app.installation }, projectDir)
    : undefined
  return {
    file,
    projectDir,
    app: project.app,
    schemaVersion: project.schemaVersion,
    template: project.template,
    templateVersion: project.templateVersion,
    primaryColor: project.brand.primaryColor,
    theme: project.theme ?? {},
    components: app.components.map((item) => item.id),
    installation,
    ...plan,
    delivery: installation ? (input.delivery ?? ('offline' as const)) : undefined,
  }
}

export async function build(options: BuildRequest = {}) {
  const { input } = await resolveBuild(options)
  const result = await createInstaller(input)
  const manifest =
    input.dryRun || result.formats.includes('dir')
      ? undefined
      : await writeManifest(result, input.project.app)
  return { ...result, dryRun: input.dryRun ?? false, manifest }
}
