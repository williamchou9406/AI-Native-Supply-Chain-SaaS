import type { Request, Response, NextFunction } from 'express'

export function notFound(req: Request, res: Response) {
  res.status(404).json({ code: 404, message: `接口不存在：${req.method} ${req.path}` })
}

export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction) {
  void next
  console.error('API 错误:', err)
  const message = err instanceof Error ? err.message : '服务器内部错误'
  res.status(500).json({ code: 500, message })
}
