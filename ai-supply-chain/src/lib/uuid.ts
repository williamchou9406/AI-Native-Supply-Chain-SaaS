/**
 * 安全生成 UUID：crypto.randomUUID 仅在安全上下文（HTTPS / localhost）可用，
 * 局域网 HTTP 访问时不可用。此处做能力探测并回退到本地实现，保证任何访问方式都不崩溃。
 */
export function uuid(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') {
    try { return c.randomUUID() } catch { /* 不安全上下文下抛错，走回退 */ }
  }
  // RFC4122 v4 回退实现
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0
    const v = ch === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}
