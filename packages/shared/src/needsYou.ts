import type { ChatGoal, LearningJob, TaskPullRequest, TaskStatus, ThreadInputSummary } from './types'
import { waitingReviews } from '@ramu/shared/learningReviews'
import { pullRequestNeedsReviewer, stageNeedsYou } from '@ramu/shared/pullRequests'
import { goalClosed, goalContinues } from '@ramu/shared/chat/goalHold'
import type { CpuCause, LowMemory } from './resources'
import type { LowDisk } from './storage'
import type { GoneQuietItem, NotUrgentClass, NotUrgentTarget } from './goneQuiet'
import { laterKey } from '@ramu/shared/needsYouLater'

// Shared desktop/mobile Needs you: what needs you, what is running, learning, and finished work.
// Keep derivation independent of rendering and apply host scope before limits or counts.

export type NeedsYouTab = 'brief' | 'running' | 'learned' | 'completed'
export const NEEDS_YOU_TABS: NeedsYouTab[] = ['brief', 'running', 'learned', 'completed']

/** A saved or linked tab, or the Brief when it is unknown. */
export const needsYouTabOf = (value: unknown): NeedsYouTab =>
  NEEDS_YOU_TABS.includes(value as NeedsYouTab) ? (value as NeedsYouTab) : 'brief'

/** The few fields of a chat Needs you cares about; the app's `Chat` satisfies it. */
export interface NeedsYouChat {
  id: string
  taskId: string
  computerId: string
  status: TaskStatus
  inputSummary?: ThreadInputSummary | null
  /** Mobile has the live goal; desktop supplies the compact task summary. */
  goal?: Pick<ChatGoal, 'status' | 'pausedBy'> | null
  goalState?: (Pick<ChatGoal, 'status' | 'pausedBy'> & { reason?: string; verificationFailed?: boolean }) | null
  /** Independently running helpers; the phone has them in its helper groups, the desktop in `tasks.list`. */
  helperSummary?: { active: number } | null
  lastActiveAt: number
  sessionId: string | null
  doneAt?: number | null
  pending?: boolean
  /** The thread's pull request; its stage can need the person (replies to send, ready to merge). */
  pullRequest?: TaskPullRequest | null
  /** The thread's project, which a Not urgent rule can be about. */
  projectId?: string
}

/** What "until it changes" compares for a thread's row: its last activity, which moves with anything new in it. */
export const chatFingerprint = (chat: Pick<NeedsYouChat, 'lastActiveAt'>) => String(chat.lastActiveAt)

/** `owner/name` of a pull request's repository, from its address. */
export const repoOfUrl = (url: string) => /^[^/]+:\/\/[^/]+\/([^/]+\/[^/]+)/.exec(url)?.[1]

/**
 * Whether the thread stands still until the person answers: an approval, a question or a sign-in. Such a thing is
 * answered, denied or the thread stopped; putting it in Later would only leave the agent stuck out of sight.
 */
export const waitsOnAnswer = (kind: NeedsYouBlockerKind | null | undefined) =>
  kind === 'approval' || kind === 'question' || kind === 'connector'

/** Whether a row can go in Later: everything except what an agent is stopped on until the person answers. */
export const canPutAway = (row: BriefRow) => !(row.kind === 'blocker' && waitsOnAnswer(row.blocker.kind))

/** The rule class of what a waiting thread asks. */
export const blockerClass = (kind: NeedsYouBlockerKind): NotUrgentClass =>
  kind === 'approval' || kind === 'question' || kind === 'connector' ? kind : 'goal'

/**
 * What a thread's row is, for Not urgent: what it asks, its failure or its pull request, in its project or repository,
 * waiting since it last changed.
 */
export function chatTarget(chat: NeedsYouChat, kind: 'blocker' | 'failure' | 'pull-request'): NotUrgentTarget | null {
  if (kind === 'pull-request') {
    const repo = chat.pullRequest ? repoOfUrl(chat.pullRequest.url) : undefined
    return { class: 'pull-request', scope: repo ? { repo } : {}, since: chat.lastActiveAt }
  }
  const scope = chat.projectId ? { projectId: chat.projectId } : {}
  if (kind === 'failure') return { class: 'failure', scope, since: chat.lastActiveAt }
  const blocker = needsYouBlocker(chat)
  return blocker ? { class: blockerClass(blocker.kind), scope, since: chat.lastActiveAt } : null
}

/** Why a thread is waiting on the person, in the order a person would act on it. */
export type NeedsYouBlockerKind =
  'approval' | 'connector' | 'question' | 'verification-failed' | 'goal-blocked' | 'turn-limit'

