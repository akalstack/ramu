import { describe, expect, it } from 'vitest'
import {
  requestCount,
  requestDigest,
  requestHeadline,
  requestProgress,
  requestSection,
  requestSections,
  type RequestCount,
} from '../src/chat/requestReport'
import { threadLifecycle, type ThreadLifecycle } from '../src/chat/threadLifecycle'
import { translate } from '../src/i18n'
import type { ThreadHold, ThreadReportOrigin } from '../src/types'

const report = (taskId: string, rest: Partial<ThreadReportOrigin> = {}): ThreadReportOrigin => ({
  kind: 'thread-report',
  taskId,
  title: taskId,
  outcome: 'completed',
  ...rest,
})

describe('a request’s combined report', () => {
  it('puts each thread where the person acts on it', () => {
    expect(requestSection(report('a', { outcome: 'needs-input' }))).toBe('needs-you')
    expect(requestSection(report('a', { outcome: 'failed' }))).toBe('needs-you')
    expect(requestSection(report('a', { outcome: 'interrupted' }))).toBe('needs-you')
    expect(requestSection(report('a', { midWork: true }))).toBe('needs-you')
    expect(
      requestSection(report('a', { lifecycle: { state: 'waiting', waiting: { on: 'person', why: 'approval' } } })),
    ).toBe('needs-you')
    expect(requestSection(report('a', { delivery: 'landed' }))).toBe('landed')
    expect(requestSection(report('a', { delivery: 'pull-request' }))).toBe('landed')
    expect(requestSection(report('a', { lifecycle: { state: 'delivered', delivered: { via: 'merged' } } }))).toBe(
      'landed',
    )
    expect(requestSection(report('a', { delivery: 'local' }))).toBe('done')
    expect(requestSection(report('a', { delivery: 'none' }))).toBe('done')
    expect(requestSection(report('a', { outcome: 'cancelled' }))).toBe('skipped')
  })

  it('orders sections needs-you first, and questions ahead of failures within it', () => {
    const sections = requestSections([
      report('skipped', { outcome: 'cancelled' }),
      report('landed', { delivery: 'landed' }),
      report('failed', { outcome: 'failed' }),
      report('asks', { outcome: 'needs-input' }),
      report('done', { delivery: 'none' }),
    ])
    expect(sections.map((entry) => [entry.section, entry.reports.map((each) => each.taskId)])).toEqual([
      ['needs-you', ['asks', 'failed']],
      ['landed', ['landed']],
      ['done', ['done']],
      ['skipped', ['skipped']],
    ])
  })

  it('heads the card with how many need the person', () => {
    expect(requestHeadline([report('a'), report('b')])).toEqual({
      text: 'All {0} threads finished',
      values: { '0': 2 },
    })
    expect(requestHeadline([report('a'), report('b', { outcome: 'failed' })])).toEqual({
      text: '{0} of {1} done · 1 needs you',
      values: { '0': 1, '1': 2, '2': 1 },
    })
  })

  it('counts one that went on since it reported as it stands now', () => {
    const reports = [report('a'), report('b', { outcome: 'needs-input' })]
    const now = (status: 'running' | 'idle') => () => threadLifecycle({ status, executionState: status })
    expect(requestHeadline(reports, now('running'))).toEqual({ text: '{0} of {1} done', values: { '0': 1, '1': 2 } })
    expect(requestHeadline(reports, now('idle')).text).toBe('All {0} threads finished')
  })

  it('writes the agent’s digest under the same headings', () => {
    const text = requestDigest('Add dark mode', [
      { from: report('web', { delivery: 'landed' }), brief: '"Web" (threadId web): finished · delivered' },
      { from: report('api', { outcome: 'failed' }), brief: '"API" (threadId api): it failed · tests broke' },
    ])
    expect(text).toContain('Every thread you started for "Add dark mode" has settled (2)')
    expect(text.indexOf('Needs you:\n- "API"')).toBeLessThan(text.indexOf('Delivered:\n- "Web"'))
  })
})

describe('a running request’s line', () => {
  const idle = { status: 'idle', executionState: 'idle' } as const
  const states = {
    working: threadLifecycle({ status: 'running', executionState: 'running' }),
    queued: threadLifecycle({ ...idle, hold: { kind: 'room', position: 2 } as ThreadHold }),
    'on checks': { state: 'waiting', waiting: { on: 'checks', commands: 1 } },
    paused: threadLifecycle({ ...idle, paused: true }),
    'goal blocked': threadLifecycle(idle, { status: 'blocked' }),
    'needs you': threadLifecycle({
      status: 'needs-input',
      inputSummary: { count: 1, approvals: 0, connectors: 0, requests: [] },
    }),
    failed: threadLifecycle({ status: 'failed', executionState: 'failed' }),
    stopped: threadLifecycle({ status: 'idle', executionState: 'stopped' }),
    finished: threadLifecycle(idle),
    'marked done': threadLifecycle({ ...idle, doneAt: 1 }),
    delivered: threadLifecycle(idle, null, { delivered: { via: 'pushed' } }),
    archived: threadLifecycle({ status: 'archived' }),
  } satisfies Record<string, ThreadLifecycle>

  it.each<[keyof typeof states, RequestCount]>([
    ['working', 'working'],
    ['queued', 'working'],
    ['on checks', 'working'],
    ['paused', 'working'],
    ['goal blocked', 'working'],
    ['needs you', 'needs-you'],
    ['failed', 'needs-you'],
    ['stopped', 'done'],
    ['finished', 'done'],
    ['marked done', 'done'],
    ['delivered', 'done'],
    ['archived', 'done'],
  ])('counts a thread that is %s once, as %s', (state, group) => {
    expect(requestCount(states[state])).toBe(group)
    const line = requestProgress([states[state], states.working, states.working])
    expect(line?.values['0'] ?? 0).toBe(group === 'done' ? 1 : 0)
    expect(line?.values['2'] ?? 0).toBe(group === 'needs-you' ? 1 : 0)
  })

  const said = (...names: (keyof typeof states)[]) => {
    const line = requestProgress(names.map((name) => states[name]))
    return line && [translate('en', line.text, line.values), translate('id', line.text, line.values)]
  }

  it('never counts a thread that waits for the person as done', () => {
    expect(said('finished', 'needs you', 'working')).toEqual([
      '1 of 3 done · 1 needs you',
      '1 dari 3 selesai · 1 perlu tindakanmu',
    ])
    expect(said('needs you', 'failed', 'finished')?.[0]).toBe('1 of 3 done · 2 need you')
    expect(said('needs you', 'working')?.[0]).toBe('0 of 2 done · 1 needs you')
  })

  it('says nothing while all work, then counts in place until all are done', () => {
    expect(said('working', 'queued')).toBeNull()
    expect(said('finished', 'working')?.[0]).toBe('1 of 2 done · one report when all are')
    expect(said('finished', 'archived')).toEqual(['All 2 done', 'Semua 2 selesai'])
  })
})
