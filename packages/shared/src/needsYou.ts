import type { ChatGoal, LearningJob, TaskPullRequest, TaskStatus, ThreadInputSummary } from './types'
import { waitingReviews } from '@ramu/shared/learningReviews'
import { pullRequestAsksPerson } from '@ramu/shared/pullRequests'
import { goalClosed, goalContinues } from '@ramu/shared/chat/goalHold'
import type { CpuCause, LowMemory } from './resources'
import type { LowDisk } from './storage'
import { signInId, type HostPairAsk, type HostSignIn } from '@ramu/shared/hostAsks'

// Shared desktop/mobile Needs you: what needs a decision or answer from the person.
// Keep derivation independent of rendering and apply host scope before limits or counts.

/** The few fields of a chat Needs you cares about; the app's `Chat` satisfies it. */
export interface NeedsYouChat {
  id: string
  taskId: string
  computerId: string
  status: TaskStatus
  inputSummary?: ThreadInputSummary | null
  /** Mobile has the live goal; desktop supplies the compact task summary. */
  goal?: Pick<ChatGoal, 'status' | 'pausedBy'> | null
  goalState?: (Pick<ChatGoal, 'status' | 'pausedBy'> & { reason?: string }) | null
  /** Independently running helpers; the phone has them in its helper groups, the desktop in `tasks.list`. */
  helperSummary?: { active: number } | null
  /** Why a failed thread stopped, in one line, when the host says. */
  failure?: string | null
  lastActiveAt: number
  sessionId: string | null
  doneAt?: number | null
  pending?: boolean
  /** The thread's pull request; its stage can need the person (replies to send, ready to merge). */
  pullRequest?: TaskPullRequest | null
  projectId?: string
}

/** `owner/name` of a pull request's repository, from its address. */
export const repoOfUrl = (url: string) => /^[^/]+:\/\/[^/]+\/([^/]+\/[^/]+)/.exec(url)?.[1]

/** Why a thread is waiting on the person, in the order a person would act on it. */
export type NeedsYouBlockerKind = 'approval' | 'connector' | 'question' | 'turn-limit'

export interface NeedsYouBlocker {
  kind: NeedsYouBlockerKind
  /** How many requests when it is an input request. */
  count?: number
  /** The connector a sign-in is for, when the host reported it. */
  connector?: string
}

/** Whether the thread's goal stopped at its turn limit; one closed with its done thread asks nothing of the person. */
export function atTurnLimit(chat: Pick<NeedsYouChat, 'goal' | 'goalState'>): boolean {
  const goal = chat.goal === undefined ? chat.goalState : chat.goal
  return !goalClosed(goal) && goal?.status === 'turn-limit'
}

/**
 * What a waiting thread needs from the person: the first of an open request (approval before connector sign-in before a
 * question) or the turn limit. Null when nothing is asked of them; a goal that is paused or blocked with no
 * open question asks nothing either.
 * `buildNeedsYou` counts a thread as waiting only when this names why, so a row never says "waiting" without a reason.
 */
export function needsYouBlocker(chat: NeedsYouChat): NeedsYouBlocker | null {
  const input = chat.inputSummary
  if (input?.count) {
    if (input.approvals > 0) return { kind: 'approval', count: input.approvals }
    if (input.connectors) {
      const connector = input.requests.find((request) => request.kind === 'connector' && request.connector)?.connector
      return { kind: 'connector', count: input.connectors, ...(connector ? { connector } : {}) }
    }
    return { kind: 'question', count: input.count }
  }
  if (atTurnLimit(chat)) return { kind: 'turn-limit' }
  return chat.status === 'needs-input' ? { kind: 'question', count: 1 } : null
}

const BLOCKER_ORDER: NeedsYouBlockerKind[] = ['approval', 'connector', 'question', 'turn-limit']

/**
 * How many waiting threads need each kind of action, in the order a person would act on them. A long Waiting list
 * with the same ask repeated reads as one line (“3 need approval, 2 need sign-in”) instead of the person counting rows.
 * Threads with no blocker are not counted; a thread counts once, under its first blocker.
 */
