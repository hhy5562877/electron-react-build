import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const notices = new Map()
const seen = new Set()

async function collect(name, from, recursive = true) {
  if (name.startsWith('@types/')) return
  const req = createRequire(join(from, 'package.json'))
  const base = req.resolve.paths(name)?.find((dir) => existsSync(join(dir, name, 'package.json')))
  if (!base) throw Error('找不到依赖 ' + name)
  const dir = await realpath(join(base, name))
  if (seen.has(dir)) return
  seen.add(dir)
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  const id = pkg.name + '@' + pkg.version
  const files = (await readdir(dir)).filter((f) => /^(licen[sc]e|copying|notice)(\..*)?$/i.test(f)).sort()
  const body = await Promise.all(files.map((f) => readFile(join(dir, f), 'utf8')))
  if (!body.length && pkg.license === 'MIT') {
    const readme = await readFile(join(dir, 'README.md'), 'utf8').catch(() => '')
    const license = readme.match(/MIT License\s+Copyright[^]+?OTHER DEALINGS IN THE\s+SOFTWARE\./i)
    if (license) body.push(license[0])
    if (!body.length && pkg.main) {
      const entry = await readFile(join(dir, pkg.main), 'utf8')
      const copyright = entry.slice(0, 1200).match(/^Copyright \(c\) [^\n\r*]+/im)
      const mit = (await readFile(join(root, 'LICENSE'), 'utf8')).match(/Permission is hereby granted[^]+$/)
      if (copyright && mit) body.push(['MIT License', copyright[0], mit[0]].join('\n\n'))
    }
  }
  if (!pkg.license || !body.join('').trim()) throw Error('许可证内容为空 ' + id)
  notices.set(id, [id + ' (' + pkg.license + ')', ...body].join('\n'))
  if (recursive) for (const dep of Object.keys(pkg.dependencies ?? {})) await collect(dep, dir)
}

for (const dep of [
  'react',
  'react-dom',
  '@xyflow/react',
  'lucide-react',
  'react-moveable',
  'lottie-web',
  'zod',
])
  await collect(dep, root)
for (const dep of ['electron-builder', 'electron']) await collect(dep, root, false)
const parts = [
  'ERB Studio / ERB CLI',
  await readFile(join(root, 'LICENSE'), 'utf8'),
  ...[...notices.keys()].sort().map((id) => notices.get(id)),
]
await writeFile(join(root, 'dist/THIRD-PARTY-NOTICES.txt'), parts.join('\n\n--------------------\n\n'))
console.log('已收集 ' + notices.size + ' 项第三方许可')
