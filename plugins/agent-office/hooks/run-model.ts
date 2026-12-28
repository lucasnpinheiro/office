// Run model: pure graph, progress and the RunModel the renderers read. No engine APIs, no clock, no I/O:
// the caller passes `now`. Extracted from monitor.ts (T-002); monitor.ts re-exports it until the views migrate.
import { maskText } from './mask'
import { ctxPct } from './context'
import { estimateCostUsd } from './price'
import { parseDescription, modelLabel, EFFORT_DISPLAY } from './persona'
import type { AgentRecord } from './office'
import type { GitInfo } from './git'
import { HIDE_AFTER_MS, FAIL_HIDE_MS } from './office'
export { FAIL_HIDE_MS }
import type { Capabilities } from './capabilities'

export const MAX_DEPTH = 50
// Quota / rate-limit failures are not agent bugs: they surface as attention items, not failures.
// "429" only as an HTTP status (start of text, after error/status/http), "credit" only as a balance: a stray line
// number or a form field named "credit card" is not a quota failure.
export const isQuotaError = (t?: string): boolean =>
  !!t && /quota|rate.?limit|usage limit|too many requests|overloaded|(?:^|\b(?:error|status|http|code)\W{0,3})429\b|\bhttp\/\d(?:\.\d)?\s+429\b|credit balance|out of credits|insufficient credit/i.test(t)
export const ATTENTION_AFTER_MS = 10 * 60 * 1000

export type State = 'pending' | 'running' | 'done' | 'attention' | 'inactive' | 'failed'
export type Kind = 'session' | 'agent' | 'task'

export type Node = {
  id: string
  parentId: string
  name: string
  persona: string
  model: string
  effort?: string
  git?: GitInfo
  shot?: { host?: string; has?: boolean }
  tool?: string // only while the card runs
  recent?: string[]
  workflow?: string // runId of the workflow run this agent belongs to (WfAgent workflow data); no name is given by the engine
  kind: Kind
  state: State
  depth: number
  start?: number
  end?: number
  children: Node[]
  dependsOn: string[]
  error?: string
  ctx?: number // context window in use, whole percent; undefined = unknown
}

export type Graph = { root: Node; nodes: Map<string, Node> }

const EFFORT_KEY: Record<string, string> = { low: 'low', medium: 'medium', high: 'high', xhigh: 'high', max: 'high' }
const firstWords = (s?: string): string => (s ?? '').trim().split('\n')[0]!.slice(0, 60)

export type ToolNote = { tool?: string; recent?: string[]; ctx?: number }
const isFinal = (s: State) => s === 'done' || s === 'failed' || s === 'inactive'
// Still in progress: running, or attention without an end (stale). An ended quota error is attention but over.
export const isOpenNode = (n: { state: State; end?: number }): boolean => n.state === 'running' || (n.state === 'attention' && n.end === undefined)
// Any descendant (agent or task) still running: a done ancestor of it is 'awaiting children'.
export const hasRunningDescendant = (n: Node): boolean => n.children.some(c => c.state === 'running' || hasRunningDescendant(c))

const todoState = (s: string): State => (s === 'in_progress' ? 'running' : s === 'completed' ? 'done' : 'pending')

// Walk up while the parent is already at MAX_DEPTH so a child stays within the limit.
function clampParent(g: Graph, p: Node): Node {
  let cur = p
  while (cur.depth >= MAX_DEPTH && cur.parentId) {
    const up = g.nodes.get(cur.parentId)
    if (!up) break
    cur = up
  }
  return cur
}

const TIER_FALLBACK: Record<string, { model: string }> = { rapido: { model: 'haiku' }, padrao: { model: 'sonnet' }, profundo: { model: 'opus' } }

