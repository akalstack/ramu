import { describe, expect, it } from 'vitest'
import { followUpChecklists, followUpLabel } from '../src/chat/followUps'

const waiting = (id: string, threadIds: string[], createdAt: number, extra: object = {}) => ({
  id,
  note: `Note ${id}. Then more.`,
  threadIds,
  reported: [] as string[],
  createdAt,
  ...extra,
})

describe('followUpLabel', () => {
  it('uses the label the agent gave', () => {
    expect(followUpLabel({ label: ' Verify on main, then push ', note: 'long instruction' })).toBe(
      'Verify on main, then push',
    )
  })
  it('falls back to the first sentence of the note, cut to a line', () => {
    expect(followUpLabel({ note: 'Check each commit is on main. Then push and tell the person.' })).toBe(
      'Check each commit is on main',
    )
    const long = followUpLabel({ note: `${'word '.repeat(40)}end` })
    expect(long.length).toBeLessThanOrEqual(80)
    expect(long.endsWith('…')).toBe(true)
  })
})

describe('followUpChecklists', () => {
  it('groups follow-ups waiting on the same threads into one ordered list', () => {
    const lists = followUpChecklists([
      waiting('b', ['t2', 't1'], 2, { label: 'Push' }),
      waiting('a', ['t1', 't2'], 1, { label: 'Verify', reported: ['t1'] }),
      waiting('c', ['t3'], 3),
    ])
    expect(lists.map((list) => list.steps.map((step) => step.label))).toEqual([['Verify', 'Push'], ['Note c']])
    expect(lists[0]!.waitingFor).toEqual(['t2'])
    expect(lists[0]!.steps.every((step) => !step.done)).toBe(true)
  })
  it('ticks the steps that fired and keeps them in their place', () => {
    const lists = followUpChecklists(
      [waiting('b', ['t1', 't2'], 2, { label: 'Push' })],
      [{ id: 'a', label: 'Verify', threadIds: ['t2', 't1'], createdAt: 1, firedAt: 5 }],
    )
    expect(lists).toHaveLength(1)
    expect(lists[0]!.steps).toMatchObject([
      { id: 'a', label: 'Verify', done: true },
      { id: 'b', label: 'Push', done: false },
    ])
  })
  it('shows a list whose steps all fired with nothing left to wait for', () => {
    const [list] = followUpChecklists([], [{ id: 'a', label: 'Verify', threadIds: ['t1'], createdAt: 1, firedAt: 5 }])
    expect(list).toMatchObject({ waitingFor: [], steps: [{ done: true }] })
  })
})
