import AgentChatPanel from './AgentChatPanel'

/** 兼容旧入口：不再维护独立会话，统一走智能助理共享会话。 */
export default function AiChatPanel() {
  return <AgentChatPanel />
}
