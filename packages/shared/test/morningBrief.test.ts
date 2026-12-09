import { describe, expect, it } from 'vitest'
import {
  assembleBrief,
  briefAlerts,
  briefDue,
  briefEmpty,
  briefLine,
  briefMinutes,
  dayKey,
  outcomeLine,
  type MorningBrief,
} from '../src/morningBrief'
import type { Task } from '../src/types'

const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime()

const task = (id: string, fields: Partial<Task> = {}): Task => ({
  id,
  projectId: 'p',
  title: `Thread ${id}`,
  mode: 'current',
  workspaceId: null,
  status: 'idle',
  createdAt: 0,
  pinnedAt: null,
  lastActiveAt: at(1, 1),
  ...fields,
})

describe('when the brief goes out', () => {
  it('reads a time of day, and nothing for off', () => {
    expect(briefMinutes('08:30')).toBe(510)
    expect(briefMinutes('off')).toBeNull()
    expect(briefMinutes('24:00')).toBeNull()
  })

  it('is due once a day from its time on, and never when off', () => {
    expect(briefDue('08:00', at(5, 7, 59), null)).toBeNull()
    expect(briefDue('08:00', at(5, 8), null)).toBe('2026-12-05')
    expect(briefDue('08:00', at(5, 14), '2026-12-04')).toBe('2026-12-05')
    expect(briefDue('08:00', at(5, 14), '2026-12-05')).toBeNull()
    expect(briefDue('off', at(5, 14), null)).toBeNull()
    expect(dayKey(at(5, 23, 59))).toBe('2026-12-05')
  })
})

describe('what the brief holds', () => {
  const since = at(4, 8)
  const now = at(5, 8)
  const tasks = [
    task('finished', { projectId: 'shop' }),
    task('old', {}),
    task('done', { doneAt: at(5, 6) }),
    // Marked done this morning, but its last turn ended days ago: not news.
    task('marked', { doneAt: at(5, 7) }),
    task('asks', {
      executionState: 'needs-input',
      inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] },
    }),
    task('failed', { executionState: 'failed', lastActiveAt: at(5, 2) }),
    task('runs', { executionState: 'running' }),
    task('archived', { status: 'archived' }),
    task('ramu', { kind: 'ramu-chat', executionState: 'running' }),
  ]
  const brief = assembleBrief({
    day: '2026-12-05',
    at: now,
    since,
    now,
    tasks,
    projects: [{ id: 'shop', name: 'Shop' }],
    results: new Map([
      ['finished', at(5, 3)],
      ['done', at(5, 5)],
      ['marked', at(2, 9)],
      ['old', at(3, 3)],
      ['failed', at(5, 2)],
      ['archived', at(5, 1)],
    ]),
    routines: [
      { id: 'later', name: 'Nightly', state: 'active', nextRunAt: at(5, 22) },
      { id: 'soon', name: 'Triage', state: 'active', nextRunAt: at(5, 9) },
      { id: 'tomorrow', name: 'Weekly', state: 'active', nextRunAt: at(6, 9) },
      { id: 'paused', name: 'Paused', state: 'paused', nextRunAt: at(5, 10) },
    ],
    cleanup: null,
  })

  it('lists what finished since the last brief, newest first, with its project', () => {
    expect(brief.finished.items.map((item) => [item.taskId, item.project])).toEqual([
      ['done', null],
      ['finished', 'Shop'],
    ])
  })

  it('agrees with Needs you on what waits, and lists what runs, leaving Ramu’s own chat out', () => {
    expect(brief.waiting.items.map((item) => [item.taskId, item.kind, item.blocker])).toEqual([
      ['asks', 'waiting', 'approval'],
      ['failed', 'failed', undefined],
    ])
    expect(brief.running.items.map((item) => item.taskId)).toEqual(['runs'])
  })

  it('names the routines still to run today, soonest first', () => {
    expect(brief.routines.map((routine) => routine.name)).toEqual(['Triage', 'Nightly'])
  })

  it('says it in one line for its notice', () => {
    expect(briefLine(brief)).toBe('2 wait on you · 2 finished · 1 running · 2 routines today')
  })

  it('shows five of a long list and counts the rest', () => {
    const many = assembleBrief({
      day: '2026-12-05',
      at: now,
      since,
      now,
      tasks: Array.from({ length: 8 }, (_, index) => task(`t${index}`, { executionState: 'running' })),
      projects: [],
      results: new Map(),
      routines: [],
      cleanup: null,
    })
    expect([many.running.items.length, many.running.count]).toEqual([5, 8])
  })
})

