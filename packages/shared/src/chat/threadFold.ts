import type { Task } from '../types/workspace'
import { parentThreadId, nestUnderParents } from '../workThreads'
import { chatThreadGroups, type ChatThreadTask } from './chatThreads'
import { chatsParts, type ConversationGroup } from './conversations'
import { listOrder, type ThreadSort } from './threadOrder'
import { startedCounts, startedGroup, type StartedCounts } from './startedThreads'
import { threadLifecycle } from './threadLifecycle'
import { threadStatus } from './threadStatus'

/** How many threads each part of a sidebar thread list shows before the rest wait behind Show more. */
export const CHAT_THREADS_SHOWN = 5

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
 * Threads split for a sidebar list: live work in `chatThreadGroups`' order, then its done threads (marked done, or
 * their work landed) out of the way behind one row, newest first. Each part lists its first few with the rest behind
 * Show more. A filter shows every match, done ones included, and the thread on screen always shows.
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
    sort?: ThreadSort
  },
): ChatThreadList<T> {
  const limit = state.shown ?? CHAT_THREADS_SHOWN
  const own = threads.filter((task) => task.status !== 'archived')
  const live = listOrder(
    chatThreadGroups(own).flatMap((group) => group.threads),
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
  const doneOpen = done.length > 0 && (state.doneOpen || filtering || done.some((task) => task.id === state.selected))
  const allDone = shows(done, state.moreDone, limit)
  const liveHidden = allLive ? 0 : Math.max(0, live.length - liveShown)
  const doneHidden = !doneOpen || allDone ? 0 : Math.max(0, done.length - limit)
  return {
    live: liveHidden ? live.slice(0, liveShown) : live,
    liveHidden,
    liveFolds: state.moreLive && !filtering && live.length > limit,
    doneCount: done.length,
    doneOpen,
    done: !doneOpen ? [] : doneHidden ? done.slice(0, limit) : done,
    doneHidden,
    doneFolds: doneOpen && state.moreDone && !filtering && done.length > limit,
  }
}

/** Every live thread of a list in the order it shows, those behind Show more included, so a drag can place them all. */
export const liveThreads = <T extends ChatThreadTask & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt'>>>(
  threads: readonly T[],
  sort: ThreadSort,
): T[] =>
  chatThreadList(threads, {
    filtering: false,
    selected: null,
    moreLive: true,
    doneOpen: false,
    moreDone: false,
    shown: Number.POSITIVE_INFINITY,
    sort,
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

/** The key a chat keeps whether its threads are folded under on a device: one per chat and host. */
export const chatThreadsFoldKey = (host: string, chatId: string) => `chat-threads-folded:${host}:${chatId}`

/** A thread as it lists under its chat: one level in, and further in under the thread that started it. */
export interface ChatThreadRow<T> {
  task: T
  /** 1 right under the chat, one more for each thread above it that started it. */
  depth: number
}

/** How a chat's unfinished threads list, in this order: the first shows, the rest fold. */
const BUCKETS = ['needs-you', 'working', 'waiting', 'stopped', 'finished'] as const
type Bucket = (typeof BUCKETS)[number]

/** Each bucket's words on the "more" row, English catalog keys with their count. */
const MORE_LABELS: Record<Exclude<Bucket, 'needs-you'>, string> = {
  working: '{0} working',
  waiting: '{0} waiting',
  stopped: '{0} stopped',
  finished: '{0} finished',
}

/** The one row that holds a chat's quieter threads: what it holds, as "7 waiting · 2 finished", and whether open. */
export interface ChatThreadsMore {
  parts: { text: string; values: { 0: number } }[]
  open: boolean
}

/** What a chat shows of the threads reporting to it, the same on the desktop and the phone. */
export interface ChatThreadsUnder<T> {
  /** Whether they show under the chat: unfolded, or a filter is showing its matches whatever the fold says. */
  open: boolean
  /**
   * Unfinished threads that show: what needs the person, and with `more` open the working, waiting, stopped and
   * finished ones; empty while folded.
   */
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

function bucketOf(task: Parameters<typeof startedGroup>[0] & Pick<Task, 'goalState'>): Bucket {
  const group = startedGroup(task, task.goalState)
  if (group === 'needs-you' || group === 'working' || group === 'waiting') return group
  // A start still queued has not run, so it waits rather than finished.
  if (threadLifecycle(task, task.goalState).state === 'queued') return 'waiting'
  const kind = threadStatus(task, false, task.goalState)?.kind
  return kind === 'stopped' || kind === 'paused' ? 'stopped' : 'finished'
}

/**
 * The threads reporting to a chat, as both apps list them under it, short enough to scan however many there are: every
 * one that needs the person, with the rest (working, waiting, stopped, finished and not yet done) behind one "more"
 * row that counts them and opens them all (`allOpen`). Just one to hold back shows instead. Done ones stay behind their own "N done" row. A thread that another of them started sits under
 * that one, one level further in. Folded (`folded`), none show and the chat's row keeps the count and the needs-you
 * mark. A filter (`filtering`) shows its matches whatever the folds say, and the thread on screen (`selected`) is
 * always listed once they show.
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
  })
  const needing = chatThreadGroups(threads).find((group) => group.key === 'needs-you')?.threads ?? []
  const open = !state.folded || state.filtering
  const needs = new Set(needing.map((task) => task.id))
  const bucketed = list.live.map((task) => ({
    task,
    bucket: needs.has(task.id) ? ('needs-you' as const) : bucketOf(task),
  }))
  // The person's own order stands as it is; otherwise pinned threads lead and the rest go by how they stand.
  const sorted =
    state.sort === 'manual'
      ? bucketed
      : bucketed.sort(
          (a, b) =>
            Number(!!b.task.pinnedAt) - Number(!!a.task.pinnedAt) ||
            (a.task.pinnedAt ? 0 : BUCKETS.indexOf(a.bucket) - BUCKETS.indexOf(b.bucket)),
        )
  const held = sorted.filter(
    (entry) => entry.bucket !== 'needs-you' && !entry.task.pinnedAt && entry.task.id !== state.selected,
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
