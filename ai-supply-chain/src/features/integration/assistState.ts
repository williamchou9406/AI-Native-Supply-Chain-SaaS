import type { AssistSuggestion, DraftMappingInput } from '../../api/connectors'

export type AssistPhase = 'idle' | 'planning' | 'paused' | 'awaiting_user'

export interface AssistState {
  phase: AssistPhase
  draft: DraftMappingInput[]
  queue: AssistSuggestion[]
  applied: AssistSuggestion[]
}

export type AssistAction =
  | { type: 'start'; suggestions: AssistSuggestion[] }
  | { type: 'tick' }
  | { type: 'interrupt' }
  | { type: 'settled' }
  | { type: 'resume'; suggestions: AssistSuggestion[] }
  | { type: 'stop' }
  | { type: 'edit'; mapping?: DraftMappingInput; removeExternal?: string }
  | { type: 'replaceDraft'; draft: DraftMappingInput[] }

export function initialAssistState(draft: DraftMappingInput[] = []): AssistState {
  return { phase: 'idle', draft: [...draft], queue: [], applied: [] }
}

function conflicts(draft: DraftMappingInput[], suggestion: AssistSuggestion): boolean {
  return draft.some((item) =>
    item.externalField === suggestion.externalField || item.internalField === suggestion.internalField)
}

function filterQueue(draft: DraftMappingInput[], suggestions: AssistSuggestion[]): AssistSuggestion[] {
  const used = new Set<string>()
  const result: AssistSuggestion[] = []
  for (const suggestion of suggestions) {
    if (conflicts(draft, suggestion)) continue
    if (used.has(suggestion.internalField) || used.has(suggestion.externalField)) continue
    used.add(suggestion.internalField)
    used.add(suggestion.externalField)
    result.push(suggestion)
  }
  return result
}

export function assistReducer(state: AssistState, action: AssistAction): AssistState {
  switch (action.type) {
    case 'start': {
      const queue = filterQueue(state.draft, action.suggestions)
      return {
        ...state,
        queue,
        applied: [],
        phase: queue.length ? 'planning' : 'idle',
      }
    }
    case 'tick': {
      if (state.phase !== 'planning') return state
      let draft = [...state.draft]
      const queue = [...state.queue]
      let applied = [...state.applied]
      let picked: AssistSuggestion | null = null
      while (queue.length) {
        const next = queue.shift()!
        if (conflicts(draft, next)) continue
        draft = [...draft, { externalField: next.externalField, internalField: next.internalField, transform: next.transform }]
        applied = [...applied, next]
        picked = next
        break
      }
      void picked
      return {
        ...state,
        draft,
        queue,
        applied,
        phase: queue.length ? 'planning' : 'idle',
      }
    }
    case 'interrupt':
      return state.phase === 'planning' ? { ...state, phase: 'paused' } : state
    case 'settled':
      return state.phase === 'paused' ? { ...state, phase: 'awaiting_user' } : state
    case 'resume': {
      const queue = filterQueue(state.draft, action.suggestions)
      return {
        ...state,
        queue,
        phase: queue.length ? 'planning' : 'idle',
      }
    }
    case 'stop':
      return { ...state, queue: [], phase: 'idle' }
    case 'edit': {
      let draft = [...state.draft]
      if (action.removeExternal) {
        draft = draft.filter((item) => item.externalField !== action.removeExternal)
      }
      if (action.mapping && action.mapping.externalField && action.mapping.internalField) {
        draft = draft.filter((item) =>
          item.externalField !== action.mapping!.externalField && item.internalField !== action.mapping!.internalField)
        draft = [...draft, { ...action.mapping }]
      }
      const phase: AssistPhase = state.phase === 'planning' ? 'paused' : state.phase
      return { ...state, draft, phase }
    }
    case 'replaceDraft':
      return { ...state, draft: [...action.draft] }
    default:
      return state
  }
}
