import { expect, it } from 'vitest'
import { reportKind, reportsHeadline } from '../src/chat/threadReports'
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

it('heads a card of several reports with how many finished and how many wait to be delivered', () => {
  expect(
    reportsHeadline([
      report('completed', { delivery: 'local' }),
      report('completed', { delivery: 'pushed' }),
      report('completed', { delivery: 'landed' }),
    ]),
  ).toEqual({ text: '{0} threads finished · {1} ready to deliver', values: { '0': 3, '1': 2 } })
  expect(reportsHeadline([report('completed', { delivery: 'none' }), report('completed')])).toEqual({
    text: '{0} threads finished',
    values: { '0': 2 },
  })
  expect(reportsHeadline([report('completed'), report('needs-input')])).toEqual({
    text: 'Updates from {0} threads',
    values: { '0': 2 },
  })
})
