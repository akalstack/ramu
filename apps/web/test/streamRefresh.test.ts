import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStreamRefresh, sameRows, streamWait } from '../src/views/agent/lib/streamRefresh'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const stream = () => {
  const shown = vi.fn()
  const refresh = createStreamRefresh(() => {
    refresh.cancel()
    shown()
  })
  return { shown, refresh }
}

it('shows a burst of reasoning ten times a second at most', () => {
  const { shown, refresh } = stream()
  for (let ms = 0; ms < 1000; ms += 20) {
    refresh.within(streamWait('thinking', true)!)
    vi.advanceTimersByTime(20)
  }
  expect(shown.mock.calls.length).toBeGreaterThan(7)
  expect(shown.mock.calls.length).toBeLessThanOrEqual(10)
})

it('does not hold the reply back for reasoning already waiting, and shows both at once', () => {
  const { shown, refresh } = stream()
  refresh.within(streamWait('thinking', true)!)
  refresh.within(streamWait('text', true)!)
  refresh.within(streamWait('tool-use', true)!)
  vi.advanceTimersByTime(33)
  expect(shown).toHaveBeenCalledTimes(1)
  expect(refresh.pending()).toBe(false)
  vi.advanceTimersByTime(500)
  expect(shown).toHaveBeenCalledTimes(1)
})

it('shows a sent message at once', () => {
  expect(streamWait('user', true)).toBeNull()
  expect(streamWait('result', true)).toBeNull()
})

it('lets what streams in a hidden thread wait, but not its messages, questions or end', () => {
  const { shown, refresh } = stream()
  for (let ms = 0; ms < 4000; ms += 50) {
    refresh.within(streamWait('thinking', false)!)
    refresh.within(streamWait('text', false)!)
    vi.advanceTimersByTime(50)
  }
  expect(shown.mock.calls.length).toBeLessThanOrEqual(2)
  expect(shown.mock.calls.length).toBeGreaterThan(0)
  for (const kind of ['user', 'question', 'permission-request', 'queue', 'goal', 'state', 'result'] as const)
    expect(streamWait(kind, false)).toBeNull()
})

it('knows the rows already drawn from new, changed or moved ones', () => {
  const [a, b, c] = [{}, {}, {}]
  const rows = new Map([
    [a, 1],
    [b, 2],
  ])
  expect(sameRows(rows, new Map(rows))).toBe(true)
  expect(sameRows(rows, new Map([[a, 1]]))).toBe(false)
  expect(sameRows(rows, new Map([...rows, [c, 3]]))).toBe(false)
  expect(
    sameRows(
      rows,
      new Map([
        [a, 1],
        [b, 3],
      ]),
    ),
  ).toBe(false)
  expect(
    sameRows(
      rows,
      new Map([
        [a, 1],
        [c, 2],
      ]),
    ),
  ).toBe(false)
  expect(sameRows(rows, new Map([...rows].reverse()))).toBe(false)
})
