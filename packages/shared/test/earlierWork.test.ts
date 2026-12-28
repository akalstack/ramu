import { describe, expect, it } from 'vitest'
import { turnStartedAt } from '../src/chat/agentActivity'
import { foldChatTurn } from '../src/chat/chatFolding'
import {
  earlierWorkRow,
  foldEdge,
  leaveOutWork,
  MAX_WHOLE_TURN,
  MAX_WORK_ROWS,
  openWork,
  readWork,
  WHOLE_ROWS,
  workHolds,
  workKey,
  workSpans,
  type EarlierWork,
  type Row,
} from '../src/chat/earlierWork'
import { compactTools, summarizeTools, type SummaryTool } from '../src/chat/toolSummary'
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

const words = (text: string, values?: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? `{${key}}`))
const markerIn = (rows: Row[]) => rows.find((row) => row.event.kind === 'earlier-work')!.event as EarlierWork

describe('where earlier work stops', () => {
  const head = WHOLE_ROWS + 500
  const edge = head - WHOLE_ROWS

  it('moves back to the start of the turn the newest rows begin in', () => {
    expect(foldEdge(head, edge - 40)).toBe(edge - 41)
  })

  it('stays where it is when the newest rows begin a turn', () => {
    expect(foldEdge(head, edge + 1)).toBe(edge)
  })

  it('keeps a whole thread of one turn whole, unless that turn is too long to keep', () => {
    expect(foldEdge(head, undefined)).toBe(0)
    expect(foldEdge(WHOLE_ROWS + MAX_WHOLE_TURN + 10, 1)).toBe(MAX_WHOLE_TURN + 10)
  })

  it('folds nothing in a short thread', () => {
    expect(foldEdge(WHOLE_ROWS - 1, 1)).toBe(0)
  })
})

describe('the summary a marker carries', () => {
  it('reads as the folded group of the same calls, and wears its mark', () => {
    const rows = rowsOf(
      { kind: 'user', text: 'Go' } as AgentEvent,
      call('a', { summary: 'pnpm test', toolKind: 'execute' }),
      done('a'),
      call('b', {
        name: 'Read',
        summary: 'src/a.ts',
        input: JSON.stringify({ file_path: 'src/a.ts', text: 'x'.repeat(5000) }),
      }),
      done('b'),
      call('c', { name: 'Read', summary: 'src/b.ts' }),
      done('c'),
      call('d', { name: 'Edit', summary: 'src/b.ts', input: '{"file_path":"src/b.ts"}' }),
      done('d'),
      say('Done'),
    )
    const marker = markerIn(leaveOutWork(rows, 10, none))
    expect(earlierWorkRow(marker, words)).toEqual({
      icon: 'edit',
      title: 'Ran pnpm test, Read 2 files, Edited b.ts',
      thought: false,
    })
    // Only one call of each part is sent, and none of the input it does not need.
    expect(marker.tools).toHaveLength(3)
    expect(JSON.stringify(marker).length).toBeLessThan(400)
  })

  it('stands for thoughts alone with the start of the first', () => {
    const rows = rowsOf(
      { kind: 'user', text: 'Go' } as AgentEvent,
      { kind: 'thinking', text: 'Weigh it first. Then act.' } as AgentEvent,
      say('Done'),
    )
    expect(earlierWorkRow(markerIn(leaveOutWork(rows, 3, none)), words)).toMatchObject({
      icon: 'think',
      title: 'Thought · Weigh it first.',
      thought: true,
    })
  })

  it('still names its steps from a host that sent no summary', () => {
    expect(earlierWorkRow({ kind: 'earlier-work', from: 1, to: 4, steps: 3 }, words).title).toBe('3 earlier steps')
  })

  it('compacts calls without changing the line they read as', () => {
    const tools: SummaryTool[] = [
      { name: 'Bash', running: false, subject: 'pnpm lint', title: 'Lint' },
      { name: 'Bash', running: false, subject: 'pnpm test' },
      { name: 'Read', running: false, input: '{"file_path":"/x/y.ts"}' },
      { name: 'WebSearch', running: false, subject: 'q' },
      { name: 'mcp__linear__get_issue', running: false },
      { name: 'mcp__linear__get_issue', running: false },
    ]
    expect(summarizeTools(compactTools(tools), words)).toBe(summarizeTools(tools, words))
    expect(summarizeTools(compactTools(tools.slice(2)), words)).toBe(summarizeTools(tools.slice(2), words))
  })
})

describe('reading it for a search', () => {
  const marker = (from: number, to: number) => ({ kind: 'earlier-work', from, to, steps: 1 }) as EarlierWork
  const rows = rowsOf(call('a'), say('Both running'), call('b'), done('b'), done('a', { summary: 'printed walnut' }))

  it('gives each marker its own rows, with a result that came later, and stops when told', async () => {
    const asked: number[][] = []
    const read = (from: number, to: number) => (asked.push([from, to]), Promise.resolve(rows))
    const got = new Map<string, readonly Row[]>()
    await readWork([marker(1, 1), marker(3, 4)], read, (part) => {
      for (const [key, work] of part) got.set(key, work)
      return true
    })
    expect(asked).toEqual([[1, 4]])
    expect([...got].map(([key, work]) => [key, work.map(({ seq }) => seq)])).toEqual([
      [workKey(marker(1, 1)), [1, 5]],
      [workKey(marker(3, 4)), [3, 4]],
    ])
    asked.length = 0
    await readWork([marker(1, 2), marker(9_000, 9_001)], read, () => false)
    expect(asked).toHaveLength(1)
  })

  it('knows the work that holds quoted words', () => {
    expect(workHolds(rows, '\n Printed WALNUT \nand more')).toBe(true)
    expect(workHolds(rows, 'pecan')).toBe(false)
    expect(workHolds(rows, '  ')).toBe(false)
    expect(workHolds(rowsOf({ kind: 'thinking', text: 'Try **bold** ones' } as AgentEvent), 'try bold ones')).toBe(true)
  })
})
