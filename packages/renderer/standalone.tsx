import { createRoot } from 'react-dom/client'
import { Installer, type Runtime } from './Installer.tsx'
import type { Project } from '../schema/index.ts'
declare const ERB_MODE: Runtime
const project: Project = JSON.parse(document.querySelector('#data')!.textContent!)
function fit() {
  const root = document.querySelector<HTMLElement>('#root')!
  root.style.transform =
    'translate(-50%,-50%) scale(' +
    Math.min(innerWidth / project.width, innerHeight / project.height, 1) +
    ')'
}
fit()
window.addEventListener('resize', fit)
createRoot(document.querySelector('#root')!).render(<Installer mode={ERB_MODE} project={project} />)