// agents (spawn order) -> session root -> agents -> TodoWrite tasks. Nothing is invented:
// state comes from status/endedAt/seenAt, tasks from the agent's own todos.
// Unique display names: duplicates get " #n" (REQ-605: one rule for every tab).
export function uniqueNames(g: Graph): Map<string, string> {
  const seen = new Map<string, number>(), tot = new Map<string, number>()
  for (const n of g.nodes.values()) tot.set(n.name, (tot.get(n.name) ?? 0) + 1)
  const out = new Map<string, string>()
  for (const n of g.nodes.values()) {
    const k = (seen.get(n.name) ?? 0) + 1; seen.set(n.name, k)
    out.set(n.id, (tot.get(n.name) ?? 1) > 1 ? `${n.name} #${k}` : n.name)
  }
  return out
}

// Every view builds the graph several times per draw and masking is the costly part: same text, same answer.
// Keyed by text that is already masked when it is stored; emptied when full so it never grows with the session.
const maskMemo = new Map<string, string>()
const maskName = (t: string): string => {
  let m = maskMemo.get(t)
  if (m === undefined) {
    if (maskMemo.size >= 5000) maskMemo.clear()
    maskMemo.set(t, m = maskText(t))
  }
  return m
}

export function buildGraph(agents: readonly AgentRecord[], now: number, sessionGit?: GitInfo, sessionTool?: ToolNote): Graph {
  const root: Node = {
    id: 'session', parentId: '', name: 'Orquestrador', persona: '🧭 Squad Leader', model: 'Opus', effort: 'baixo', kind: 'session',
    state: 'running', depth: 0, children: [], dependsOn: [], git: sessionGit, tool: sessionTool?.tool, recent: sessionTool?.recent, ctx: sessionTool?.ctx,
  }
  const g: Graph = { root, nodes: new Map([[root.id, root]]) }
  const byAgentId = new Map<string, Node>()
  for (const a of agents) {
    const p = parseDescription(a.description)
    const caller = (a.parentAgentId && byAgentId.get(a.parentAgentId)) || root
    const parent = clampParent(g, caller)
    const stale = a.status === 'working' && a.active !== false && now - (a.seenAt ?? a.startedAt) > ATTENTION_AFTER_MS // queued (active false) never stalls
    // tier agents (rapido/padrao/profundo) say their model and default effort in subagent_type when the description has no prefix
    const tier = TIER_FALLBACK[(a.subagentType ?? '').replace(/^.*:/, '').toLowerCase()]
    const model = p.model ?? a.model ?? tier?.model
    const effort = p.effort ?? (a.effort ? EFFORT_KEY[a.effort.toLowerCase()] : undefined) ?? (tier ? 'low' : undefined)
    // no label in the description: fall back to the first prompt line, then the persona
    const label = p.label || firstWords(a.prompt) || p.persona.name
    const n: Node = {
      id: a.id, parentId: parent.id, name: maskName(label),
      persona: p.persona.name, model: model ? modelLabel(model) : '', effort: effort ? EFFORT_DISPLAY[effort]?.label : undefined, kind: 'agent', git: a.git,
      state: a.status === 'error' ? (isQuotaError(a.error) ? 'attention' : 'failed') : a.status === 'done' ? (a.endUnknown ? 'inactive' : 'done') : stale ? 'attention' : a.active === false ? 'pending' : 'running',
      depth: parent.depth + 1, start: a.startedAt, end: a.endedAt, children: [], dependsOn: [], ctx: ctxPct(a.ctxTokens, a.ctxWindow),
      workflow: typeof a.workflow?.runId === 'string' && a.workflow.runId.trim() ? a.workflow.runId : undefined,
    }
    if (a.status === 'error') n.error = a.error || 'falha'
    if (n.state === 'running' || n.state === 'attention') { n.tool = a.tool; n.recent = a.recent; n.shot = a.shot }
    parent.children.push(n)
    g.nodes.set(n.id, n)
    if (a.agentId) byAgentId.set(a.agentId, n)
    let prev = ''
    ;(a.todos ?? []).forEach((t, i) => {
      const tp = clampParent(g, n)
      const id = `${n.id}#${i}`
      const task: Node = {
        id, parentId: tp.id, name: maskName(t.content), persona: n.persona, model: n.model, effort: n.effort, kind: 'task',
        state: todoState(t.status), depth: tp.depth + 1, children: [], dependsOn: prev ? [prev] : [],
      }
      tp.children.push(task)
      g.nodes.set(id, task)
      prev = id
    })
  }
  // design legend: one top-level agent keeps the Orquestrador root; two or more get a "Claude Code" root above them
  if (root.children.filter(k => k.kind === 'agent').length >= 2) root.name = 'Claude Code'
  const starts = [...g.nodes.values()].filter(n => n.kind !== 'session' && n.start !== undefined && Number.isFinite(n.start)).map(n => n.start!)
  if (starts.length) root.start = Math.min(...starts)
  // the orchestrator is done once every agent is final, the same count the header shows (B5): its card and time stop at the last end
  const agentNodes = [...g.nodes.values()].filter(n => n.kind === 'agent')
  if (agentNodes.length && agentNodes.every(n => isFinal(n.state))) { root.state = 'done'; root.end = Math.max(...agentNodes.map(n => n.end ?? 0)) }
  return g
}

