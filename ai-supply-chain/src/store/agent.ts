import { create } from 'zustand'
import type { AgentMessage, AgentTaskCard, AvatarConfig, HumanState, InsightCard } from '../types'
import type { AgentTurnResponse } from '../contracts'
import { confirmAgentAction, getBriefing, sendAgentMessage } from '../api/client'
import { useAvatarStore } from './avatar'
import { useUIStore } from './ui'

interface BriefingRow { title?: string; content?: string; status?: string }
interface BriefingResult {
  title: string
  issues: BriefingRow[]
  tasks: BriefingRow[]
  unfinished: BriefingRow[]
  memories: BriefingRow[]
  finance?: { current?: { amount?: number }; mom?: number } | null
  hfg?: { fields?: unknown[]; goods?: unknown[]; changes?: unknown[] } | null
  taskCards?: AgentTaskCard[]
  insights?: InsightCard[]
  permission?: { scope: string; allLocations: boolean; allowedLocations: string[]; amountPermission: boolean }
  taskSummary?: { total: number; urgent: number; high: number }
}

let bootstrappedFor = ''
const bootstrapRetries = new Map<string, number>()

interface AgentState {
  sessionId?: string
  messages: AgentMessage[]
  insights: InsightCard[]
  humanState: HumanState
  thinking: boolean
  drawerOpen: boolean
  configOpen: boolean
  setDrawerOpen: (open: boolean) => void
  setConfigOpen: (open: boolean) => void
  bootstrap: (userId: string, userName: string) => void
  reset: () => void
  refreshGreeting: () => void
  send: (text: string, label?: string) => void
  runTaskCard: (card: AgentTaskCard) => void
  retryTaskCard: (card: AgentTaskCard) => void
  runInsightCard: (card: InsightCard) => void
  confirm: (id: string) => void
  applyResponse: (res: AgentTurnResponse) => void
}

function toMessage(res: AgentTurnResponse, from: 'me' | 'ai', text: string): AgentMessage {
  return {
    id: crypto.randomUUID(), from, text,
    source: `${res.source} · 规则版本 ${res.ruleVersion}${res.synthetic ? ' · 演示数据' : ''}`,
    reasoning: res.reasoning, toolCalls: res.toolCalls, plans: res.plans, confirmation: res.pendingConfirmation,
    taskCards: res.taskCards,
  }
}

function formatBriefing(name: string, report: BriefingResult) {
  const issues = report?.issues || []
  const unfinished = report?.unfinished || []
  const memories = report?.memories || []
  const risks = issues.slice(0, 3).map((issue, i) => `${i + 1}. ${issue.title}`).join('\n') || '暂无未处理风险'
  const todos = unfinished.slice(0, 3).map((task) => task.title || task.status || '待办任务').join('、') || '暂无未完成事项'
  const memory = memories[0]?.content ? `\n我记得：${memories[0].content}` : ''
  const finance = report?.finance?.current?.amount !== undefined
    ? `\n金额概览：当日销售 ${report.finance!.current!.amount} 元，环比 ${((report.finance!.mom || 0) * 100).toFixed(1)}%。`
    : ''
  return `${name}，早上好。我已完成登录前主动巡检，先向你汇报：\n\n发现 ${issues.length} 项风险：\n${risks}\n\n待办：${todos}${finance}${memory}\n\n我已按建议值准备好处置方案，等待你指示；所有写操作仍会先请你确认。`
}

function withinUserScope<T extends { locationName?: string; locationId?: string }>(items: T[]): T[] {
  const user = useUIStore.getState().currentUser
  if (!user || user.allLocations) return items
  const allowed = new Set([...(user.allowedLocations || []), ...(user.allowedLocationIds || [])])
  return items.filter((item) => allowed.has(item.locationName || '') || allowed.has(item.locationId || ''))
}

