import { test, expect } from 'claude-code/testing'
import { ctxLevel, ctxPct, ctxText, ctxTokensOf, ctxWarnings } from './context'
import { onePerAgent, syncAgents } from './sync'
import { dropGone, limitsRawOf, usageLimits } from './run-model'
import { renderCompact, statusText, detectCaps, scrollInfo, wheelTo } from './compact'
import { lineText, lineWidth, strWidth, takeWidth } from './monitor'
import { slim, SAVED_STEPS } from './office'

test('context levels: warning only above 50, critical only above 75', () => {
  expect([50, 51, 75, 76, 100].map(ctxLevel)).toEqual(['ok', 'warn', 'warn', 'crit', 'crit'])
  expect([ctxText(40), ctxText(60)]).toEqual(['ctx 40%', '▲ ctx 60%'])
})
test('context percent is never invented', () => {
  expect(ctxPct(100, 200)).toBe(50)
  expect(ctxPct(undefined, 200)).toBe(undefined)
  expect(ctxPct(100, 0)).toBe(undefined)
  expect(ctxTokensOf({ usage: { input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 9 } })).toBe(6)
  expect(ctxTokensOf({ usage: null })).toBe(undefined)
})
test('warnings: critical first, highest first', () => {
  expect(ctxWarnings([{ name: 'a', pct: 55 }, { name: 'b', pct: 80 }, { name: 'c', pct: 90 }, { name: 'd' }, { name: 'e', pct: 10 }]).map(x => x.text))
    .toEqual(['▲ Contexto crítico (>75%): c 90% · b 80%', '▲ Contexto alto (>50%): a 55%'])
})

const now = 10_000_000
const agent = (o: object = {}): any => ({ id: 't1', agentId: 'a1', description: 'X', status: 'working', active: true, startedAt: now - 120_000, seenAt: now, ...o })
const fact = (o: object = {}): any => ({ id: 'a1', description: 'X', type: 'padrao', status: 'running', startTime: now - 120_000, ...o })
test('sync: nothing to correct gives the same list back', () => {
  const l = [agent()]
  expect(syncAgents(l, [fact()], now)).toBe(l)
})
test('sync: a resumed agent runs again, an ended one stops, a lost one stops', () => {
  expect(syncAgents([agent({ status: 'done', endedAt: now - 90_000 })], [fact()], now)[0]).toMatchObject({ status: 'working', endedAt: undefined })
  expect(syncAgents([agent()], [fact({ status: 'completed' })], now)[0]).toMatchObject({ status: 'done', endedAt: now })
  expect(syncAgents([agent()], [fact({ status: 'failed' })], now)[0]!.status).toBe('error')
  expect(syncAgents([agent({ seenAt: now - 61_000 })], [], now)[0]!.status).toBe('done')
  expect(syncAgents([agent()], [], now)[0]!.status).toBe('working')
})
test('sync: facts older than a stop, or read right after it, never revive the agent', () => {
  const ended = (ago: number) => [agent({ status: 'done', endedAt: now - ago })]
  expect(syncAgents(ended(100), [fact({ status: 'waiting' })], now, now - 200)[0]!.status).toBe('done')
  expect(syncAgents(ended(500), [fact()], now)[0]!.status).toBe('done')
  expect(syncAgents(ended(500), [fact({ status: 'waiting' })], now)[0]!.status).toBe('working')
})
test('sync: ended with a background shell left behind is over; with a child at work it is not', () => {
  const left = fact({ status: 'waiting', taskStatus: 'completed' })
  expect(syncAgents([agent()], [left], now)[0]!.status).toBe('done')
  const over = [agent({ status: 'done', endedAt: now - 9000 })]
  expect(syncAgents(over, [left], now)).toBe(over)
  expect(syncAgents(over, [left, fact({ id: 'k', parentId: 'a1' })], now)[0]!.status).toBe('working')
  expect(syncAgents([], [left, fact({ id: 'k', parentId: 'a1', status: 'idle', taskStatus: 'completed' })], now)).toEqual([])
})
test('sync: a launch that never became an agent leaves the list after a minute; a young one and a workflow one stay', () => {
  const ghost = agent({ id: 'call-1', agentId: undefined, active: false, startedAt: now - 61_000, seenAt: now - 61_000 })
  expect(syncAgents([ghost, agent()], [fact()], now).map(a => a.id)).toEqual(['t1'])
  const young = [{ ...ghost, startedAt: now - 5000, seenAt: now - 5000 }]
  expect(syncAgents(young, [], now)).toBe(young)
  const wf = [{ ...ghost, workflow: { runId: 'r', agentIndex: 0 } }]
  expect(syncAgents(wf, [], now)).toBe(wf)
})
test('sync: an agent resumed by SendMessage keeps one card, its first, under its real parent', () => {
  const first = agent({ status: 'done', endedAt: now - 9000 })
  const again = agent({ id: 'message-1', parentAgentId: 'sender' })
  const out = syncAgents([first, again], [fact()], now)
  expect(out.map(a => [a.id, a.status])).toEqual([['t1', 'working']])
  expect(syncAgents([again], [fact()], now)[0]!.parentAgentId).toBe(undefined) // the first card had already left: the sender is no parent
  const failed = onePerAgent([first, agent({ id: 'message-1', status: 'error', endedAt: now, error: 'limite' })])
  expect(failed.map(a => [a.id, a.status, a.error])).toEqual([['t1', 'error', 'limite']])
  const wf = [agent({ workflow: { runId: 'r', agentIndex: 0 } }), agent({ id: 't2', workflow: { runId: 'r', agentIndex: 1 } })]
  expect(syncAgents(wf, [], now)).toBe(wf)
})
test('dropGone: ended agents leave the list 30 s later, a parent stays while a child is on screen', () => {
  const end = { status: 'done', endedAt: now - 31_000 }
  expect(dropGone([agent(end), agent({ id: 't2', agentId: 'a2' })], now).map(a => a.id)).toEqual(['t2'])
  const tree = [agent(end), agent({ id: 't2', agentId: 'a2', parentAgentId: 'a1' })]
  expect(dropGone(tree, now)).toBe(tree)
  const read = [agent(end)]
  expect(dropGone(read, now, undefined, 't1')).toBe(read) // its detail is open
  const fresh = [agent({ status: 'done', endedAt: now - 1000 })]
  expect(dropGone(fresh, now)).toBe(fresh)
})
test('wheel: one event moves one card row; lists move 3 lines a tick; both stay in range', () => {
  const kept = { ...scrollInfo }
  Object.assign(scrollInfo, { max: 20, units: [0, 8, 16, 20] })
  expect([wheelTo(0, 1), wheelTo(8, 1), wheelTo(8, -1), wheelTo(20, 5), wheelTo(0, -5), wheelTo(0, 5)]).toEqual([8, 16, 0, 20, 0, 16])
  Object.assign(scrollInfo, { max: 20, units: [] })
  expect([wheelTo(0, 1), wheelTo(19, 2), wheelTo(2, -1)]).toEqual([3, 20, 0])
  Object.assign(scrollInfo, kept)
})
test('warnings name six sessions at most', () => {
  expect(ctxWarnings(Array.from({ length: 9 }, (_, i) => ({ name: `n${i}`, pct: 90 })))[0]!.text).toContain('n5 90% · +3')
})
test('sync: an agent never seen is added before its children, masked; a spawn still resolving is not doubled', () => {
  const out = syncAgents([agent({ startedAt: now - 50_000, parentAgentId: 'p' })], [fact(), fact({ id: 'p', description: 'pai token=abc123', startTime: now - 90_000 })], now)
  expect(out.map(a => a.agentId)).toEqual(['p', 'a1'])
  expect(out[0]!.description.includes('abc123')).toBe(false)
  expect(syncAgents([agent({ agentId: undefined })], [fact()], now).length).toBe(1)
})

