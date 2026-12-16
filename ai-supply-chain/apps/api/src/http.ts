import type { Response } from 'express'

export function ok<T>(res: Response, data: T, meta?: Record<string, unknown>) {
  res.json({ code: 0, message: 'ok', data, meta: { source: 'api', occurredAt: new Date().toISOString(), synthetic: false, ...meta } })
}

export function fail(res: Response, code: number, message: string) {
  res.status(code >= 400 && code < 600 ? code : 400).json({ code, message })
}