function leafCounts(n: Node): [number, number] {
  let done = 0, total = 0
  for (const c of n.children) {
    if (c.children.length === 0 && c.kind !== 'session') {
      total++
      if (c.state === 'done') done++
    }
    const [d, t] = leafCounts(c)
    done += d
    total += t
    // an unfinished agent whose own subtree is all done is still one unit of work left
    if (c.kind === 'agent' && c.children.length > 0 && !isFinal(c.state) && d === t) total++
  }
  return [done, total]
}

// Done ratio; undefined when there is no evidence (no leaves).
export function progressOf(n: Node): number | undefined {
  if (n.kind === 'task') return n.state === 'done' ? 1 : 0
  if (n.kind === 'agent' && n.children.length === 0) return n.state === 'done' ? 1 : 0
  const [d, t] = leafCounts(n)
  return t === 0 ? undefined : d / t
}

export const overallProgress = (g: Graph): number | undefined => progressOf(g.root)

export function durationOf(n: Node, now: number): number {
  if (n.start === undefined) return 0
  const d = (n.end ?? now) - n.start
  return d > 0 ? d : 0
}

// Earliest start to now, or to the last end once every agent/task is final.
export function elapsedOf(g: Graph, now: number): number {
  const ns = [...g.nodes.values()].filter(n => n.kind !== 'session')
  const first = Math.min(...ns.filter(n => n.start !== undefined).map(n => n.start!))
  if (!Number.isFinite(first)) return 0
  const allFinal = ns.length > 0 && ns.every(n => isFinal(n.state) || (n.state === 'attention' && n.end !== undefined))
  const last = Math.max(0, ...ns.map(n => n.end ?? 0))
  const end = allFinal && last > 0 ? last : now
  return Math.max(0, end - first)
}

// ETA (AC-030, T-009). Conservative: undefined unless exactly one KNOWN model has >= ETA_MIN_SAMPLES finished agents AND every
// open (pending/running) agent is of that same model: an open agent of another or unknown model would run at a pace the samples
// say nothing about, so the whole forecast is dropped (PR 19 finding) instead of ignoring it.
// remaining = agents of THAT model still pending/running (tasks are not counted; an agent whose
// delegate is still open is not counted twice). Parallelism comes only from the observed overlap of the finished
// samples (max simultaneous): ETA = mean x ceil(remaining / concurrency). No overlap seen = sequential, the slower promise.
export const ETA_MIN_SAMPLES = 3
const maxOverlap = (spans: [number, number][]): number => {
  const ev = spans.flatMap(([s, e]) => [[s, 1], [e, -1]] as [number, number][]).sort((a, b) => a[0] - b[0] || a[1] - b[1]) // end before start at a tie
  let cur = 0, max = 0
  for (const [, d] of ev) { cur += d; max = Math.max(max, cur) }
  return Math.max(1, max)
}
export function etaOf(g: Graph): number | undefined {
  const spans = new Map<string, [number, number][]>()
  const open: Node[] = []
  for (const n of g.nodes.values()) {
    if (n.kind !== 'agent') continue
    if (n.state === 'pending' || n.state === 'running') open.push(n)
    else if (!n.model) continue // an unknown model can never be a sample of "the same model"
    else if (n.state === 'done' && n.start !== undefined && n.end !== undefined && n.end > n.start) spans.set(n.model, [...(spans.get(n.model) ?? []), [n.start, n.end]])
  }
  const ok = [...spans].filter(([, xs]) => xs.length >= ETA_MIN_SAMPLES)
  if (ok.length !== 1) return undefined
  const [model, xs] = ok[0]!
  if (open.some(n => n.model !== model)) return undefined // different or unknown model still open
  const remaining = open.filter(n => n.model === model && !n.children.some(c => c.kind === 'agent' && (c.state === 'pending' || c.state === 'running'))).length
  if (remaining === 0) return undefined
  const mean = xs.reduce((s, [a, b]) => s + (b - a), 0) / xs.length
  return mean * Math.ceil(remaining / maxOverlap(xs))
}

