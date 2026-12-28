// Pure helpers of the monitor: command parsing and redraw timing. No engine APIs here, so it is unit-testable.
import type { ToolStep, Usage } from './run-model'
import { SPIN_FRAME_MS, frameIntervalMs } from './motion'
export type Status = 'working' | 'done' | 'error'
// Tipo único (T-002): une o antigo OfficeAgent (types/index.d.ts) e o AgentLike.
export type AgentRecord = {
  id: string
  agentId?: string
  endUnknown?: boolean // workflow agent that never got an agentId: its SubagentStop cannot be matched, so the end is unknown (state: stopped)
  parentAgentId?: string
  description: string
  subagentType?: string
  status: Status
  startedAt: number
  endedAt?: number
  active?: boolean // false until the agent makes its first tool call (pending); undefined = unknown, treated as running
  error?: string // failure message (quota errors become attention items)
  seenAt?: number // last activity (tool call / spawn); drives the "attention" state
  prompt?: string
  model?: string // from the Agent call when the description prefix has none
  effort?: string
  local?: number // local tool calls (Read/Edit/Grep...)
  mcp?: Record<string, number> // MCP calls by server
  web?: Record<string, number> // external calls by tool/command
  files?: string[] // files edited/written
  cwd?: string // directory the agent runs in (spawn cwd, worktree path)
  tool?: string // tool in use now (label only, never arguments)
  recent?: string[] // last 3 distinct actions
  shot?: { host?: string; has?: boolean } // browser screenshot facts; the picture bytes live only in memory, never here
  isolated?: boolean // spawned with isolation: worktree; cwd unknown until a result/file path reveals it
  git?: { branch?: string; worktree?: string; repo?: string } // resolved from cwd, never stored
  todos?: { id?: string; content: string; status: 'pending' | 'in_progress' | 'completed' }[]
  steps?: ToolStep[] // finished tool calls in start order, memory only (T-003), capped by capture.MAX_STEPS
  droppedSteps?: number // steps dropped past the cap
  usage?: Usage // tokens from turn.step; undefined = unknown, never zero
  ctxTokens?: number // tokens its last response was answered over
  ctxWindow?: number // context window of its model, from $.agent.list()
  workflow?: { runId: string; agentIndex: number } // from the agent.spawn event of a workflow script's agent() (probe 2026-11-05, ADR 0002); no phase, round or name
}
export type AgentLike = AgentRecord // alias provisório até as telas migrarem

export type Sub = 'start' | 'stop' | 'toggle' | 'help' | 'collapse' | 'expand' | 'status' | 'reset'

// /office start|star|open -> start ; stop|close|fechar -> stop ; bare -> toggle
export function parseSub(args: string): Sub {
  const w = (args || '').trim().toLowerCase().split(/\s+/)[0] ?? ''
  if (w === '') return 'toggle'
  if (['start', 'star', 'open', 'abrir', 'iniciar'].includes(w)) return 'start'
  if (['stop', 'close', 'fechar', 'parar'].includes(w)) return 'stop'
  if (['collapse', 'recolher', 'colapsar'].includes(w)) return 'collapse'
  if (['expand', 'expandir'].includes(w)) return 'expand'
  if (['status', 'estado'].includes(w)) return 'status'
  if (['reset', 'resetar'].includes(w)) return 'reset'
  return 'help'
}

// ---------- timing ----------
export const FRAME_MS = SPIN_FRAME_MS // connector pulse + border breath, 6 fps (T-014), only while something runs
export const TICK_MS = 1000 // clocks (elapsed) while something is open but not running

export const isRunning = (agents: AgentLike[]): boolean => agents.some(a => a.status === 'working')

// Pulse frame: moves only while an agent runs; otherwise it is frozen at 0.
export function frameFor(agents: AgentLike[], now: number): number {
  return isRunning(agents) ? Math.floor(now / FRAME_MS) : 0
}

export const HIDE_AFTER_MS = 30_000 // finished agents leave the map this long after they end
export const FAIL_HIDE_MS = 120_000 // failed cards leave this long after their failure (node.end), unless dismissed first

// Finished agent still on screen, waiting for its hide deadline: keep the clock ticking.
export const hasPendingHide = (agents: AgentLike[], now: number): boolean =>
  agents.some(a => a.status !== 'working' && a.endedAt !== undefined && now - a.endedAt <= HIDE_AFTER_MS)

// Generation counter for the redraw timer: schedule() awaits state before it arms a timer, so two overlapping
// calls could both arm one and the first was never cancelled (timers multiplied while agents ran). Only the
// newest generation may arm the timer.
export function ticker(): { next: () => number; current: (g: number) => boolean } {
  let gen = 0
  return { next: () => ++gen, current: g => g === gen }
}

// Next redraw delay; undefined = nothing is open, no timer needed.
export const COMPACT_FRAME_MS = SPIN_FRAME_MS // compact view: 6 fps too (T-014 AC-045)
export function nextDelay(agents: AgentLike[], now: number = Date.now(), opts?: { reducedMotion?: boolean; compact?: boolean }): number | undefined {
  if (isRunning(agents)) return frameIntervalMs({ running: true, reduced: opts?.reducedMotion, compact: opts?.compact })
  // a failed card leaves FAIL_HIDE_MS after its end: wake the render at that moment, with no user input needed
  const fail = agents.filter(a => a.status === 'error' && a.endedAt !== undefined).map(a => a.endedAt! + FAIL_HIDE_MS - now).filter(ms => ms > 0)
  const due = fail.length ? Math.min(...fail) : undefined
  if (hasPendingHide(agents, now)) return due === undefined ? TICK_MS : Math.min(TICK_MS, due)
  return due
}

// Columns of the pane body: the pane's own (`bodyColumns`), not the whole surface's viewport.
export function paneWidth(props?: { bodyColumns?: number }, viewport?: { columns?: number }): number {
  return props?.bodyColumns || viewport?.columns || 80
}

// Rows the pane body may take: the pane's own (`bodyRows`, the room the engine gives) or the whole viewport. The cards view
// measures its own chrome (header, tabs, banners, footer) against it, so it fills the room exactly (B1).
// scroll.bodyRows is what the host really shows (an inline pane on a 24-row terminal gets 6); viewport.rows is the whole terminal
export function paneBodyLines(props?: { bodyRows?: number; scroll?: { bodyRows?: number } }, viewport?: { rows?: number }): number {
  return props?.bodyRows || props?.scroll?.bodyRows || viewport?.rows || 30
}

// Pause between redraws: at least the asked interval, and at least 4x what the last draw took, so drawing never takes
// more than about a fifth of the time however many agents run.
export const drawGap = (wantMs: number, lastDrawMs: number): number => Math.max(wantMs, lastDrawMs * 4)

// What is saved for a hot reload: the timeline keeps its last steps only, so a save stays small.
export const SAVED_STEPS = 20
export const slim = <T extends AgentRecord>(list: T[]): T[] =>
  list.map(a => (a.steps && a.steps.length > SAVED_STEPS ? { ...a, steps: a.steps.slice(-SAVED_STEPS), droppedSteps: (a.droppedSteps ?? 0) + a.steps.length - SAVED_STEPS } : a))
