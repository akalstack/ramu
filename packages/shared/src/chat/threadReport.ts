import type { ThreadReportOrigin, ThreadReportOutcome } from '../types'
import type { TranslationValues } from '../i18n'
import { claimLine, WORK_CHECK_LABELS, type WorkCheck } from '../workCards'
import { landedLine, lifecycleChip } from './threadLifecycle'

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

const landedPoint = (commit: string, line: ReturnType<typeof landedLine>, say: Say) =>
  line ? { line: say(line.label, line.values), commit } : null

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
      : report.midWork
        ? { text: say('Stopped mid-work'), tone: 'warn' as const }
        : { text: say(REPORT_STATUS[report.outcome].label), tone: REPORT_STATUS[report.outcome].tone }
  const delivered = lifecycle?.delivered
  // Work already on the base branch, whether its commit reached it or Ramu's line landed it, says so with its commit in
  // one point, so the commit needs no link of its own.
  const landedCommit = delivered?.url
    ? null
    : report.landed && report.commit
      ? { line: say('Landed on {0} as {1}', { 0: report.landed, 1: report.commit.slice(0, 7) }), commit: report.commit }
      : lifecycle?.state === 'delivered' && lifecycle.delivered?.commit
        ? landedPoint(lifecycle.delivered.commit, landedLine(lifecycle.delivered), say)
        : null
  const link: ShortReport['link'] = delivered?.url
    ? { kind: 'url', url: delivered.url, text: delivered.number ? `#${delivered.number}` : say('Pull request') }
    : report.commit && !landedCommit
      ? { kind: 'commit', text: report.commit.slice(0, 7), label: say('Commit {0}', { 0: report.commit }) }
      : undefined
  const points: ReportFact[] = []
  if (landedCommit)
    points.push({ text: landedCommit.line, tone: 'good', label: say('Commit {0}', { 0: landedCommit.commit }) })
  else if (report.landed && !delivered?.url) points.push({ text: say('On {0}', { 0: report.landed }), tone: 'good' })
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

/**
 * Whether a report asks something of the person: a thread that failed, was stopped or waits on them (a decision or a
 * question), or a check that failed. Such a report shows open, with why and what to do, wherever it appears.
 */
export function reportNeedsYou(report: Report): boolean {
  if (report.outcome === 'failed' || report.outcome === 'cancelled' || report.outcome === 'needs-input') return true
  if (report.lifecycle?.state === 'waiting' && report.lifecycle.waiting?.on === 'person') return true
  return (report.checks ?? []).some((check) => check.verdict === 'failed')
}

/**
 * How much of a report shows before a click: `open` (the result, why, the thread's words and its actions), `short` (the
 * result, where the work went and at most three points) or `line` (the result alone). A report the chat already
 * answered folds to its line unless it is the newest; in a batch, each routine report is one line so all read at once.
 */
export type ReportShow = 'open' | 'short' | 'line'

export function reportShow(report: Report, place: { answered: boolean; grouped: boolean }): ReportShow {
  if (place.answered) return 'line'
  if (reportNeedsYou(report)) return 'open'
  return place.grouped ? 'line' : 'short'
}

/** The most pictures a report shows as thumbnails. */
const REPORT_PICTURES_MAX = 4
const PICTURE = /\.(?:png|jpe?g|gif|webp)$/i
/** A Markdown image or link, its address plain or in angle brackets (which allows spaces). */
const MARKDOWN_TARGET = /!?\[([^\]]*)\]\((?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g
/** A bare absolute path, as agents often write a screenshot's location. */
const BARE_PATH = /(?:^|[\s(])(\/[^\s)<>"'`]+\.(?:png|jpe?g|gif|webp))(?=$|[\s),.;:])/gim

/**
 * The screenshots a report's words link, in order and each once: Markdown images, links to picture files and bare paths
 * to them. Each shows as a small thumbnail that opens larger.
 */
export function reportPictures(report: Pick<Report, 'detail'>): { src: string; alt: string }[] {
  const text = report.detail ?? ''
  const found: { at: number; src: string; alt: string }[] = []
  for (const match of text.matchAll(MARKDOWN_TARGET)) {
    const src = (match[2] ?? match[3] ?? '').trim()
    if (PICTURE.test(src) || (match[0].startsWith('!') && /^(?:https?:|\/|\.)/.test(src)))
      found.push({ at: match.index, src, alt: match[1] ?? '' })
  }
  const linked = text.replace(MARKDOWN_TARGET, (whole) => ' '.repeat(whole.length))
  for (const match of linked.matchAll(BARE_PATH)) found.push({ at: match.index, src: match[1]!, alt: '' })
  const seen = new Set<string>()
  return found
    .sort((a, b) => a.at - b.at)
    .filter((entry) => !seen.has(entry.src) && seen.add(entry.src))
    .slice(0, REPORT_PICTURES_MAX)
    .map(({ src, alt }) => ({ src, alt: alt || src.split('/').at(-1)! }))
}
