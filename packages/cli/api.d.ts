export interface ProjectOptions {
  project?: string
  appDir?: string
  cwd?: string
}
export interface BuildRequest extends ProjectOptions {
  target?: 'win' | 'mac' | 'linux'
  arch?: 'x64' | 'arm64'
  formats?: ('nsis' | 'zip' | 'dir' | 'dmg' | 'AppImage' | 'appimage' | 'deb')[]
  output?: string
  dryRun?: boolean
  delivery?: 'offline' | 'fixed' | 'latest' | 'all'
  onProgress?: (message: string) => void
}
export interface BuildResult {
  target: 'win' | 'mac' | 'linux'
  arch: 'x64' | 'arm64'
  formats: string[]
  outputDir: string
  artifacts: string[]
  appOutDir?: string
  manifest?: string
  dryRun: boolean
  delivery?: 'offline' | 'fixed' | 'latest' | 'all'
  shellBytes?: number
}
export function listTemplates(): { id: string; name: string }[]
export function exportNsis(destination: string): Promise<string[]>
export function build(options?: BuildRequest): Promise<BuildResult>
export function initProject(options?: ProjectOptions & { template?: string }): Promise<string>
export function verifyManifest(file: string): Promise<{ count: number }>

export interface ToolStatus {
  version: string
  archive: string
  url: string
  sha256: string
  state: 'ready' | 'missing' | 'invalid'
}
export interface DiagnosticReport {
  version: string
  node: string
  platform: string
  arch: string
  templates: number
  target: BuildResult['target']
  targetArch: BuildResult['arch']
  formats: string[]
  ready: boolean
  checks: Array<{ id: string; status: 'ok' | 'warning' | 'error'; message: string; fix?: string }>
  windows?: { toolchain: boolean; rc?: string; cl?: string; message?: string; sdk: ToolStatus }
}
export type InstallationMode = 'legacy' | 'managed' | 'custom'
export interface Inspection extends Omit<BuildResult, 'dryRun'> {
  file: string
  projectDir: string
  app: { name: string; appId: string; version: string }
  schemaVersion: 1 | 2
  template: string
  templateVersion: string
  primaryColor: string
  theme: {
    font?: 'system' | 'yahei' | 'segoe' | 'arial'
    radius?: number
    shadow?: boolean
    spacing?: number
    animation?: 'none' | 'fade' | 'rise' | 'zoom'
  }
  components: string[]
  installation?: {
    mode: InstallationMode
    scope: 'user' | 'machine'
    allowDowngrade: boolean
    rollback: boolean
    autoLaunch: boolean
    script?: string
  }
}
export interface MigrationPreview {
  file: string
  dryRun: true
  from: 1 | 2
  to: 2
  mode: InstallationMode
  patch: { schemaVersion?: 2; installation?: { mode: InstallationMode } }
  warnings: string[]
}
export interface SizeReport {
  mode: 'windows' | 'onboarding'
  baseBytes: number
  playerBytes: number
  htmlBytes: number
  mediaBytes: { images: number; video: number; lottie: number; duplicates: number; unique: number }
  shellBytes?: number
  artifacts: Array<{ path: string; role: string; size: number }>
  suggestions: string[]
}
export function inspect(options?: BuildRequest): Promise<Inspection>
export function doctor(options?: BuildRequest): Promise<DiagnosticReport>
export function prepareTools(options?: { from?: string }): Promise<ToolStatus>
export function previewMigration(options?: ProjectOptions): Promise<MigrationPreview>
export function analyze(options?: ProjectOptions & { manifest?: string }): Promise<SizeReport>
