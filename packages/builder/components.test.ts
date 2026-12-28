import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { componentConfig, readComponents, stageComponents } from './components.ts'

const entry = { id: 'samples', label: '示例数据', selected: true, file: 'optional/samples.json' }

test('可选组件不允许任意命令、路径、可执行文件或过量清单', () => {
  for (const overrides of [
    { file: 'optional/../outside.json' },
    { file: 'optional/a.exe' },
    { file: 'optional/x.js' },
    { id: 'a b' },
    { id: 'aux' },
    { id: 'hwnd' },
    { id: 'autolaunch' },
    { id: 'version' },
    { id: 'desktopshortcut' },
    { id: 'desktop' },
    { id: 'associations' },
    { label: 'a\nb' },
    { command: 'run' },
  ]) {
    assert.equal(componentConfig.safeParse({ components: [{ ...entry, ...overrides }] }).success, false)
  }
  assert.equal(componentConfig.safeParse({ components: Array(9).fill(entry) }).success, false)
})

test('可选组件校验内容，生成独立清单和 NSIS 数据文件', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'erb-components-')))
  try {
    await mkdir(join(dir, 'optional'))
    await writeFile(join(dir, entry.file), 'invalid')
    await assert.rejects(readComponents(dir, [entry]))
    await writeFile(join(dir, entry.file), '[]')
    await assert.rejects(readComponents(dir, [entry, entry]))
    const files = await stageComponents(dir, await readComponents(dir, [entry]))
    assert.ok(files)
    assert.equal(await readFile(join(dir, 'samples.json'), 'utf8'), '[]')
    const code = await readFile(files.include, 'utf8')
    assert.ok(code.includes('erb-samples'))
    assert.ok(code.includes('!define ERB_COMPONENT_HIVE SHELL_CONTEXT'))
    assert.ok(code.includes('!define ERB_COMPONENT_HIVE HKCU'))
    assert.ok(code.includes('!macro erbRecordChoices'))
    assert.ok(!code.includes(entry.label))
    assert.deepEqual(JSON.parse(await readFile(files.manifest, 'utf8')), [
      { id: entry.id, label: entry.label, selected: true },
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
