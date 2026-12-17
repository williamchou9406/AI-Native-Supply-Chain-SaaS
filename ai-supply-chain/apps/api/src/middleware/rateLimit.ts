import type { NextFunction, Request, Response } from 'express'
import { fail } from '../http'

interface Bucket { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()

function clientKey(req: Request) {
  // 限流注册在鉴权之前，req.user 尚不存在；优先用 token 前缀做用户维度键，避免同 IP 用户互相挤占配额。
  const auth = req.headers.authorization
  if (auth?.startsWith('Bearer ')) {
    const token = auth.slice(7)
    if (token.length >= 16) return `u:${token.slice(0, 16)}`
  }
  return req.ip || req.socket.remoteAddress || 'unknown'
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
