import type { Project } from '../schema/index.ts'

// Only media fields may be replaced with indices. User-visible strings remain literal.
function visit(project: Project, convert: (value: string) => string) {
  project.brand.logo = convert(project.brand.logo)
  project.brand.background = convert(project.brand.background)
  for (const page of project.pages)
    for (const layer of page.layers) {
      layer.src = convert(layer.src)
      layer.slides = layer.slides.map(convert)
      if (layer.type === 'lottie') layer.text = convert(layer.text)
    }
}
export function packMedia(source: Project) {
  const project = structuredClone({ ...source, library: [] })
  const indices = new Map<string, number>()
  visit(project, (value) => {
    if (!value) return value
    if (!indices.has(value)) indices.set(value, indices.size)
    return String(indices.get(value))
  })
  return { ...project, media: [...indices.keys()] }
}
export function unpackMedia({ media, ...project }: ReturnType<typeof packMedia>) {
  visit(project, (value) => (value ? media[Number(value)] : ''))
  return project
}
