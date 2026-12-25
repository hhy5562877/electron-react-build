import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

export interface Release {
  appId: string
  name: string
  version: string
  size: number
  sha256: string
}

export async function channelKey(test: boolean) {
  // Local builds always use an ephemeral key. Never use a production key to sign a test release.
  if (test) return generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey
  const file = process.env.ERB_CHANNEL_KEY_FILE
  try {
    if (!file || !isAbsolute(file) || !file.toLowerCase().endsWith('.pem')) throw Error()
    const info = await lstat(file)
    if (!info.isFile() || info.size > 8192) throw Error()
    const key = createPrivateKey(await readFile(file))
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw Error()
    return key
  } catch {
    throw Error('请通过 ERB_CHANNEL_KEY_FILE 注入有效的 P-256 PEM 私钥绝对路径')
  }
}

export function signChannel(
  release: Release,
  key: KeyObject,
  days: number,
  issued = Math.floor(Date.now() / 1000),
) {
  const { x, y } = createPublicKey(key).export({ format: 'jwk' })
  if (!x || !y) throw Error('无法提取渠道公钥')
  const publicKey = [x, y].map((value) => Buffer.from(value, 'base64url').toString('hex')).join('')
  const payload =
    [
      'ERB1-win-x64-stable',
      release.appId,
      release.name,
      release.version,
      release.size,
      release.sha256,
      issued,
      issued + days * 86400,
    ].join('\n') + '\n'
  const signature = sign('sha256', Buffer.from(payload), { key, dsaEncoding: 'ieee-p1363' })
  return { publicKey, body: payload + signature.toString('hex') + '\n' }
}
