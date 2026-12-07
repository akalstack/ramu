import { describe, expect, it } from 'vitest'
import { combineBriefs, COMBINED_FINISHED_ROWS } from '../src/combinedBrief'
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

  it('is absent when no host has anything to show', () => {
    expect(combineBriefs([{ host: 'mac', brief: brief('2026-12-07') }])).toBeNull()
    expect(combineBriefs([])).toBeNull()
  })
})