// Concluído agents leave the map HIDE_AFTER_MS after they end (tasks go with them), unless a child agent is still visible; failed ones leave after FAIL_HIDE_MS.
// Dismissed alerts are keyed id:state:end, so a node that fails again (new end time) comes back.
export const dismissKey = (n: { id: string; state: string; end?: number }) => `${n.id}:${n.state}:${n.end ?? ''}`
export function hiddenIds(g: Graph, now: number, dismissed: Set<string> = new Set()): Set<string> {
  const hidden = new Set<string>()
  const visit = (n: Node): boolean => { // true = stays visible
    const kids = n.children.filter(k => k.kind === 'agent').map(visit)
    if (n.kind !== 'agent') return true
    // failed: gone at once when dismissed, else FAIL_HIDE_MS after its end (a retry that fails again has a new end, so it restarts)
    // a dismissed alert (failed or attention) leaves every view at once; attention is never auto-hidden, only a manual dismiss removes it
    if ((n.state === 'failed' || n.state === 'attention') && dismissed.has(dismissKey(n)) || (n.state === 'failed' && n.end !== undefined && now - n.end >= FAIL_HIDE_MS)) { hidden.add(n.id); return kids.some(Boolean) }
    const expired = n.state === 'done' && // Precisa de você is never auto-removed; failed ones leave by the rule above
       n.end !== undefined && now - n.end > HIDE_AFTER_MS
    const vis = !expired || kids.some(Boolean)
    if (!vis) hidden.add(n.id)
    return vis
  }
  visit(g.root)
  return hidden
}

// Agents that left the screen leave the list too: an ended agent costs nothing once it is gone. One that still has a visible
// descendant stays, since the tree hangs from it, and so does the one whose detail is `open`. The same array when there is nothing to drop.
export function dropGone<T extends AgentRecord>(list: T[], now: number, dismissed?: Set<string>, open?: string): T[] {
  if (!list.some(a => a.status !== 'working')) return list
  const g = buildGraph(list, now), hid = hiddenIds(g, now, dismissed)
  const shown = (n: Node): boolean => n.children.some(k => k.kind === 'agent' && (!hid.has(k.id) || shown(k)))
  const out = list.filter(a => a.status === 'working' || a.id === open || !hid.has(a.id) || shown(g.nodes.get(a.id)!))
  return out.length === list.length ? list : out
}

export const maxDepthOf = (g: Graph): number => Math.max(0, ...[...g.nodes.values()].map(n => n.depth))

// ---------- RunModel (contrato em spec/04-contracts.md) ----------
export type RunState = 'queued' | 'running' | 'needs-you' | 'stalled' | 'paused' | 'failed' | 'done' | 'stopped'
export type { Surface, CapabilityKey, Verdict, Capabilities } from './capabilities'

export type ToolStep = { id: string; tool: string; label: string; startedAt: number; durationMs?: number; ok?: boolean; io?: { input: string; output?: string } }
export type Usage = { tokens?: number; costUsd?: number }
export type PendingDecision = { toolUseId: string; agentId?: string; tool: string; label: string; reason?: string; phase: 'pending' | 'sending' | 'rejected'; message?: string }

