import type { Task } from '../types/workspace'
import { parentThreadId, nestUnderParents } from '../workThreads'
import { chatThreadGroups, type ChatThreadTask } from './chatThreads'
import { startedCounts, startedGroup, type StartedCounts } from './startedThreads'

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
export function chatThreadList<T extends ChatThreadTask>(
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
  },
): ChatThreadList<T> {
  const limit = state.shown ?? CHAT_THREADS_SHOWN
  const own = threads.filter((task) => task.status !== 'archived')
  const live = chatThreadGroups(own).flatMap((group) => group.threads)
  const isLive = new Set(live.map((task) => task.id))
  const done = own.filter((task) => !isLive.has(task.id)).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  const filtering = state.filtering
  const shows = (list: readonly T[], more: boolean) =>
    more || filtering || list.slice(limit).some((task) => task.id === state.selected)
  const allLive = shows(live, state.moreLive)
  const doneOpen = done.length > 0 && (state.doneOpen || filtering || done.some((task) => task.id === state.selected))
  const allDone = shows(done, state.moreDone)
  const liveHidden = allLive ? 0 : Math.max(0, live.length - limit)
  const doneHidden = !doneOpen || allDone ? 0 : Math.max(0, done.length - limit)
  return {
    live: liveHidden ? live.slice(0, limit) : live,
    liveHidden,
    liveFolds: state.moreLive && !filtering && live.length > limit,
    doneCount: done.length,
    doneOpen,
    done: !doneOpen ? [] : doneHidden ? done.slice(0, limit) : done,
    doneHidden,
    doneFolds: doneOpen && state.moreDone && !filtering && done.length > limit,
  }
}

/** The key a chat keeps whether its threads are folded under on a device: one per chat and host. */
export const chatThreadsFoldKey = (host: string, chatId: string) => `chat-threads-folded:${host}:${chatId}`

/** A thread as it lists under its chat: one level in, and further in under the thread that started it. */
export interface ChatThreadRow<T> {
  task: T
  /** 1 right under the chat, one more for each thread above it that started it. */
  depth: number
}

/** What a chat shows of the threads reporting to it, the same on the desktop and the phone. */
export interface ChatThreadsUnder<T> {
  /** Whether they show under the chat: unfolded, or a filter is showing its matches whatever the fold says. */
  open: boolean
  /** Needs you, then running, then finished and not yet done, every one of them; empty while folded. */
  live: ChatThreadRow<T>[]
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
 * The threads reporting to a chat, as both apps list them under it: every live one in `chatThreadGroups`' order with no
 * Show more, since unfolding a chat asks to see all of it, and the done ones behind one "N done" row. A thread that
 * another of them started sits under that one, one level further in. Folded (`folded`), none show and the chat's row
 * keeps the count and the needs-you mark. A filter (`filtering`) shows its matches whatever the fold says, done ones
 * included, and the thread on screen (`selected`) is always listed once they show.
 */
export function chatThreadsUnder<
  T extends ChatThreadTask & Pick<Task, 'startedFrom' | 'createdAt' | 'step'> & Partial<Pick<Task, 'waitingOn'>>,
>(
  threads: readonly T[],
  state: {
    folded: boolean
    filtering: boolean
    selected: string | null
    doneOpen: boolean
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
  })
  const needing = chatThreadGroups(threads).find((group) => group.key === 'needs-you')?.threads ?? []
  const open = !state.folded || state.filtering
  const nest = (tasks: readonly T[]): ChatThreadRow<T>[] =>
    nestUnderParents(tasks, state.idOf ?? ((task) => task.id), parentThreadId).map((row) => ({
      task: row.thread,
      depth: row.depth + 1,
    }))
  return {
    open,
    live: open ? nest(list.live) : [],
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
