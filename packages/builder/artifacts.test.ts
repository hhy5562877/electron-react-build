import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { link, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { verifyManifest, writeManifest } from './artifacts.ts'

const app = { name: '云简办公', appId: 'com.example.office', version: '1.0.0' }
async function fixture(t: TestContext, name = 'demo.zip') {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'erb-artifacts-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const outputDir = join(root, '测试 构建')
  await mkdir(outputDir)
  const file = join(outputDir, name)
  await writeFile(file, '发行包')
  const build = { outputDir, target: 'win', arch: 'x64', formats: ['zip'], artifacts: [file] }
  return { root, build, file }
}

test('Windows 外壳、内包和更新文件均按相对路径记录，排除上次构建的残留', async (t) => {
  const { build } = await fixture(t)
  const names = ['demo-Setup.exe', 'demo-nsis.exe', 'demo-nsis.exe.blockmap', 'latest.yml']
  for (const name of names) await writeFile(join(build.outputDir, name), name)
  const file = await writeManifest({ ...build, formats: ['nsis'], artifacts: names }, app)
  const info = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual(
    info.artifacts,
    names.map((path, i) => ({
      path,
      role: ['setup', 'nsis', 'blockmap', 'update'][i],
      size: Buffer.byteLength(path),
      sha256: createHash('sha256').update(path).digest('hex'),
    })),
  )
  assert.deepEqual(await verifyManifest(file), { count: 4 })
})

test('多格式发行包支持子目录，校验时识别同长度改动和文件丢失', async (t) => {
  const { build, file } = await fixture(t)
  await mkdir(join(build.outputDir, '安装包'))
  const dmg = join(build.outputDir, '安装包', '云简办公 1.0.0.dmg')
  await writeFile(dmg, 'original')
  const manifest = await writeManifest(
    { ...build, target: 'mac', arch: 'arm64', formats: ['dmg', 'zip'], artifacts: [file, dmg] },
    app,
  )
  assert.deepEqual(await verifyManifest(manifest), { count: 2 })
  await writeFile(dmg, 'tampered')
  await assert.rejects(verifyManifest(manifest), /校验失败/)
  await rm(dmg)
  await assert.rejects(verifyManifest(manifest), /校验失败/)
})

test('拒绝越界、链接、敏感文件、重复和缺失的产物，原清单仍可校验', async (t) => {
  const { root, build, file } = await fixture(t)
  const manifest = await writeManifest(build, app)
  const outside = join(root, 'outside.zip')
  await writeFile(outside, 'external')
  await link(outside, join(build.outputDir, 'hard.zip'))
  await symlink(root, join(build.outputDir, 'linked'), 'junction')
  await writeFile(join(build.outputDir, 'builder-debug.yml'), 'debug')
  for (const extra of [
    outside,
    '../outside.zip',
    'linked/outside.zip',
    'hard.zip',
    'builder-debug.yml',
    file,
  ]) {
    await assert.rejects(writeManifest({ ...build, artifacts: [file, extra] }, app), /清单生成失败/)
  }
  await assert.rejects(writeManifest({ ...build, artifacts: [] }, app))
  await assert.rejects(writeManifest({ ...build, formats: ['zip', 'nsis'] }, app))
  assert.deepEqual(await verifyManifest(manifest), { count: 1 })
})

test('拒绝跨平台路径歧义、非法版本、虚构元数据、损坏及超限清单', async (t) => {
  const { root, build, file } = await fixture(t)
  const path = await writeManifest(build, app)
  const manifest = JSON.parse(await readFile(path, 'utf8'))
  const item = manifest.artifacts[0]
  await writeFile(join(root, 'outside.zip'), '发行包')
  const variations = [
    { schemaVersion: 2 },
    { unexpected: true },
    { formats: ['zip', 'zip'] },
    { artifacts: [] },
    { artifacts: [item, item] },
    ...[file, '../outside.zip', '..\\outside.zip', 'D:demo.zip', 'demo.zip:demo.zip', './demo.zip'].map(
      (path) => ({ artifacts: [{ ...item, path }] }),
    ),
    ...[{ size: 3 }, { role: 'setup' }, { sha256: 'invalid' }].map((patch) => ({
      artifacts: [{ ...item, ...patch }],
    })),
  ]
  for (const variation of variations) {
    await writeFile(path, JSON.stringify({ ...manifest, ...variation }))
    await assert.rejects(verifyManifest(path), /校验失败/)
  }
  await writeFile(path, '{')
  await assert.rejects(verifyManifest(path), /校验失败/)
  await writeFile(path, Buffer.alloc(256 * 1024 + 1))
  await assert.rejects(verifyManifest(path), /校验失败/)
})
