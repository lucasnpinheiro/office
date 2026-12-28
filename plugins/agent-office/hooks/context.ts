// Context-window use per session (the main one and each agent). Display only: a high value warns, it never stops anything.
export const CTX_WARN = 50 // above: warning
export const CTX_CRIT = 75 // above: critical
export type CtxLevel = 'ok' | 'warn' | 'crit'
export const ctxLevel = (pct: number): CtxLevel => (pct > CTX_CRIT ? 'crit' : pct > CTX_WARN ? 'warn' : 'ok')

const count = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

// Whole percent of the window in use; undefined when either side is unknown (never an invented number).
export const ctxPct = (tokens: unknown, window: unknown): number | undefined =>
  count(tokens) && count(window) && window > 0 ? Math.min(100, Math.round((tokens / window) * 100)) : undefined

// Tokens one response was answered over: uncached + cache-written + cache-read, the same sum the status line uses.
export function ctxTokensOf(res: unknown): number | undefined {
  const u = (res as { usage?: Record<string, unknown> | null } | undefined)?.usage
  const parts = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].map(k => u?.[k])
  return parts.every(count) ? (parts as number[]).reduce((n, v) => n + v, 0) : undefined
}

export const ctxText = (pct: number): string => `${ctxLevel(pct) === 'ok' ? '' : '▲ '}ctx ${pct}%`

const MAX_NAMES = 6
// Warning rows, critical first: "▲ Contexto crítico (>75%): main 81% · IMPL-3 77%".
export function ctxWarnings(items: { name: string; pct?: number }[]): { level: 'warn' | 'crit'; text: string }[] {
  return (['crit', 'warn'] as const).flatMap(level => {
    const xs = items.filter((x): x is { name: string; pct: number } => x.pct !== undefined && ctxLevel(x.pct) === level).sort((a, b) => b.pct - a.pct)
    return xs.length ? [{ level, text: `▲ Contexto ${level === 'crit' ? `crítico (>${CTX_CRIT}%)` : `alto (>${CTX_WARN}%)`}: ${xs.slice(0, MAX_NAMES).map(x => `${x.name} ${x.pct}%`).join(' · ')}${xs.length > MAX_NAMES ? ` · +${xs.length - MAX_NAMES}` : ''}` }] : []
  })
}
