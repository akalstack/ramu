import type { Task } from '../types/workspace'
import { parentThreadId, nestUnderParents } from '../workThreads'
import { chatThreadGroups, type ChatThreadTask } from './chatThreads'
import { chatsParts, type ChatRow, type ConversationGroup } from './conversations'
import { listOrder, type ThreadSort } from './threadOrder'
import { startedCounts, startedGroup, type StartedCounts } from './startedThreads'
import { threadLifecycle } from './threadLifecycle'
import { threadStatus } from './threadStatus'

/** How many threads each part of a sidebar thread list shows before the rest wait behind Show more. */
export const CHAT_THREADS_SHOWN = 5

/** How many rows the sidebar's Threads section shows before the rest wait behind Show more. */
export const THREADS_SHOWN = 10

/** How many done threads a list shows once opened, newest first, before the rest wait behind Show more. */
export const DONE_SHOWN = 10

/** How many idle chats the Chats section shows at rest, the most recent first; chats with work under way, pinned or on screen always show. */
export const CHATS_IDLE_SHOWN = 8

/** What a sidebar thread list shows: its live work, and its done threads behind one quiet row. */
export interface ChatThreadList<T> {
  /** Needs you, then running, then finished and not yet done, as far as they show. */
  live: T[]
  /** Live threads behind Show more. */
  liveHidden: number
  /** Whether the live part has more than it shows at rest, so Show less can fold it back. */
  liveFolds: boolean
  /** Every done thread of the list, which the "N done" row counts. */
  doneCount: number
  /** Whether the done threads show. */
  doneOpen: boolean
  /** Done threads that show, newest first. */
  done: T[]
  /** Done threads behind their own Show more. */
  doneHidden: number
  doneFolds: boolean
}

/**
 * Threads split for a sidebar list: live work (needs you, working, waiting, stopped, then finished), then its done
 * threads (marked done, their work landed, or finished and already opened) out of the way behind one row, newest
 * first. Each part lists its first few with the rest behind Show more. A filter shows every match, done ones included,
 * a single done thread shows directly instead of hiding behind "1 done", and the thread on screen always shows.
 */
export function chatThreadList<T extends ChatThreadTask & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt'>>>(
  threads: readonly T[],
  state: {
    /** A filter is narrowing the list, so every match shows. */
    filtering: boolean
    selected: string | null
    moreLive: boolean
    doneOpen: boolean
    moreDone: boolean
    /** How many of each part show at rest. */
    shown?: number
    /** How many done threads show once the done row is open; defaults to `DONE_SHOWN`. */
    doneShown?: number
    sort?: ThreadSort
    /**
     * Whether a finished thread has not been opened since it finished, so it stays with the live work; once opened it
     * folds in with the done ones. Without it every finished thread stays. The thread on screen stays with the live
     * work either way, since opening it is what made it stale; only a thread really done folds away under it.
     */
    fresh?: (task: T) => boolean
  },
): ChatThreadList<T> {
  const limit = state.shown ?? CHAT_THREADS_SHOWN
  const own = threads.filter((task) => task.status !== 'archived')
  const buckets = bucketsOf(own)
  const fresh = state.fresh
  const live = byBucket(
    listOrder(
      chatThreadGroups(own)
        .flatMap((group) => group.threads)
        .filter(
          (task) =>
            !fresh ||
            buckets.get(task) !== 'finished' ||
            task.id === state.selected ||
            awaitsReview(task) ||
            fresh(task),
        ),
      state.sort,
    ),
    buckets,
    state.sort,
  )
  // A pinned thread is never behind Show more.
  const liveShown = Math.max(limit, live.filter((task) => task.pinnedAt).length)
  const isLive = new Set(live.map((task) => task.id))
  const done = own.filter((task) => !isLive.has(task.id)).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  const filtering = state.filtering
  const shows = (list: readonly T[], more: boolean, first: number) =>
    more || filtering || list.slice(first).some((task) => task.id === state.selected)
  const allLive = shows(live, state.moreLive, liveShown)
  // A row that would hold back a single done thread costs as much room as the thread.
  const doneOpen =
    done.length > 0 &&
    (state.doneOpen || filtering || done.length === 1 || done.some((task) => task.id === state.selected))
  const doneLimit = state.doneShown ?? DONE_SHOWN
  const allDone = shows(done, state.moreDone, doneLimit)
  const liveHidden = allLive ? 0 : Math.max(0, live.length - liveShown)
  const doneHidden = !doneOpen || allDone ? 0 : Math.max(0, done.length - doneLimit)
  return {
    live: liveHidden ? live.slice(0, liveShown) : live,
    liveHidden,
    liveFolds: state.moreLive && !filtering && live.length > limit,
    doneCount: done.length,
    doneOpen,
    done: !doneOpen ? [] : doneHidden ? done.slice(0, doneLimit) : done,
    doneHidden,
    doneFolds: doneOpen && state.moreDone && !filtering && done.length > doneLimit,
  }
}

