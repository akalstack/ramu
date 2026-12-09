import type { ReportDelivery, ThreadReportOrigin, ThreadReportOutcome } from '../types'
import { ordinal, type TranslationValues } from '../i18n'
import type { DeliveryPlace } from '../ship'
import { checkLabelParts, claimLine, WORK_CHECK_LABELS, type WorkCheck } from '../workCards'
import type { StatusKind } from '../tokens'
import { asksPerson, landedLine, lifecycleChip, type ThreadLifecycle } from './threadLifecycle'

type Report = ThreadReportOrigin
type Say = (text: string, values?: TranslationValues) => string

/** The tone a report's status reads in, as the app's own colour roles. */
export type ReportTone = 'good' | 'warn' | 'bad' | 'muted' | 'accent'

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

/** One point on a report's short form: where its work is, or how its checks went. */
export interface ReportFact {
  text: string
  /** Set on a branch or commit, which read in the code font. */
  code?: true
  tone?: ReportTone
  /** What a screen reader and a hover say, where the text alone is a command or a hash. */
  label?: string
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

/**
 * A report as far as its Git facts hold. An older host read a branch with no commits of its own by its base's head, so
 * its report says the work landed, with the base's commit, while also saying it was never pushed. Work that landed was
 * pushed, so such a report says nothing about where its work is or which commit is its own.
 */
function gitFacts(report: Report): Report {
  if (report.delivery || !report.landed || report.pushed !== false) return report
  const facts = { ...report }
  delete facts.landed
  delete facts.commit
  delete facts.pushed
  return facts
}

/** The thread's own commit, for the card to name; null when it committed nothing or the report cannot say. */
export function reportCommit(report: Report): string | null {
  const facts = gitFacts(report)
  return facts.commit && facts.delivery !== 'none' ? facts.commit : null
}

const landedPoint = (commit: string, line: ReturnType<typeof landedLine>, say: Say) =>
  line ? { line: say(line.label, line.values), commit } : null

/** A report's checks that say nothing either way, with why. */
const DOUBTFUL_CHECKS: ReadonlySet<WorkCheck['verdict']> = new Set(['masked', 'no-tests', 'stale', 'running'])

/**
 * The short form of a report: the result line from its lifecycle state, the pull request or commit, the points that
 * matter (pushed or not, checks passed or failed), and every warning folded into `notes`.
 */
export function shortReport(reported: Report, say: Say): ShortReport {
  const report = gitFacts(reported)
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
  if (report.lifecycle?.state === 'waiting' && asksPerson(report.lifecycle.waiting)) return true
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

/** The one state a report card's chip shows, the same component and words in every card on every device. */
export type ReportState = 'needs-you' | 'working' | 'done' | 'failed' | 'waiting'

/** Each card state's word, as an English translation key, and its tone. */
export const REPORT_STATES: Record<ReportState, { label: string; tone: ReportTone }> = {
  'needs-you': { label: 'Needs you', tone: 'warn' },
  working: { label: 'Working', tone: 'accent' },
  done: { label: 'Done', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  waiting: { label: 'Waiting', tone: 'muted' },
}

/** Each card state as the sidebar's status glyph draws it, so a thread looks the same in the chat and the list. */
export const REPORT_GLYPHS: Record<ReportState, StatusKind> = {
  'needs-you': 'needs-you',
  working: 'running',
  done: 'done',
  failed: 'failed',
  waiting: 'idle',
}

/** What the person is asked for: an approval to review, or a question to answer. */
export type ReportAsk = 'approval' | 'input'

/** The action each ask is offered as, as English translation keys. */
export const REPORT_ASK_LABELS: Record<ReportAsk, string> = {
  approval: 'Review request',
  input: 'Answer',
}

/**
 * What the thread asks of the person now: from its live state where known, so a report whose wait has passed offers
 * nothing, else from what the report said when it was sent.
 */
export function reportAsk(report: Report, live?: ReportLive | null): ReportAsk | null {
  const wait = live ? live.lifecycle.waiting : report.lifecycle?.waiting
  // A stopped goal (blocked, paused, at its turn limit) asks nothing to answer: its thread offers Resume goal instead.
  if (wait?.on === 'person') return wait.why === 'approval' ? 'approval' : wait.why === 'input' ? 'input' : null
  if (live) return null
  return report.outcome === 'needs-input' ? 'input' : null
}

/** What the card knows of the thread now, where it runs on this host; a report from elsewhere has only its own. */
export interface ReportLive {
  lifecycle: ThreadLifecycle
  /** Its place in the line to deliver, while it waits there or lands. */
  delivery?: DeliveryPlace | null
}

/** The card's state: the thread's live state where it is known, else how its report said it ended. */
export function reportState(report: Report, live?: ReportLive | null): ReportState {
  const lifecycle = live?.lifecycle
  if (lifecycle) {
    if (asksPerson(lifecycle.waiting)) return 'needs-you'
    if (lifecycle.state === 'running' && !lifecycle.outcome) return 'working'
    if (lifecycle.state === 'waiting' || lifecycle.state === 'queued') return 'waiting'
  }
  if (report.outcome === 'failed' || (report.checks ?? []).some((check) => check.verdict === 'failed')) return 'failed'
  if (report.outcome === 'needs-input') return 'needs-you'
  if (report.outcome === 'completed' && !report.midWork) return 'done'
  return 'waiting'
}

/** Each delivery state's words, as English translation keys; `landed` names the branch as `{0}`. */
export const REPORT_DELIVERY_LABELS: Record<ReportDelivery, string> = {
  none: 'Nothing committed',
  local: 'Not pushed',
  pushed: 'Pushed',
  'pull-request': 'In a pull request',
  queued: 'In line to land',
  landed: 'On {0}',
}

const DELIVERY_TONE: Record<ReportDelivery, ReportTone> = {
  none: 'muted',
  local: 'warn',
  pushed: 'muted',
  'pull-request': 'accent',
  queued: 'accent',
  landed: 'good',
}

/**
 * Where the work stands, as the card's second line says it: live from the thread where known (its place in the line,
 * where it landed, its pull request), else as the report read it from Git. Older reports say it with `landed` and
 * `pushed`; one without any of these has no line.
 */
export function reportDelivery(
  reported: Report,
  say: Say,
  live?: ReportLive | null,
): { state: ReportDelivery; text: string; tone: ReportTone } | null {
  const report = gitFacts(reported)
  const delivered = live?.lifecycle.delivered
  const place = live?.delivery
  const state: ReportDelivery | undefined = place
    ? 'queued'
    : delivered?.via === 'merged'
      ? 'landed'
      : delivered?.via === 'pull-request'
        ? 'pull-request'
        : (report.delivery ??
          (report.landed
            ? 'landed'
            : report.pushed === true
              ? 'pushed'
              : report.pushed === false
                ? 'local'
                : undefined))
  if (!state) return null
  const base = (delivered?.via === 'merged' && delivered.branch) || report.landed?.replace(/^[^/]+\//, '') || 'main'
  const text =
    state === 'queued' && place
      ? place.state === 'landing'
        ? say('Landing on main')
        : say('In line to land · {2}', { 2: ordinal(place.position) })
      : state === 'landed'
        ? say(REPORT_DELIVERY_LABELS.landed, { 0: base })
        : say(REPORT_DELIVERY_LABELS[state])
  return { state, text, tone: DELIVERY_TONE[state] }
}

/** A check on the card: its short name, its full command for a tooltip or copy, its verdict and how long it took. */
export interface ReportCheck {
  label: string
  command: string
  verdict: WorkCheck['verdict']
  tone: ReportTone
  /** Its verdict in words, for a screen reader beside the icon. */
  status: string
  duration?: string
}

/** How long a check ran, short: "<1s", "42s", "3m 5s". */
export function checkDuration(ms: number, say: Say): string {
  if (ms < 1000) return say('<1s')
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return say('{0}s', { 0: seconds })
  return say('{0}m {1}s', { 0: Math.floor(seconds / 60), 1: seconds % 60 })
}

/** A check's short name in the person's language, from its command; older hosts' checks get the same name. */
export function checkTitle(check: Pick<WorkCheck, 'command' | 'label'>, say: Say): string {
  const parts = checkLabelParts(check.command)
  if (!parts.length) return check.label ?? check.command
  return parts
    .map((part) => {
      const what = part.script ?? say(part.kind)
      return part.scope ? say('{0} {1}', { 0: part.scope, 1: what }) : what
    })
    .join(' + ')
}

/** The report's checks as the card lists them when opened: failures first, then the rest in the order they ran. */
export function reportChecks(report: Report, say: Say): ReportCheck[] {
  const checks = report.checks ?? []
  return [
    ...checks.filter((check) => check.verdict === 'failed'),
    ...checks.filter((check) => check.verdict !== 'failed'),
  ].map((check) => ({
    label: checkTitle(check, say),
    command: check.command,
    verdict: check.verdict,
    tone: CHECK_TONE[check.verdict],
    status: say(WORK_CHECK_LABELS[check.verdict]),
    ...(check.durationMs !== undefined ? { duration: checkDuration(check.durationMs, say) } : {}),
  }))
}

/** Checks that neither passed nor failed, said by what they are: one by its name, several by how many. */
const OPEN_CHECKS: Record<Exclude<WorkCheck['verdict'], 'passed' | 'failed'>, { one: string; many: string }> = {
  running: { one: '{0} still running', many: '{0} checks still running' },
  stale: { one: '{0} ran before the last edit', many: '{0} checks ran before the last edit' },
  masked: { one: '{0} gave no result', many: '{0} checks gave no result' },
  'no-tests': { one: '{0} ran no tests', many: '{0} checks ran no tests' },
}

/**
 * The card's one line about checks: a failure names the check ("typecheck failed", or how many failed), otherwise how
 * many passed, then each kind of check that did neither in words ("tests still running"). Null without checks.
 */
export function reportCheckSummary(report: Report, say: Say): { text: string; tone: ReportTone } | null {
  const checks = report.checks ?? []
  if (!checks.length) return null
  const failed = checks.filter((check) => check.verdict === 'failed')
  if (failed.length === 1) return { text: say('{0} failed', { 0: checkTitle(failed[0]!, say) }), tone: 'bad' }
  if (failed.length) return { text: say('{0} checks failed', { 0: failed.length }), tone: 'bad' }
  const passed = checks.filter((check) => check.verdict === 'passed').length
  const open = (Object.keys(OPEN_CHECKS) as (keyof typeof OPEN_CHECKS)[])
    .map((verdict) => ({ verdict, each: checks.filter((check) => check.verdict === verdict) }))
    .filter((group) => group.each.length)
  const parts = [
    passed ? (passed === 1 ? say('1 check passed') : say('{0} checks passed', { 0: passed })) : '',
    ...open.map(({ verdict, each }) =>
      each.length === 1
        ? say(OPEN_CHECKS[verdict].one, { 0: checkTitle(each[0]!, say) })
        : say(OPEN_CHECKS[verdict].many, { 0: each.length }),
    ),
  ].filter(Boolean)
  const doubtful = open.some((group) => group.verdict !== 'running')
  return { text: parts.join(' · '), tone: doubtful ? 'warn' : passed ? 'good' : 'muted' }
}

/**
 * Why the thread stopped or waits, said once: the report's reason, or for an older report the "Error: …" its detail
 * starts with. The message is the thread's own words after it, without that line, so the reason is not read twice.
 */
export function reportWords(report: Report): { reason?: string; message?: string } {
  const detail = report.detail ?? ''
  const prefix = report.reason ? `Error: ${report.reason}` : /^Error: [^\n]*(?:\n(?!\n)[^\n]*)*/.exec(detail)?.[0]
  const reason = report.reason ?? prefix?.slice('Error: '.length)
  const message = (prefix && detail.startsWith(prefix) ? detail.slice(prefix.length) : detail).trim()
  // A reason the thread's own words already say in full is shown there alone.
  const repeated = !!reason && message.includes(reason.trim())
  return {
    ...(reason?.trim() && !repeated ? { reason: reason.trim() } : {}),
    ...(message ? { message } : {}),
  }
}
