import type { RiskLevel } from './agentTypes'

export interface ToolDefinition { name: string; risk: RiskLevel; description: string }

const tools = new Map<string, ToolDefinition>()

export function registerTool(tool: ToolDefinition) { tools.set(tool.name, tool) }

export function getTool(name: string) { return tools.get(name) }

registerTool({ name: 'list_issues', risk: 'read', description: '查询权限内风险预警' })
registerTool({ name: 'list_solutions', risk: 'read', description: '查询方案并按建议值排序' })
registerTool({ name: 'list_expiry', risk: 'read', description: '查询临期批次与库位' })
registerTool({ name: 'list_tasks', risk: 'read', description: '查询任务进度' })
registerTool({ name: 'finance_report', risk: 'read', description: '查询财务同比环比' })
registerTool({ name: 'confirm_issue', risk: 'write', description: '确认预警方案并生成调拨任务' })
registerTool({ name: 'advance_task', risk: 'write', description: '推进任务状态' })
registerTool({ name: 'authorize_plan', risk: 'write', description: '一次性授权任务清单' })
registerTool({ name: 'manual_ingest', risk: 'write', description: '录入人工数据' })
