import { lstat, readFile, realpath, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { z } from 'zod'

const reserved =
  /^(?:con|prn|aux|nul|com\d|lpt\d|autolaunch|hwnd|version|desktopshortcut|desktop|associations)$/i
const item = z
  .object({
    id: z
      .string()
      .regex(/^[a-z][a-z0-9_-]{0,23}$/)
      .refine((id) => !reserved.test(id)),
    label: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} _().（）-]+$/u),
    selected: z.boolean().default(false),
    file: z.string().regex(/^optional\/[a-zA-Z0-9_-]{1,64}\.(?:json|txt|csv|png|jpg|webp)$/),
  })
  .strict()

export const componentConfig = z.object({ components: z.array(item).max(8).default([]) }).strict()
type Entry = z.output<typeof item>
type Component = Entry & { name: string; bytes: Buffer }

function validContent(bytes: Buffer, suffix: string) {
  if (suffix === '.png') return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  if (suffix === '.jpg') return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (suffix === '.webp')
    return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
  const value = new TextDecoder('utf8', { fatal: true }).decode(bytes)
  if (suffix === '.json') JSON.parse(value)
  return !value.includes('\0') && !value.startsWith('MZ')
}

export async function readComponents(projectDir: string, config: Entry[]) {
  const components: Component[] = []
  for (const raw of config) {
    const entry = item.parse(raw)
    if (components.some((c) => c.id === entry.id) || components.length >= 8)
      throw new Error('可选组件 ID 重复或数量超限')
    const extension = extname(entry.file)
    const path = join(projectDir, entry.file)
    try {
      const info = await lstat(path)
      if (
        reserved.test(entry.file.slice(9, -extension.length)) ||
        (await realpath(path)) !== path ||
        !info.isFile() ||
        info.nlink !== 1 ||
        info.size === 0 ||
        info.size > 8 * 1024 * 1024
      )
        throw new Error()
      const bytes = await readFile(path)
      if (bytes.length !== info.size || !validContent(bytes, extension)) throw new Error()
      components.push({ ...entry, bytes, name: entry.id + extension })
    } catch {
      throw new Error('可选组件数据文件无效或不在项目 optional 目录中')
    }
  }
  return components
}

// Only validated ASCII IDs, fixed extensions, indexes and boolean literals enter NSIS.
function nsis(components: Component[]) {
  const init: string[] = [],
    install: string[] = [],
    record: string[] = []
  components.forEach(({ id, selected, name }, i) => {
    const variable = '$ErbChoice' + i
    const value = '"ERB_' + id + '"'
    init.push(
      'Var /GLOBAL ErbChoice' + i,
      'ReadRegStr ' + variable + ' ${ERB_COMPONENT_HIVE} "Software\\${APP_GUID}" ' + value,
      '${If} ' + variable + ' != "1"',
      '${AndIf} ' + variable + ' != "0"',
      'StrCpy ' + variable + ' "' + Number(selected) + '"',
      '${EndIf}',
      '${StdUtils.GetParameter} ' + variable + ' "erb-' + id + '" ' + variable,
      '${If} ' + variable + ' != "1"',
      '${AndIf} ' + variable + ' != "0"',
      'SetErrorLevel 87',
      'Quit',
      '${EndIf}',
    )
    install.push(
      '${If} ' + variable + ' == "1"',
      'File "/oname=' + name + '" "${ERB_OPTIONAL_ROOT}\\' + name + '"',
      '${EndIf}',
    )
    record.push('WriteRegStr ${ERB_COMPONENT_HIVE} "Software\\${APP_GUID}" ' + value + ' ' + variable)
  })
  return [
    '!define ERB_OPTIONAL_ROOT "${__FILEDIR__}"',
    '!ifdef ERB_MANAGED',
    '!define ERB_COMPONENT_HIVE SHELL_CONTEXT',
    '!else',
    '!define ERB_COMPONENT_HIVE HKCU',
    '!endif',
    '!macro erbRecordChoices',
    ...record,
    '!macroend',
    '!macro customInit',
    ...init,
    '!macroend',
    '!macro customInstall',
    'SetOutPath "$INSTDIR\\resources\\erb-components"',
    ...install,
    '!ifndef ERB_MANAGED',
    '!insertmacro erbRecordChoices',
    '!endif',
    'SetOutPath "$INSTDIR"',
    '!macroend',
    '',
  ].join('\r\n')
}

export async function stageComponents(dir: string, components: Component[]) {
  if (!components.length) return undefined
  for (const { name, bytes } of components) await writeFile(join(dir, name), bytes)
  const manifest = join(dir, 'components.json')
  const include = join(dir, 'components.nsh')
  await writeFile(
    manifest,
    JSON.stringify(components.map(({ id, label, selected }) => ({ id, label, selected }))),
  )
  await writeFile(include, nsis(components))
  return { manifest, include }
}
