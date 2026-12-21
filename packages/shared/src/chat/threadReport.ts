import type { ReportDelivery, TaskPullRequest, ThreadReportOrigin, ThreadReportOutcome } from '../types'
import { PULL_REQUEST_STAGE_LABEL } from '../pullRequests'
import type { TranslationValues } from '../i18n'
import type { StatusKind } from '../tokens'
import { asksPerson, lifecycleChip, type ThreadLifecycle } from './threadLifecycle'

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

/** One point on a report's short form: where its work is. */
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
  /** Where the work went, in at most three facts. */
  points: ReportFact[]
}

/**
 * A report as far as its Git facts hold. An older host read a branch with no commits of its own by its base's head, so
 * its report says the work landed, with the base's commit, while also saying it was never pushed. Work that landed was
 * pushed, so such a report says nothing about where its work is or which commit is its own.
 */
function gitFacts<T extends DeliveryFacts>(report: T): T {
  if (report.delivery || !report.landed || report.pushed !== false) return report
  const facts = { ...report }
  delete facts.landed
  delete facts.commit
  delete facts.pushed
  return facts
}

/** The thread's own commit, for the card to name; null when it committed nothing or the report cannot say. */
export function reportCommit(report: DeliveryFacts): string | null {
  const facts = gitFacts(report)
  return facts.commit && facts.delivery !== 'none' ? facts.commit : null
}

/**
 * The short form of a report: the result line from its lifecycle state, the pull request or commit, and where its work
 * stands (pushed or not, landed). It says nothing of the checks the thread ran along the way: an earlier failure beside
 * a later pass only misled.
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
  // Work already on the base branch says so with its commit in one point, so the commit needs no link of its own.
  const landedCommit =
    !delivered?.url && report.landed && report.commit
      ? { line: say('Landed on {0} as {1}', { 0: report.landed, 1: report.commit.slice(0, 7) }), commit: report.commit }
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
  return { result, ...(link ? { link } : {}), points: points.slice(0, 3) }
}

/**
 * Whether a report asks something of the person: a thread that failed, was stopped or waits on them (a decision or a
 * question). Such a report shows open, with why and what to do, wherever it appears.
 */
export function reportNeedsYou(report: Report): boolean {
  if (report.outcome === 'failed' || report.outcome === 'cancelled' || report.outcome === 'needs-input') return true
  return report.lifecycle?.state === 'waiting' && asksPerson(report.lifecycle.waiting)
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
  done: { label: 'Finished', tone: 'good' },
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
}

/** The card's state: the thread's live state where it is known, else how its report said it ended. */
export function reportState(report: Report, live?: ReportLive | null): ReportState {
  const lifecycle = live?.lifecycle
  if (lifecycle) {
    if (asksPerson(lifecycle.waiting)) return 'needs-you'
    if (lifecycle.state === 'running' && !lifecycle.outcome) return 'working'
    if (lifecycle.state === 'waiting' || lifecycle.state === 'queued') return 'waiting'
  }
  if (report.outcome === 'failed') return 'failed'
  if (report.outcome === 'needs-input') return 'needs-you'
  if (report.outcome === 'completed' && !report.midWork) return 'done'
  return 'waiting'
}

/**
 * Whether the card's thread still goes or owes an answer, so its title reads at full strength and a settled one's reads
 * muted; the card's background is the same either way.
 */
export function reportOngoing(state: ReportState, live?: ReportLive | null): boolean {
  if (state === 'needs-you' || state === 'working') return true
  const now = live?.lifecycle.state
  return state === 'waiting' && (now === 'waiting' || now === 'queued')
}

/**
 * The card's state word. A thread that reported and has started since says so: under a heading saying it finished, a
 * bare "Working" reads as a contradiction.
 */
export function reportStateLabel(report: Report, state: ReportState): string {
  return state === 'working' && report.outcome !== 'needs-input' ? 'Working again' : REPORT_STATES[state].label
}

/** Each delivery state's words, as English translation keys; `landed` names the branch as `{0}`. */
export const REPORT_DELIVERY_LABELS: Record<ReportDelivery, string> = {
  none: 'Nothing committed',
  local: 'Not pushed',
  pushed: 'Pushed',
  'pull-request': 'In a pull request',
  landed: 'Merged into {0}',
}

