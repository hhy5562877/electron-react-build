// NSIS expands preprocessor expressions even inside double-quoted include paths.
export function quotePath(path: string) {
  if (/[\x00-\x1f"$\x60]/.test(path)) throw Error('NSIS 资源路径含有不支持的字符')
  return '"' + path + '"'
}
