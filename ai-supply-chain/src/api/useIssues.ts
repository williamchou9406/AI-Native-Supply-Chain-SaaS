import { useEffect, useState } from 'react'
import { api } from './client'
import { issues as mockIssues } from '../mock/issues'
import type { Issue } from '../types'

const USE_API = import.meta.env.VITE_DATA_MODE === 'api'

interface ApiIssue {
  id: string
  level: string
  title: string
  description: string
  metrics: string[][]
  rootCause: string
  confidence: number
  detectedAt: string
  status: string
  ruleVersion: string
  locationId: string
  skuId: string | null
}

interface ApiSolution { kind: string; title: string; description: string; eta: string }

function normalizeIssue(r: ApiIssue, index: number): Issue {
  // 保留后端返回的 low 级别，不再错误折叠为 mid，避免预警分级失真。
  const level: Issue['level'] = r.level === 'urgent' ? 'urgent' : r.level === 'low' ? 'low' : 'mid'
  const metrics = Array.isArray(r.metrics) && r.metrics.length > 0
    ? r.metrics.filter((m) => Array.isArray(m) && m.length >= 2)
    : [['指标', '—']]
  return {
    id: index + 1,
    level,
    badge: level === 'urgent' ? '紧急' : level === 'low' ? '提示' : '关注',
    title: r.title || '未命名预警',
    meta: `${r.locationId || '未知位置'} · ${r.skuId || '多 商品编码'}`,
    time: `${String(r.detectedAt || '').slice(11, 16)} 发现`,
    diag: r.description || '',
    confidence: typeof r.confidence === 'number' ? r.confidence : 0,
    metrics: metrics as [string, string][],
    cause: r.rootCause || '',
    sols: [],
    people: [],
    execText: '',
    apiId: r.id,
  }
}

export function useIssues() {
  const [issues, setIssues] = useState<Issue[]>(USE_API ? [] : mockIssues)
  const [loading, setLoading] = useState(USE_API)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!USE_API) return
    let active = true
    api<ApiIssue[]>('/api/issues?status=open')
      .then(async (rows) => {
        if (!Array.isArray(rows)) throw new Error('预警数据格式异常')
        const mapped = rows.map((row, index) => normalizeIssue(row, index))
        // 预取每个预警的方案，消除异步空窗导致的渲染崩溃
        await Promise.all(mapped.map(async (issue) => {
          try {
            const sols = await api<ApiSolution[]>(`/api/issues/${issue.apiId}/solutions`)
            if (Array.isArray(sols) && sols.length) {
              issue.sols = sols.map((s) => [
                s.kind === 'recommended' ? '推荐' : '备选',
                s.title || '方案',
                s.description || '',
                s.eta || '',
              ])
            }
          } catch (e) { console.error('预取方案失败', e) }
        }))
        if (active) setIssues(mapped)
      })
      .catch((e) => {
        console.error('获取预警失败', e)
        // 不再静默回退到演示数据：失败时明确提示，避免把演示数据伪装为真实业务数据。
        if (active) setError('预警数据加载失败，请稍后重试')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  return { issues, loading, error }
}

/** 加载某个预警的方案（API 模式），返回 Issue.sols 结构 */
export async function loadSolutions(apiId?: string): Promise<Issue['sols'] | null> {
  if (!USE_API || !apiId) return null
  try {
    const rows = await api<ApiSolution[]>(`/api/issues/${apiId}/solutions`)
    if (!Array.isArray(rows)) return null
    return rows.map((s) => [s.kind === 'recommended' ? '推荐' : '备选', s.title || '方案', s.description || '', s.eta || ''])
  } catch (e) {
    console.error('获取方案失败', e)
    return null
  }
}

export { USE_API }
