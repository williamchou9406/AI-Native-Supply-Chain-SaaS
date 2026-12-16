import type { Request, Response, NextFunction } from 'express'
import { ZodError } from 'zod'
import { config } from '../config'

export function notFound(req: Request, res: Response) {
  res.status(404).json({ code: 404, message: `接口不存在：${req.method} ${req.path}` })
}

export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction) {
  void next
  if (err instanceof ZodError) {
    res.status(400).json({ code: 400, message: err.issues[0]?.message || '参数校验失败' })
    return
  }
  console.error('API 错误:', err)
  const message = config.isProduction
    ? '服务器内部错误'
    : (err instanceof Error ? err.message : '服务器内部错误')
  res.status(500).json({ code: 500, message })
}
