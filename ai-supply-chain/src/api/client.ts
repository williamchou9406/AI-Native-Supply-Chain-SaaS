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
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  auth?: boolean
}

/** 统一 API 客户端：自动携带 JWT、解析响应信封、统一错误处理。 */
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const token = storage().getItem('supply_token')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (options.auth !== false && token) headers.Authorization = `Bearer ${token}`

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timeout = controller ? setTimeout(() => controller.abort(), 15000) : null
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller?.signal,
    })
  } catch (error) {
    if (controller?.signal.aborted) throw new Error(`请求超时：${path}`)
    throw error
  } finally {
    if (timeout !== null) clearTimeout(timeout)
  }

  let json: ApiEnvelope<T> & { message?: string }
  try {
    json = typeof res.json === 'function'
      ? await res.json() as ApiEnvelope<T> & { message?: string }
      : { code: res.ok ? 0 : (res.status || 500), message: '', data: undefined as T }
  } catch {
    json = { code: res.ok ? 0 : (res.status || 500), message: '服务返回了无法解析的响应', data: undefined as T }
  }
  if (!res.ok || json.code !== 0) {
    console.error(`接口错误 ${path}:`, json.message)
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      clearToken()
      storage().removeItem('supply_user')
      storage().removeItem('supply_screen')
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('auth:unauthorized', { detail: json.message || '登录状态已失效' }))
      }
    }
    throw new Error(json.message || `请求失败 (${res.status})`)
  }
  return json.data
}

export async function trackBehavior(eventType: string, targetId?: string, payload: Record<string, unknown> = {}) {
  return api<{ accepted: number }>('/api/events', {
    method: 'POST',
    body: { events: [{ eventType, targetId, payload, ...(payload.summary ? {} : {}) }] },
  }).catch((e) => { console.error('行为记录失败', e); return null })
}

export interface BehaviorAnomaly {
  kind: string; detail: string; status: string; occurrences: number
  confidence: number; first_seen: string; last_seen: string
}

export async function getBehaviorAnomalies<T = BehaviorAnomaly[]>() { return api<T>('/api/events/anomalies') }

export async function getAvatarConfig<T>() { return api<T>('/api/avatar/config') }
export async function saveAvatarConfig<T>(config: unknown) { return api<T>('/api/avatar/config', { method: 'PUT', body: config }) }
export async function generateAvatar<T>(preference: { style: string; tone: string; nameHint?: string }) {
  return api<T>('/api/avatar/generate', { method: 'POST', body: preference })
}
export async function sendAgentMessage<T>(message: string, sessionId?: string, source?: 'home' | 'digital_human') {
  return api<T>('/api/agent/message', { method: 'POST', body: { message, sessionId, source } })
}
export interface ConfirmOptions {
  acceptSuggestions?: boolean
  choices?: Record<string, boolean>
  values?: Record<string, string>
}

export async function confirmAgentAction<T>(confirmationId: string, options: ConfirmOptions = {}) {
  return api<T>('/api/agent/confirm', { method: 'POST', body: { confirmationId, ...options } })
}
export async function getBriefing<T>() { return api<T>('/api/reports/briefing') }
export async function getCurrentUser<T>() { return api<T>('/api/auth/me') }
export async function logoutRequest() { return api<{ loggedOut: boolean }>('/api/auth/logout', { method: 'POST' }) }
export async function getFinanceSummary<T>(period: 'day' | 'week' | 'month' = 'day') {
  return api<T>(`/api/reports/finance?period=${period}`)
}
export async function triggerAgentJob<T>(name: string) {
  return api<T>(`/api/admin/agent/jobs/${name}/trigger`, { method: 'POST' })
}
export function subscribePlan<T>(planId: string, onEvent: (payload: T) => void) {
  const controller = new AbortController()
  const token = storage().getItem('supply_token')
  void (async () => {
    const res = await fetch(`${API_BASE}/api/agent/plans/${encodeURIComponent(planId)}/stream`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    })
    if (!res.ok || !res.body) throw new Error(`进度订阅失败 (${res.status})`)
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const frames = buffer.split('\n\n')
      buffer = frames.pop() || ''
      for (const frame of frames) {
        const line = frame.split('\n').find((l) => l.startsWith('data:'))
        if (!line) continue
        try { onEvent(JSON.parse(line.slice(5).trim()) as T) } catch (e) { console.error('进度事件解析失败', e) }
      }
    }
  })().catch((e) => { if (!controller.signal.aborted) console.error('进度订阅中断', e) })
  return { close: () => controller.abort() }
}

export interface AdminUser {
  id: string; username: string | null; name: string; role: string; scope: string
  amountPermission: boolean; permissions: string[]
  allLocations: boolean; allowedLocations: string[]
}

export interface UserPermissionUpdate {
  role: string; scope: string; amountPermission: boolean
}

