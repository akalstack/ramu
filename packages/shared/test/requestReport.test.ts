import { describe, expect, it } from 'vitest'
import {
  requestDigest,
  requestHeadline,
  requestProgress,
  requestSection,
  requestSections,
} from '../src/chat/requestReport'
import type { ThreadLifecycle } from '../src/chat/threadLifecycle'
import type { ThreadReportOrigin } from '../src/types'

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
    expect(requestSection(report('a', { quickCheck: 'failed', delivery: 'local' }))).toBe('needs-you')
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
      report('checks', { quickCheck: 'failed' }),
      report('asks', { outcome: 'needs-input' }),
      report('done', { delivery: 'none' }),
    ])
    expect(sections.map((entry) => [entry.section, entry.reports.map((each) => each.taskId)])).toEqual([
      ['needs-you', ['asks', 'checks', 'failed']],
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
      text: '{0} threads settled · {1} need you',
      values: { '0': 2, '1': 1 },
    })
  })

  it('writes the agent’s digest under the same headings, with due follow-ups', () => {
    const text = requestDigest(
      'Add dark mode',
      [
        { from: report('web', { delivery: 'landed' }), brief: '"Web" (threadId web): finished · delivered' },
        { from: report('api', { outcome: 'failed' }), brief: '"API" (threadId api): it failed · tests broke' },
      ],
      ['Tell the person both are live.'],
    )
    expect(text).toContain('Every thread you started for "Add dark mode" has settled (2)')
    expect(text.indexOf('Needs you:\n- "API"')).toBeLessThan(text.indexOf('Landed or on its way:\n- "Web"'))
    expect(text).toContain('act on your note: Tell the person both are live.')
  })
})

describe('a running request’s line', () => {
  const running: ThreadLifecycle = { state: 'running' }
  const finished: ThreadLifecycle = { state: 'running', outcome: 'finished' }
  const asks: ThreadLifecycle = { state: 'waiting', waiting: { on: 'person', why: 'input' } }

  it('says nothing until one settles, then counts in place', () => {
    expect(requestProgress([running, running])).toBeNull()
    expect(requestProgress([finished, running])).toEqual({
      text: '{0} of {1} settled · one report when all are',
      values: { '0': 1, '1': 2, '2': 0 },
    })
    expect(requestProgress([asks, running])).toEqual({
      text: '{0} of {1} settled · {2} need you',
      values: { '0': 1, '1': 2, '2': 1 },
    })
    expect(requestProgress([asks, finished])).toEqual({
      text: 'All {1} settled · {2} need you',
      values: { '0': 2, '1': 2, '2': 1 },
    })
    // Waiting on checks or room is still work under way.
    expect(requestProgress([{ state: 'waiting', waiting: { on: 'checks', commands: 1 } }, finished])).toEqual({
      text: '{0} of {1} settled · one report when all are',
      values: { '0': 1, '1': 2, '2': 0 },
    })
  })
})