export function blockerTally(
  chats: NeedsYouChat[],
): { kind: NeedsYouBlockerKind; threads: number; connector?: string }[] {
  // Sign-ins are counted per connector, so five threads waiting on the same one read as one ask rather than five.
  const counts = new Map<string, { kind: NeedsYouBlockerKind; threads: number; connector?: string }>()
  for (const chat of chats) {
    const blocker = needsYouBlocker(chat)
    if (!blocker) continue
    const connector = blocker.kind === 'connector' ? blocker.connector : undefined
    const key = `${blocker.kind}\0${connector ?? ''}`
    const entry = counts.get(key) ?? { kind: blocker.kind, threads: 0, ...(connector ? { connector } : {}) }
    entry.threads++
    counts.set(key, entry)
  }
  return [...counts.values()].sort(
    (a, b) => BLOCKER_ORDER.indexOf(a.kind) - BLOCKER_ORDER.indexOf(b.kind) || b.threads - a.threads,
  )
}

const TALLY_PHRASES: Record<NeedsYouBlockerKind, string> = {
  approval: '{0} need approval',
  connector: '{0} need sign-in',
  question: '{0} have a question',
  'turn-limit': '{0} reached the turn limit',
}

/** The tally as one line, each phrase translated by the caller's own `translate` (they register the same sources). */
export const blockerTallyLine = (
  tally: ReturnType<typeof blockerTally>,
  translate: (source: string, values: Record<string, string | number>) => string,
) =>
  tally
    .map((entry) =>
      entry.connector
        ? translate('{0} need sign-in to {1}', { '0': entry.threads, '1': entry.connector })
        : translate(TALLY_PHRASES[entry.kind], { '0': entry.threads }),
    )
    .join(' · ')

/** Threads needed before a summary line is worth showing; two rows can simply be read. */
export const TALLY_MIN_THREADS = 3

/** A learning review on one host; only those waiting for the person are listed. */
export interface NeedsYouReview {
  computerId: string
  job: LearningJob
}

/** Threads finished within this many days (counting today) are listed under Completed. */
export const COMPLETED_DAYS = 7
export const COMPLETED_MAX = 50

const DAY = 86_400_000