const DELIVERY_TONE: Record<ReportDelivery, ReportTone> = {
  none: 'muted',
  local: 'warn',
  pushed: 'muted',
  'pull-request': 'accent',
  landed: 'good',
}

/** The git facts a delivery line reads: a report's own, or none for a started thread whose live state alone speaks. */
export type DeliveryFacts = Pick<Report, 'delivery' | 'landed' | 'pushed' | 'commit' | 'branch'>

/** Where to see the delivered work: its pull request's page, else its commit. */
export type DeliveryLink = { kind: 'url'; url: string; text: string } | { kind: 'commit'; text: string; label: string }

/**
 * Where the work stands, said once with one phrase on every thread card: live from the thread where known (a merged or
 * open pull request), else as the report read it from Git. "Merged" is said only for work Ramu saw merged. The link is
 * the pull request, else the thread's own commit; a thread with neither has none. Older reports say it with `landed`
 * and `pushed`; one without any of these has no line.
 */
export function reportDelivery(
  reported: DeliveryFacts,
  say: Say,
  live?: ReportLive | null,
): {
  state: ReportDelivery
  text: string
  tone: ReportTone
  link?: DeliveryLink
  commit?: { text: string; label: string }
} | null {
  const report = gitFacts(reported)
  const delivered = live?.lifecycle.delivered
  const state: ReportDelivery | undefined =
    delivered?.via === 'merged'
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
  if (!state || !(state in REPORT_DELIVERY_LABELS)) return null
  const base = (delivered?.via === 'merged' && delivered.branch) || report.landed?.replace(/^[^/]+\//, '') || 'main'
  const text = state === 'landed' ? say(REPORT_DELIVERY_LABELS.landed, { 0: base }) : say(REPORT_DELIVERY_LABELS[state])
  const commit = reportCommit(reported) ?? delivered?.commit
  const named = commit ? { text: commit.slice(0, 7), label: say('Commit {0}', { 0: commit }) } : undefined
  const link: DeliveryLink | undefined = delivered?.url
    ? { kind: 'url', url: delivered.url, text: delivered.number ? `#${delivered.number}` : say('Pull request') }
    : named && { kind: 'commit' as const, ...named }
  // The commit apart from the link, for a card whose open pull request has its own line to carry it.
  return { state, text, tone: DELIVERY_TONE[state], ...(link ? { link } : {}), ...(named ? { commit: named } : {}) }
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

/** One pull request a report card shows for its thread: where it stands, and whether Merge is offered. */
export interface ReportPullRequest {
  repoId: string
  number: number
  url: string
  /** Its checks and stage, as English translation keys. */
  status: string[]
  tone: ReportTone
  /** Whether the card offers Merge: only once the pull request can merge now, never while checks run or fail. */
  merge: boolean
  /** It cannot merge yet, so the form starts on leaving it to merge once it can. */
  whenReady: boolean
}

const REPORT_CHECKS = { success: 'Checks passed', failure: 'Checks failed', pending: 'Checks running' } as const

/** The thread's own open pull requests, one per repository it changed; one it only reviews is not its work. */
export function reportPullRequests(thread: { pullRequest?: TaskPullRequest | null } | undefined): ReportPullRequest[] {
  const first = thread?.pullRequest
  if (!first) return []
  return [first, ...(first.others ?? [])]
    .filter((pr) => pr.state === 'open' && pr.role !== 'reviewer')
    .map((pr) => {
      const checks = pr.checks ? REPORT_CHECKS[pr.checks] : null
      const stage = PULL_REQUEST_STAGE_LABEL[pr.stage]
      return {
        repoId: pr.repoId,
        number: pr.number,
        url: pr.url,
        status: checks && checks !== stage ? [checks, stage] : [stage],
        tone: pr.stage === 'ready' ? 'good' : pr.stage === 'conflicts' || pr.checks === 'failure' ? 'bad' : 'muted',
        merge: pr.stage === 'ready',
        whenReady: pr.stage === 'checks-pending' || pr.stage === 'checks-failing',
      }
    })
}