export type RunNode = {
  id: string; parentId?: string; name: string; persona?: string; model?: string; effort?: string
  state: RunState
  worktree?: { path: string; branch?: string; ahead?: number; files?: number }
  startedAt?: number; endedAt?: number
  steps: ToolStep[]; droppedSteps: number
  usage: Usage
  promptMasked?: string; error?: string
  total?: { done: number; of: number }
  pending?: PendingDecision
}
// The engine gives a workflow's agents only `runId` and `agentIndex` (agent.spawn, probe 2026-11-05, ADR 0002): no name, round or phases.
export type WorkflowRun = { runId: string; agentIds: string[] } // agentIds in agentIndex order
export type RunModel = {
  nodes: RunNode[]; roots: string[]
  attention: string[]
  workflows?: WorkflowRun[]
  totals: { running: number; done: number; of: number; tokens?: number; costUsd?: number; partial: boolean }
  etaMs?: number
  caps: Capabilities
}

export const RUN_STATE: Record<State, RunState> = { pending: 'queued', running: 'running', attention: 'stalled', failed: 'failed', done: 'done', inactive: 'stopped' }

// Lifecycle arrows (flow-rules §3). `tool` is any new activity (it also clears a stall). Pure: no arrow = state unchanged.
export type LifeEvent = 'tool' | 'finish' | 'error' | 'stop' | 'retry' | 'permission' | 'answer' | 'pause' | 'resume' | 'stall'
const LIFE: Partial<Record<RunState, Partial<Record<LifeEvent, RunState>>>> = {
  queued: { tool: 'running' },
  running: { finish: 'done', error: 'failed', stop: 'stopped', permission: 'needs-you', stall: 'stalled' },
  stalled: { tool: 'running', finish: 'done', error: 'failed', stop: 'stopped' },
  failed: { retry: 'running' },
  'needs-you': { answer: 'running', pause: 'paused' },
  paused: { resume: 'running' },
}
export const nextState = (s: RunState, e: LifeEvent): RunState => LIFE[s]?.[e] ?? s
const validTime = (t?: number): number | undefined => (typeof t === 'number' && Number.isFinite(t) ? t : undefined)

// Session tokens = per-agent counts + the main session's own turn.step tokens. Undefined when nothing is known.
// Partial (never presented as complete) when some agent is unknown or the main-session figure is not captured.
const withCost = (u: Usage, model?: string): Usage => (u.costUsd === undefined && estimateCostUsd(model, u.tokens) !== undefined ? { ...u, costUsd: estimateCostUsd(model, u.tokens) } : u)
const sumTokens = (nodes: RunNode[], sessionTokens?: number): { tokens?: number; partial: boolean } => {
  const known = nodes.map(n => n.usage.tokens).filter((t): t is number => t !== undefined)
  if (!known.length && sessionTokens === undefined) return { tokens: undefined, partial: false }
  return { tokens: known.reduce((n, t) => n + t, 0) + (sessionTokens ?? 0), partial: known.length < nodes.length || sessionTokens === undefined }
}

