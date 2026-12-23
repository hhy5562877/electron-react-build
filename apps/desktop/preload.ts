import { contextBridge, ipcRenderer } from 'electron'
import type { Project } from '../../packages/schema/index.ts'
import type { Target } from './project-files.ts'

contextBridge.exposeInMainWorld('studio', {
  initial: (): Promise<Project | null> => ipcRenderer.invoke('studio:initial'),
  open: (): Promise<Project | null> => ipcRenderer.invoke('studio:open'),
  save: (project: Project): Promise<boolean> => ipcRenderer.invoke('studio:save', project),
  build: (project: Project, target: Target): Promise<string | null> =>
    ipcRenderer.invoke('studio:build', project, target),
})
