import { test, expect } from 'claude-code/testing'
import { parseSub, isRunning, frameFor, nextDelay, FRAME_MS, TICK_MS, paneWidth, drawGap } from './office'
import type { AgentLike } from './office'
import { SPIN_FRAME_MS, REDUCED_FRAME_MS } from './motion'

const mk = (over: Partial<AgentLike> = {}): AgentLike => ({ id: 'a', description: 'x', status: 'working', startedAt: 0, ...over })

test('alias star = start, stop, toggle, collapse/expand, help', () => {
  expect(parseSub('start')).toBe('start')
  expect(parseSub('star')).toBe('start')
  expect(parseSub('stop')).toBe('stop')
  expect(parseSub('')).toBe('toggle')
  expect(parseSub('collapse')).toBe('collapse')
  expect(parseSub('expandir')).toBe('expand')
  expect(parseSub('banana')).toBe('help')
})

test('animation frame moves only while something runs; no timer when idle', () => {
  const run = [mk()]
  const idle = [mk({ status: 'done', endedAt: 5 })]
  expect(isRunning(run)).toBe(true)
  expect(frameFor(run, 1000)).not.toBe(frameFor(run, 1000 + FRAME_MS))
  expect(frameFor(idle, 1000)).toBe(frameFor(idle, 1000 + FRAME_MS))
  expect(nextDelay(run)).toBe(FRAME_MS)
  expect(nextDelay(idle)).toBeUndefined()
})

test('T-014: running redraw is 6 frames/s in app and compact; reduced is 1 frame/s', () => {
  const run = [mk()]
  expect(nextDelay(run, 0, { compact: true })).toBe(SPIN_FRAME_MS)
  expect(nextDelay(run, 0, { reducedMotion: true, compact: true })).toBe(REDUCED_FRAME_MS)
  expect(nextDelay(run, 0, { reducedMotion: true })).toBe(REDUCED_FRAME_MS)
})

test('nextDelay keeps ticking while a finished agent waits to be hidden', () => {
  const done = { id: 'a', description: 'd', status: 'done' as const, startedAt: 0, endedAt: 1000 }
  expect(nextDelay([done], 5000)).toBe(TICK_MS)
  expect(nextDelay([done], 40_000)).toBeUndefined()
})

test('paneWidth prefers the pane body columns over the whole-surface viewport', () => {
  expect(paneWidth({ bodyColumns: 58 }, { columns: 200 })).toBe(58)
  expect(paneWidth(undefined, { columns: 90 })).toBe(90)
  expect(paneWidth(undefined, undefined)).toBe(80)
})

test('parseSub: status and reset', () => {
  expect(parseSub('status')).toBe('status')
  expect(parseSub('reset')).toBe('reset')
})

test('drawGap: the asked interval, stretched by a slow draw', () => {
  expect(drawGap(167, 10)).toBe(167)
  expect(drawGap(167, 500)).toBe(2000)
})