/**
 * Whether a finished thread still waits on a review: an open pull request of its own. It is not done, so it stays with
 * the live work whether or not it was opened, and selecting it never moves it.
 */
const awaitsReview = (task: ChatThreadTask): boolean =>
  task.pullRequest?.state === 'open' && task.pullRequest.role !== 'reviewer'

/** Every live thread of a list in the order it shows, those behind Show more included, so a drag can place them all. */
export const liveThreads = <T extends ChatThreadTask & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt'>>>(
  threads: readonly T[],
  sort: ThreadSort,
  fresh?: (task: T) => boolean,
): T[] =>
  chatThreadList(threads, {
    filtering: false,
    selected: null,
    moreLive: true,
    doneOpen: false,
    moreDone: false,
    shown: Number.POSITIVE_INFINITY,
    sort,
    ...(fresh ? { fresh } : {}),
  }).live

/**
 * The order the lists show by themselves, group after group: each section's chats, the threads under each, then the
 * other threads. The first switch to the person's own order saves it, so nothing moves until they drag.
 */
export function autoOrder<T extends ChatThreadTask & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt'>>>(
  groups: readonly ConversationGroup<T>[],
  rest: readonly T[],
): T[] {
  const parts = chatsParts(groups)
  const chats = [parts.own, ...parts.apps.map((part) => part.rows)].flatMap((rows) =>
    rows.flatMap((row) => (row.depth === 0 ? [row.task] : [])),
  )
  const under = groups.flatMap((group) => group.tasks.map((chat) => group.work[chat.id] ?? []))
  return [...chats, ...[...under, rest].flatMap((list) => liveThreads(list, 'auto'))]
}

/** How a chat's unfinished threads list, in this order: the first shows, the rest fold. */
const BUCKETS = ['needs-you', 'working', 'waiting', 'stopped', 'finished'] as const
type Bucket = (typeof BUCKETS)[number]

type BucketTask = ChatThreadTask & Partial<Pick<Task, 'step' | 'waitingOn'>>

function bucketOf(task: BucketTask): Bucket {
  const group = startedGroup(task, task.goalState)
  if (group === 'needs-you' || group === 'working' || group === 'waiting') return group
  // A start still queued has not run, so it waits rather than finished.
  if (threadLifecycle(task, task.goalState).state === 'queued') return 'waiting'
  const kind = threadStatus(task, false, task.goalState)?.kind
  return kind === 'stopped' || kind === 'paused' ? 'stopped' : 'finished'
}

/** Each thread's bucket; what `chatThreadGroups` lists as needing the person counts as needs you whatever else it says. */
function bucketsOf<T extends BucketTask>(threads: readonly T[]): Map<T, Bucket> {
  const needs = new Set(chatThreadGroups(threads).find((group) => group.key === 'needs-you')?.threads ?? [])
  return new Map(threads.map((task) => [task, needs.has(task) ? 'needs-you' : bucketOf(task)]))
}

/** The person's own order stands as it is; otherwise pinned threads lead and the rest go by how they stand. */
function byBucket<T extends Partial<Pick<Task, 'pinnedAt'>>>(
  list: readonly T[],
  buckets: ReadonlyMap<T, Bucket>,
  sort: ThreadSort | undefined,
): T[] {
  if (sort === 'manual') return [...list]
  const rank = (task: T) => (task.pinnedAt ? -1 : BUCKETS.indexOf(buckets.get(task) ?? 'finished'))
  return [...list].sort((a, b) => rank(a) - rank(b))
}

/** How many finished threads not yet opened a device remembers, the oldest let go first. */
const FINISHED_KEPT = 300

/** Whether a thread is under way: asking the person, at work or waiting its turn. */
export const underWay = (task: BucketTask): boolean => {
  const bucket = bucketOf(task)
  return bucket === 'needs-you' || bucket === 'working' || bucket === 'waiting'
}

/**
 * The threads that finished while a list watched them and have not been opened since, by `key`: one that was under way
 * and is now finished joins; the one opened (`opened`), one under way again and one marked done leave. One not listed
 * stays, since its host may not have loaded yet; only the newest few hundred are kept. `previous` holds whether each
 * was under way at the last read and is brought up to date here; the first read adds nothing, so a list never claims
 * threads that finished before it looked.
 */