export function getAdminUsers<T = AdminUser[]>() { return api<T>('/api/admin/users') }
export function updateUserPermissions<T = AdminUser>(id: string, body: UserPermissionUpdate) {
  return api<T>(`/api/admin/users/${encodeURIComponent(id)}/permissions`, { method: 'PATCH', body })
}

export interface PlaybookScenePreference {
  name: string
  hidden: boolean
  custom?: boolean
  month?: number
}

export interface CalendarHoliday {
  name: string; month: number; date: string; daysLeft: number; level: string; description: string; upcoming: boolean
}
export interface SceneCalendar {
  today: string; currentMonth: number
  months: Array<{ month: number; label: string; holidays: CalendarHoliday[] }>
  monthHolidays: CalendarHoliday[]
  nextHoliday: CalendarHoliday | null
  sceneMonths: Record<string, number>
}
export function getPlaybookCalendar(date?: string, month?: number) {
  const qs = new URLSearchParams()
  if (date) qs.set('date', date)
  if (month !== undefined) qs.set('month', String(month))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return api<SceneCalendar>(`/api/playbook/calendar${suffix}`)
}

export async function getPlaybookScenes<T = { scenes: PlaybookScenePreference[]; available: string[]; groups?: Array<{ month: number; label: string; scenes: string[] }> }>() {
  return api<T>('/api/playbook/scenes')
}

export async function savePlaybookScenes<T = { scenes: PlaybookScenePreference[]; memory: string }>(scenes: PlaybookScenePreference[]) {
  return api<T>('/api/playbook/scenes', { method: 'PUT', body: { scenes } })
}

export async function getPlaybookIndustry<T = { industry: string; name: string }>() {
  return api<T>('/api/playbook/industry')
}

export async function savePlaybookIndustry<T = { industry: string; name: string; memory: string }>(industry: string) {
  return api<T>('/api/playbook/industry', { method: 'PUT', body: { industry } })
}

export function setToken(token: string) { storage().setItem('supply_token', token) }
export function clearToken() { storage().removeItem('supply_token') }
export function getToken() { return storage().getItem('supply_token') }

/** 上传 FormData（组织与人员批量导入等） */
export async function uploadForm<T>(path: string, form: FormData): Promise<T> {
  const token = storage().getItem('supply_token')
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  let json: ApiEnvelope<T> & { message?: string }
  try { json = await res.json() as ApiEnvelope<T> & { message?: string } }
  catch { json = { code: res.status, message: '服务返回了无法解析的响应', data: undefined as T } }
  if (!res.ok || json.code !== 0) {
    console.error(`接口错误 ${path}:`, json.message)
    if (res.status === 401) {
      clearToken()
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('auth:unauthorized', { detail: json.message || '登录状态已失效' }))
    }
    throw new Error(json.message || `请求失败 (${res.status})`)
  }
  return json.data
}

/** 上传文件（电子表格导入）：错误解析、401 处理与 uploadForm 保持一致。 */
export async function uploadFile<T>(path: string, file: File, type: string, extra: Record<string, string> = {}): Promise<T> {
  const token = storage().getItem('supply_token')
  const form = new FormData()
  form.append('file', file)
  form.append('type', type)
  for (const [key, value] of Object.entries(extra)) form.append(key, value)
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  let json: ApiEnvelope<T> & { message?: string }
  try { json = await res.json() as ApiEnvelope<T> & { message?: string } }
  catch { json = { code: res.status, message: '服务返回了无法解析的响应', data: undefined as T } }
  if (!res.ok || json.code !== 0) {
    console.error(`上传错误 ${path}:`, json.message)
    if (res.status === 401) {
      clearToken()
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('auth:unauthorized', { detail: json.message || '登录状态已失效' }))
    }
    throw new Error(json.message || `上传失败 (${res.status})`)
  }
  return json.data
}

/** 下载 T0–T5 标准导入模板（带 JWT）。 */
export async function downloadIngestTemplate(type: string): Promise<{ blob: Blob; filename: string }> {
  const token = storage().getItem('supply_token')
  const res = await fetch(`${API_BASE}/api/ingest/template/${encodeURIComponent(type)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!res.ok) throw new Error(`模板下载失败 (${res.status})`)
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^";]+)"?/)
  return { blob, filename: match?.[1] || `${type}_template.xlsx` }
}

/** 导出当前权限内标准对象（F0–F5，列顺序与导入模板一致，可直接回导）。 */
export async function downloadStandardExport(types?: string[]): Promise<{ blob: Blob; filename: string }> {
  const token = storage().getItem('supply_token')
  const query = types && types.length ? `?types=${encodeURIComponent(types.join(','))}` : ''
  const res = await fetch(`${API_BASE}/api/export/standard${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!res.ok) throw new Error(`导出失败 (${res.status})`)
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^";]+)"?/)
  return { blob, filename: match?.[1] || 'standard_data.xlsx' }
}
