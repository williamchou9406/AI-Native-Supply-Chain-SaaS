export type AgentIntent = 'briefing' | 'risk' | 'expiry' | 'festival' | 'progress' | 'finance' | 'memory' | 'general'

export function routeIntent(message: string): AgentIntent {
  const q = message.toLowerCase()
  if (/早安|早上好|晨报|今日汇报|首次登录|昨天完成/.test(q)) return 'briefing'
  if (/节日|圣诞|元旦|春节|备战|大促|备货/.test(q)) return 'festival'
  if (/临期|效期|到期|促销|捆绑/.test(q)) return 'expiry'
  if (/任务|进度|运单|执行到哪/.test(q)) return 'progress'
  if (/同比|环比|销售|金额|财务|报表|营收/.test(q)) return 'finance'
  if (/记忆|偏好|习惯|未完成/.test(q)) return 'memory'
  if (/风险|预警|缺货|异常|温控|top/.test(q)) return 'risk'
  return 'general'
}
