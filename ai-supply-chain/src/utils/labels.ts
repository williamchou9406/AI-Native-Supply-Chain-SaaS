/** 前端展示层中文映射：不直接把后端原始枚举/英文展示给用户。 */
export function sourceLabel(source: string | null | undefined): string {
  const value = String(source || '').trim()
  const map: Record<string, string> = {
    '权限内数据库': '系统数据',
    '模拟数据': '系统生成数据',
    simulated: '系统生成数据',
    manual_form: '系统数据',
    manual: '系统数据',
    excel: '系统数据',
    import: '系统数据',
    connector: '第三方系统同步',
    api: '接口同步',
    seed: '系统初始化',
  }
  if (!value) return '未知来源'
  if (map[value]) return map[value]
  if (/^[a-z0-9_\- ]+$/i.test(value)) return '系统数据'
  return value
}

export function checkpointStateLabel(state: string | null | undefined): string {
  const value = String(state || '').trim().toLowerCase()
  if (value === 'done' || value === 'completed' || value === 'finished') return '已完成'
  if (value === 'active' || value === 'doing' || value === 'in_progress') return '进行中'
  if (value === 'pending' || value === 'waiting' || value === 'todo') return '待处理'
  if (value === 'error' || value === 'failed') return '异常'
  return '待处理'
}

export function checkpointStateClass(state: string | null | undefined): 'ok' | 'info' | 'mute' | 'bad' {
  const value = String(state || '').trim().toLowerCase()
  if (value === 'done' || value === 'completed' || value === 'finished') return 'ok'
  if (value === 'active' || value === 'doing' || value === 'in_progress') return 'info'
  if (value === 'error' || value === 'failed') return 'bad'
  return 'mute'
}

export function venueTypeLabel(type: string): string {
  if (type === 'warehouse') return '仓库'
  if (type === 'front') return '前置仓'
  return '门店'
}

export function tempZoneColor(tempZone: string): string {
  if (tempZone.includes('冷藏')) return 'var(--accent)'
  if (tempZone.includes('冷冻')) return 'var(--chang)'
  if (tempZone.includes('常温')) return 'var(--huo)'
  return 'var(--accent2)'
}

/** 页面展示用英文术语中文化（保留单号/编码原样）。 */
export function localizeVisible(text: string | null | undefined): string {
  const value = String(text || '')
  if (!value) return ''
  return value
    .replace(/\bETA\b/g, '预计到达')
    .replace(/\bSKU\b(?!-)/g, '商品编码')
    .replace(/\bTMS\b/g, '运输系统')
    .replace(/\bWMS\b/g, '仓储系统')
    .replace(/\bOMS\b/g, '订单系统')
    .replace(/\bERP\b/g, '企业资源系统')
    .replace(/\bASN\b/g, '到货通知')
    .replace(/\bFEFO\b/g, '先到期先出')
    .replace(/\bFIFO\b/g, '先进先出')
    .replace(/\bPOS\b/g, '收银系统')
    .replace(/\bAI\b/g, '智能')
    .replace(/\bPO\b/g, '采购单')
    .replace(/\bTR\b(?!-)/g, '运单')
    .replace(/\bRK\b(?!-)/g, '入库单')
    .replace(/\bSO\b(?!-)/g, '调拨单')
    .replace(/\bTop\s*(\d+)\b/gi, '前 $1 项')
    .replace(/(\d+(?:\.\d+)?)\s*min\b/gi, '$1 分钟')
    .replace(/([\d.]+)\s*h\b/gi, '$1 小时')
    .replace(/(\d+(?:\.\d+)?)\s*kg\b/gi, '$1 千克')
    .replace(/(\d+(?:\.\d+)?)\s*ml\b/gi, '$1 毫升')
    .replace(/(\d+(?:\.\d+)?)\s*g\b/gi, '$1 克')
    .replace(/\bOTC\b/g, '非处方药')
    .replace(/\bSUV\b/g, '多用途车')
}

/** 节假日级别（后端保留 L2–L5 估算标识，展示层转为中文）。 */
export function sceneLevelLabel(level: string | null | undefined): string {
  const value = String(level || '')
  const map: Record<string, string> = { L5: '五级', L4: '四级', L3: '三级', L2: '二级', L1: '一级' }
  return value.replace(/L[1-5]/g, (match) => map[match] || match).replace(/\s+/g, ' ').trim()
}

/** 优先级标签汉化（兼容 P0–P3 原始标签）。 */
export function priorityLabel(value: string | null | undefined): string {
  return String(value || '')
    .replace(/P0/g, '特急')
    .replace(/P1/g, '紧急')
    .replace(/P2/g, '关注')
    .replace(/P3/g, '常规')
}


export function unitLabel(unit: string | null | undefined): string {
  const value = String(unit || '').trim()
  const map: Record<string, string> = { kg: '千克', g: '克', ml: '毫升', L: '升', l: '升' }
  return map[value] || value
}

export function categoryLabel(category: string | null | undefined): string {
  return localizeVisible(String(category || '').replace(/季节性\s*OTC/g, '季节性非处方药'))
}
