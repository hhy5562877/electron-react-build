import { strict as assert } from 'node:assert'
import { createPublicKey, verify } from 'node:crypto'
import { test } from 'node:test'
import { distributionSchema, validateOnline } from './index.ts'
import { channelKey, signChannel } from './channel.ts'

test('在线分发仅接受规范 HTTPS 目录或显式启用的回环测试服务', () => {
  const baseUrl = 'https://downloads.example.org/windows/'
  for (const mode of ['fixed', 'latest', 'all'] as const)
    assert.deepEqual(validateOnline(mode, { baseUrl }, '1.2.3'), { baseUrl })
  assert.throws(() => validateOnline('fixed', { baseUrl }, '1.2.3-beta.1'))
  for (const base of [
    'http://downloads.example.org/',
    'https://x.invalid',
    'https://-x.invalid/',
    'https://x.invalid/../release/',
    'https://x.invalid/%2f/',
    'https://x.invalid/?',
    'https://x.invalid/#',
    'https://user@x.invalid/',
    'http://127.0.0.1:7890/',
  ])
    assert(!distributionSchema.safeParse({ baseUrl: base }).success, base)
  assert(!distributionSchema.safeParse({ baseUrl, expiresInDays: 91 }).success)
  assert(!distributionSchema.safeParse({ baseUrl, testOnly: true }).success)
  assert(distributionSchema.safeParse({ baseUrl: 'http://127.0.0.1:7890/', testOnly: true }).success)
})

test('渠道签名绑定应用、版本、摘要和清单有效期', async () => {
  const key = await channelKey(true)
  const release = {
    name: 'demo',
    appId: 'org.example.demo',
    version: '1.2.3',
    size: 98765,
    sha256: 'a'.repeat(64),
  }
  const { body, publicKey } = signChannel(release, key, 1, 1000)
  const fields = body.trimEnd().split('\n')
  const signature = Buffer.from(fields.pop()!, 'hex')
  const payload = fields.join('\n') + '\n'
  assert.equal(publicKey.length, 128)
  assert.deepEqual(fields.slice(-2), ['1000', '87400'])
  const check = (value: string) =>
    verify('sha256', Buffer.from(value), { key: createPublicKey(key), dsaEncoding: 'ieee-p1363' }, signature)
  assert(check(payload))
  for (const s of [release.appId, release.version, release.sha256, '87400'])
    assert(!check(payload.replace(s, s + '0')))
})
