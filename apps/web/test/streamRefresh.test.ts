import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { createRowList, createStreamRefresh, sameRows, streamWait } from '../src/views/agent/lib/streamRefresh'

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

it('draws a reply less often while another app is in front, and what the person must see still at once', () => {
  expect(streamWait('text', true, false)).toBeGreaterThan(streamWait('text', true)!)
  expect(streamWait('result', true, false)).toBeNull()
  expect(streamWait('text', false, false)).toBe(streamWait('text', false))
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

const text = (words: string): { event: AgentEvent } => ({ event: { kind: 'text', text: words } })
const words = (events: AgentEvent[]) => events.map((event) => (event.kind === 'text' ? event.text : event.kind))

it('puts streamed rows into the list in host order, as a full sort would', () => {
  const stored = new Map([
    [2, text('second')],
    [1, text('first')],
  ])
  const rows = createRowList()
  const first = rows.read(stored)
  expect(words(first.events)).toEqual(['first', 'second'])
  // The newest reply grows and a call comes after it.
  stored.set(2, text('second, longer'))
  stored.set(3, { event: { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'ls' } })
  rows.set(2)
  rows.set(3)
  const next = rows.read(stored)
  const sorted = [...stored].sort(([a], [b]) => a - b)
  expect(next.events).toEqual(sorted.map(([, row]) => row.event))
  expect(next.sequences).toEqual(new Map(sorted.map(([seq, row]) => [row.event, seq])))
  // The rows before them keep their objects, and the list read before is left as it was.
  expect(next.events[0]).toBe(first.events[0])
  expect(words(first.events)).toEqual(['first', 'second'])
  // Nothing changed since: the same list.
  expect(rows.read(stored).events).toBe(next.events)
})

it('sorts every row again after a row arrives out of order or one is removed', () => {
  const stored = new Map([
    [1, text('first')],
    [3, text('third')],
  ])
  const rows = createRowList()
  rows.read(stored)
  stored.set(2, text('second'))
  rows.set(2)
  expect(words(rows.read(stored).events)).toEqual(['first', 'second', 'third'])
  stored.delete(1)
  rows.reset()
  expect(words(rows.read(stored).events)).toEqual(['second', 'third'])
})
