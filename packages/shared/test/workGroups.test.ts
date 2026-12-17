import { describe, expect, it } from 'vitest'
import type { Task } from '../src/types'
import { staysInView, workGroup } from '../src/workGroups'

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, projectId: 'p', title: id, status: 'idle', lastActiveAt: 0, createdAt: 0, ...extra }) as Task

describe('What Work’s open threads need', () => {
  const threads = [
    task('idle1', { executionState: 'idle' }),
    task('asks', { status: 'needs-input' }),
    task('review', { status: 'ready-for-review' }),
    task('runs', { status: 'running' }),
    task('broke', { status: 'failed' }),
    task('queued', { hold: { kind: 'room', host: 'mac' } }),
    task('landing', {
      executionState: 'idle',
      pullRequest: { state: 'open', url: 'u', number: 2 } as Task['pullRequest'],
    }),
    task('idle2', { executionState: 'idle' }),
    task('idle3', { executionState: 'idle' }),
    task('gone', { status: 'archived' }),
  ]
  it('reads what a thread needs from its lifecycle: an open pull request lands, a paused goal and a usage limit wait', () => {
    expect(threads.map((entry) => workGroup(entry))).toEqual([
      'idle',
      'needs-you',
      'landing',
      'running',
      'needs-you',
      'waiting',
      'landing',
      'idle',
      'idle',
      'idle',
    ])
    const pr = { state: 'open', url: 'u', number: 1 } as Task['pullRequest']
    expect(workGroup(task('pr', { executionState: 'idle', pullRequest: pr }))).toBe('landing')
    expect(workGroup(task('goal', { executionState: 'idle' }), { status: 'paused' })).toBe('waiting')
    expect(workGroup(task('limit', { waitingUntil: 9 }))).toBe('waiting')
  })

  it('keeps in view what needs the person, runs or waits for room, and lets landing and idle threads fold', () => {
    expect(threads.filter((entry) => staysInView(entry)).map((entry) => entry.id)).toEqual([
      'asks',
      'runs',
      'broke',
      'queued',
    ])
  })
})
