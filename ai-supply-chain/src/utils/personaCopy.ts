import type { AvatarConfig } from '../types'

export type Persona = NonNullable<AvatarConfig['persona']>

export const personaOptions: { id: Persona; label: string; desc: string }[] = [
  { id: 'professional', label: '专业稳重', desc: '简洁、克制，适合正式汇报' },
  { id: 'warm', label: '温暖亲切', desc: '像同事一样陪你一件件处理' },
  { id: 'playful', label: '俏皮轻快', desc: '带点小调侃，轻松开工' },
  { id: 'witty', label: '机智幽默', desc: '金句式播报，重点突出' },
]

export function greetingText(
  persona: Persona, agentName: string, userName: string,
  total: number, urgent: number, habit: string,
) {
  if (persona === 'warm') {
    return `${userName}，${agentName}在这儿～${habit}今天 ${total} 件事，${urgent} 件要紧。别一个人扛，交给我一点。`
  }
  if (persona === 'playful') {
    return `嗨 ${userName}！${agentName}上线～${habit}${total} 件事排队中，${urgent} 件插队。跟我聊一句，我就开干。`
  }
  if (persona === 'witty') {
    return `${userName}，${agentName}报到！${habit}${total} 件事，${urgent} 件优先。少点页面，多使唤我。`
  }
  return `${agentName}来啦，${userName}。${habit}今天 ${total} 件事等你，${urgent} 件比较急。你说一声，我来处理。`
}

export function deckLeadText(persona: Persona, agentName: string, total: number, urgent: number) {
  if (persona === 'warm') return `${agentName}整理好 ${total} 项，${urgent} 项先处理～我先给方案，动手前再问你。`
  if (persona === 'playful') return `${agentName}：${total} 项上桌，${urgent} 项排头！你动嘴，我分析，写数据前等你点头。`
  if (persona === 'witty') return `${agentName}：${total} 项待办，${urgent} 项优先。写操作等你发话——规矩我懂。`
  return `${agentName}：${total} 项任务，${urgent} 项优先。说「按建议值执行」即可，写操作前我会再确认。`
}

export function localCardReply(
  persona: Persona, agentName: string, card: string, info: string,
  value: string, detail: string, scene: string,
) {
  const subject = `「${card} · ${info} = ${value}」`
  const marker = persona === 'playful' ? '▸' : persona === 'witty' ? '›' : persona === 'warm' ? '·' : '•'
  const items = detail.split('、').map((item) => item.trim()).filter(Boolean)
  const basis = `依据权限内实时快照：\n${items.length ? items.map((item) => `${marker} ${item}`).join('\n') : `${marker} 暂无明细`}`
  if (persona === 'warm') {
    return `${agentName}替你确认了${subject}。\n${basis}\n这项能用于${scene}的${card}判断，心里有数就好；哪项不对，跟我说一声，我马上改。`
  }
  if (persona === 'playful') {
    return `${agentName}把${subject}核过啦～\n${basis}\n${scene}的${card}先记下，真要改直接喊我，我秒改。`
  }
  if (persona === 'witty') {
    return `${subject}，确认。\n${basis}\n${scene}的${card}先收进方案。少点页面，多使唤我。`
  }
  return `已确认${subject}。\n${basis}\n可用于${scene}的${card}判断；需要修正，直接告诉我。`
}
