// Reconciles the monitor's list with the engine's own (`$.agent.list()`). Hooks alone miss agents: one resumed by a message
// has no new spawn, and a stop lost while the module was reloading left its card open. Pure, so it is unit-testable.
import type { AgentRecord } from './office'
import { firstLine } from './stats'
import { maskText } from './mask'

export type AgentFact = { id: string; description: string; type: string; status: string; parentId?: string; label?: string; startTime: number; cwd?: string; model?: string; contextWindowSize?: number }

const LIVE = new Set(['pending', 'running', 'waiting'])
const OVER = new Set(['completed', 'failed', 'killed'])
const SPAWN_GRACE_MS = 5_000 // a spawn still resolving has no agentId yet: its hook adds it
const STOP_GRACE_MS = 2_000 // the engine may still say `running` right after a stop
const LOST_MS = 60_000 // silent this long and unknown to the engine: its stop was missed

// `askedAt`: when the facts were asked for; a stop heard since then is newer than they are.
// The same array when nothing changed, so the caller can skip the redraw.
export function syncAgents(list: AgentRecord[], facts: readonly AgentFact[], now: number, askedAt = now): AgentRecord[] {
  const byId = new Map(facts.map(f => [f.id, f]))
  let changed = false
  const put = (a: AgentRecord, p: Partial<AgentRecord>): AgentRecord => { changed = true; return { ...a, ...p } }
  const out = list.map(a => {
    if (!a.agentId || a.workflow) return a // the engine lists no workflow agent
    const f = byId.get(a.agentId)
    if (!f) return a.status === 'working' && now - (a.seenAt ?? a.startedAt) > LOST_MS ? put(a, { status: 'done', endedAt: now }) : a
    let r = a
    if (f.contextWindowSize && f.contextWindowSize !== r.ctxWindow) r = put(r, { ctxWindow: f.contextWindowSize })
    if (LIVE.has(f.status)) {
      if (r.status !== 'working') r = askedAt - (r.endedAt ?? 0) <= (f.status === 'waiting' ? 0 : STOP_GRACE_MS) ? r : put(r, { status: 'working', active: true, endedAt: undefined, endUnknown: undefined, error: undefined, seenAt: now })
      else if (f.status === 'waiting' && now - (r.seenAt ?? 0) > LOST_MS) r = put(r, { seenAt: now }) // held by its own children, not stalled
    } else if (OVER.has(f.status) && r.status === 'working') {
      r = put(r, f.status === 'failed' ? { status: 'error', endedAt: now, error: r.error ?? 'falha' } : { status: 'done', endedAt: now })
    }
    return r
  })
  const known = new Set(list.map(a => a.agentId))
  const resolving = new Set(list.filter(a => !a.agentId && a.status === 'working').map(a => a.description))
  const missing = facts.filter(f => LIVE.has(f.status) && !known.has(f.id) && now - f.startTime > SPAWN_GRACE_MS && !resolving.has(maskText(f.description)))
  if (!missing.length) return changed ? out : list
  const added = missing.map((f): AgentRecord => ({
    id: `agent-${f.id}`, agentId: f.id, parentAgentId: f.parentId, description: maskText(f.description), prompt: firstLine(maskText(f.label ?? ''), 300),
    subagentType: f.type, status: 'working', active: true, startedAt: f.startTime, seenAt: now, cwd: f.cwd, model: f.model, ctxWindow: f.contextWindowSize,
  }))
  return [...out, ...added].sort((a, b) => a.startedAt - b.startedAt) // a parent must come before its children (buildGraph)
}
