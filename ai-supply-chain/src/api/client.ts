import type { ApiEnvelope } from '../contracts'

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:3001'

/** 安全访问 localStorage（隐私模式/受限环境下不崩溃） */
function storage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch { /* 访问被拒绝 */ }
  return { getItem: () => null, setItem: () => {}, removeItem: () => {} }
}

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PATCH'
  body?: unknown
  auth?: boolean
}

/** 统一 API 客户端：自动携带 JWT、解析响应信封、统一错误处理。 */
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const token = storage().getItem('supply_token')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (options.auth !== false && token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })

  const json = await res.json() as ApiEnvelope<T> & { message?: string }
  if (!res.ok || json.code !== 0) {
    console.error(`API 错误 ${path}:`, json.message)
    throw new Error(json.message || `请求失败 (${res.status})`)
  }
  return json.data
}

export function setToken(token: string) { storage().setItem('supply_token', token) }
export function clearToken() { storage().removeItem('supply_token') }
export function getToken() { return storage().getItem('supply_token') }

/** 上传文件（Excel 导入） */
export async function uploadFile<T>(path: string, file: File, type: string): Promise<T> {
  const token = storage().getItem('supply_token')
  const form = new FormData()
  form.append('file', file)
  form.append('type', type)
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  const json = await res.json() as ApiEnvelope<T> & { message?: string }
  if (!res.ok || json.code !== 0) {
    console.error(`上传错误 ${path}:`, json.message)
    throw new Error(json.message || '上传失败')
  }
  return json.data
}
