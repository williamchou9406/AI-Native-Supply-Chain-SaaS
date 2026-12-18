import { create } from 'zustand'
import type {AgentMessage,AgentTaskCard, HumanState, InsightCard } from '../types'
import type {AgentTurnResponse } from '../contracts'
import { confirmAgentAction, getBriefing, sendAgentMessage, trackBehavior, type ConfirmOptions } from '../api/client'
import { uuid } from '../lib/uuid'
import { latencyBucket, latencyLabel, reminderText } from '../utils/behavior'
import { deckLeadText, greetingText, localCardReply } from '../utils/personaCopy'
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
  taskCards?:AgentTaskCard[]
  insights?: InsightCard[]
  permission?: { scope: string; allLocations: boolean; allowedLocations: string[]; amountPermission: boolean }
  taskSummary?: { total: number; urgent: number; high: number }
}

let bootstrappedFor = ''
const bootstrapRetries = new Map<string, number>()
const bootstrapTimers = new Map<string, number>()
let bootstrapGeneration = 0
const PENDING_KEY = 'supply_agent_pending_confirmation'

let lastInteractionSource: 'home' | 'digital_human' = 'home'

interface PendingConfirmation {
  id: string
  userId?: string
  title: string
  createdAt: number
  reminders: number
  lastReminderAt: number
  stage?: 'plan' | 'execute' | 'revision'
  planId?: string
  source?: 'home' | 'digital_human'
}

interface ActiveTask {
  label: string
  startedAt: number
  status: 'running' | 'done' | 'error'
}

export interface AgentAuthority {
  level: string
  scope: string
  allowedLocations: string[]
  allLocations: boolean
  amountPermission: boolean
}

type AgentSource = 'home' | 'digital_human'

function loadPending(userId?: string): PendingConfirmation | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PENDING_KEY) : null
    if (!raw) return null
    const parsed = JSON.parse(raw) as PendingConfirmation
    // 换账号后不得继承上一账号的待确认事项。
    if (userId && parsed.userId && parsed.userId !== userId) return null
    return parsed.id && parsed.createdAt ? parsed : null
  } catch { return null }
}

function savePending(pending: PendingConfirmation | null | undefined) {
  try {
    if (typeof localStorage === 'undefined') return
    if (pending) {
      const withUser = { ...pending, userId: pending.userId || useUIStore.getState().currentUser?.id }
      localStorage.setItem(PENDING_KEY, JSON.stringify(withUser))
    } else localStorage.removeItem(PENDING_KEY)
  } catch { /* 隐私模式忽略 */ }
}

const CHAT_KEY = 'supply_agent_chat'

interface StoredChat {
  userId: string
  date: string
  messages:AgentMessage[]
}

function today() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function loadChat(userId: string):AgentMessage[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CHAT_KEY) : null
    if (!raw) return []
    const parsed = JSON.parse(raw) as StoredChat
    if (parsed.userId !== userId || parsed.date !== today() || !Array.isArray(parsed.messages)) return []
    return parsed.messages
  } catch { return [] }
}

const MAX_STORED_MESSAGES = 200
function saveChat(userId: string, messages:AgentMessage[]) {
  try {
    if (typeof localStorage === 'undefined' || !userId) return
    const bounded = messages.slice(-MAX_STORED_MESSAGES)
    // 超过 ~1MB 时逐步丢弃最早消息，避免 localStorage 配额耗尽后静默停止保存。
    while (bounded.length > 10) {
      const serialized = JSON.stringify({ userId, date: today(), messages: bounded } satisfies StoredChat)
      if (serialized.length <= 1_000_000) { localStorage.setItem(CHAT_KEY, serialized); return }
      bounded.shift()
    }
    localStorage.setItem(CHAT_KEY, JSON.stringify({ userId, date: today(), messages: bounded } satisfies StoredChat))
  } catch { /* 隐私模式忽略 */ }
}

function clearChat() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(CHAT_KEY)
  } catch { /* 隐私模式忽略 */ }
}

