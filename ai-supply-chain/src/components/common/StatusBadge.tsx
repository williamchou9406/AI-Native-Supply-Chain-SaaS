export type StatusKind = 'ok' | 'warn' | 'bad' | 'info' | 'mute'

export default function StatusBadge({ kind, children }: { kind: StatusKind; children: React.ReactNode }) {
  return <span className={`st ${kind}`}>{children}</span>
}
