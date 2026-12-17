export type LatencyBucket = 'immediate' | 'minutes' | 'later'

export function latencyBucket(latencyMs: number): LatencyBucket {
  if (latencyMs < 60_000) return 'immediate'
  if (latencyMs < 10 * 60_000) return 'minutes'
  return 'later'
}

export function latencyLabel(bucket: LatencyBucket) {
  return bucket === 'immediate' ? '立即执行' : bucket === 'minutes' ? '数分钟后执行' : '较久后执行'
}

export function reminderText(persona: string | undefined, title: string, reminders: number) {
  const map: Record<string, string[]> = {
    professional: [
      `有个需要你确认的事项：「${title}」。方案已备好，确认后我即可继续。`,
      `再次提醒：「${title}」仍在等待你的授权。当前步骤不会自动执行。`,
      `「${title}」已等待较久，我保留了完整上下文，随时可以继续。`,
    ],
    warm: [
      `提醒你一下呀，「${title}」还差你点个头，我这边已经准备好了～`,
      `「${title}」还在等你哦，不急，但确认后我就能接着做啦。`,
      `我一直记着「${title}」呢，你方便的时候给我一个确认就好～`,
    ],
    playful: [
      `叮～「${title}」在小本本上等你盖章，盖完我就开工！`,
      `再次敲门：「${title}」还等你一句话，我不动写操作哦。`,
      `「${title}」等得有点久啦，我乖乖留着上下文，不会乱来～`,
    ],
    witty: [
      `报告：「${title}」卡在最后一道授权门，钥匙在你手里。`,
      `二次播报：「${title}」仍未授权，我继续保持待命。`,
      `「${title}」已进入长时间观察期，我仍在岗，随时接令。`,
    ],
  }
  const list = map[persona || 'playful'] || map.playful
  return list[Math.min(reminders, list.length - 1)]
}
