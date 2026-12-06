import { describe, expect, it } from 'vitest'
import { turnStartedAt } from '../src/chat/agentActivity'
import { foldChatTurn } from '../src/chat/chatFolding'
import { leaveOutWork, MAX_WORK_ROWS, openWork, workSpans, type Row } from '../src/chat/earlierWork'
import type { AgentEvent } from '../src/types'

const call = (toolUseId: string, extra = {}) =>
  ({ kind: 'tool-use', toolUseId, name: 'Bash', summary: 'ls', ...extra }) as AgentEvent
const done = (toolUseId: string, extra = {}) =>
  ({ kind: 'tool-result', toolUseId, summary: 'ok', isError: false, ...extra }) as AgentEvent
const say = (text: string) => ({ kind: 'text', text }) as AgentEvent
const rowsOf = (...events: AgentEvent[]): Row[] => events.map((event, index) => ({ seq: index + 1, event }))
const shape = (rows: Row[]) =>
  rows.map(({ seq, event }) =>
    event.kind === 'earlier-work' ? `${seq}: ${event.steps} in ${event.from}-${event.to}` : `${seq}: ${event.kind}`,
  )
const none = new Set<string>()

describe('leaving earlier work out', () => {
  it('stands one marker for each run and keeps what was said', () => {
    const thought = { kind: 'thinking', text: 'Hm' } as AgentEvent
    const rows = rowsOf(
      { kind: 'user', text: 'Go' } as AgentEvent,
      thought,
      call('a', { at: 5 }),
      done('a', { at: 9 }),
      say('Next'),
      call('b'),
      done('b'),
      call('c'),
      done('c'),
      say('Done'),
    )
    const left = leaveOutWork(rows, 10, none)
    expect(shape(left)).toEqual(['1: user', '1.5: 1 in 2-4', '5: text', '5.5: 2 in 6-9', '10: text'])
    expect(left[1]!.event).toMatchObject({ at: 5, endedAt: 9 })
  })

  it('keeps the newest rows, and a call whose result is among them', () => {
    const rows = rowsOf(call('a'), done('a'), call('b'), say('Meanwhile'), done('b'))
    expect(shape(leaveOutWork(rows, 4, none))).toEqual(['0.5: 1 in 1-2', '3: tool-use', '4: text', '5: tool-result'])
    expect(leaveOutWork(rows, 0, none)).toEqual(rows)
  })

  it('keeps every call that failed, still runs, is used elsewhere or is a helper’s own', () => {
    const kept: AgentEvent[][] = [
      [call('a'), done('a', { isError: true })],
      [call('a'), done('a', { status: 'failed' })],
      [call('a', { status: 'failed' }), done('a')],
      [call('a'), done('a', { running: true })],
      [call('a')],
      [done('a')],
      [call('a', { agentId: 'h' }), done('a', { agentId: 'h' })],
      [call('a', { name: 'mcp__ramu__artifact_preview' }), done('a')],
      [call('a', { name: 'mcp__ramu__tool_invoke' }), done('a')],
      [call('started'), done('started')],
    ]
    for (const events of kept) {
      const rows = rowsOf(...events)
      expect(leaveOutWork(rows, 10, new Set(['started'])), JSON.stringify(events)).toEqual(rows)
    }
  })

  it('is not split by bookkeeping that has no row, which stays', () => {
    const size = { kind: 'context', used: 1, max: 9 } as AgentEvent
    const rows = rowsOf(
      call('a'),
      done('a'),
      size,
      call('b'),
      done('b'),
      size,
      size,
      call('c'),
      done('c'),
      size,
      say('Done'),
    )
    const left = leaveOutWork(rows, 20, none)
    expect(shape(left)).toEqual(['0.5: 3 in 1-9', '3: context', '6: context', '7: context', '10: context', '11: text'])
    // Put back, everything is where it was.
    const held = new Map(left.map((row) => [row.seq, row.event]))
    openWork(
      held,
      { from: 1, to: 9 },
      rows.slice(0, 9),
      (event) => event,
      (row) => row.event,
    )
    expect([...held].sort(([a], [b]) => a - b)).toEqual(rows.map(({ seq, event }) => [seq, event]))
  })

  it('shows no row for output alone, whose call stands elsewhere', () => {
    const rows = rowsOf(call('a'), call('b'), say('Both running'), done('a'), done('b'), say('Done'))
    expect(shape(leaveOutWork(rows, 6, none))).toEqual(['0.5: 2 in 1-2', '3: text', '6: text'])
  })
})

describe('putting it back', () => {
  it('replaces only the markers read, and never a row already held', () => {
    const rows = rowsOf(call('a'), done('a'), say('One'), call('b'), done('b'), say('Two'))
    const held = new Map(leaveOutWork(rows, 6, none).map((row) => [row.seq, row.event]))
    const newer = done('a', { summary: 'newer' })
    held.set(2, newer)
    openWork(
      held,
      { from: 1, to: 2 },
      rows.slice(0, 2),
      (event) => event,
      (row) => row.event,
    )
    expect([...held.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 3.5, 6])
    expect(held.get(2)).toBe(newer)
  })

  it('asks for all of it in a few reads of a bounded size', () => {
    const marker = (from: number, to: number) => ({ kind: 'earlier-work', from, to, steps: 1 }) as AgentEvent
    const spans = workSpans([marker(1, 10), say('x'), marker(12, 900), marker(1_990, 2_050), marker(2_060, 2_070)])
    expect(spans).toEqual([
      { from: 1, to: 900 },
      { from: 1_990, to: 2_070 },
    ])
    for (const span of spans) expect(span.to - span.from).toBeLessThan(MAX_WORK_ROWS)
    expect(workSpans([say('x')])).toEqual([])
  })
})

describe('a marker in its turn', () => {
  const marker = (steps: number, at = 3000) => ({ kind: 'earlier-work', from: 2, to: 5, steps, at }) as AgentEvent

  it('folds with the rest of the work', () => {
    const block = { kind: 'event' as const, event: marker(3) }
    const answer = { kind: 'event' as const, event: say('Done') }
    const folded = foldChatTurn([block, answer], new Map(), new Map())
    expect(folded).toMatchObject({ folded: [block], kept: [], answer: [answer] })
  })

  it('counts as the work it stands for when the turn’s start is found', () => {
    const asked = { kind: 'user', text: 'Go', at: 1000 } as AgentEvent
    const late = { kind: 'user', text: 'Also', steered: true, at: 2000 } as AgentEvent
    const result = { kind: 'result', isError: false, text: '', costUsd: null, at: 4000 } as AgentEvent
    const later = 4000 + 11 * 60_000
    const more = { kind: 'text', text: 'More', at: later } as AgentEvent
    // Calls after the steer saw it, so what follows long after is the agent's own; thoughts alone did not act on it.
    expect(turnStartedAt([asked, late, marker(2), result, more])).toBe(later)
    expect(turnStartedAt([asked, late, marker(0), result, more])).toBe(2000)
    expect(turnStartedAt([asked, result, marker(2, later), { ...more, at: later + 1000 } as AgentEvent])).toBe(later)
    // Picked up soon after, it carries the same turn on.
    expect(turnStartedAt([asked, result, marker(2, 6000), { ...more, at: 7000 } as AgentEvent])).toBe(1000)
  })
})
