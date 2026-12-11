import type { ThreadReportOrigin, ThreadReportOutcome } from '../types'

/**
 * What a thread's report asks of the thread that started or follows it:
 * - `needs-you`: a question, an approval or a failure; it wakes that thread at once.
 * - `result`: it finished with something to relay or deliver; it waits a little for other results and wakes it once.
 * - `status`: nothing is needed (the person stopped it themselves); it wakes nobody.
 */
export type ReportKind = 'needs-you' | 'result' | 'status'

export function reportKind(outcome: ThreadReportOutcome): ReportKind {
  if (outcome === 'completed') return 'result'
  if (outcome === 'cancelled') return 'status'
  return 'needs-you'
}

/** Whether a finished report's work waits for someone to deliver it. */
const readyToDeliver = (report: ThreadReportOrigin) =>
  report.outcome === 'completed' &&
  (report.delivery === 'local' || report.delivery === 'pushed') &&
  report.lifecycle?.state !== 'delivered'

/**
 * The line over several reports shown as one card, as a phrase to translate with its values: how many finished and how
 * many of those wait to be delivered, or simply how many threads there is news from when not all finished.
 */
export function reportsHeadline(reports: readonly ThreadReportOrigin[]): {
  text: string
  values: Record<string, number>
} {
  const count = reports.length
  if (!reports.every((report) => report.outcome === 'completed'))
    return { text: 'Updates from {0} threads', values: { '0': count } }
  const ready = reports.filter(readyToDeliver).length
  return ready
    ? { text: '{0} threads finished · {1} ready to deliver', values: { '0': count, '1': ready } }
    : { text: '{0} threads finished', values: { '0': count } }
}