interface AgentState {
  sessionId?: string
  messages:AgentMessage[]
  insights: InsightCard[]
  humanState: HumanState
  thinking: boolean
  drawerOpen: boolean
  configOpen: boolean
  activeTask?: ActiveTask
  authority?:AgentAuthority
  profileHint?: string
  prefill?: string
  pendingConfirmation?: PendingConfirmation | null
  setDrawerOpen: (open: boolean) => void
  setConfigOpen: (open: boolean) => void
  closeDrawer: (reason?: string) => void
  pushReminder: () => void
  setPrefill: (text: string) => void
  openWithPrompt: (prompt: string, label?: string) => void
  askFromCard: (prompt: string, label?: string, summary?: string, reply?: string) => void
  revisePlan: (planId: string, label?: string) => void
  resolvePlanStep: (planId: string, itemId: string, decision: 'confirm' | 'adjust', note?: string) => void
  bootstrap: (userId: string, userName: string) => void
  reset: () => void
  refreshGreeting: () => void
  send: (text: string, label?: string, proactive?: boolean, source?:AgentSource) => void
  runTaskCard: (card:AgentTaskCard) => void
  retryTaskCard: (card:AgentTaskCard) => void
  runInsightCard: (card: InsightCard) => void
  confirm: (id: string, options?: ConfirmOptions) => void
  applyResponse: (res:AgentTurnResponse) => void
}

