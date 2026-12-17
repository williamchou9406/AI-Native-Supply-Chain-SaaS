export type AgentIntent = 'briefing' | 'risk' | 'expiry' | 'festival' | 'progress' | 'finance' | 'memory' | 'org' | 'general'

export function routeIntent(message: string): AgentIntent {
  const q = message.toLowerCase()
  if (/早安|早上好|晨报|今日汇报|首次登录|昨天完成/.test(q)) return 'briefing'
  if (/节日|圣诞|元旦|春节|备战|大促|备货/.test(q)) return 'festival'
  if (/临期|效期|到期|促销|捆绑/.test(q)) return 'expiry'
  if (/任务|进度|运单|执行到哪/.test(q)) return 'progress'
  if (/同比|环比|销售|金额|财务|报表|营收/.test(q)) return 'finance'
  // 组织/权限词更具体，优先于通用「习惯/偏好」；避免「组织架构分配习惯」误落到记忆列表。
  if (/组织|架构|赋权|权限|角色|大区|负责人|门店管理|管辖/.test(q)) return 'org'
  if (/记忆|偏好|习惯|未完成/.test(q)) return 'memory'
  if (/风险|预警|缺货|异常|温控|top/.test(q)) return 'risk'
  return 'general'
}
