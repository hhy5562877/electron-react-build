import { useRef, useState, useMemo } from 'react'
import { Download, FileDiff, RotateCcw } from 'lucide-react'
import { scripts } from '../desktop/scripts.ts'
import installer from '../../packages/nsis/templates/installer.nsi?raw'
import guards from '../../packages/nsis/templates/guards.nsh?raw'
import transaction from '../../packages/nsis/templates/transaction.nsh?raw'
import install from '../../packages/nsis/templates/install.nsh?raw'
import uninstall from '../../packages/nsis/templates/uninstall.nsh?raw'

const files = {
  'installer.nsi': installer,
  'guards.nsh': guards,
  'transaction.nsh': transaction,
  'install.nsh': install,
  'uninstall.nsh': uninstall,
}
type FileName = keyof typeof files

function diff(original: string, custom: string) {
  const a = original.split(/\r?\n/),
    b = custom.split(/\r?\n/)
  if (b.length > 3000 || a.length * b.length > 2_000_000) throw Error('脚本行数过多')
  const count = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; --i)
    for (let j = b.length - 1; j >= 0; --j)
      count[i][j] = a[i] === b[j] ? count[i + 1][j + 1] + 1 : Math.max(count[i + 1][j], count[i][j + 1])
  const lines: string[] = []
  let i = 0,
    j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push('  ' + a[i++])
      j++
    } else if (i === a.length || (j < b.length && count[i][j + 1] > count[i + 1][j]))
      lines.push('+ ' + b[j++])
    else lines.push('- ' + a[i++])
  }
  return lines
}

export function Scripts() {
  const [name, setName] = useState<FileName>('installer.nsi')
  const [changes, setChanges] = useState<string[]>()
  const [notice, say] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const lines = useMemo(
    () => changes ?? files[name].split(/\r?\n/).map((line) => '  ' + line),
    [changes, name],
  )
  async function compare(file: File) {
    try {
      if (file.size > 1024 * 1024 || !/\.ns[hi]$/i.test(file.name)) throw Error()
      const result = diff(files[name], await file.text())
      setChanges(result)
      say(
        file.name +
          '　+' +
          result.filter((line) => line.startsWith('+')).length +
          '　−' +
          result.filter((line) => line.startsWith('-')).length,
      )
    } catch {
      say('请选择不超过 1 MiB、3000 行的 .nsi 或 .nsh 文件')
    }
  }
  async function save() {
    try {
      if (window.installation) {
        const dir = await window.installation.exportNsis()
        say(dir ? '已导出至 ' + dir : '已取消')
      } else {
        const anchor = document.createElement('a')
        anchor.href = URL.createObjectURL(new Blob([files[name]], { type: 'text/plain' }))
        anchor.download = name
        anchor.click()
        setTimeout(() => URL.revokeObjectURL(anchor.href), 3000)
      }
    } catch {
      say('导出失败，请选择没有同名文件的可写目录')
    }
  }
  return (
    <>
      <div className="script-controls">
        <select
          aria-label="托管脚本"
          value={name}
          onChange={(e) => {
            setName(e.target.value as FileName)
            setChanges(undefined)
            say('')
          }}
        >
          {scripts.map((file) => (
            <option key={file}>{file}</option>
          ))}
        </select>
        <b />
        <input
          hidden
          type="file"
          ref={input}
          accept=".nsi,.nsh"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void compare(file)
          }}
        />
        {changes ? (
          <button
            onClick={() => {
              setChanges(undefined)
              say('')
            }}
          >
            <RotateCcw />
            原文
          </button>
        ) : (
          <button onClick={() => input.current?.click()}>
            <FileDiff />
            对比本地脚本
          </button>
        )}
        <button onClick={save}>
          <Download />
          {window.installation ? '导出全部脚本' : '下载当前文件'}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      <pre className="nsis-source" aria-label="托管脚本预览">
        {lines.map((line, i) => (
          <span key={i} className={line[0] === '+' ? 'added' : line[0] === '-' ? 'removed' : ''}>
            {line}
            {'\n'}
          </span>
        ))}
      </pre>
    </>
  )
}
