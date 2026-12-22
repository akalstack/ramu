import { describe, expect, it } from 'vitest'
import { placeReports, reportEntry, threadKey } from '../src/chat/reportPlaces'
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
