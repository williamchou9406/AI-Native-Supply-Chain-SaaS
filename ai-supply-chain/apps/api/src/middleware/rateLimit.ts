import type { NextFunction, Request, Response } from 'express'
import { fail } from '../http'

interface Bucket { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()

function clientKey(req: Request) {
  // 限流键必须使用不可伪造的传输层来源：socket 地址不经过 X-Forwarded-For 等请求头。
  // 若部署在可信代理后，由代理清洗头信息后配置 TRUST_PROXY；否则一律按 socket 分桶，防止换头绕过。
  const socketIp = req.socket.remoteAddress
  if (socketIp) return `ip:${socketIp}`
  return 'ip:unknown'
}

export function rateLimit(prefix: string, max: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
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
