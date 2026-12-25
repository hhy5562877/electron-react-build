import { contextBridge, ipcRenderer } from 'electron'
import type { Project } from '../../packages/schema/index.ts'
import type { Target, BuildSummary, Delivery } from './project-files.ts'

export type Preflight = BuildSummary & { id: string; appDir: string; components: number; testOnly: boolean }
const installation = {
  exportNsis: (): Promise<string | null> => ipcRenderer.invoke('studio:export-nsis'),
  preflight: (project: Project, target: Target, delivery?: Delivery): Promise<Preflight | null> =>
    ipcRenderer.invoke('studio:preflight', project, target, delivery),
  build: (id: string): Promise<BuildSummary> => ipcRenderer.invoke('studio:confirm-build', id),
}
declare global {
  interface Window {
    installation?: typeof installation
  }
}
contextBridge.exposeInMainWorld('installation', installation)

contextBridge.exposeInMainWorld('studio', {
  initial: (): Promise<Project | null> => ipcRenderer.invoke('studio:initial'),
  open: (): Promise<Project | null> => ipcRenderer.invoke('studio:open'),
  save: (project: Project): Promise<boolean> => ipcRenderer.invoke('studio:save', project),
  build: (project: Project, target: Target): Promise<string | null> =>
    ipcRenderer.invoke('studio:build', project, target),
})