export interface NeedsYouBlocker {
  kind: NeedsYouBlockerKind
  /** How many requests when it is an input request. */
  count?: number
  /** The host's own explanation, for a blocked goal. */
  reason?: string
  /** The connector a sign-in is for, when the host reported it. */
  connector?: string
}

/**
 * What a waiting thread needs from the person: the first of an open request (approval before connector sign-in before a
 * question), a failed completion check, a blocked goal or the turn limit. Null when nothing is asked of them; a goal the
 * person paused waits on their own choice, so it is not asked of them either.
 * Derived from the same fields `buildNeedsYou` uses to decide a thread is waiting, so a row never says "waiting" without a reason.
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
  const shown = chat.goal === undefined ? chat.goalState : chat.goal
  // A goal closed with its done thread asks nothing of the person.
  const goal = goalClosed(shown) ? null : shown
  const detail = chat.goalState?.reason ? { reason: chat.goalState.reason } : {}
  if (chat.goalState?.verificationFailed && goal && goal.status !== 'completed')
    return { kind: 'verification-failed', ...detail }
  if (goal?.status === 'blocked') return { kind: 'goal-blocked', ...detail }
  if (goal?.status === 'turn-limit') return { kind: 'turn-limit' }
  return chat.status === 'needs-input' ? { kind: 'question', count: 1 } : null
}

const BLOCKER_ORDER: NeedsYouBlockerKind[] = [
  'approval',
  'connector',
  'question',
  'verification-failed',
  'goal-blocked',
  'turn-limit',
]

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
  'verification-failed': '{0} failed a goal check',
  'goal-blocked': '{0} are blocked',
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
  /** Learning reviews; those waiting for Apply lead Learned and count toward its tab. */
  reviews?: NeedsYouReview[]
  /** A failure the person already opened on this device no longer asks for them. */
  failureSeen?: (chat: NeedsYouChat) => boolean
  lowMemory?: NeedsYouLowMemory[]
  /** Hosts whose disk is low. */
  lowDisk?: NeedsYouLowDisk[]
  /** Hosts whose processor stays busy, with the thread using the most of it. */
  overloaded?: NeedsYouOverload[]
  /**
   * Whether the device reaches the host now. An unreachable host's threads are only what this device last saw, so they
   * are left out of every list and count and kept apart in `offline`. Omitted means every host is reachable.
   */
  online?: (computerId: string) => boolean
  /** A learned rule on the host hides this. */
  notUrgent?: (computerId: string, target: NotUrgentTarget) => boolean
  /** The person put this item in Later on its host, and it has not come back yet (see `needsYouLater.ts`). */
  later?: (computerId: string, key: string, fingerprint: string) => boolean
  /** What has gone quiet on reachable hosts, with learned rules and Later already applied. */
  quiet?: { computerId: string; item: GoneQuietItem }[]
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
  const needsInput = (chat: NeedsYouChat) => {
    const goal = goalOf(chat)
    return (
      chat.status === 'needs-input' ||
      !!chat.inputSummary?.count ||
      goal?.status === 'blocked' ||
      goal?.status === 'turn-limit'
    )
  }
  const newestFirst = (a: NeedsYouChat, b: NeedsYouChat) => b.lastActiveAt - a.lastActiveAt
  const notUrgent = (chat: NeedsYouChat, kind: 'blocker' | 'failure' | 'pull-request') => {
    if (input.later?.(chat.computerId, laterKey.thread(chat.taskId, kind), chatFingerprint(chat))) return true
    if (!input.notUrgent) return false
    const target = chatTarget(chat, kind)
    return !!target && input.notUrgent(chat.computerId, target)
  }
  const waitingOf = (chats: NeedsYouChat[]) =>
    chats.filter((chat) => needsInput(chat) && !notUrgent(chat, 'blocker')).sort(newestFirst)
  const waiting = waitingOf(live)
  // Independent helpers keep a thread running after its own turn ends, as the finished-thread gate does for notices.
  const helpersRunning = (chat: NeedsYouChat) => (chat.helperSummary?.active ?? 0) > 0
  const running = listed
    .filter(
      (chat) => (chat.status === 'running' || goalContinues(goalOf(chat)) || helpersRunning(chat)) && !needsInput(chat),
    )
    .sort(newestFirst)
  const failureSeen = input.failureSeen ?? (() => false)
  const failedOf = (chats: NeedsYouChat[]) =>
    chats
      .filter(
        (chat) =>
          chat.status === 'failed' &&
          !needsInput(chat) &&
          !helpersRunning(chat) &&
          !failureSeen(chat) &&
          !notUrgent(chat, 'failure'),
      )
      .sort(newestFirst)
  const failed = failedOf(live)
  // A pull request whose next step is the person's, on a thread that is not already asking for something else.
  const pullRequestsOf = (chats: NeedsYouChat[]) =>
    chats
      .filter(
        (chat) =>
          !!chat.pullRequest &&
          (stageNeedsYou(chat.pullRequest.stage) || pullRequestNeedsReviewer(chat.pullRequest)) &&
          !needsInput(chat) &&
          !notUrgent(chat, 'pull-request'),
      )
      .sort(newestFirst)
  const pullRequests = pullRequestsOf(live)
  // A memory reading is only true while the host answers.
  const lowMemory = (input.lowMemory ?? []).filter(
    (entry) =>
      inScope(entry.computerId) && online(entry.computerId) && !input.later?.(entry.computerId, laterKey.memory(), ''),
  )
  const lowDisk = (input.lowDisk ?? []).filter(
    (entry) =>
      inScope(entry.computerId) && online(entry.computerId) && !input.later?.(entry.computerId, laterKey.disk(), ''),
  )
  const overloaded = (input.overloaded ?? []).filter(
    (entry) =>
      inScope(entry.computerId) &&
      online(entry.computerId) &&
      !input.later?.(entry.computerId, laterKey.processor(), overloadFingerprint(entry.overload)),
  )
  const scopedReviews = (input.reviews ?? []).filter((review) => inScope(review.computerId))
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
  // A gone quiet item about a thread Needs you already lists adds its reason to that row instead of a row of its own:
  // one naming the thread, or its pull request, which the host lists by address without the thread.
  const rowChats = [...waiting, ...failed, ...pullRequests]
  const rowThreads = new Set(rowChats.map((chat) => `${chat.computerId}:${chat.taskId}`))
  const rowPullRequests = new Map(
    rowChats.flatMap((chat) =>
      chat.pullRequest?.url ? [[`${chat.computerId}:${chat.pullRequest.url}`, chat.taskId] as const] : [],
    ),
  )
  const quietAll = (input.quiet ?? []).filter((entry) => inScope(entry.computerId) && online(entry.computerId))
  const rowOf = (entry: { computerId: string; item: GoneQuietItem }): string | undefined => {
    if (entry.item.taskId && rowThreads.has(`${entry.computerId}:${entry.item.taskId}`)) return entry.item.taskId
    return entry.item.url ? rowPullRequests.get(`${entry.computerId}:${entry.item.url}`) : undefined
  }
  const quiet = quietAll.filter((entry) => !rowOf(entry))
  const quietOnRows = new Map(
    quietAll.flatMap((entry) => {
      const taskId = rowOf(entry)
      return taskId ? [[`${entry.computerId}:${taskId}`, entry.item] as const] : []
    }),
  )
  const offline = {
    waiting: waitingOf(lastSeen),
    failed: failedOf(lastSeen),
    pullRequests: pullRequestsOf(lastSeen),
    lowMemory: [] as NeedsYouLowMemory[],
    lowDisk: [] as NeedsYouLowDisk[],
    overloaded: [] as NeedsYouOverload[],
  }
  return {
    waiting,
    failed,
    pullRequests,
    lowMemory,
    lowDisk,
    overloaded,
    /** Gone quiet items with no row of their own thread here. */
    quiet,
    /** Gone quiet items about a thread with a row, by `<host>:<task>`, whose reason that row also says. */
    quietOnRows,
    running,
    learningReviews,
    /** What the Learned tab counts: reviews waiting for Apply. */
    learnedCount: learningReviews.length,
    completed,
    days,
    /**
     * What this device last saw needing the person on hosts it cannot reach, as stale rows: never in `needsYou` or
     * any other count, since the host may have dealt with them meanwhile.
     */
    offline,
    /**
     * What the badge counts: each thread that needs you once, whatever the reasons (waiting, a failure not yet looked
     * at, a pull request), and each low host.
     */
    needsYou: rowThreads.size + quiet.length + lowMemory.length + lowDisk.length + overloaded.length,
    empty:
      !waiting.length &&
      !failed.length &&
      !pullRequests.length &&
      !lowMemory.length &&
      !lowDisk.length &&
      !overloaded.length &&
      !quiet.length &&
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

/** A host whose processor stays busy; `title` names the thread that keeps it busy, when one does, as the device knows it. */
export interface NeedsYouOverload {
  computerId: string
  overload: CpuCause
  title: string
}

/** What a Later on a busy processor holds for: the thread that keeps it busy, or the kind of cause when none does. */
function overloadFingerprint(cause: CpuCause) {
  return cause.thread?.taskId ?? cause.kind
}

/** `more` counts the thread's other reasons, shown behind its most urgent one. */
export type BriefRow = (
  | { kind: 'failure'; chat: NeedsYouChat }
  | { kind: 'pull-request'; chat: NeedsYouChat }
  | { kind: 'blocker'; chat: NeedsYouChat; blocker: NeedsYouBlocker }
  | { kind: 'low-memory'; memory: NeedsYouLowMemory }
  | { kind: 'low-disk'; disk: NeedsYouLowDisk }
  | { kind: 'overloaded'; busy: NeedsYouOverload }
) & { more?: number }

/** A row about a host rather than a thread: low memory, a low disk or a busy processor. */
export type HostBriefRow = Extract<BriefRow, { kind: 'low-memory' | 'low-disk' | 'overloaded' }>
export type ThreadBriefRow = Exclude<BriefRow, HostBriefRow>
export const isHostRow = (row: BriefRow): row is HostBriefRow =>
  row.kind === 'low-memory' || row.kind === 'low-disk' || row.kind === 'overloaded'

/** The thread a Brief row is about, so one thread takes one row. */
const briefThread = (row: BriefRow): string | null =>
  isHostRow(row) ? null : `${row.chat.computerId}:${row.chat.taskId}`

/** Rows the Brief shows before **See all**, so the first screen always holds what matters most. */
export const BRIEF_ROWS = 5

// A question first, since the agent stops on it; then approvals and sign-ins.
const blockerRank = (kind: NeedsYouBlockerKind) =>
  kind === 'question' ? 0 : kind === 'approval' || kind === 'connector' ? 1 : 3
const briefRank = (row: BriefRow) =>
  row.kind === 'blocker' ? blockerRank(row.blocker.kind) : row.kind === 'failure' || row.kind === 'pull-request' ? 2 : 4

/**
 * What needs the person now: questions, then approvals, then failures and pull requests, then limits and paused goals,
 * then a host low on memory.
 */
export function briefRows(
  model: Pick<NeedsYouModel, 'waiting' | 'failed' | 'pullRequests' | 'lowMemory'> &
    Partial<Pick<NeedsYouModel, 'lowDisk' | 'overloaded'>>,
): BriefRow[] {
  const rows: BriefRow[] = [
    ...model.waiting.flatMap((chat): BriefRow[] => {
      const blocker = needsYouBlocker(chat)
      return blocker ? [{ kind: 'blocker', chat, blocker }] : []
    }),
    ...model.failed.map((chat): BriefRow => ({ kind: 'failure', chat })),
    ...model.pullRequests.map((chat): BriefRow => ({ kind: 'pull-request', chat })),
    ...model.lowMemory.map((memory): BriefRow => ({ kind: 'low-memory', memory })),
    ...(model.lowDisk ?? []).map((disk): BriefRow => ({ kind: 'low-disk', disk })),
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
    case 'overloaded':
      return { mark: 'processor', tone: 'warn' }
    case 'blocker':
      switch (row.blocker.kind) {
        case 'approval':
        case 'question':
        case 'connector':
          return { mark: row.blocker.kind, tone: 'warn' }
        case 'verification-failed':
          return { mark: 'goal', tone: 'bad' }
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
      : row.kind === 'overloaded'
        ? row.busy.computerId
        : row.chat.computerId

/** What Later keeps for a row: its key, what "until it changes" compares, and the kind a repeated Later learns. */
export function briefRowLater(row: BriefRow): { key: string; fingerprint: string; target?: NotUrgentTarget } {
  if (row.kind === 'low-memory')
    return { key: laterKey.memory(), fingerprint: '', target: { class: 'memory', scope: {}, since: 0 } }
  if (row.kind === 'low-disk')
    return { key: laterKey.disk(), fingerprint: '', target: { class: 'disk', scope: {}, since: 0 } }
  // Later holds while the cause stays the same; another thread, or other apps, slowing the host asks again.
  if (row.kind === 'overloaded')
    return { key: laterKey.processor(), fingerprint: overloadFingerprint(row.busy.overload) }
  const target = chatTarget(row.chat, row.kind)
  return {
    key: laterKey.thread(row.chat.taskId, row.kind),
    fingerprint: chatFingerprint(row.chat),
    ...(target ? { target } : {}),
  }
}

/** Threads finished since the last visit, for the Brief's one summary line. */
export const finishedSince = (model: Pick<NeedsYouModel, 'completed'>, visit: number) =>
  model.completed.filter((chat) => chat.lastActiveAt > visit).length
