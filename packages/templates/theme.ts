import type { Layer, Project } from '../schema/index.ts'

export const variantControls = ['button', 'path', 'agreement', 'input', 'select', 'progress']
export function resolveTheme(layer: Layer, project: Project) {
  const theme = layerTheme(layer, project)
  if (!theme || !variantControls.includes(layer.type)) return layer
  return {
    ...layer,
    radius: theme.radius ?? layer.radius,
    animation: theme.animation ?? layer.animation,
    shadow: theme.shadow ?? layer.shadow,
  }
}

export function layerTheme(layer: Layer, project: Project) {
  return layer.prop.theme === 'local' ? undefined : project.theme
}

export function themeFont(layer: Layer, project: Project) {
  switch (layerTheme(layer, project)?.font) {
    case 'system':
      return 'system-ui, sans-serif'
    case 'yahei':
      return '"Microsoft YaHei", sans-serif'
    case 'segoe':
      return '"Segoe UI", sans-serif'
    case 'arial':
      return 'Arial, sans-serif'
    default:
      return undefined
  }
}
