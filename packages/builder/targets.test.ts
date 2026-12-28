import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { Configuration } from 'electron-builder'
import { createInstaller, loadProject, resolveTarget } from './index.ts'
import { resolveOutput, validateOutput } from './output.ts'
import { addInstallerResources } from './packager.ts'

test('Linux 和 macOS 默认跟随构建进程架构，显式架构优先，Windows 固定为 x64', (t) => {
  const original = process.arch
  t.after(() => {
    Object.defineProperty(process, 'arch', { value: original })
  })
  for (const arch of ['arm64', 'x64'] as const) {
    Object.defineProperty(process, 'arch', { value: arch })
    const override = arch === 'arm64' ? 'x64' : 'arm64'
    for (const target of ['linux', 'mac'] as const) {
      assert.equal(resolveTarget(target).arch, arch, target)
      assert.equal(resolveTarget(target, override).arch, override, target)
    }
    assert.equal(resolveTarget('win').arch, 'x64')
    assert.throws(() => resolveTarget('win', 'arm64'), /x64/)
  }
})

test('架构和格式按目标平台校验，拒绝重复格式与 dir 混用', () => {
  assert.deepEqual(resolveTarget('linux', 'arm64', ['appimage', 'deb', 'zip']), {
    target: 'linux',
    arch: 'arm64',
    formats: ['AppImage', 'deb', 'zip'],
  })
  assert.deepEqual(resolveTarget('mac', 'arm64', ['dir']).formats, ['dir'])
  assert.deepEqual(resolveTarget('win', 'x64', ['zip', 'nsis']).formats, ['zip', 'nsis'])
  assert.throws(() => resolveTarget('win', 'arm64'), /x64/)
  assert.throws(() => resolveTarget('mac', 'x64', ['nsis']), /平台/)
  assert.throws(() => resolveTarget('linux', 'x64', ['dir', 'deb']), /dir/)
  assert.throws(() => resolveTarget('linux', 'x64', ['appimage', 'AppImage']), /重复/)
  assert.throws(() => resolveTarget('linux', undefined, []), /格式/)
  assert.throws(() => resolveTarget('toString' as 'mac'), /平台/)
  assert.throws(() => resolveTarget('win', 'ia32' as 'x64'), /架构/)
})

test('多格式预检返回解析后的输出目录，无磁盘写入', async (t) => {
  const projectDir = await mkdtemp(join(tmpdir(), 'erb-plan-'))
  t.after(() => rm(projectDir, { recursive: true, force: true }))
  const project = await loadProject('examples/video/erb.json')
  await writeFile(join(projectDir, 'main.cjs'), '')
  await writeFile(
    join(projectDir, 'package.json'),
    JSON.stringify({
      name: 'example',
      version: project.app.version,
      main: 'main.cjs',
      devDependencies: { electron: '45.6.1' },
    }),
  )
  const result = await createInstaller({
    projectDir,
    project,
    target: 'linux',
    arch: 'arm64',
    formats: ['appimage', 'deb'],
    output: '打包 目录/arm64',
    dryRun: true,
  })
  assert.deepEqual(result.formats, ['AppImage', 'deb'])
  assert.equal(result.arch, 'arm64')
  assert.equal(result.outputDir.endsWith(join('打包 目录', 'arm64')), true)
  assert.equal(result.appOutDir, undefined)
  assert.deepEqual((await readdir(projectDir)).sort(), ['main.cjs', 'package.json'])
})

test('输出目录不能指向应用入口、越级路径、链接、保留目录或其他项目', async (t) => {
  for (const value of [
    '',
    '.',
    '..',
    '../dist',
    'a/../b',
    '.git',
    'D:\\apps',
    '//server',
    'src',
    'dist/NUL.txt',
    'dist\\node_modules',
    'dist/aux',
    'dist.',
    'dist ',
    'dist/*',
    'dist/\${os}',
  ]) {
    assert.throws(() => validateOutput(value), /输出目录/, value)
  }
  const root = await mkdtemp(join(tmpdir(), 'erb-output-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const check = (dir: string) => resolveOutput(root, 'build/main.js', dir)
  await assert.rejects(check('build'), /入口/)
  await mkdir(join(root, 'files'))
  await writeFile(join(root, 'files', 'package.json'), '{}')
  await assert.rejects(check('files'), /项目文件/)
  await symlink(join(root, 'files'), join(root, 'alias'), 'junction')
  await assert.rejects(check('alias/release'), /真实目录/)
  await assert.rejects(check('files/package.json'), /真实目录/)
})

test('追加 SDK 时保留原有文件集、业务资源与 afterPack 钩子', () => {
  const resource = { from: 'images', to: 'pictures' }
  const files = { from: 'app', filter: ['assets/**'] }
  const config: Configuration = {
    files: [{ filter: ['main.cjs', 'dist/**'] }, files],
    extraResources: resource,
    afterPack: 'hook.cjs',
  }
  addInstallerResources(config, 'win', 'sdk', true)
  assert.deepEqual(config.extraResources, [resource, { from: 'sdk', to: 'erb' }])
  assert.equal(config.afterPack, 'hook.cjs')
  assert.deepEqual(config.files, [
    {
      filter: [
        'main.cjs',
        'dist/**',
        '!release{,/**/*}',
        '!.erb-build{,/**/*}',
        '!.erb-cache{,/**/*}',
        '!optional{,/**/*}',
      ],
    },
    files,
  ])
  assert.throws(() => addInstallerResources(config, 'win', 'sdk', true), /extraResources/)
  const platformOnly: Configuration = { win: { files: ['main.cjs'] } }
  addInstallerResources(platformOnly, 'win', 'sdk', false)
  assert.equal(platformOnly.files, undefined)
  assert.deepEqual(platformOnly.win?.files, [
    'main.cjs',
    '!release{,/**/*}',
    '!.erb-build{,/**/*}',
    '!.erb-cache{,/**/*}',
  ])
})
