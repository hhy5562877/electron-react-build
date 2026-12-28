import type { Project } from '../schema/index.ts'

type Installation = NonNullable<Project['installation']>

// Only literals validated here may reach the NSIS preprocessor, including via Node API callers.
export function associations({ protocols = [], fileExtensions = [] }: Installation) {
  const schemes = new Set(protocols)
  const extensions = new Set(fileExtensions)
  if (
    schemes.size !== protocols.length ||
    extensions.size !== fileExtensions.length ||
    schemes.size > 8 ||
    extensions.size > 12 ||
    protocols.some(
      (s) =>
        !/^[a-z][a-z0-9-]{2,39}$/.test(s) ||
        /^(?:file|http|https|ftp|mailto|shell|tel|data|javascript|about|ms-.*)$/.test(s),
    ) ||
    fileExtensions.some(
      (e) => !/^[a-z][a-z0-9]{1,15}$/.test(e) || /^(?:exe|bat|cmd|lnk|com|msi|ps1|dll|reg|scr)$/.test(e),
    )
  )
    throw Error('协议或文件扩展名重复、保留或无效')
  const items = [
    ...[...schemes].sort().map((scheme) => [scheme, '']),
    ...[...extensions].sort().map((ext) => ['ERB.${APP_GUID}.' + ext, '.' + ext]),
  ]
  if (!items.length) return []
  return [
    '!define ERB_ASSOCIATIONS "' +
      [...schemes].sort().join(',') +
      '|' +
      [...extensions].sort().join(',') +
      '"',
    '!macro erbAssociations action',
    ...items.map(([id, ext]) => '!insertmacro ${action} "' + id + '" "' + ext + '"'),
    '!macroend',
  ]
}
