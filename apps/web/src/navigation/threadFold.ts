import { chatThreadGroups, type ChatThreadTask } from '@ramu/shared/chat/chatThreads'

/** How many threads each part of a sidebar thread list shows before the rest wait behind Show more. */
export const CHAT_THREADS_SHOWN = 5

/** Under a chat the list is one level in and shares the sidebar with the chats, so it shows fewer before Show more. */
export const NESTED_THREADS_SHOWN = 3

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
    query: string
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
  const filtering = !!state.query.trim()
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