const greetings: Record<NonNullable<AvatarConfig['persona']>, (name: string, total: number, urgent: number) => string> = {
  professional: (name, total, urgent) => `${name}，早上好。主动巡检已完成：今日 ${total} 项任务卡，${urgent} 项需优先处理，请按优先级安排。`,
  warm: (name, total, urgent) => `${name}，早呀～我把今天的事都理了一遍，一共 ${total} 项，${urgent} 项比较急。咱们一件件来，不着急。`,
  playful: (name, total, urgent) => `嗨 ${name}！我把今天的工作排好队啦：${total} 项任务卡，其中 ${urgent} 项属于「先别摸鱼」级别。点一下卡片，我就开工～`,
  witty: (name, total, urgent) => `${name}，报告！今日 ${total} 项任务已列队，${urgent} 项插队到最前面。你动动手指，剩下的交给我。`,
}

const deckLeads: Record<NonNullable<AvatarConfig['persona']>, (total: number, urgent: number) => string> = {
  professional: (total, urgent) => `今日共 ${total} 项任务，其中 ${urgent} 项需优先处理。任务卡已按优先级排列，点击后我会先给方案，写操作需你确认。`,
  warm: (total, urgent) => `给你整理好 ${total} 项啦，${urgent} 项建议先处理～点卡片我就开始分析，真要动手前会再问你一声。`,
  playful: (total, urgent) => `${total} 项任务卡已上桌，${urgent} 项插队排头！点一下我就开动，真要写数据前还会乖乖等你点头。`,
  witty: (total, urgent) => `${total} 项待办已就位，${urgent} 项优先。点击即开工，写操作必须等你发话——规矩我懂。`,
}

