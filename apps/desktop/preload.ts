import { contextBridge, ipcRenderer } from 'electron'
import type { Project } from '../../packages/schema/index.ts'
import type { Target, BuildSummary, Delivery } from './project-files.ts'

export type Preflight = BuildSummary & { id: string; appDir: string; components: number; testOnly: boolean }
const installation = {
  onProgress: (fn: (s: string) => void) => {
    const listener = (_: unknown, text: string) => fn(text)
    ipcRenderer.on('studio:progress', listener)
    return () => {
      ipcRenderer.off('studio:progress', listener)
    }
  },
  prepare: (mode: 'download' | 'import', digest: string): Promise<string | null> =>
    ipcRenderer.invoke('studio:prepare', mode, digest),
  artifact: (action: 'folder' | 'verify' | 'launch'): Promise<string> =>
    ipcRenderer.invoke('studio:artifact', action),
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
  chooseApp: () => ipcRenderer.invoke('studio:app'),
  document: (action: 'initial' | 'open') => ipcRenderer.invoke('studio:document', action),
  write: (id: string | undefined, p: Project, as: boolean) => ipcRenderer.invoke('studio:write', id, p, as),
  initial: (): Promise<Project | null> => ipcRenderer.invoke('studio:initial'),
  open: (): Promise<Project | null> => ipcRenderer.invoke('studio:open'),
  save: (project: Project): Promise<boolean> => ipcRenderer.invoke('studio:save', project),
  build: (project: Project, target: Target): Promise<string | null> =>
    ipcRenderer.invoke('studio:build', project, target),
})
