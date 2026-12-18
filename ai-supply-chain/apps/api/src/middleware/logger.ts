import type { Request, Response, NextFunction } from 'express'

const SENSITIVE = ['password', 'token', 'authorization', 'api_key', 'apikey', 'secret', 'card', 'id_card', 'invitecode', 'credentials', 'credentialsref']
const FREE_TEXT = ['message', 'question', 'prompt', 'scope', 'content']

function summarizeText(value: unknown) {
  return typeof value === 'string' ? `[TEXT:${value.length}]` : '[TEXT]'
}

function redact(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1))
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    const normalized = key.toLowerCase()
    if (SENSITIVE.some((word) => normalized.includes(word))) result[key] = '[REDACTED]'
    else if (FREE_TEXT.some((word) => normalized.includes(word))) result[key] = summarizeText(item)
    else result[key] = redact(item, depth + 1)
  }
  return result
}

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const startedAt = Date.now()
  res.on('finish', () => {
    const payload = req.body && typeof req.body === 'object' ? redact(req.body) : undefined
    console.log(JSON.stringify({
      level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
      body: payload,
    }))
  })
  next()
}