export const useAgentStore = create<AgentState>((set, get) => ({
  messages: [{ id: 'welcome', from: 'ai', text: '我是你的主动型 Agent。登录后我会把风险、待办和关键变化整理成任务卡，按优先级排好；点击卡片我先给方案，写操作会等你确认。' }],
  insights: [],
  humanState: 'idle',
  thinking: false,
  drawerOpen: false,
  configOpen: false,
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  setConfigOpen: (configOpen) => set({ configOpen }),
  bootstrap: (userId, userName) => {
    if (!userId || bootstrappedFor === userId) return
    bootstrappedFor = userId
    set({ humanState: 'thinking' })
    getBriefing<BriefingResult>()
      .then((report) => {
        bootstrapRetries.delete(userId)
        const persona = useAvatarStore.getState().config.persona || 'playful'
        const cards = withinUserScope(report?.taskCards || [])
        const insights = withinUserScope(report?.insights || [])
        const urgent = report?.taskSummary?.urgent ?? cards.filter((c) => c.priority === 'urgent').length
        set({
          insights,
          messages: [
            ...get().messages.map((m) => m.id === 'welcome' ? { ...m, text: greetings[persona](userName, cards.length, urgent) } : m),
            {
              id: crypto.randomUUID(),
              from: 'ai',
              text: cards.length ? deckLeads[persona](cards.length, urgent) : formatBriefing(userName, report),
              source: '主动巡检 · 登录自动汇报',
              taskCards: cards.length ? cards : undefined,
            },
          ],
          humanState: 'idle',
        })
      })
      .catch((e) => {
        console.error('主动汇报加载失败', e)
        set({ humanState: 'error' })
        const attempts = bootstrapRetries.get(userId) || 0
        if (attempts < 2) {
          bootstrapRetries.set(userId, attempts + 1)
          window.setTimeout(() => {
            bootstrappedFor = ''
            get().bootstrap(userId, userName)
          }, 3000 * (attempts + 1))
        }
      })
  },
  refreshGreeting: () => {
    const persona = useAvatarStore.getState().config.persona || 'playful'
    const name = useUIStore.getState().currentUser?.name || '你'
    const cards = get().messages.find((m) => m.taskCards?.length)?.taskCards || []
    const urgent = cards.filter((c) => c.priority === 'urgent').length
    set({
      messages: get().messages.map((m) => m.id === 'welcome'
        ? { ...m, text: greetings[persona](name, cards.length, urgent) }
        : m),
    })
  },
  reset: () => {
    bootstrappedFor = ''
    bootstrapRetries.clear()
    set({
      sessionId: undefined,
      messages: [{ id: 'welcome', from: 'ai', text: '我是你的主动型 Agent。登录后我会把风险、待办和关键变化整理成任务卡，按优先级排好；点击卡片我先给方案，写操作会等你确认。' }],
      insights: [],
      humanState: 'idle',
      thinking: false,
      drawerOpen: false,
      configOpen: false,
    })
  },
  applyResponse: (res) => set({
    sessionId: res.sessionId,
    humanState: res.humanState,
    messages: [
      ...get().messages.map((m) => ({
        ...m,
        taskCards: m.taskCards?.map((c) => c.status === 'running'
          ? {
            ...c,
            status: res.humanState === 'error' ? 'failed' as const
              : res.pendingConfirmation ? 'awaiting_confirm' as const : 'done' as const,
            confirmationId: res.pendingConfirmation?.id,
          }
          : c),
      })),
      toMessage(res, 'ai', res.answer),
    ],
  }),
  runTaskCard: (card) => {
    if (get().thinking || (card.status !== 'pending' && card.status !== 'failed')) return
    set((state) => ({
      messages: state.messages.map((m) => ({
        ...m,
        taskCards: m.taskCards?.map((c) => c.id === card.id ? { ...c, status: 'running' as const } : c),
      })),
    }))
    get().send(card.prompt, `执行任务卡：${card.title}`)
  },
  retryTaskCard: (card) => {
    const next = { ...card, status: 'pending' as const, confirmationId: undefined }
    set((state) => ({
      messages: state.messages.map((m) => ({
        ...m,
        taskCards: m.taskCards?.map((c) => c.id === card.id ? next : c),
      })),
    }))
    get().runTaskCard(next)
  },
  runInsightCard: (card) => {
    if (get().thinking) return
    get().send(card.prompt, `分析预测卡：${card.title}`)
  },
  send: (text, label) => {
    if (!text.trim() || get().thinking) return
    set({
      messages: [...get().messages, { id: crypto.randomUUID(), from: 'me', text: label || text }],
      thinking: true, humanState: 'listening',
    })
    sendAgentMessage<AgentTurnResponse>(text, get().sessionId)
      .then((res) => get().applyResponse(res))
      .catch((e) => {
        console.error('Agent 调用失败', e)
        set({ humanState: 'error' })
        get().applyResponse({
          sessionId: get().sessionId || crypto.randomUUID(), answer: 'Agent 服务暂不可用，请稍后重试。',
          toolCalls: [], plans: [], uiActions: [], humanState: 'error', source: '本地降级',
          ruleVersion: 'v2.3', assumptions: [], synthetic: true,
        })
      })
      .finally(() => set({ thinking: false }))
  },
  confirm: (id) => {
    if (get().thinking) return
    set({ thinking: true, humanState: 'executing' })
    confirmAgentAction<AgentTurnResponse>(id)
      .then((res) => {
        get().applyResponse(res)
        set((state) => ({
          messages: state.messages.map((m) => ({
            ...m,
            taskCards: m.taskCards?.map((c) => c.confirmationId === id && c.status === 'awaiting_confirm'
              ? { ...c, status: res.humanState === 'error' ? 'failed' as const : 'done' as const }
              : c),
            confirmation: m.confirmation?.id === id && res.humanState !== 'error' ? undefined : m.confirmation,
          })),
        }))
      })
      .catch((e) => {
        console.error('授权失败', e)
        set((state) => ({
          humanState: 'error',
          messages: [
            ...state.messages.map((m) => ({
              ...m,
              taskCards: m.taskCards?.map((c) => c.status === 'awaiting_confirm' ? { ...c, status: 'failed' as const } : c),
            })),
            { id: crypto.randomUUID(), from: 'ai', text: '授权失败，请重试或检查当前权限。' },
          ],
        }))
      })
      .finally(() => set({ thinking: false }))
  },
}))
