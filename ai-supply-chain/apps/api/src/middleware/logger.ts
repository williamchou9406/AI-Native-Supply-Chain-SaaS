import type { Request, Response, NextFunction } from 'express'

const SENSITIVE = ['password', 'token', 'authorization', 'api_key', 'card', 'id_card']

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const start = Date.now()
  res.on('finish', () => {
    const duration = Date.now() - start
    const safeBody = { ...(req.body || {}) }
    Object.keys(safeBody).forEach((k) => {
      if (SENSITIVE.some((s) => k.toLowerCase().includes(s))) safeBody[k] = '[REDACTED]'
    })
    console.log(JSON.stringify({
      level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      method: req.method, path: req.path, status: res.statusCode, durationMs: duration,
      body: Object.keys(safeBody).length ? safeBody : undefined,
    }))
  })
  next()
}
