import type { MessageOrigin, ThreadReportOutcome } from '../types'
import { WORK_CHECK_LABELS, type WorkCheck } from '../workCards'

type Report = Extract<MessageOrigin, { kind: 'thread-report' }>
type Say = (text: string, values?: Record<string, string | number>) => string

/** The tone a report's status reads in, as the app's own colour roles. */
export type ReportTone = 'good' | 'warn' | 'bad' | 'muted'

/** Each final outcome's one word, as English translation keys, and its tone: the same on the desktop and the phone. */
export const REPORT_STATUS: Record<ThreadReportOutcome, { label: string; tone: ReportTone }> = {
  completed: { label: 'Finished', tone: 'good' },
  'needs-input': { label: 'Needs you', tone: 'warn' },
  failed: { label: 'Failed', tone: 'bad' },
  interrupted: { label: 'Interrupted', tone: 'muted' },
  cancelled: { label: 'Stopped', tone: 'muted' },
}

const CHECK_TONE: Record<WorkCheck['verdict'], ReportTone> = {
  passed: 'good',
  failed: 'bad',
  running: 'muted',
  stale: 'warn',
  masked: 'warn',
  'no-tests': 'warn',
}

/** One fact on a report's row: where its work is, and each check with how it went. */
export interface ReportFact {
  text: string
  /** Set on a branch or commit, which read in the code font. */
  code?: true
  tone?: ReportTone
  /** What a screen reader and a hover say, where the text alone is a command or a hash. */
  label?: string
}

/**
 * What a thread's report says it delivered, in the order the row shows it: branch, commit, whether it is pushed, then
 * each check. A report from before these were recorded has none, and the row shows only its title and status.
 */
export function reportFacts(report: Report, say: Say): ReportFact[] {
  const facts: ReportFact[] = []
  if (report.branch) facts.push({ text: report.branch, code: true, label: say('Branch {0}', { 0: report.branch }) })
  if (report.commit)
    facts.push({ text: report.commit.slice(0, 7), code: true, label: say('Commit {0}', { 0: report.commit }) })
  if (report.pushed !== undefined)
    facts.push(report.pushed ? { text: say('Pushed'), tone: 'good' } : { text: say('Not pushed yet'), tone: 'warn' })
  for (const check of report.checks ?? []) {
    const verdict = say(WORK_CHECK_LABELS[check.verdict])
    facts.push({
      text: check.command,
      code: true,
      tone: CHECK_TONE[check.verdict],
      label: `${check.command}: ${verdict}`,
    })
  }
  return facts
}
