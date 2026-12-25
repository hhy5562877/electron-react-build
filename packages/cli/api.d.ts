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