function toMessage(res:AgentTurnResponse, from: 'me' | 'ai', text: string):AgentMessage {
  return {
    id: uuid(), from, text,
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

function currentAgentName() {
  return useAvatarStore.getState().config.name || '你的数字人'
}

function habitLine(report: BriefingResult) {
  const memories = report?.memories || []
  const preferred = memories.find((item) => /行为画像|每日复盘|方案调整/.test(item.content || '')) || memories[0]
  if (!preferred?.content) return '我会先按实时数据给建议值，再请你确认。'
  const raw = preferred.content.replace(/^(每日复盘\s*\d{4}-\d{2}-\d{2}|行为画像)[:：]\s*/, '')
  const text = raw.length > 36 ? `${raw.slice(0, 36)}…` : raw
  return `我记得：${text}。`
}

export const useAgentStore = create<AgentState>((set, get) => ({
  messages: [{ id: 'welcome', from: 'ai', text: `嗨，我是${currentAgentName()}，以后就是你的工作搭子啦。登录后我会先帮你把权限内的人、场、货摸清楚，有啥想做的直接跟我说；真要动手前，我会再跟你确认。` }],
  insights: [],
  humanState: 'idle',
  thinking: false,
  drawerOpen: false,
  configOpen: false,
  // 模块初始化时会话尚未恢复、拿不到 userId，不能在此加载待确认事项（否则会继承上一账号的数据）。
  // 真正的加载延迟到 bootstrap 拿到 userId 后进行，确保账号隔离校验生效。
  pendingConfirmation: null,
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  setConfigOpen: (configOpen) => set({ configOpen }),
  closeDrawer: (reason) => {
    const pending = get().pendingConfirmation
    if (pending) {
      const latencyMs = Date.now() - pending.createdAt
      const bucket = latencyBucket(latencyMs)
      void trackBehavior('confirmation.dismissed', pending.id, {
        summary: `待确认「${pending.title}」被${reason === 'outside' ? '点击外部关闭' : '主动关闭'}；${latencyLabel(bucket)}；提醒 ${pending.reminders} 次`,
        latencyMs, latencyBucket: bucket, reminders: pending.reminders, reason: reason || 'manual',
      })
    }
    set({ drawerOpen: false })
  },
  pushReminder: () => {
    const pending = get().pendingConfirmation
    if (!pending || get().thinking) return
    const reminders = pending.reminders + 1
    const persona = useAvatarStore.getState().config.persona
    const text = reminderText(persona, pending.title, reminders)
    const next = { ...pending, reminders, lastReminderAt: Date.now() }
    savePending(next)
    set((state) => ({
      messages: [...state.messages, { id: uuid(), from: 'ai' as const, text, source: '主动提醒' }],
      drawerOpen: pending.source === 'home' ? state.drawerOpen : true,
      humanState: pending.source === 'home' ? state.humanState : 'thinking' as const,
      pendingConfirmation: next,
    }))
    const latencyMs = Date.now() - pending.createdAt
    void trackBehavior('confirmation.reminder_shown', pending.id, {
      summary: `第 ${reminders} 次提醒「${pending.title}」；${latencyLabel(latencyBucket(latencyMs))}`,
      reminders, latencyMs, latencyBucket: latencyBucket(latencyMs),
    })
  },
  setPrefill: (prefill) => set({ prefill }),
  openWithPrompt: (prompt, label) => {
    set({ drawerOpen: true, prefill: '' })
    get().send(prompt, label, true, 'digital_human')
  },
  askFromCard: (prompt, label, summary, reply) => {
    void trackBehavior('snapshot.confirmed', undefined, {
      summary: summary || `点击确认「${label || '实时指标'}」`,
      source: 'playbook_card', confirmed: true,
    })
    const avatar = useAvatarStore.getState().config
    const agentName = avatar.name || '你的数字人'
    const persona = avatar.persona || 'playful'
    const localReply = reply || localCardReply(persona, agentName, '实时指标', label || '主指标', '', '权限内实时快照', '当前方案')
    set((state) => ({
      drawerOpen: true,
      prefill: '',
      thinking: false,
      humanState: 'speaking',
      activeTask: undefined,
      messages: [
        ...state.messages,
        { id: uuid(), from: 'me' as const, text: label || prompt, source: '卡片确认' },
        { id: uuid(), from: 'ai' as const, text: localReply, source: '数字人 · 实时核对' },
      ],
    }))
  },
  revisePlan: (planId, label) => {
    const prompt = `[plan-revise:${planId}] 临时调整「${label || '当前方案'}」中的品类、数量、地点或位置参数`
    const homeInline = useUIStore.getState().screen === 'home' && !get().drawerOpen
    set({ drawerOpen: homeInline ? false : true, prefill: '' })
    get().send(prompt, `临时调整方案：${label || '当前方案'}`, !homeInline, homeInline ? 'home' : 'digital_human')
  },
  resolvePlanStep: (planId, itemId, decision, note) => {
    const command = decision === 'confirm'
      ? `[plan-step:${planId}:${itemId}] 确认通过，请按建议继续执行并汇报结果`
      : `[plan-step:${planId}:${itemId}] 调整并执行：${note || ''}`
    const label = decision === 'confirm' ? '确认通过，交由智能助理继续执行' : `调整并执行：${note || '按当前建议参数'}`
    get().send(command, label)
  },
  bootstrap: (userId, userName) => {
    if (!userId || bootstrappedFor === userId) return
    bootstrappedFor = userId
    const generation = bootstrapGeneration
    const account = useUIStore.getState().currentUser
    const history = loadChat(userId)
    const authority:AgentAuthority = {
      level: '最高级指挥权（执行前需人工授权）',
      scope: account?.scope || '',
      allowedLocations: account?.allowedLocations || [],
      allLocations: !!account?.allLocations,
      amountPermission: !!account?.amountPermission,
    }
    // 拿到 userId 后再加载待确认事项，确保 loadPending 的账号隔离校验生效。
    set({
      humanState: 'thinking', authority,
      messages: history.length ? history : get().messages,
      pendingConfirmation: loadPending(userId),
    })
    getBriefing<BriefingResult>()
      .then((report) => {
        if (generation !== bootstrapGeneration) return
        bootstrapRetries.delete(userId)
        bootstrapTimers.delete(userId)
        const persona = useAvatarStore.getState().config.persona || 'playful'
        const agentName = currentAgentName()
        const profileHint = habitLine(report)
        const cards = withinUserScope(report?.taskCards || [])
        const insights = withinUserScope(report?.insights || [])
        const urgent = report?.taskSummary?.urgent ?? cards.filter((c) => c.priority === 'urgent').length
        set({
          insights,
          profileHint,
          authority: report.permission
            ? {
              level: '最高级指挥权（执行前需人工授权）',
              scope: report.permission.scope,
              allowedLocations: report.permission.allowedLocations || [],
              allLocations: !!report.permission.allLocations,
              amountPermission: !!report.permission.amountPermission,
            }
            : get().authority,
          messages: history.length
            ? history.map((m) => m.id === 'welcome' ? { ...m, text: greetingText(persona, agentName, userName, cards.length, urgent, profileHint) } : m)
            : [
              ...get().messages.map((m) => m.id === 'welcome' ? { ...m, text: greetingText(persona, agentName, userName, cards.length, urgent, profileHint) } : m),
              {
                id: uuid(),
                from: 'ai',
                text: cards.length ? deckLeadText(persona, agentName, cards.length, urgent) : formatBriefing(userName, report),
                source: '主动巡检 · 登录自动汇报',
                taskCards: cards.length ? cards : undefined,
              },
            ],
          humanState: 'idle',
        })
      })
      .catch((e) => {
        if (generation !== bootstrapGeneration) return
        console.error('主动汇报加载失败', e)
        set({ humanState: 'error' })
        const attempts = bootstrapRetries.get(userId) || 0
        if (attempts < 2) {
          bootstrapRetries.set(userId, attempts + 1)
          const timer = window.setTimeout(() => {
            bootstrapTimers.delete(userId)
            if (generation !== bootstrapGeneration) return
            bootstrappedFor = ''
            get().bootstrap(userId, userName)
          }, 3000 * (attempts + 1))
          bootstrapTimers.set(userId, timer)
        }
      })
  },
  refreshGreeting: () => {
    const persona = useAvatarStore.getState().config.persona || 'playful'
    const name = useUIStore.getState().currentUser?.name || '你'
    const agentName = currentAgentName()
    const habit = get().profileHint || '我会先按实时数据给建议值，再请你确认。'
    const cards = get().messages.find((m) => m.taskCards?.length)?.taskCards || []
    const urgent = cards.filter((c) => c.priority === 'urgent').length
    set({
      messages: get().messages.map((m) => m.id === 'welcome'
        ? { ...m, text: greetingText(persona, agentName, name, cards.length, urgent, habit) }
        : m),
    })
  },
  reset: () => {
    bootstrapGeneration += 1
    bootstrappedFor = ''
    bootstrapRetries.clear()
    bootstrapTimers.forEach((timer) => window.clearTimeout(timer))
    bootstrapTimers.clear()
    set({
      sessionId: undefined,
      messages: [{ id: 'welcome', from: 'ai', text: `嗨，我是${currentAgentName()}，以后就是你的工作搭子啦。登录后我会先帮你把风险、待办和关键变化理清楚，有啥想做的直接跟我说；真要动手前，我会再跟你确认。` }],
      insights: [],
      profileHint: undefined,
      humanState: 'idle',
      thinking: false,
      drawerOpen: false,
      configOpen: false,
      pendingConfirmation: null,
      activeTask: undefined,
      authority: undefined,
      prefill: '',
    })
    savePending(null)
    clearChat()
  },
  applyResponse: (res) => {
    const previousPending = get().pendingConfirmation
    const samePending = previousPending?.id === res.pendingConfirmation?.id
    const pending = res.pendingConfirmation
      ? {
        id: res.pendingConfirmation.id, title: res.pendingConfirmation.title,
        createdAt: samePending ? previousPending!.createdAt : Date.now(),
        reminders: samePending ? previousPending!.reminders : 0,
        lastReminderAt: samePending ? previousPending!.lastReminderAt : 0,
        stage: res.pendingConfirmation.stage, planId: res.pendingConfirmation.planId,
        source: lastInteractionSource,
      }
      : previousPending
    if (res.pendingConfirmation) savePending(pending)
    const active = get().activeTask
    const homeInline = lastInteractionSource === 'home' && !get().drawerOpen
    set({
      sessionId: res.sessionId,
      humanState: homeInline ? get().humanState : res.humanState,
      drawerOpen: get().drawerOpen,
      pendingConfirmation: pending,
      activeTask: active ? { ...active, status: res.humanState === 'error' ? 'error' : 'done' } : undefined,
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
    })
    if (res.pendingConfirmation) {
      void trackBehavior('confirmation.reminder_shown', res.pendingConfirmation.id, {
        summary: `方案生成后立即提醒「${res.pendingConfirmation.title}」`, reminders: 1, latencyMs: 0, latencyBucket: 'immediate',
      })
    }
  },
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
  send: (text, label, proactive = false, source = 'home') => {
    if (!text.trim() || get().thinking) return
    const effectiveSource = source === 'home' && get().drawerOpen ? 'digital_human' : source
    lastInteractionSource = effectiveSource
    const viaDigitalHuman = effectiveSource === 'digital_human'
    set((state) => ({
      messages: [...state.messages, { id: uuid(), from: 'me', text: label || text }],
      thinking: true,
      humanState: viaDigitalHuman ? 'thinking' : state.humanState,
      drawerOpen: proactive ? true : state.drawerOpen,
      activeTask: proactive ? { label: label || '正在处理任务', startedAt: Date.now(), status: 'running' } : state.activeTask,
    }))
    const generation = bootstrapGeneration
    const stale = () => generation !== bootstrapGeneration
    sendAgentMessage<AgentTurnResponse>(text, get().sessionId, effectiveSource)
      .then((res) => { if (!stale()) get().applyResponse(res) })
      .catch((e) => {
        if (stale()) return
        console.error('智能助理调用失败', e)
        set((state) => ({
          humanState: viaDigitalHuman ? 'error' : state.humanState,
          activeTask: viaDigitalHuman && state.activeTask ? { ...state.activeTask, status: 'error' } : state.activeTask,
        }))
        get().applyResponse({
          sessionId: get().sessionId || uuid(), answer: '智能助理服务暂不可用，请稍后重试。',
          toolCalls: [], plans: [], uiActions: [], humanState: 'error', source: '本地降级',
          ruleVersion: 'v2.3', assumptions: [], synthetic: true,
        })
      })
      .finally(() => {
        if (!stale()) set({ thinking: false })
      })
  },
  confirm: (id, options = {}) => {
    if (get().thinking) return
    const pending = get().pendingConfirmation?.id === id ? get().pendingConfirmation : null
    const latencyMs = pending ? Date.now() - pending.createdAt : 0
    const bucket = latencyBucket(latencyMs)
    const stage = pending?.stage || 'plan'
    const editedCount = Object.keys(options.values || {}).length
    if (stage === 'execute') {
      void trackBehavior('confirmation.executed', id, {
        summary: `用户完成执行前确认「${pending?.title || '确认事项'}」；${latencyLabel(bucket)}；提醒 ${pending?.reminders || 0} 次`,
        latencyMs, latencyBucket: bucket, reminders: pending?.reminders || 0,
      })
    } else {
      void trackBehavior('plan.confirmed', id, {
        summary: `用户${stage === 'revision' ? '确认方案调整' : '确认方案定稿'}「${pending?.title || '确认事项'}」；${latencyLabel(bucket)}；编辑 ${editedCount} 项`,
        latencyMs, latencyBucket: bucket, reminders: pending?.reminders || 0,
        stage, editedCount, acceptSuggestions: !!options.acceptSuggestions,
      })
    }
    savePending(null)
    const viaDigitalHuman = pending?.source !== 'home'
    lastInteractionSource = viaDigitalHuman ? 'digital_human' : 'home'
    set((state) => ({
      thinking: true,
      humanState: viaDigitalHuman ? 'executing' : state.humanState,
      pendingConfirmation: null,
    }))
    confirmAgentAction<AgentTurnResponse>(id, options)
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
          humanState: viaDigitalHuman ? 'error' : state.humanState,
          pendingConfirmation: pending || state.pendingConfirmation,
          messages: [
            ...state.messages,
            { id: uuid(), from: 'ai', text: '授权失败，请重试或检查当前权限。' },
          ],
        }))
        if (pending) savePending(pending)
      })
      .finally(() => set({ thinking: false }))
  },
}))

useAgentStore.subscribe((state, previous) => {
  if (state.messages === previous.messages) return
  const user = useUIStore.getState().currentUser
  if (user) saveChat(user.id, state.messages)
})
