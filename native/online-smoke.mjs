// @ts-check
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { buildOnline } from '../packages/online/build.ts'
import { channelKey, signChannel } from '../packages/online/channel.ts'
import { cache, root, toolchain } from './build.mjs'

const invoke = promisify(execFile)
const name = 'erb-test-app'
const appId = 'org.example.online'
const version = '1.2.3'
const filename = name + '-' + version + '-Setup.exe'
await mkdir(cache, { recursive: true })
const cwd = await mkdtemp(join(cache, 'online-测试-'))
const setup = join(cwd, filename)
const opts = { cwd, timeout: 30000, windowsHide: true }

/** @param {string} file @param {number} code @param {string[]} [args] */
async function verify(file, code, args = ['--verify-only']) {
  const status = await invoke(file, args, opts).then(
    () => 0,
    (err) => err.code,
  )
  assert.equal(status, code, '引导包应返回 ' + code + '，实际返回 ' + status)
}

/** @param {Buffer} data */
async function smoke(data) {
  let channel = ''
  let fault = 'interrupt'
  /** @type {string[]} */
  const requests = []
  const server = createServer((req, res) => {
    if (req.url === '/' + name + '-test-stable.erb-channel') {
      res.end(channel)
      return
    }
    if (req.url !== '/' + (fault === 'upgrade' ? name + '-1.3.0-Setup.exe' : filename)) {
      res.writeHead(404).end()
      return
    }
    requests.push(req.headers.range ?? 'full')
    const size = data.length
    if (fault === 'redirect') res.writeHead(302, { location: '/' + filename }).end()
    else if (fault === 'corrupt') res.end(Buffer.alloc(size))
    else if (fault === 'interrupt' && !req.headers.range) res.end(data.subarray(0, 8192))
    else if (req.headers.range && fault !== 'ignore') {
      const start = Number(req.headers.range.slice('bytes='.length, -1))
      const first = fault === 'invalid' ? 0 : start
      res.writeHead(206, { 'Content-Range': 'bytes ' + first + '-' + (size - 1) + '/' + size })
      res.end(data.subarray(start))
    } else res.end(data)
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address === 'object')
    const baseUrl = 'http://127.0.0.1:' + address.port + '/'
    const config = { baseUrl, testOnly: true }
    const [fixed, latest, manifest] = await buildOnline({ name, appId, version, setup, mode: 'all', config })
    for (const file of [fixed, latest])
      assert.ok((await stat(file)).size <= 300 * 1024, '在线引导程序超过 300 KiB')
    channel = await readFile(manifest, 'utf8')
    const hash = createHash('sha256').update(data).digest('hex')
    const saved = join(cwd, 'ERB-Test', hash + '.exe')
    await verify(fixed, 0)
    assert.deepEqual(requests, ['full', 'bytes=8192-'])
    assert.deepEqual(await readFile(saved), data)
    await verify(latest, 0)
    assert.equal(requests.length, 2)
    console.info(
      '固定版与渠道版下载、续传和缓存校验通过',
      (await stat(fixed)).size,
      (await stat(latest)).size,
    )
    await writeFile(saved, data.subarray(0, 512))
    fault = 'ignore'
    await verify(latest, 0)
    assert.equal(requests.at(-1), 'bytes=512-')
    await writeFile(saved, data.subarray(0, 512))
    fault = 'invalid'
    await verify(fixed, 13)
    fault = 'corrupt'
    await verify(fixed, 13)
    fault = 'redirect'
    requests.length = 0
    await verify(fixed, 12)
    assert.equal(requests.length, 3)
    await verify(fixed, 0, ['--verify-only', setup])
    assert.deepEqual(await readFile(saved), data)
    channel = channel.replace(version, '9.9.9')
    await verify(latest, 13)
    channel = 'x'.repeat(4097)
    await verify(latest, 13)
    console.info('完整重下、错误范围、错误摘要、重定向、重试、离线回退、渠道篡改和大小限制通过')

    const key = await channelKey(true)
    const release = { name, appId, version, size: data.length, sha256: hash }
    const signed = signChannel(release, key, 1)
    const bin = join(cwd, 'test.bin')
    const probe = join(cwd, 'probe.exe')
    const fields = [
      'latest',
      'test',
      baseUrl,
      appId,
      name,
      version,
      data.length,
      hash,
      name + '-test-stable.erb-channel',
      signed.publicKey,
    ]
    await writeFile(bin, fields.join('\n') + '\n')
    await invoke(process.execPath, [join(root, 'online-build.mjs'), bin, probe], opts)
    channel = signChannel(release, key, 1, Math.floor(Date.now() / 1000) - 172800).body
    await verify(probe, 17)
    channel = signChannel({ ...release, version: '1.2.2' }, key, 1).body
    await verify(probe, 18)
    channel = signed.body
    await verify(probe, 0)
    await rm(saved)
    fault = 'upgrade'
    channel = signChannel({ ...release, version: '1.3.0' }, key, 1).body
    await verify(probe, 0)
    assert.deepEqual(await readFile(saved), data)
    console.info('渠道有效期、版本下限及更新版本下载检查通过')

    const production = join(cwd, 'release.exe')
    fields[1] = 'release'
    fields[2] = 'https://downloads.example.org/'
    fields[8] = name + '-stable.erb-channel'
    await writeFile(bin, fields.join('\n') + '\n')
    await invoke(process.execPath, [join(root, 'online-build.mjs'), bin, production], opts)
    await verify(production, 11)
    await verify(production, 13, ['--verify-release', setup])
    console.info('正式模式拒绝测试参数与未签名程序')
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

try {
  const tc = toolchain(cwd, false)
  execFileSync(tc.cl, [...tc.flags, join(root, 'test.cpp'), '/Fe:' + filename, ...tc.link], {
    ...opts,
    stdio: 'inherit',
  })
  await smoke(await readFile(setup))
} finally {
  await rm(cwd, { recursive: true, force: true, maxRetries: 5 })
}
