import type { NextFunction, Request, Response } from 'express'
import { fail } from '../http'

interface Bucket { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()

function clientKey(req: Request) {
  // 开启 TRUST_PROXY 时使用 Express 按 trust proxy 设置解析的 req.ip（代理已清洗 XFF）；
  // 否则使用不可伪造的 socket 地址，避免客户端直接伪造 X-Forwarded-For 绕过限流。
  // 不要用 req.socket.remoteAddress：代理环境下所有用户会退化成同一个桶。
  const ip = req.ip || req.socket.remoteAddress
  if (ip) return `ip:${ip}`
  return 'ip:unknown'
}

export function rateLimit(prefix: string, max: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    // 已登录请求按「IP + 用户」双维度分桶；鉴权前的路由 req.user 为空，退化为 IP 维度。
    const bucketId = `${prefix}:${clientKey(req)}:${req.user?.id || 'anon'}`
    const now = Date.now()
    const current = buckets.get(bucketId)
    if (!current || current.resetAt <= now) {
      buckets.set(bucketId, { count: 1, resetAt: now + windowMs })
      res.setHeader('X-RateLimit-Limit', String(max))
      res.setHeader('X-RateLimit-Remaining', String(max - 1))
      next()
      return
    }
    current.count += 1
    const remaining = Math.max(0, max - current.count)
    res.setHeader('X-RateLimit-Limit', String(max))
    res.setHeader('X-RateLimit-Remaining', String(remaining))
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(current.resetAt / 1000)))
    if (current.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)))
      fail(res, 429, '请求过于频繁，请稍后重试')
      return
    }
    next()
  }
}

export function trimRateLimitBuckets() {
  const now = Date.now()
  for (const [id, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(id)
}
