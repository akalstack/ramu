import { describe, expect, it } from 'vitest'
import {
  assembleBrief,
  briefAlerts,
  briefDue,
  briefEmpty,
  briefLine,
  briefMinutes,
  dayKey,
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
    expect(briefLine(brief)).toBe('2 finished · 2 wait on you · 1 running · 2 routines today')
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
  it('leaves out what Needs you already lists below it: waiting threads and live apps that stopped answering', () => {
    const waiting = { items: [{ taskId: 't', title: 'T', project: null, at: 0, kind: 'waiting' as const }], count: 1 }
    const incident = { id: 'incident:p', kind: 'incident' as const, title: 'Down', body: '', at: 0, action: null }
    const check = { id: 'check:1', kind: 'check' as const, title: 'CI', body: '', at: 0, action: 'fix' as const }
    expect(briefEmpty(brief({ waiting, alerts: [incident] }))).toBe(true)
    expect(briefAlerts(brief({ alerts: [incident, check] }))).toEqual([check])
    expect(briefEmpty(brief({ alerts: [check] }))).toBe(false)
  })
})