export function finishedUnopened(
  current: ReadonlySet<string>,
  threads: readonly {
    key: string
    /** `underWay` says it. */
    going: boolean
    /** Marked done or archived. */
    done: boolean
  }[],
  previous: Map<string, boolean>,
  opened: string | null,
): Set<string> {
  const next = new Set(current)
  const listed = new Set<string>()
  for (const { key, going, done } of threads) {
    listed.add(key)
    if (previous.get(key) === true && !going) next.add(key)
    if (going || done || key === opened) next.delete(key)
    previous.set(key, going)
  }
  for (const key of [...previous.keys()]) if (!listed.has(key)) previous.delete(key)
  for (const key of next) if (next.size > FINISHED_KEPT) next.delete(key)
  return next
}

/** The key a chat keeps whether its threads are folded under on a device: one per chat and host. */
export const chatThreadsFoldKey = (host: string, chatId: string) => `chat-threads-folded:${host}:${chatId}`

/** A thread as it lists under its chat: one level in, and further in under the thread that started it. */
export interface ChatThreadRow<T> {
  task: T
  /** 1 right under the chat, one more for each thread above it that started it. */
  depth: number
}

/** Each bucket's words on the "more" row, English catalog keys with their count. */
const MORE_LABELS: Record<Exclude<Bucket, 'needs-you'>, string> = {
  working: '{0} working',
  waiting: '{0} waiting',
  stopped: '{0} stopped',
  finished: '{0} finished',
}

/**
 * The one row that holds a chat's other threads: how many ("+7 more"), what they are, as "7 waiting · 2 finished", and
 * whether open.
 */
export interface ChatThreadsMore {
  count: number
  parts: { text: string; values: { 0: number } }[]
  open: boolean
}

/** What a chat shows of the threads reporting to it, the same on the desktop and the phone. */
export interface ChatThreadsUnder<T> {
  /** Whether they show under the chat: unfolded, or a filter is showing its matches whatever the fold says. */
  open: boolean
  /** Unfinished threads that show, those behind `more` too while it is open; empty while folded. */
  live: ChatThreadRow<T>[]
  /** The row for the ones held back; null with nothing to hold back. */
  more: ChatThreadsMore | null
  /**
   * Whether the chat's own host's threads span several projects, so each row has to say which is its own. A thread on
   * another host says its host instead.
   */
  namesProject: boolean
  /** Every done thread, which the chat's own "N done" row counts. */
  doneCount: number
  doneOpen: boolean
  /** The done threads while their row is open, newest first; empty while folded. */
  done: ChatThreadRow<T>[]
  /** What the chat's row says of them, folded or not: how many, and whether one needs the person. */
  count: number
  attention: boolean
  /** The ids of those that need the person, so a folded chat can open when a new one starts to. */
  needing: string[]
  /** How many work, wait and need the person, for the chat's summary line. */
  counts: StartedCounts
}

/**
 * The threads reporting to a chat, as both apps list them under it, short enough to scan however many there are: needs
 * you, working, waiting, stopped, then finished and not yet done (`fresh` folds finished ones already opened in with the
 * done ones). With `shown`, the first that many show and the rest wait behind one "+N more" row; without it only what
 * needs the person shows and the rest wait behind that row, which counts them by state. Either way what needs the
 * person, a pinned thread and the thread on screen (`selected`) always show, the row opens them all (`allOpen`), and
 * just one to hold back shows instead. Done ones stay behind their own "N done" row. A thread that another of them
 * started sits under that one, one level further in. Folded (`folded`), none show and the chat's row keeps the count
 * and the needs-you mark. A filter (`filtering`) shows its matches whatever the folds say.
 */
export function chatThreadsUnder<
  T extends ChatThreadTask &
    Pick<Task, 'projectId' | 'startedFrom' | 'createdAt' | 'step'> &
    Partial<Pick<Task, 'waitingOn' | 'pinnedAt' | 'position'>>,
