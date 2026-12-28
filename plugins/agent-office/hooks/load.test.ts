import { test, expect } from 'claude-code/testing'

const pane = ($: any) => $.ui.mount({ plugin: 'agent-office', surface: 'terminal', component: 'Pane', requestId: 'agent-office', props: { bodyColumns: 80, bodyRows: 60 }, viewport: { columns: 80, rows: 60 } })
const textOf = async (ui: any): Promise<string> => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' ')
function engine(on: any, o: { agents?: () => any[]; cwd?: () => string } = {}) {
  let n = 0
  on('command.register', async () => ({ value: undefined }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.open', async () => ({ value: { isPlaced: true } }))
  on('ui.focus', async () => ({ value: {} }))
  on('ui.panes', async () => ({ value: [{ id: 'agent-office', title: 'Office', isPlaced: true }] }))
  on('ui.status', async () => ({ value: {} }))
  on('clock.sleep', async (_$: any, e: any) => { await new Promise<void>(r => (globalThis as any).setTimeout(r, e.ms)); return { value: undefined } })
  on('session.cwd', async () => ({ value: '/work/meuapp' }))
  on('session.id', async () => ({ value: 'abcdef123' }))
  on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200000, tokens: 124000, percent: 62 }, rateLimits: [] } }))
  on('agent.list', async () => ({ value: o.agents?.() ?? [] }))
  on('agent.spawn', async () => ({ model: 'sonnet', agentId: `ag-${++n}` }))
  on('tool.call', async () => ({ result: 'ok', text: 'ok' }))
}

// The session that blanked the pane had 24+ agents and hundreds of tool calls. Before the fix this did not end in 50 s.
test('40 busy agents: 400 parallel tool calls and a draw stay cheap', { timeoutMs: 20000 }, async ($: any, on: any) => {
  engine(on)
  await $.session.start({ cwd: '/work/meuapp', source: 'startup' })
  for (let i = 0; i < 40; i++) await $.agent.spawn({ tool_use_id: `t${i}`, description: `🧭 Squad Leader · 🎼 Sonnet · 🟡 médio: IMPL-${i}, bateria`, prompt: 'x', subagentType: 'padrao' })
  const t = Date.now()
  await Promise.all(Array.from({ length: 40 }, async (_, i) => { for (let k = 0; k < 10; k++) await $.tool.call({ tool: 'Bash', command: 'ls', description: `step ${k}`, agentId: `ag-${i + 1}`, tool_use_id: `c${i}-${k}` }) }))
  const txt = await textOf(await pane($))
  expect(Date.now() - t < 5000).toBe(true)
  expect(txt).toContain('40 rodando')
  expect(txt).toContain('▲ Contexto alto (>50%): main 62%')
})

test('an agent the hooks never announced is listed from the engine', async ($: any, on: any) => {
  engine(on, { agents: () => [{ id: 'zz', description: 'Retomado', type: 'padrao', status: 'running', startTime: Date.now() - 60_000, label: 'x' }] })
  await $.session.start({ cwd: '/work/meuapp', source: 'startup' })
  await new Promise<void>(r => (globalThis as any).setTimeout(r, 300))
  expect(await textOf(await pane($))).toContain('Retomado')
})

test('a draw that fails says so instead of leaving the pane blank', async ($: any, on: any) => {
  let broken = false
  engine(on)
  on('state.get', async (_$: any, e: any, next: any) => { return broken && e.key === 'collapsed' ? { value: { value: 5, version: 1 } } : next(e) })
  await $.session.start({ cwd: '/work/meuapp', source: 'startup' })
  broken = true
  expect(await textOf(await pane($))).toContain('Não consegui desenhar o painel agora')
})
