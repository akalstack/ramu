import type { ThreadReportOrigin, ThreadReportOutcome } from '../types'
import type { TranslationValues } from '../i18n'
import { claimLine, WORK_CHECK_LABELS, type WorkCheck } from '../workCards'
import { lifecycleChip } from './threadLifecycle'

type Report = ThreadReportOrigin
type Say = (text: string, values?: TranslationValues) => string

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
  if (report.landed) facts.push({ text: say('On {0}', { 0: report.landed }), tone: 'good' })
  else if (report.pushed !== undefined)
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

/** A report as the chat shows it: one result line, where its work is, at most three points and its warnings folded. */
export interface ShortReport {
  /** How it ended, or for finished work what Ramu saw of it: delivered, verified or finished. */
  result: { text: string; tone: ReportTone }
  /** Where to see the work: its pull request's page, or its commit. */
  link?: { kind: 'url'; url: string; text: string } | { kind: 'commit'; text: string; label: string }
  /** At most three facts that matter most, in order: where the work went, then its checks. */
  points: ReportFact[]
  /** Warnings, one line each: checks whose result says nothing, claims Ramu did not observe. */
  notes: string[]
}

/** A report's checks that say nothing either way, with why. */
const DOUBTFUL_CHECKS: ReadonlySet<WorkCheck['verdict']> = new Set(['masked', 'no-tests', 'stale', 'running'])

/**
 * The short form of a report: the result line from its lifecycle state, the pull request or commit, the points that
 * matter (pushed or not, checks passed or failed), and every warning folded into `notes`. `reportFacts` keeps the whole
 * list for Show more.
 */
export function shortReport(report: Report, say: Say): ShortReport {
  const lifecycle = report.lifecycle
  const chip = report.outcome === 'completed' && lifecycle ? lifecycleChip(lifecycle) : null
  const result =
    chip && (lifecycle?.state === 'delivered' || lifecycle?.state === 'verified')
      ? { text: say(chip.label, chip.values), tone: 'good' as const }
      : { text: say(REPORT_STATUS[report.outcome].label), tone: REPORT_STATUS[report.outcome].tone }
  const delivered = lifecycle?.delivered
  const link: ShortReport['link'] = delivered?.url
    ? { kind: 'url', url: delivered.url, text: delivered.number ? `#${delivered.number}` : say('Pull request') }
    : report.commit
      ? { kind: 'commit', text: report.commit.slice(0, 7), label: say('Commit {0}', { 0: report.commit }) }
      : undefined
  const points: ReportFact[] = []
  if (report.landed && !delivered?.url) points.push({ text: say('On {0}', { 0: report.landed }), tone: 'good' })
  else if (report.pushed === false) points.push({ text: say('Not pushed yet'), tone: 'warn' })
  else if (report.pushed && report.branch && !delivered?.url)
    points.push({ text: say('Pushed from {0}', { 0: report.branch }), tone: 'good' })
  const checks = report.checks ?? []
  for (const check of checks.filter((entry) => entry.verdict === 'failed'))
    points.push({
      text: say('Failed: {0}', { 0: check.command }),
      tone: 'bad',
      label: `${check.command}: ${say(WORK_CHECK_LABELS.failed)}`,
    })
  const passed = checks.filter((entry) => entry.verdict === 'passed').map((entry) => entry.command)
  if (passed.length)
    points.push({
      text:
        passed.length === 1 ? say('Passed: {0}', { 0: passed[0]! }) : say('{0} checks passed', { 0: passed.length }),
      tone: 'good',
      label: passed.join(', '),
    })
  const notes = [
    ...checks
      .filter((check) => DOUBTFUL_CHECKS.has(check.verdict))
      .map((check) => `${check.command}: ${say(WORK_CHECK_LABELS[check.verdict])}`),
    ...(report.unobserved ?? []).map((claim) => say(claimLine(claim), { 0: claim.text })),
  ]
  return { result, ...(link ? { link } : {}), points: points.slice(0, 3), notes }
}
