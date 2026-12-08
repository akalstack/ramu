import { describe, expect, it } from 'vitest'
import { chatThreadGroups, chatThreadLine, chatThreadSummary } from '../src/chat/chatThreads'
import { chatRowStatus } from '../src/chat/threadStatus'
import type { Task } from '../src/types/workspace'

const NOW = 10 * 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  title: id,
  projectId: 'project',
  status: 'idle',
  mode: 'current',
  workspaceId: null,
  createdAt: 1,
  lastActiveAt: NOW - HOUR,
  pinnedAt: null,
  executionState: 'idle',
  ...extra,
})

const grouped = (tasks: Task[]) =>
  Object.fromEntries(chatThreadGroups(tasks).map((group) => [group.key, group.threads.map((entry) => entry.id)]))

const pushed = {
  state: 'delivered' as const,
  delivered: { via: 'pushed' as const, branch: 'main', commit: '375924053' },
}

describe('chatThreadGroups', () => {
  it('lists Needs you, then Running (waiting for room included), then Finished', () => {
    const groups = chatThreadGroups([
      task('finished'),
      task('working', { status: 'running' }),
      task('room', { hold: { kind: 'room', host: 'mac' } }),
      task('question', { status: 'needs-input' }),
      task('failed', { status: 'failed' }),
    ])
    expect(groups.map((group) => [group.key, group.label])).toEqual([
      ['needs-you', 'Needs you'],
      ['running', 'Running'],
      ['finished', 'Finished'],
    ])
    expect(grouped(groups.flatMap((group) => group.threads))).toEqual({
      'needs-you': expect.arrayContaining(['question', 'failed']),
      running: expect.arrayContaining(['working', 'room']),
      finished: ['finished'],
    })
  })

  it('puts the newest activity first in each group, pinned or not', () => {
    expect(
      grouped([
        task('old-run', { status: 'running', lastActiveAt: NOW - 16 * 60_000 }),
        task('new-run', { status: 'running', lastActiveAt: NOW - 3 * 60_000 }),
        task('mid-run', { status: 'running', lastActiveAt: NOW - 7 * 60_000, pinnedAt: 1 }),
        task('old-done', { lastActiveAt: NOW - 3 * HOUR }),
        task('new-done', { lastActiveAt: NOW - 6 * 60_000 }),
      ]),
    ).toEqual({ running: ['new-run', 'mid-run', 'old-run'], finished: ['new-done', 'old-done'] })
  })

  it('keeps a thread working toward an unfinished goal between turns under Running', () => {
    expect(grouped([task('goal', { goalState: { status: 'active', objective: 'ship it' } })])).toEqual({
      running: ['goal'],
    })
  })

  it('leaves out the empty groups', () => {
    expect(chatThreadGroups([task('working', { status: 'running' })]).map((group) => group.key)).toEqual(['running'])
  })
})

describe('chatThreadSummary', () => {
  const summary = (tasks: Task[]) => chatThreadSummary(chatThreadGroups(tasks))

  it('counts running threads and the ones that need the person, leaving finished ones out', () => {
    expect(
      summary([
        task('finished'),
        task('working', { status: 'running' }),
        task('room', { hold: { kind: 'room', host: 'mac' } }),
        task('question', { status: 'needs-input' }),
      ]),
    ).toEqual([
      { text: '{0} running', values: { 0: 2 } },
      { text: '1 needs you', values: { 0: 1 } },
    ])
  })

  it('drops a part whose count is zero', () => {
    expect(summary([task('working', { status: 'running' })])).toEqual([{ text: '{0} running', values: { 0: 1 } }])
    expect(summary([task('question', { status: 'needs-input' }), task('failed', { status: 'failed' })])).toEqual([
      { text: '{0} need you', values: { 0: 2 } },
    ])
  })

  it('says nothing when every thread has finished, so the pill hides', () => {
    expect(summary([task('finished')])).toEqual([])
    expect(summary([])).toEqual([])
  })
})

describe('delivered threads leave the section', () => {
  it('drops a thread once its pull request merged or its work was pushed onto main', () => {
    expect(
      grouped([
        task('pushed-main', { lifecycle: pushed }),
        task('merged', {
          pullRequest: { number: 7, state: 'merged', url: 'https://x/7' } as Task['pullRequest'],
        }),
        task('pushed-branch', {
          lifecycle: { ...pushed, delivered: { ...pushed.delivered, branch: 'ramu/feature' } },
        }),
      ]),
    ).toEqual({ finished: ['pushed-branch'] })
  })

  it('keeps an open pull request, a finished thread that delivered nothing, and live work however old', () => {
    const old = NOW - 3 * 24 * HOUR
    expect(
      grouped([
        task('open-pr', {
          lastActiveAt: old,
          pullRequest: { number: 8, state: 'open', url: 'https://x/8' } as Task['pullRequest'],
        }),
        task('undelivered', { lastActiveAt: old - 1 }),
        task('delivered-but-asking', { lastActiveAt: old, lifecycle: pushed, status: 'needs-input' }),
      ]),
    ).toEqual({ 'needs-you': ['delivered-but-asking'], finished: ['open-pr', 'undelivered'] })
  })

  it('drops archived threads and threads marked done at once', () => {
    expect(
      grouped([task('archived', { status: 'archived' }), task('done', { doneAt: NOW - 60_000 }), task('open')]),
    ).toEqual({ finished: ['open'] })
  })
})

describe('chatThreadLine', () => {
  it('reads the live step while the thread runs', () => {
    expect(chatThreadLine(task('t', { status: 'running', step: { label: 'Running', detail: 'pnpm test' } }))).toEqual({
      label: 'Running',
      detail: 'pnpm test',
      tone: 'running',
    })
  })

  it('says what a held thread waits on', () => {
    expect(chatThreadLine(task('t', { hold: { kind: 'room', host: 'mac' } }))?.label).toBe('Waiting for room')
  })

  it('names where finished work landed, or how the run ended', () => {
    expect(chatThreadLine(task('t', { lifecycle: pushed }))).toEqual({
      label: 'On {0} · {1}',
      values: { 0: 'main', 1: '375924053' },
      tone: 'good',
    })
    expect(chatThreadLine(task('t', { status: 'failed' }))?.label).toBe('Failed')
    expect(chatThreadLine(task('t'))).toBeNull()
  })
})

describe('chatRowStatus', () => {
  it('never calls a chat finished or stopped, so its row shows when it was last active', () => {
    expect(chatRowStatus(task('chat'))).toBeNull()
    expect(chatRowStatus(task('chat', { executionState: 'stopped' }))).toBeNull()
  })

  it('says what a chat does while it works or needs the person, its goal included', () => {
    expect(chatRowStatus(task('chat', { status: 'running' }))?.short).toBe('Working')
    expect(chatRowStatus(task('chat', { status: 'needs-input' }))?.short).toBe('Needs input')
    expect(chatRowStatus(task('chat'), { status: 'active' })?.short).toBe('Goal')
  })
})