>(
  threads: readonly T[],
  state: {
    folded: boolean
    filtering: boolean
    selected: string | null
    doneOpen: boolean
    /** Whether the "more" row is open. */
    allOpen: boolean
    sort?: ThreadSort
    /** How many unfinished threads show before the rest wait behind the "more" row. */
    shown?: number
    /** Whether a finished thread has not been opened since it finished, so it stays with the unfinished ones. */
    fresh?: (task: T) => boolean
    /** A thread's id as its host names it, which `startedFrom` uses; a phone's rows carry it apart. */
    idOf?: (task: T) => string
  },
): ChatThreadsUnder<T> {
  const list = chatThreadList(threads, {
    filtering: state.filtering,
    selected: state.selected,
    moreLive: true,
    doneOpen: state.doneOpen,
    moreDone: true,
    shown: Number.POSITIVE_INFINITY,
    sort: state.sort,
    ...(state.fresh ? { fresh: state.fresh } : {}),
  })
  const needing = chatThreadGroups(threads).find((group) => group.key === 'needs-you')?.threads ?? []
  const open = !state.folded || state.filtering
  const buckets = bucketsOf(list.live)
  const sorted = list.live.map((task) => ({ task, bucket: buckets.get(task) ?? 'finished' }))
  const limit = state.shown
  const held = sorted.filter(
    (entry, index) =>
      entry.bucket !== 'needs-you' &&
      !entry.task.pinnedAt &&
      entry.task.id !== state.selected &&
      (limit === undefined || index >= limit),
  )
  // A row that would hold back a single thread costs as much room as the thread.
  const folds = !state.filtering && held.length > 1
  const shown = folds && !state.allOpen ? sorted.filter((entry) => !held.includes(entry)) : sorted
  const nest = (tasks: readonly T[]): ChatThreadRow<T>[] =>
    nestUnderParents(tasks, state.idOf ?? ((task) => task.id), parentThreadId).map((row) => ({
      task: row.thread,
      depth: row.depth + 1,
    }))
  const projects = new Set(
    [...list.live, ...list.done].filter((task) => !task.startedFrom?.host).map((task) => task.projectId),
  )
  return {
    open,
    live: open ? nest(shown.map((entry) => entry.task)) : [],
    more:
      open && folds
        ? {
            open: state.allOpen,
            count: held.length,
            parts: BUCKETS.flatMap((bucket) => {
              const count = held.filter((entry) => entry.bucket === bucket).length
              return bucket !== 'needs-you' && count ? [{ text: MORE_LABELS[bucket], values: { 0: count } }] : []
            }),
          }
        : null,
    namesProject: projects.size > 1,
    doneCount: list.doneCount,
    doneOpen: list.doneOpen,
    done: open ? nest(list.done) : [],
    count: list.live.length || list.doneCount,
    attention: needing.length > 0,
    needing: needing.map((task) => task.id),
    counts: startedCounts(
      threads.flatMap((task) => {
        if (task.status === 'archived') return []
        const group = startedGroup(task, task.goalState)
        return group === 'done' ? [] : [{ group }]
      }),
    ),
  }
}

/** What the Chats section shows of one part of its list: its rows, and the idle chats behind Show more. */
export interface ChatsShown<T> {
  /** Each shown chat, then the threads reporting to it. */
  rows: ChatRow<T>[]
  /** Chats behind Show more. */
  hidden: number
  /** Whether Show more is open with chats to fold back, so Show less can. */
  folds: boolean
}

/**
 * Part of the Chats section, as it shows: chats with work under way (the chat itself or a thread under it asks the
 * person, works or waits) lead after pinned ones, then the rest by recency; the person's own order stands as it is.
 * The first few (`shown`), every pinned or busy chat and the chat of the thread on screen show, and older idle chats
 * wait behind one Show more (`more`); just one to hold back shows instead. A filter shows every match.
 */
export function chatsShown<T extends BucketTask & Pick<Task, 'id'> & Partial<Pick<Task, 'pinnedAt'>>>(
  rows: readonly ChatRow<T>[],
  state: { sort?: ThreadSort; more: boolean; filtering: boolean; selected: string | null; shown?: number },
): ChatsShown<T> {
  const groups: ChatRow<T>[][] = []
  for (const row of rows) {
    if (row.depth === 0) groups.push([row])
    else groups.at(-1)?.push(row)
  }
  const chats = groups.map((own) => ({ rows: own, busy: own.some((row) => underWay(row.task)) }))
  const ordered =
    state.sort === 'manual'
      ? chats
      : [...chats].sort(
          (a, b) =>
            Number(!!b.rows[0]!.task.pinnedAt) - Number(!!a.rows[0]!.task.pinnedAt) || Number(b.busy) - Number(a.busy),
        )
  const limit = state.shown ?? CHATS_IDLE_SHOWN
  // Idle chats count on their own, so a busy chat never takes an idle one's place.
  const idleRank = new Map(ordered.filter((chat) => !chat.busy).map((chat, index) => [chat, index]))
  const kept = (chat: (typeof chats)[number]) =>
    (idleRank.get(chat) ?? 0) < limit ||
    chat.busy ||
    !!chat.rows[0]!.task.pinnedAt ||
    chat.rows.some((row) => row.task.id === state.selected)
  const held = ordered.filter((chat) => !kept(chat))
  const folds = !state.filtering && held.length > 1
  const shown = folds && !state.more ? ordered.filter((chat) => !held.includes(chat)) : ordered
  return {
    rows: shown.flatMap((chat) => chat.rows),
    hidden: folds && !state.more ? held.length : 0,
    folds: folds && state.more,
  }
}
