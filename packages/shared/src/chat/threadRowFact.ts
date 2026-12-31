import { branchForTitle } from '../workspaceDefaults'
import type { Ordinal } from '../i18n'
import { statusStanding, waitDuration, type ThreadStatus } from './threadStatus'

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
  branchFromTitle?: boolean
}): ThreadRowFact<PullRequest> {
  if (thread.pullRequest) return { kind: 'pull-request', pullRequest: thread.pullRequest }
  const branch = thread.branch?.trim()
  return branch && !derivedBranch(branch, thread.title, thread.branchFromTitle) ? { kind: 'branch', branch } : null
}

/** The shape of Ramu's names on hosts from before they said which branches they named. */
const OLDER_HOST_BRANCH = /^ramu\/[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Whether `branch` is the name Ramu made for a thread from its title, rather than one the person picked or an existing
 * branch the thread works on. The host recorded it (`fromTitle`), which holds after the title changed; without that
 * record, a name that still matches the title counts.
 */
export function derivedBranch(branch: string, title?: string, fromTitle?: boolean): boolean {
  const name = branch.trim()
  if (fromTitle || (fromTitle === undefined && OLDER_HOST_BRANCH.test(name))) return true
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
 * How a thread row reads at a glance, the same on the desktop and the phone, so work still under way never looks like
 * work that ended:
 * - `ongoing`: its agent works, runs its checks or follows a goal. Bright title, the running colour on its mark, time
 *   and word.
 * - `held`: nothing of it runs, but it is not done: it waits (room on the host, a usage limit, another thread, remote
 *   work) or its goal is blocked. Bright title, everything else grey, with a clock.
 * - `needs-you` and `failed` keep their own colours.
 * - `quiet`: finished, stopped, paused by the person or idle. Dim title, grey words; unread shows as its dot alone.
 */
export type RowEmphasis = 'ongoing' | 'held' | 'needs-you' | 'failed' | 'quiet'

export function rowEmphasis(
  status: Pick<ThreadStatus, 'kind'> | null | undefined,
  waits?: { tone: 'quiet' | 'need' | 'bad' } | null,
): RowEmphasis {
  if (waits) return waits.tone === 'need' ? 'needs-you' : waits.tone === 'bad' ? 'failed' : 'held'
  if (status?.kind === 'failed') return 'failed'
  const standing = statusStanding(status)
  if (standing === 'needs-you') return 'needs-you'
  if (standing === 'working') return 'ongoing'
  return standing === 'waiting' || standing === 'blocked' ? 'held' : 'quiet'
}

/** Whether the row's title is drawn bright: everything not done yet, and what asks the person or failed. */
export const rowTitleBright = (emphasis: RowEmphasis): boolean => emphasis !== 'quiet'

/**
 * A status's words on a row: what it waits for, and until when or for how long ("Limit reached · resumes 2:30 AM",
 * "Waiting for memory · 3m"); its place in line stays in the tooltip and for VoiceOver. `time` writes a moment the way
 * the reader's device does.
 */
export function rowStateWords(
  status: ThreadStatus,
  say: (text: string, values?: Record<string, string | number | Ordinal>) => string,
  time: (at: number) => string,
  now = Date.now(),
): string {
  if (status.kind === 'limit' && status.until && status.until > now)
    return say(status.stops ? 'Limit reached · resets {0}' : 'Limit reached · resumes {0}', { 0: time(status.until) })
  // A disk's own name may be long; the tooltip names it.
  const words =
    status.short === 'Waiting for space on {3}' ? say('Waiting for disk space') : say(status.short, status.values)
  const waited = status.since !== undefined && now - status.since >= 60_000 ? waitDuration(status.since, now) : null
  return waited ? `${words} · ${waited}` : words
}

/** Whether rows name the host each thread runs on: only with more than one, or every row would say the same. */
export const showsHost = (hostCount: number): boolean => hostCount > 1

/**
 * What a chat row says about the host it runs on, the same on the desktop and the phone. A chat has no project, so its
 * host is its place and the row always names it, even when the chat leads threads and its status line needs room.
 * With one host that is this computer, the row says "This host" (`here`); otherwise it names the host. Null when
 * the host is unknown.
 */
export function chatRowHost(
  host: { name?: string | null; local?: boolean; hostCount: number },
  here: string,
): string | null {
  const name = host.name?.trim()
  if (!name) return null
  return host.local && host.hostCount <= 1 ? here : name
}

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
  /** The row is listed under a heading that already names its project, so it names none. */
  inProject?: boolean
}): string | undefined {
  if (row.inProject) return undefined
  return row.project ?? (row.inChats ? undefined : row.channel)
}

/**
 * The state a row's icon draws, the same on the desktop and the phone; null draws nothing. The icon only ever says
 * state: unread is the title's weight.
 */
export type RowState = 'running' | 'held' | 'needs-you' | 'failed' | 'checks-running' | 'checks-failed' | 'done'

/** Whether the state's icon is itself a pull request mark, so the row draws no second one for the pull request. */
export const stateIsPullRequest = (state: RowState | null): boolean =>
  state === 'checks-failed' || state === 'checks-running'

export function threadRowState({
  status,
  waits,
  pullRequest,
  done,
}: {
  status: (Pick<ThreadStatus, 'kind'> & Partial<Pick<ThreadStatus, 'short'>>) | null | undefined
  waits?: { tone: 'quiet' | 'need' | 'bad' } | null
  pullRequest?: { state: string; stage: string; checks?: string; checksCancelled?: boolean } | null
  /** The thread is marked done, which its list goes by too: nothing else gives or takes the check mark. */
  done: boolean
}): RowState | null {
  if (done) return 'done'
  if (waits) return waits.tone === 'need' ? 'needs-you' : waits.tone === 'bad' ? 'failed' : 'held'
  if (status) {
    if (status.kind === 'failed') return 'failed'
    const standing = statusStanding(status)
    if (standing === 'needs-you') return 'needs-you'
    if (standing === 'working' && status.kind !== 'checks') return 'running'
    // A thread waiting only on its open pull request's checks defers to the pull request mark/chip below.
    const waitsOnPrChecks = status.kind === 'waiting' && status.short === 'Waiting for checks'
    if (standing === 'waiting' && !(waitsOnPrChecks && pullRequest?.state === 'open')) return 'held'
  }
  if (pullRequest?.state === 'open') {
    // Older hosts send no `checks`, only the stage.
    if (pullRequest.checksCancelled) return null
    if (pullRequest.checks === 'failure' || pullRequest.stage === 'checks-failing') return 'checks-failed'
    if (pullRequest.checks === 'pending' || pullRequest.stage === 'checks-pending') return 'checks-running'
  }
  return status?.kind === 'checks' ? 'running' : null
}
