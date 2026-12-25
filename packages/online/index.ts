import { z } from 'zod'

export type Delivery = 'fixed' | 'latest' | 'all'

export const releaseVersion = /^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/

function validOrigin(base: string, test: boolean) {
  try {
    const url = new URL(base)
    if (url.href !== base || url.username || url.password || /[?#]/.test(base)) return false
    if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(url.pathname)) return false
    if (test) return url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) > 0
    return (
      url.protocol === 'https:' &&
      url.hostname.length <= 253 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname)
    )
  } catch {
    return false
  }
}

export const distributionSchema = z
  .strictObject({
    baseUrl: z.string().min(1).max(1024),
    expiresInDays: z.number().int().min(1).max(90).optional(),
    testOnly: z.boolean().optional(),
  })
  .refine(({ baseUrl, testOnly }) => validOrigin(baseUrl, testOnly === true))

export function validateOnline(mode: Delivery, config: unknown, version: string) {
  const checked = distributionSchema.safeParse(config)
  if (!checked.success)
    throw Error('请设置 erb.distribution.baseUrl 为以 / 结尾的 HTTPS 发布目录，测试仅允许本机回环地址')
  if (!['fixed', 'latest', 'all'].includes(mode) || !releaseVersion.test(version))
    throw Error('在线安装器仅支持固定版、渠道版与三段数字版本')
  return checked.data
}