describe('what counts as news', () => {
  const now = at(9, 8)
  const brief = (since: number, fields: Partial<Parameters<typeof assembleBrief>[0]> = {}) =>
    assembleBrief({
      day: '2026-12-09',
      at: now,
      since,
      now,
      tasks: [
        task('today', {
          projectId: 'shop',
          pullRequest: { url: 'https://x/pr/12', number: 12, state: 'open' } as never,
        }),
        task('days-ago'),
        task('old-chat'),
        task('topic', { kind: 'ramu-chat', topic: { id: 'topic', title: 'Shop' } }),
      ],
      projects: [{ id: 'shop', name: 'Shop' }],
      results: new Map([
        ['today', at(9, 3)],
        ['days-ago', at(7, 15)],
        ['old-chat', at(9, 2)],
        ['topic', at(9, 4)],
      ]),
      routines: [],
      cleanup: null,
      ...fields,
    })

  it('counts what finished from the last brief, but never more than a day back', () => {
    // The person skipped two days: what finished three days ago is not news.
    const skipped = brief(at(6, 8))
    expect(skipped.since).toBe(at(8, 8))
    expect(skipped.finished.items.map((item) => item.taskId)).toEqual(['today', 'old-chat'])
    // A brief yesterday evening counts from then.
    expect(brief(at(8, 20)).since).toBe(at(8, 20))
  })

  it('leaves out Ramu’s chats and topics, and threads the host marked archived whatever their status says', () => {
    const shown = brief(at(8, 8), { archived: new Set(['old-chat']) })
    expect(shown.finished.items.map((item) => item.taskId)).toEqual(['today'])
    expect(shown.finished.count).toBe(1)
  })

  it('gives each finished row its outcome in its own words and where its work went', () => {
    const shown = brief(at(8, 8), {
      archived: new Set(['old-chat']),
      reply: (taskId) => (taskId === 'today' ? '## Done\n\nAll four fixes **landed**. Tests pass.' : null),
    })
    expect(shown.finished.items[0]).toMatchObject({
      taskId: 'today',
      project: 'Shop',
      outcome: 'All four fixes landed. Tests pass.',
      delivered: { via: 'pull-request', number: 12 },
    })
  })
})

describe('a thread’s outcome line', () => {
  it('is the first sentence of its first paragraph, without Markdown', () => {
    expect(
      outcomeLine(
        'The review of [#136](https://example.com/136) is drafted with `request changes`. It waits for you.\n\nMore.',
      ),
    ).toBe('The review of #136 is drafted with request changes.')
  })

  it('adds the next sentence when the first says little, and skips a heading or code', () => {
    expect(outcomeLine('Summary:\n\n```sh\npnpm test\n```\nBoth changes work. Web and phone tests pass.')).toBe(
      'Both changes work. Web and phone tests pass.',
    )
  })

  it('keeps snake_case names and cuts a long sentence at a word', () => {
    expect(outcomeLine('Used thread_message to send it.')).toBe('Used thread_message to send it.')
    const long = outcomeLine(`${'word '.repeat(80)}end.`)
    expect(long.length).toBeLessThanOrEqual(200)
    expect(long.endsWith('word…')).toBe(true)
    expect(outcomeLine('')).toBe('')
  })
})

describe('what the card shows', () => {
  const none = { items: [], count: 0 }
  const brief = (fields: Partial<MorningBrief>): MorningBrief => ({
    day: '2026-12-07',
    at: 0,
    since: 0,
    finished: none,
    alerts: [],
    waiting: none,
    running: none,
    routines: [],
    cleanup: null,
    ...fields,
  })
  it('shows what waits on the person, and leaves live apps that stopped answering to Needs you', () => {
    const waiting = { items: [{ taskId: 't', title: 'T', project: null, at: 0, kind: 'waiting' as const }], count: 1 }
    const incident = { id: 'incident:p', kind: 'incident' as const, title: 'Down', body: '', at: 0, action: null }
    const check = { id: 'check:1', kind: 'check' as const, title: 'CI', body: '', at: 0, action: 'fix' as const }
    expect(briefEmpty(brief({ alerts: [incident] }))).toBe(true)
    expect(briefEmpty(brief({ waiting, alerts: [incident] }))).toBe(false)
    expect(briefAlerts(brief({ alerts: [incident, check] }))).toEqual([check])
    expect(briefEmpty(brief({ alerts: [check] }))).toBe(false)
  })
})