export const startOfDay = (at: number) => {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export interface CompletedDay {
  label: 'today' | 'yesterday' | 'earlier'
  items: NeedsYouChat[]
}

export function buildNeedsYou(input: {
  chats: NeedsYouChat[]
  /** Null or omitted means all hosts. Filter before limits and counts are calculated. */
  computerId?: string | null
  /** Learning reviews waiting for Apply. */
  reviews?: NeedsYouReview[]
  /** A failure the person already opened on this device no longer asks for them. */
  failureSeen?: (chat: NeedsYouChat) => boolean
  lowMemory?: NeedsYouLowMemory[]
  /** Hosts whose disk is low. */
  lowDisk?: NeedsYouLowDisk[]
  /** Hosts the Ramu account signed out. */
  accountEnded?: NeedsYouAccountEnded[]
  /** Chat apps and logins signed out on a host. */
  signIns?: NeedsYouSignIn[]
  /** Devices and hosts waiting to be let in. */
  pairAsks?: NeedsYouPairAsk[]
  /** Hosts whose processor stays busy, with the thread using the most of it. */
  overloaded?: NeedsYouOverload[]
  /**
   * Whether the device reaches the host now. An unreachable host's threads are only what this device last saw, so they
   * are left out of every list and count and kept apart in `offline`. Omitted means every host is reachable.
   */
  online?: (computerId: string) => boolean
  now?: number
}) {
  const now = input.now ?? Date.now()
  const inScope = (id: string) => !input.computerId || id === input.computerId
  const online = input.online ?? (() => true)
  const listed = input.chats.filter(
    (chat) => inScope(chat.computerId) && !chat.pending && !chat.doneAt && chat.status !== 'archived',
  )
  // Running and finished threads are listed from what was last seen too; only what asks for the person must be live.
  const live = listed.filter((chat) => online(chat.computerId))
  const lastSeen = listed.filter((chat) => !online(chat.computerId))
  const goalOf = (chat: NeedsYouChat) => (chat.goal === undefined ? chat.goalState : chat.goal)
  const unfinished = (chat: NeedsYouChat) => {
    const goal = goalOf(chat)
    if (goalClosed(goal)) return false
    return !!goal && goal.status !== 'completed'
  }
  // Waiting is having a reason to: a thread counted without one would open with nothing to do.
  const needsInput = (chat: NeedsYouChat) => needsYouBlocker(chat) !== null
  const newestFirst = (a: NeedsYouChat, b: NeedsYouChat) => b.lastActiveAt - a.lastActiveAt
  const waitingOf = (chats: NeedsYouChat[]) => chats.filter((chat) => needsInput(chat)).sort(newestFirst)
  const waiting = waitingOf(live)
  // Independent helpers keep a thread running after its own turn ends, as the finished-thread gate does for notices.
  const helpersRunning = (chat: NeedsYouChat) => (chat.helperSummary?.active ?? 0) > 0
  const running = listed
    .filter(
      (chat) => (chat.status === 'running' || goalContinues(goalOf(chat)) || helpersRunning(chat)) && !needsInput(chat),
    )
    .sort(newestFirst)
  const failureSeen = input.failureSeen ?? (() => false)
  const reachable = (entry: { computerId: string }) => inScope(entry.computerId) && online(entry.computerId)
  const signIns = (input.signIns ?? []).filter(reachable)
  const pairAsks = (input.pairAsks ?? []).filter(reachable)
  // A thread that stopped only because its login is signed out is part of that sign-in's row.
  const stoppedBySignIn = new Set(
    signIns.flatMap(({ computerId, signIn }) =>
      signIn.kind === 'provider' ? signIn.threads.map((taskId) => `${computerId}:${taskId}`) : [],
    ),
  )
  const failedOf = (chats: NeedsYouChat[]) =>
    chats
      .filter((chat) => !stoppedBySignIn.has(`${chat.computerId}:${chat.taskId}`))
      .filter((chat) => chat.status === 'failed' && !needsInput(chat) && !helpersRunning(chat) && !failureSeen(chat))
      .sort(newestFirst)
  const failed = failedOf(live)
  // A pull request whose next step is the person's, on a thread that is not already asking for something else.
  const pullRequestsOf = (chats: NeedsYouChat[]) =>
    chats
      .filter((chat) => !!chat.pullRequest && pullRequestAsksPerson(chat.pullRequest) && !needsInput(chat))
      .sort(newestFirst)
  const pullRequests = pullRequestsOf(live)
  // A memory reading is only true while the host answers.
  const lowMemory = (input.lowMemory ?? []).filter((entry) => inScope(entry.computerId) && online(entry.computerId))
  const lowDisk = (input.lowDisk ?? []).filter((entry) => inScope(entry.computerId) && online(entry.computerId))
  const accountEnded = (input.accountEnded ?? []).filter(
    (entry) => inScope(entry.computerId) && online(entry.computerId),
  )
  const overloaded = (input.overloaded ?? []).filter((entry) => inScope(entry.computerId) && online(entry.computerId))
  const scopedReviews = (input.reviews ?? []).filter(
    (review) => inScope(review.computerId) && online(review.computerId),
  )
  const waitingJobs = waitingReviews(scopedReviews.map((review) => review.job))
  const learningReviews = waitingJobs.flatMap((job) => scopedReviews.filter((review) => review.job === job))
  const today = startOfDay(now)
  const since = today - (COMPLETED_DAYS - 1) * DAY
  const completed = listed
    .filter(
      (chat) =>
        (chat.status === 'ready-for-review' || chat.status === 'idle' || chat.status === 'failed') &&
        !needsInput(chat) &&
        !unfinished(chat) &&
        !helpersRunning(chat) &&
        chat.sessionId,
    )
    .filter((chat) => chat.lastActiveAt >= since)
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
    .slice(0, COMPLETED_MAX)
  const days: CompletedDay[] = (
    [
      { label: 'today', items: completed.filter((chat) => chat.lastActiveAt >= today) },
      {
        label: 'yesterday',
        items: completed.filter((chat) => chat.lastActiveAt >= today - DAY && chat.lastActiveAt < today),
      },
      { label: 'earlier', items: completed.filter((chat) => chat.lastActiveAt < today - DAY) },
    ] as CompletedDay[]
  ).filter((day) => day.items.length)
  const rowChats = [...waiting, ...failed, ...pullRequests]
  const rowThreads = new Set(rowChats.map((chat) => `${chat.computerId}:${chat.taskId}`))
  const offline = {
    waiting: waitingOf(lastSeen),
    failed: failedOf(lastSeen),
    pullRequests: pullRequestsOf(lastSeen),
    lowMemory: [] as NeedsYouLowMemory[],
    lowDisk: [] as NeedsYouLowDisk[],
    accountEnded: [] as NeedsYouAccountEnded[],
    signIns: [] as NeedsYouSignIn[],
    pairAsks: [] as NeedsYouPairAsk[],
    overloaded: [] as NeedsYouOverload[],
  }
  return {
    waiting,
    failed,
    pullRequests,
    lowMemory,
    lowDisk,
    accountEnded,
    signIns,
    pairAsks,
    overloaded,
    running,
    learningReviews,
    completed,
    days,
    /**
     * What this device last saw needing the person on hosts it cannot reach, as stale rows: never in `needsYou` or
     * any other count, since the host may have dealt with them meanwhile.
     */
    offline,
    /**
     * What the badge counts: each thread that needs you once, whatever the reasons (waiting, a failure not yet looked
     * at, a pull request), and each host alert.
     */
    needsYou:
      rowThreads.size +
      lowMemory.length +
      lowDisk.length +
      accountEnded.length +
      signIns.length +
      pairAsks.length +
      overloaded.length,
    empty:
      !waiting.length &&
      !failed.length &&
      !pullRequests.length &&
      !lowMemory.length &&
      !lowDisk.length &&
      !accountEnded.length &&
      !signIns.length &&
      !pairAsks.length &&
      !overloaded.length &&
      !running.length &&
      !learningReviews.length &&
      !completed.length &&
      !offline.waiting.length &&
      !offline.failed.length &&
      !offline.pullRequests.length,
  }
}
export type NeedsYouModel = ReturnType<typeof buildNeedsYou>

export interface NeedsYouLowMemory {
  computerId: string
  low: LowMemory
}

export interface NeedsYouLowDisk {
  computerId: string
  low: LowDisk
}

export interface NeedsYouAccountEnded {
  computerId: string
  /** When the account signed the host out. */
  at: number
  /** Another copy of the sign-in had renewed it. */
  byCopy?: boolean
}

export interface NeedsYouSignIn {
  computerId: string
  signIn: HostSignIn
}

export interface NeedsYouPairAsk {
  computerId: string
  ask: HostPairAsk
}

/** A host whose processor stays busy; `title` names the thread that keeps it busy, when one does, as the device knows it. */
export interface NeedsYouOverload {
  computerId: string
  overload: CpuCause
  title: string
}

/** `more` counts the thread's other reasons, shown behind its most urgent one, and `rest` holds their rows. */
export type BriefRow = (
  | { kind: 'failure'; chat: NeedsYouChat }
  | { kind: 'pull-request'; chat: NeedsYouChat }
  | { kind: 'blocker'; chat: NeedsYouChat; blocker: NeedsYouBlocker }
  | { kind: 'low-memory'; memory: NeedsYouLowMemory }
  | { kind: 'low-disk'; disk: NeedsYouLowDisk }
  | { kind: 'account-ended'; account: NeedsYouAccountEnded }
  | { kind: 'sign-in'; at: NeedsYouSignIn }
  | { kind: 'pair-ask'; at: NeedsYouPairAsk }
  | { kind: 'overloaded'; busy: NeedsYouOverload }
) & { more?: number; rest?: ThreadBriefRow[] }

const HOST_ROWS = ['low-memory', 'low-disk', 'account-ended', 'sign-in', 'pair-ask', 'overloaded'] as const
/**
 * A row about a host rather than a thread: low memory, a low disk, a busy processor, an ended sign-in or a device that
 * wants to connect.
 */
export type HostBriefRow = Extract<BriefRow, { kind: (typeof HOST_ROWS)[number] }>
export type ThreadBriefRow = Exclude<BriefRow, HostBriefRow>
export const isHostRow = (row: BriefRow): row is HostBriefRow => (HOST_ROWS as readonly string[]).includes(row.kind)

/** What tells rows of one kind on one host apart: the thread, the app or login, or the request. */
export const briefRowSubject = (row: BriefRow): string =>
  row.kind === 'sign-in'
    ? signInId(row.at.signIn)
    : row.kind === 'pair-ask'
      ? row.at.ask.id
      : isHostRow(row)
        ? ''
        : row.chat.taskId

/** The thread a Brief row is about, so one thread takes one row. */
const briefThread = (row: BriefRow): string | null =>
  isHostRow(row) ? null : `${row.chat.computerId}:${row.chat.taskId}`

/** Rows the Brief shows before **See all**, so the first screen always holds what matters most. */
export const BRIEF_ROWS = 5

// A question first, since the agent stops on it; then approvals and sign-ins.
export const blockerRank = (kind: NeedsYouBlockerKind) =>
  kind === 'question' ? 0 : kind === 'approval' || kind === 'connector' ? 1 : 3
const briefRank = (row: BriefRow) =>
  row.kind === 'blocker'
    ? blockerRank(row.blocker.kind)
    : // A device waits on the other screen and its request lapses in minutes; a sign-in stops everything that uses it.
      row.kind === 'pair-ask' || row.kind === 'sign-in'
      ? 1
      : row.kind === 'failure' || row.kind === 'pull-request'
        ? 2
        : 4

/**
 * What needs the person now: questions, then approvals, then failures and pull requests, then limits and paused goals,
 * then a host low on memory.
 */
export function briefRows(
  model: Pick<NeedsYouModel, 'waiting' | 'failed' | 'pullRequests' | 'lowMemory'> &
    Partial<Pick<NeedsYouModel, 'lowDisk' | 'accountEnded' | 'signIns' | 'pairAsks' | 'overloaded'>>,
): BriefRow[] {
  const rows: BriefRow[] = [
    ...model.waiting.flatMap((chat): BriefRow[] => {
      const blocker = needsYouBlocker(chat)
      return blocker ? [{ kind: 'blocker', chat, blocker }] : []
    }),
    ...model.failed.map((chat): BriefRow => ({ kind: 'failure', chat })),
    ...model.pullRequests.map((chat): BriefRow => ({ kind: 'pull-request', chat })),
    ...(model.pairAsks ?? []).map((at): BriefRow => ({ kind: 'pair-ask', at })),
    ...(model.signIns ?? []).map((at): BriefRow => ({ kind: 'sign-in', at })),
    ...model.lowMemory.map((memory): BriefRow => ({ kind: 'low-memory', memory })),
    ...(model.lowDisk ?? []).map((disk): BriefRow => ({ kind: 'low-disk', disk })),
    ...(model.accountEnded ?? []).map((account): BriefRow => ({ kind: 'account-ended', account })),
    ...(model.overloaded ?? []).map((busy): BriefRow => ({ kind: 'overloaded', busy })),
  ]
  // Array sorting is stable, so each kind keeps its newest-first order. Each thread then keeps only its most urgent
  // row, which counts the rest, so a thread with an approval and a failure reads as one thing to do.
  const shown = new Map<string, BriefRow>()
  return rows
    .sort((a, b) => briefRank(a) - briefRank(b))
    .flatMap((row) => {
      const thread = briefThread(row)
      if (thread === null) return [row]
      const first = shown.get(thread)
      if (first) {
        first.more = (first.more ?? 0) + 1
        if (!isHostRow(row)) first.rest = [...(first.rest ?? []), row]
        return []
      }
      const own = { ...row }
      shown.set(thread, own)
      return [own]
    })
}

/** How serious a Brief row is, and which mark it carries, so desktop and phone draw the same row the same way. */
export type BriefTone = 'bad' | 'warn' | 'neutral'
export type BriefMark =
  | 'failed'
  | 'conflicts'
  | 'pull-request'
  | 'approval'
  | 'question'
  | 'connector'
  | 'goal'
  | 'memory'
  | 'disk'
  | 'account'
  | 'device'
  | 'processor'

export function briefRowLook(row: BriefRow): { mark: BriefMark; tone: BriefTone } {
  switch (row.kind) {
    case 'failure':
      return { mark: 'failed', tone: 'bad' }
    case 'pull-request':
      return row.chat.pullRequest?.stage === 'conflicts'
        ? { mark: 'conflicts', tone: 'bad' }
        : { mark: 'pull-request', tone: 'warn' }
    case 'low-memory':
      return { mark: 'memory', tone: 'warn' }
    case 'low-disk':
      return { mark: 'disk', tone: row.disk.low.critical ? 'bad' : 'warn' }
    case 'account-ended':
      return { mark: 'account', tone: 'warn' }
    case 'sign-in':
      return { mark: 'connector', tone: 'warn' }
    case 'pair-ask':
      return { mark: 'device', tone: 'warn' }
    case 'overloaded':
      return { mark: 'processor', tone: 'warn' }
    case 'blocker':
      switch (row.blocker.kind) {
        case 'approval':
        case 'question':
        case 'connector':
          return { mark: row.blocker.kind, tone: 'warn' }
        default:
          return { mark: 'goal', tone: 'warn' }
      }
  }
}

export const briefRowHost = (row: BriefRow) =>
  row.kind === 'low-memory'
    ? row.memory.computerId
    : row.kind === 'low-disk'
      ? row.disk.computerId
      : row.kind === 'account-ended'
        ? row.account.computerId
        : row.kind === 'sign-in' || row.kind === 'pair-ask'
          ? row.at.computerId
          : row.kind === 'overloaded'
            ? row.busy.computerId
            : row.chat.computerId

/** Threads finished since the last visit, for the Brief's one summary line. */
export const finishedSince = (model: Pick<NeedsYouModel, 'completed'>, visit: number) =>
  model.completed.filter((chat) => chat.lastActiveAt > visit).length