test('plan limits: the shape the engine really answers', () => {
  const raw = limitsRawOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 62.4, resetsAt: new Date(now + 3_600_000).toISOString() }, { kind: 'seven_day', percentUsed: 10 }] })
  expect(usageLimits(raw, now)).toEqual(['5h 62% · reinicia em 1h', 'Semana 10%'])
  expect(limitsRawOf({ rateLimits: [] })).toBe(undefined)
})

const caps = detectCaps({ TERM: 'xterm-256color', LANG: 'pt_BR.UTF-8' }, { isTTY: true })
const list = [agent({ description: 'IMPL-1', ctxTokens: 160_000, ctxWindow: 200_000 }), agent({ id: 't2', agentId: 'a2', description: 'IMPL-2', ctxTokens: 40_000, ctxWindow: 200_000 })]
const draw = (mode: string, width: number, maxLines?: number) => renderCompact(list, now, { width, caps, mode, query: '', expanded: new Set(), maxCardRows: 4, maxLines, sessionTool: { ctx: 62 } } as any)
test('every tab and width shows the warnings and stays inside the pane', () => {
  for (const mode of ['map', 'tree', 'grouped', 'cards', 'waterfall', 'cost', 'tools']) for (const w of [34, 60, 80, 140]) {
    const out = draw(mode, w), txt = out.map(lineText).join('\n')
    expect(txt).toContain('▲ Contexto crítico')
    expect(txt).toContain('▲ Contexto alto')
    expect(Math.max(...out.map(lineWidth)) <= w).toBe(true)
  }
})
test('each card and row carries its own percent; the status line the highest one', () => {
  for (const mode of ['map', 'cards', 'tree']) {
    const txt = draw(mode, 100).map(lineText).join('\n')
    expect(txt).toContain('▲ ctx 80%')
    expect(txt).toContain('ctx 20%')
  }
  expect(draw('map', 100).map(lineText).join('\n')).toContain('▲ ctx 62%')
  expect(statusText(list, now, false, 62)).toContain('▲ ctx 80%')
  expect(statusText([], now, false, 30).includes('ctx')).toBe(false)
})
test('width fast paths agree with the segmenter', () => {
  for (const [s, w] of [['abc', 3], ['│ ━━ ⎇ é', 8], ['🧭 a', 4], ['⚙️', 2], ['日本', 4], ['e\u0301', 1]] as const) expect([s, strWidth(s)]).toEqual([s, w])
  expect(takeWidth('abcdef', 3)).toBe('abc')
})
test('slim: a saved list keeps the last steps and counts the rest', () => {
  const steps = Array.from({ length: 50 }, (_, i) => ({ id: `${i}`, tool: 'Bash', label: '', startedAt: i }))
  const [a] = slim([agent({ steps })])
  expect([a!.steps!.length, a!.droppedSteps, a!.steps![0]!.id]).toEqual([SAVED_STEPS, 30, '30'])
})
