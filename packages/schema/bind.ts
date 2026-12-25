import type { Project } from './index.ts'

export function bindText(text: string, p: Project) {
  const values: Record<string, string> = {
    ...p.variables,
    'app.name': p.app.name,
    'app.version': p.app.version,
    'app.appId': p.app.appId,
  }
  return text.replace(/\{\{([a-zA-Z0-9_.-]{1,80})\}\}/g, (match, k) =>
    Object.hasOwn(values, k) ? values[k] : match,
  )
}
