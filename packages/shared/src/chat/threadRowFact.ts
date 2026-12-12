import { ordinal, type Ordinal } from '../i18n'
import type { DeliveryPlace } from '../ship'
import { branchForTitle } from '../workspaceDefaults'
import { DELIVERY_STEP_LABELS } from './threadLifecycle'

/**
 * The one fact a thread row's second line shows after its project, the same on the desktop and the phone: its pull
 * request when it has one, otherwise its branch when the name says something, otherwise nothing. Rows keep two lines
 * whatever a thread carries, so a list keeps one rhythm. A branch Ramu named after the thread repeats its title, so the
 * row leaves it to the thread's details; one the person chose, or main, shows.
 */
type ThreadRowFact<PullRequest> =
  { kind: 'pull-request'; pullRequest: PullRequest } | { kind: 'branch'; branch: string } | null

export function threadRowFact<PullRequest extends { number: number }>(thread: {
  pullRequest?: PullRequest | null
  branch?: string | null
  /** The thread's title, to tell the branch Ramu named after it. */
  title?: string
}): ThreadRowFact<PullRequest> {
  if (thread.pullRequest) return { kind: 'pull-request', pullRequest: thread.pullRequest }
  const branch = thread.branch?.trim()
  return branch && !derivedBranch(branch, thread.title) ? { kind: 'branch', branch } : null
}

/** Ramu's own branch: its default prefix and a slug, with the `-2` a second checkout of the same name gets. */
const RAMU_BRANCH = /^ramu\/[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Whether `branch` is the name Ramu made for a thread from its title (`ramu/<slug>`, or the slug under a prefix of the
 * person's own), rather than one the person picked or an existing branch the thread works on. Its title may have
 * changed since, so any branch of Ramu's default shape counts.
 */
export function derivedBranch(branch: string, title?: string): boolean {
  const name = branch.trim()
  if (RAMU_BRANCH.test(name)) return true
  if (!title?.trim()) return false
  const slug = branchForTitle(title, '')
  const tail = name.slice(name.lastIndexOf('/') + 1).replace(/-\d+$/, '')
  return name.includes('/') && tail === slug
}

/**
 * Whether a thread row ends its second line in its state word (Working, Approval, Needs input, Failed), the same on the
 * desktop and the phone. An idle thread says nothing, and a finished one's unread dot already says it.
 */
export function showsStateWord<Status extends { kind: string }>(status: Status | null | undefined): status is Status {
  return !!status && status.kind !== 'finished'
}

/**
 * Whether a thread row draws its status glyph before its time, the same on the desktop and the phone. A thread that
 * finished with a result not yet viewed draws none: its row already carries the unread dot, and a check beside the dot
 * would say the same thing twice. The check is left for a row marked done with nothing new to read.
 */
export function showsStatusMark<Status extends { kind: string }>(status: Status | null | undefined): status is Status {
  return !!status && status.kind !== 'finished'
}

/** Whether a row marked done draws its check: only with nothing unread on it, so the dot and the check never meet. */
export function showsDoneCheck(status: { kind: string } | null | undefined, done: boolean, unread: boolean): boolean {
  return done && !status && !unread
}

/**
 * How a thread row reads at a glance, the same on the desktop and the phone, so work still under way never looks like
 * work that ended:
 * - `ongoing`: its agent works, runs its checks or follows a goal, or the threads it started work. Bright title, the
 *   running colour on its mark, time and word.
 * - `held`: not done, waiting its turn (room on the host, a paused host, a line, another thread, remote work). Bright
 *   title, the running colour softened.
 * - `needs-you` and `failed` keep their own colours.
 * - `quiet`: finished, stopped, paused by the person or idle. Dim title, grey words; unread shows as its dot alone.
 */
export type RowEmphasis = 'ongoing' | 'held' | 'needs-you' | 'failed' | 'quiet'

const ASKS = new Set(['approval', 'input', 'blocked', 'turn-limit', 'limit'])
const WORKS = new Set(['working', 'goal', 'verifying', 'checks'])

export function rowEmphasis(
  status: { kind: string } | null | undefined,
  waits?: { tone: 'quiet' | 'need' | 'bad' } | null,
): RowEmphasis {
  if (waits) return waits.tone === 'need' ? 'needs-you' : waits.tone === 'bad' ? 'failed' : 'ongoing'
  if (!status) return 'quiet'
  if (status.kind === 'failed') return 'failed'
  if (ASKS.has(status.kind)) return 'needs-you'
  if (WORKS.has(status.kind)) return 'ongoing'
  return status.kind === 'waiting' ? 'held' : 'quiet'
}

/** Whether the row's title is drawn bright: everything not done yet, and what asks the person or failed. */
export const rowTitleBright = (emphasis: RowEmphasis): boolean => emphasis !== 'quiet'

const SHORT_WORDS: Record<string, string> = {
  'Waiting for room · {2}': 'Waiting · {2}',
  'Waiting for room': 'Waiting',
}

/**
 * A status's word at the end of a row, kept short so rows line up: "Waiting · 1st" for a wait for room, whose full
 * words stay in the tooltip and for VoiceOver. A catalog key with the status's own values.
 */
export function rowStateWord<Status extends { short: string }>(status: Status): string {
  return SHORT_WORDS[status.short] ?? status.short
}

/** Which of a row's states takes its one status word. */
export type ThreadRowStatus = 'state' | 'delivery' | 'pull-request'

/**
 * The one status word a thread row shows, the same on the desktop and the phone. A state that asks the person (a
 * question, an approval, a failure) comes first, then a delivery under way or in line, which says more than the
 * Working that runs beside it; then the thread's state word, and with none of those the pull request's stage.
 */
export function threadRowStatus(parts: {
  /** Its state word, and whether it asks the person (needs them, or failed). */
  state?: { asks: boolean } | null
  delivery?: DeliveryPlace | null
  pullRequest?: boolean
}): ThreadRowStatus | null {
  if (parts.state?.asks) return 'state'
  if (parts.delivery) return 'delivery'
  if (parts.state) return 'state'
  return parts.pullRequest ? 'pull-request' : null
}

/**
 * A delivery's status word on a row: short, so it never needs cutting, with the step under way as its full words for
 * the tooltip and screen readers.
 */
export function deliveryRowWord(place: DeliveryPlace): {
  text: string
  values?: Record<string, Ordinal>
  full: string
  fullValues?: Record<string, Ordinal>
} {
  if (place.state === 'landing')
    return { text: 'Delivering', full: place.step ? DELIVERY_STEP_LABELS[place.step] : 'Delivering' }
  const values = { 2: ordinal(place.position) }
  return { text: 'In line to deliver · {2}', values, full: 'In line to deliver · {2}', fullValues: values }
}

/** Whether rows name the host each thread runs on: only with more than one, or every row would say the same. */
export const showsHost = (hostCount: number): boolean => hostCount > 1

/**
 * The place a thread row names before its fact, the same on the desktop and the phone: its project, or for a
 * conversation outside any project its chat app's name. A conversation listed under Chats names none: the section
 * says it is a chat and a chat app's group names the app, so its second line previews the latest message instead.
 */
export function threadRowPlace(row: {
  /** The project's name; none for a thread outside any project. */
  project?: string
  /** The conversation's chat app, or Chat for one in the app. */
  channel?: string
  /** The row is a conversation in the Chats section. */
  inChats?: boolean
}): string | undefined {
  return row.project ?? (row.inChats ? undefined : row.channel)
}
