import type { ThreadReportOrigin, ThreadReportOutcome } from '../types'
import { clipText } from '../text'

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

/**
 * The line over several reports shown as one card, as a phrase to translate with its values: how many finished, or
 * simply how many threads there is news from when not all finished.
 */
export function reportsHeadline(reports: readonly ThreadReportOrigin[]): {
  text: string
  values: Record<string, number>
} {
  const count = reports.length
  if (!reports.every((report) => report.outcome === 'completed'))
    return { text: 'Updates from {0} threads', values: { '0': count } }
  return { text: '{0} threads finished', values: { '0': count } }
}

/**
 * One report a thread, where its first one stood: the latest, keeping what only an earlier one carried, such as a
 * question, a failure or the follow-up it completed. A thread can finish several turns before anyone reads it.
 */
export function collapseReports(reports: readonly ThreadReportOrigin[]): ThreadReportOrigin[] {
  const byThread = new Map<string, ThreadReportOrigin>()
  for (const report of reports) {
    const before = byThread.get(report.taskId)
    byThread.set(report.taskId, before ? laterReport(before, report) : report)
  }
  return [...byThread.values()]
}

function laterReport(before: ThreadReportOrigin, next: ThreadReportOrigin): ThreadReportOrigin {
  const said = before.reason ?? before.detail
  const earlier = [
    ...(before.earlier ?? []),
    ...(before.outcome === 'needs-input' || before.outcome === 'failed'
      ? [{ outcome: before.outcome, ...(said ? { words: clipText(said, 500) } : {}) }]
      : []),
  ]
  const followUps = [...new Set([...(before.followUps ?? []), ...(next.followUps ?? [])])]
  const detail = next.detail ?? before.detail
  return {
    ...next,
    ...(detail ? { detail } : {}),
    ...(followUps.length ? { followUps } : {}),
    ...(earlier.length ? { earlier } : {}),
  }
}

/** A line for each question or failure an earlier report carried, as a phrase to translate. */
export function earlierReportLines(
  report: ThreadReportOrigin,
): { outcome: 'needs-input' | 'failed'; text: string; values: Record<string, string> }[] {
  return (report.earlier ?? []).map(({ outcome, words }): ReturnType<typeof earlierReportLines>[number] => {
    const line = words?.split('\n').find((entry) => entry.trim())
    const asked = outcome === 'needs-input'
    if (!line) return { outcome, text: asked ? 'Earlier it asked you something' : 'Earlier it failed', values: {} }
    return {
      outcome,
      text: asked ? 'Earlier it asked: {0}' : 'Earlier it failed: {0}',
      values: { '0': clipText(line.trim(), 200) },
    }
  })
}