// Pure: same input, same model. A parent missing from the list (e.g. dropped by the 60-entry cap) makes its child a root.
export function buildRunModel(agents: readonly AgentRecord[], now: number, caps: Capabilities, sessionTokens?: number): RunModel {
  const g = buildGraph(agents, now)
  const byId = new Map(agents.map(a => [a.id, a] as const))
  const nodes: RunNode[] = []
  const uniq = uniqueNames(g)
  for (const n of g.nodes.values()) {
    if (n.kind !== 'agent') continue
    const tasks = n.children.filter(c => c.kind === 'task')
    const rec = byId.get(n.id)
    nodes.push({
      id: n.id, parentId: n.parentId && n.parentId !== g.root.id ? n.parentId : undefined, name: uniq.get(n.id) ?? n.name,
      persona: n.persona || undefined, model: n.model || undefined, effort: n.effort,
      state: RUN_STATE[n.state],
      worktree: n.git?.worktree ? { path: n.git.worktree, branch: n.git.branch } : undefined,
      startedAt: validTime(n.start), endedAt: validTime(n.end),
      steps: rec?.steps ?? [], droppedSteps: rec?.droppedSteps ?? 0, usage: withCost(rec?.usage ?? {}, n.model), promptMasked: rec?.prompt, error: n.error, // rec.prompt is stored already masked (mask.ts)
      total: tasks.length ? { done: tasks.filter(c => c.state === 'done').length, of: tasks.length } : undefined,
    })
  }
  const runs = new Map<string, { id: string; i: number }[]>()
  for (const a of agents) {
    if (!a.workflow || typeof a.workflow.runId !== 'string' || !a.workflow.runId.trim() || !nodes.some(n => n.id === a.id)) continue
    runs.set(a.workflow.runId, [...(runs.get(a.workflow.runId) ?? []), { id: a.id, i: a.workflow.agentIndex }])
  }
  const workflows = [...runs].map(([runId, xs]) => ({ runId, agentIds: xs.sort((p, q) => p.i - q.i).map(x => x.id) }))
  return {
    nodes,
    ...(workflows.length ? { workflows } : {}),
    roots: nodes.filter(n => n.parentId === undefined).map(n => n.id),
    attention: [...nodes.filter(n => n.state === 'needs-you'), ...nodes.filter(n => n.state === 'stalled'), ...nodes.filter(n => n.state === 'failed')].map(n => n.id),
    totals: {
      running: nodes.filter(n => n.state === 'running').length, done: nodes.filter(n => n.state === 'done').length, of: nodes.length,
      ...sumTokens(nodes, sessionTokens),
    },
    caps,
  }
}

// The plan limits inside `$.session.usage()`, keyed by window. The engine answers `rateLimits: [{ kind, percentUsed, resetsAt }]`
// (SessionRateLimit); the object shapes are the status line's. Absent or empty = undefined.
export function limitsRawOf(u: unknown): Record<string, unknown> | undefined {
  const o = (u as { rateLimits?: unknown; rate_limits?: unknown; limits?: unknown } | undefined)
  if (Array.isArray(o?.rateLimits)) {
    const xs = (o.rateLimits as { kind?: unknown; percentUsed?: unknown; resetsAt?: unknown }[]).filter(x => typeof x?.kind === 'string')
    return xs.length ? Object.fromEntries(xs.map(x => [x.kind as string, { used_percentage: x.percentUsed, resets_at: Date.parse(String(x.resetsAt)) / 1000 }])) : undefined
  }
  const r = o?.rate_limits ?? o?.limits
  return r && typeof r === 'object' ? r as Record<string, unknown> : undefined
}

// REQ-202/203: header segments from the plan limits (five_hour, seven_day, seven_day_<model>,
// each { used_percentage 0..100, resets_at epoch seconds }). Anything missing or invalid is omitted, never invented nor zero.
export function usageLimits(raw: unknown, now: number): string[] {
  if (!raw || typeof raw !== 'object') return []
  const left = (ms: number, days: boolean): string => {
    const m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60
    const f = (n: number, u: string, rest: string) => (rest ? `${n}${u} ${rest}` : `${n}${u}`)
    return days && d > 0 ? f(d, 'd', h ? `${h}h` : '') : f(Math.floor(m / 60), 'h', mi ? `${mi}m` : '')
  }
  const order = (k: string) => (k === 'five_hour' ? 0 : k === 'seven_day' ? 1 : 2)
  return Object.entries(raw as Record<string, unknown>)
    .filter(([k]) => k === 'five_hour' || k.startsWith('seven_day'))
    .sort(([a], [b]) => order(a) - order(b))
    .flatMap(([k, v]) => {
      const e = v as { used_percentage?: unknown; resets_at?: unknown } | null
      const p = e?.used_percentage
      if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 100) return []
      const label = k === 'five_hour' ? '5h' : k === 'seven_day' ? 'Semana' : `Semana ${k.slice('seven_day_'.length)}`
      const r = e?.resets_at
      const reset = typeof r === 'number' && Number.isFinite(r) && r > 0 ? ` · reinicia em ${left(r * 1000 - now, k !== 'five_hour')}` : ''
      return [`${label} ${Math.round(p)}%${reset}`]
    })
}
