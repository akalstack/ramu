import { describe, expect, it } from 'vitest'
import { olderInGroup, placeReports, reportEntry, threadKey } from '../src/chat/reportPlaces'
import type { AgentEvent, StartedThread, ThreadReportOrigin } from '../src/types'

const started = (...ids: string[]): AgentEvent => ({
  kind: 'threads-started',
  threads: ids.map((taskId): StartedThread => ({ taskId, title: taskId, projectName: 'ramu' })),
})
const report = (taskId: string, rest: Partial<ThreadReportOrigin> = {}): ThreadReportOrigin => ({
  kind: 'thread-report',
  taskId,
  title: taskId,
  outcome: 'completed',
  ...rest,
})
const reported = (first: ThreadReportOrigin, ...also: ThreadReportOrigin[]): AgentEvent => ({
  kind: 'user',
  text: 'Report',
  at: 5,
  from: { ...first, ...(also.length ? { also } : {}) },
})
const person: AgentEvent = { kind: 'user', text: 'And now?' }
const question = (taskId: string): AgentEvent => ({
  kind: 'thread-question',
  taskId,
  title: taskId,
  sessionId: 's',
  request: {
    requestId: 'q',
    questions: [{ header: 'Which', question: 'Which one?', options: [], multiSelect: false }],
  },
  open: true,
})
const place = (events: AgentEvent[]) => placeReports(events.flatMap((event) => reportEntry(event, event) ?? []))

const noted = (taskId: string, kind: 'thread-done' | 'thread-archived' = 'thread-done') =>
  ({ kind, taskId, title: taskId }) as AgentEvent

describe('a thread’s one card', () => {
  it('stays where the thread first showed, and later news is a small line where it arrives', () => {
    const start = started('a')
    const first = reported(report('a'))
    const second = reported(report('a', { detail: 'Again.' }))
    const places = place([start, person, first, second])
    expect(places.later.get(first)).toEqual(new Set([':a']))
    expect(places.later.has(start)).toBe(false)
    // What follows in the same part of the conversation goes to that line.
    expect(places.rows.get(first)?.get(':a')?.report).toMatchObject({ detail: 'Again.' })
    expect(places.left.get(second)).toEqual([])
  })

  it('is its first report when nothing here started it', () => {
    const first = reported(report('a', { outcome: 'needs-input', detail: 'Which one?' }))
    const second = reported(report('a', { detail: 'Done.' }))
    const places = place([first, second])
    expect(places.later.size).toBe(0)
    expect(places.rows.get(first)?.get(':a')?.report).toMatchObject({
      detail: 'Done.',
      earlier: [{ outcome: 'needs-input', words: 'Which one?' }],
    })
  })

  it('takes the note that marked it done or archived it, until the person writes', () => {
    const start = started('a')
    const done = noted('a')
    expect(place([start, done]).rows.get(start)?.get(':a')?.note).toBe(done)
    expect(place([start, done]).asked.has(done)).toBe(true)
    expect(place([start, person, done]).asked.has(done)).toBe(false)
    expect(place([noted('b', 'thread-archived')]).asked.size).toBe(0)
  })
})

describe('where a started thread’s report is drawn', () => {
  it('is the row that started it, so the thread stays one row', () => {
    const start = started('a', 'b')
    const back = reported(report('a'))
    const places = place([start, back])
    expect(places.rows.get(start)?.get(threadKey({ taskId: 'a' }))).toEqual({ report: report('a'), at: 5 })
    expect(places.rows.get(start)?.has(threadKey({ taskId: 'b' }))).toBe(false)
    expect(places.left.get(back)).toEqual([])
  })

  it('is where it arrived once the person has written since', () => {
    const start = started('a')
    const back = reported(report('a'))
    const places = place([start, person, back])
    expect(places.rows.size).toBe(0)
    expect(places.left.has(back)).toBe(false)
  })

  it('leaves the reports of other threads in the same message where they arrived', () => {
    const start = started('a')
    const back = reported(report('a'), report('elsewhere'))
    expect(
      place([start, back])
        .left.get(back)
        ?.map((each) => each.taskId),
    ).toEqual(['elsewhere'])
  })

  it('keeps the latest report, with what an earlier one asked', () => {
    const start = started('a')
    const places = place([
      start,
      reported(report('a', { outcome: 'needs-input', detail: 'Which endpoint?' })),
      reported(report('a', { detail: 'Done.' })),
    ])
    expect(places.rows.get(start)?.get(':a')?.report).toMatchObject({
      outcome: 'completed',
      detail: 'Done.',
      earlier: [{ outcome: 'needs-input', words: 'Which endpoint?' }],
    })
  })

  it('tells a thread on another host from one here with the same id', () => {
    const start = started('a')
    expect(place([start, reported(report('a', { host: 'Mac mini' }))]).rows.size).toBe(0)
  })

  it('puts its question on the row too, until the person has written', () => {
    const start = started('a')
    const asks = question('a')
    expect(place([start, asks]).rows.get(start)?.get(':a')?.question).toBe(asks)
    expect(place([start, asks]).asked.has(asks)).toBe(true)
    expect(place([start, person, asks]).asked.size).toBe(0)
  })
})

describe('the same thread twice in a row', () => {
  it('changes its one card when it is messaged again with nothing between', () => {
    const start = started('a')
    const again = started('a')
    const places = place([start, again, question('a')])
    expect(places.asked.has(again)).toBe(true)
    expect(places.rows.get(start)?.get(':a')?.question).toBeDefined()
  })

  it('keeps a card of its own after the person wrote or another thread came between', () => {
    const again = started('a')
    expect(place([started('a'), person, again]).asked.has(again)).toBe(false)
    expect(place([started('a'), started('b'), again]).asked.has(again)).toBe(false)
  })

  it('goes on from a question that had no card near it', () => {
    const asks = question('a')
    const back = reported(report('a'))
    const places = place([started('a'), person, asks, back])
    expect(places.rows.get(asks)?.get(':a')?.report).toMatchObject({ taskId: 'a' })
    expect(places.left.get(back)).toEqual([])
  })
})

describe('the card that speaks for a thread now', () => {
  it('is its newest one, for each thread by itself', () => {
    const start = started('a', 'b')
    const asks = reported(report('a', { outcome: 'needs-input' }))
    const last = reported(report('a'))
    const places = place([start, person, asks, person, last])
    expect(places.older.get(start)).toEqual(new Set([':a']))
    expect(places.older.get(asks)).toEqual(new Set([':a']))
    expect(places.older.has(last)).toBe(false)
  })

  it('leaves one of two cards for one need: the question, or the report that repeats it', () => {
    const asks = question('a')
    const repeats = reported(report('a', { outcome: 'needs-input' }))
    const places = place([started('a'), person, asks, person, repeats])
    expect(places.older.has(asks)).toBe(true)
    expect(places.older.has(repeats)).toBe(false)
  })

  it('counts starts drawn as one group as one card', () => {
    const first = started('a')
    const second = started('a', 'b')
    const group = [
      { key: first, threads: [{ taskId: 'a' }] },
      { key: second, threads: [{ taskId: 'a' }, { taskId: 'b' }] },
    ]
    expect(olderInGroup(place([first, person, second]), group)).toEqual(new Set())
    expect(olderInGroup(place([first, person, second, person, reported(report('b'))]), group)).toEqual(new Set([':b']))
  })
})
