import { describe, expect, it } from 'vitest'
import type { Task } from '../src/types'
import { groupByWork, workGroup, workSummary, type WorkGroup } from '../src/workGroups'

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, projectId: 'p', title: id, status: 'idle', lastActiveAt: 0, createdAt: 0, ...extra }) as Task

describe('Work lists open threads by what they need', () => {
  const threads = [
    task('idle1', { executionState: 'idle' }),
    task('asks', { status: 'needs-input' }),
    task('review', { status: 'ready-for-review' }),
    task('runs', { status: 'running' }),
    task('broke', { status: 'failed' }),
    task('queued', { hold: { kind: 'room', host: 'mac' } }),
    task('landing', { executionState: 'idle', delivery: { state: 'queued', position: 2 } as Task['delivery'] }),
    task('idle2', { executionState: 'idle' }),
    task('idle3', { executionState: 'idle' }),
    task('gone', { status: 'archived' }),
  ]
  const shape = (groups: WorkGroup<Task>[]) =>
    groups.map((group) => [group.key, group.threads.map((entry) => entry.id), group.hidden])

  it('puts what needs the person first, then work, waits for room, landing and idle, leaving empty groups out', () => {
    expect(shape(groupByWork(threads))).toEqual([
      ['needs-you', ['asks', 'broke'], 0],
      ['running', ['runs'], 0],
      ['waiting', ['queued'], 0],
      ['landing', ['review', 'landing'], 0],
      ['idle', ['idle1', 'idle2', 'idle3'], 0],
    ])
    expect(groupByWork([task('a', { executionState: 'idle' })]).map((group) => group.label)).toEqual(['Idle'])
  })

  it('reads the group from the lifecycle: an open pull request lands, a paused goal needs the person', () => {
    const pr = { state: 'open', url: 'u', number: 1 } as Task['pullRequest']
    expect(workGroup(task('pr', { executionState: 'idle', pullRequest: pr }))).toBe('landing')
    expect(workGroup(task('goal', { executionState: 'idle' }), { status: 'paused' })).toBe('needs-you')
    expect(workGroup(task('limit', { waitingUntil: 9 }))).toBe('needs-you')
  })

  it('caps Ready to land and Idle until expanded, never what needs the person, runs or waits for room', () => {
    const many = [...threads, task('asks2', { status: 'needs-input' }), task('runs2', { status: 'running' })]
    expect(shape(groupByWork(many, { limit: 1 }))).toEqual([
      ['needs-you', ['asks', 'broke', 'asks2'], 0],
      ['running', ['runs', 'runs2'], 0],
      ['waiting', ['queued'], 0],
      ['landing', ['review'], 1],
      ['idle', ['idle1'], 2],
    ])
    const open = groupByWork(many, { limit: 1, expanded: new Set(['idle']) }).at(-1)!
    expect([open.threads.length, open.total, open.hidden]).toEqual([3, 3, 0])
  })

  it('sums what runs, needs the person and waits for room for the summary, leaving out what has none', () => {
    expect(workSummary(groupByWork(threads))).toEqual([
      { text: '{0} running', values: { 0: 1 } },
      { text: '{0} need you', values: { 0: 2 } },
      { text: '{0} waiting for room', values: { 0: 1 } },
    ])
    expect(workSummary(groupByWork([task('asks', { status: 'needs-input' })]))).toEqual([
      { text: '1 needs you', values: { 0: 1 } },
    ])
    expect(workSummary([])).toEqual([])
  })
})
