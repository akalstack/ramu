import { expect, it } from 'vitest'
import { reportStateLabel } from '../src/chat/threadReport'
import { collapseReports, earlierReportLines, reportKind, reportsHeadline } from '../src/chat/threadReports'
import type { ThreadReportOrigin } from '../src/types'

const report = (
  outcome: ThreadReportOrigin['outcome'],
  more: Partial<ThreadReportOrigin> = {},
): ThreadReportOrigin => ({
  kind: 'thread-report',
  taskId: `t-${Math.random()}`,
  title: 'T',
  outcome,
  ...more,
})

it('sorts reports by what they ask of the starting thread', () => {
  expect(reportKind('completed')).toBe('result')
  expect(reportKind('needs-input')).toBe('needs-you')
  expect(reportKind('failed')).toBe('needs-you')
  expect(reportKind('interrupted')).toBe('needs-you')
  // The person stopped it themselves: nothing is needed of anyone.
  expect(reportKind('cancelled')).toBe('status')
})

it('heads a card of several reports with how many finished', () => {
  expect(reportsHeadline([report('completed', { delivery: 'none' }), report('completed')])).toEqual({
    text: '{0} threads finished',
    values: { '0': 2 },
  })
  expect(reportsHeadline([report('completed'), report('needs-input')])).toEqual({
    text: 'Updates from {0} threads',
    values: { '0': 2 },
  })
})

it('shows a thread that reported twice once, keeping what only the first carried', () => {
  const first = report('failed', { taskId: 't', reason: 'Tests failed', followUps: ['Merge it'] })
  const second = report('completed', { taskId: 't', detail: 'Fixed.' })
  const [only, ...rest] = collapseReports([first, second])
  expect(rest).toEqual([])
  expect(only).toMatchObject({ outcome: 'completed', detail: 'Fixed.', followUps: ['Merge it'] })
  expect(only).not.toHaveProperty('reason')
  expect(earlierReportLines(only!)).toEqual([
    { outcome: 'failed', text: 'Earlier it failed: {0}', values: { '0': 'Tests failed' } },
  ])
})

it('says a thread that reported and started again is working again', () => {
  expect(reportStateLabel(report('completed'), 'working')).toBe('Working again')
  expect(reportStateLabel(report('completed'), 'done')).toBe('Done')
  // Answering its question is what it was waiting for.
  expect(reportStateLabel(report('needs-input'), 'working')).toBe('Working')
})
