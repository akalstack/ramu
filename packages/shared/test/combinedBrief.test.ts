import { describe, expect, it } from 'vitest'
import { briefSummary, combineBriefs, COMBINED_FINISHED_ROWS, COMBINED_WAITING_ROWS } from '../src/combinedBrief'
import type { BriefItem, MorningBrief } from '../src/morningBrief'

const item = (taskId: string, at: number): BriefItem => ({ taskId, title: taskId, project: null, at, kind: 'finished' })
const brief = (day: string, fields: Partial<MorningBrief> = {}): MorningBrief => ({
  day,
  at: 0,
  since: 0,
  finished: { items: [], count: 0 },
  alerts: [],
  waiting: { items: [], count: 0 },
  running: { items: [], count: 0 },
  routines: [],
  cleanup: null,
  ...fields,
})
const week = (archived: number, undoable: number, lowDisk = false) => ({
  archived,
  deleted: 1,
  worktrees: 2,
  bytes: 100,
  undoable,
  lowDisk,
})

describe('combineBriefs', () => {
  it('is one card for every host with something to show', () => {
    const card = combineBriefs([
      {
        host: 'mac',
        brief: brief('2026-12-07', {
          finished: { items: [item('a', 5), item('b', 1)], count: 6 },
          running: { items: [], count: 2 },
          cleanup: week(3, 2),
        }),
      },
      {
        host: 'mini',
        brief: brief('2026-12-06', {
          finished: { items: [item('c', 9), item('d', 3)], count: 2 },
          cleanup: week(1, 0, true),
        }),
      },
      { host: 'quiet', brief: brief('2026-12-07') },
    ])!
    expect(card.hosts).toBe(2)
    expect(card.days).toEqual([
      { host: 'mac', day: '2026-12-07' },
      { host: 'mini', day: '2026-12-06' },
    ])
    expect(card.finishedCount).toBe(8)
    expect(card.runningCount).toBe(2)
    // The newest finished threads across hosts, a few of them.
    expect(card.finished.map((entry) => entry.item.taskId)).toEqual(['c', 'a', 'd'].slice(0, COMBINED_FINISHED_ROWS))
    expect(card.cleanup).toEqual({
      archived: 4,
      deleted: 2,
      worktrees: 4,
      bytes: 200,
      undoable: 2,
      lowDisk: true,
      undoHosts: ['mac'],
    })
  })

  it('puts what needs the person first and says every count in one line', () => {
    const waits = (taskId: string, kind: BriefItem['kind'], at: number): BriefItem => ({ ...item(taskId, at), kind })
    const check = { id: 'check:1', kind: 'check' as const, title: 'CI', body: '', at: 0, action: 'fix' as const }
    const card = combineBriefs([
      {
        host: 'mac',
        brief: brief('2026-12-09', {
          waiting: { items: [waits('pr', 'pull-request', 1), waits('asks', 'waiting', 5)], count: 2 },
          finished: { items: [item('a', 5)], count: 3 },
          running: { items: [], count: 2 },
          alerts: [check, { ...check, id: 'usage', kind: 'usage' as const, action: 'usage' as const }],
        }),
      },
      {
        host: 'mini',
        brief: brief('2026-12-09', {
          waiting: { items: [waits('broke', 'failed', 2), waits('asks-too', 'waiting', 9)], count: 2 },
        }),
      },
    ])!
    // Questions and approvals first, oldest first, then failures, then pull requests.
    expect(card.waiting.map((entry) => entry.item.taskId)).toEqual(
      ['asks', 'asks-too', 'broke', 'pr'].slice(0, COMBINED_WAITING_ROWS),
    )
    expect(card.waitingCount).toBe(4)
    expect(briefSummary(card)).toEqual([
      { label: '{0} need you', values: { 0: 4 } },
      { label: '{0} to fix', values: { 0: 1 } },
      { label: '{0} finished since yesterday', values: { 0: 3 } },
      { label: '{0} running', values: { 0: 2 } },
    ])
    const one = combineBriefs([
      { host: 'mac', brief: brief('2026-12-09', { waiting: { items: [waits('asks', 'waiting', 1)], count: 1 } }) },
    ])!
    expect(briefSummary(one)).toEqual([{ label: '{0} needs you', values: { 0: 1 } }])
  })

  it('is absent when no host has anything to show', () => {
    expect(combineBriefs([{ host: 'mac', brief: brief('2026-12-07') }])).toBeNull()
    expect(combineBriefs([])).toBeNull()
  })
})
