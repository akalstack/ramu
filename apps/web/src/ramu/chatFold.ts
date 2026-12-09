import { chatThreadGroups, type ChatThreadTask } from '@ramu/shared/chat/chatThreads'

/** The sidebar's stored key for whether a chat's threads show under its row; the main chat has no topic id. */
export const chatThreadsKey = (chatId: string | null) => `chat-threads:${chatId ?? 'main'}`

/** Whether a chat's threads show: as the person left the chat, but a filter shows its matches even while it is folded. */
export const chatThreadsOpen = (expanded: boolean, query: string) => expanded || !!query.trim()

/** Whether a folded chat opens because the thread now on screen is one of its own, so that thread shows in the list. */
export const unfoldsForThread = (expanded: boolean, selected: string | null, threadIds: readonly string[]) =>
  !expanded && !!selected && threadIds.includes(selected)

/** How many threads each part of a chat's list shows before the rest wait behind Show more. */
export const CHAT_THREADS_SHOWN = 5

/** What a chat's thread list shows: its live work, and its done threads behind one quiet row. */
export interface ChatThreadList<T> {
  /** Needs you, then running, then finished and not yet done, as far as they show. */
  live: T[]
  /** Live threads behind Show more. */
  liveHidden: number
  /** Whether the live part has more than it shows at rest, so Show less can fold it back. */
  liveFolds: boolean
  /** Every done thread of the chat, which the "N done" row counts. */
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
 * A chat's threads split for its list: live work in `chatThreadGroups`' order, then its done threads (marked done, or
 * their work landed) out of the way behind one row, newest first. Each part lists its first few with the rest behind
 * Show more. A filter shows every match, done ones included, and the thread on screen always shows.
 */
export function chatThreadList<T extends ChatThreadTask>(
  threads: readonly T[],
  state: { query: string; selected: string | null; moreLive: boolean; doneOpen: boolean; moreDone: boolean },
): ChatThreadList<T> {
  const own = threads.filter((task) => task.status !== 'archived')
  const live = chatThreadGroups(own).flatMap((group) => group.threads)
  const isLive = new Set(live.map((task) => task.id))
  const done = own.filter((task) => !isLive.has(task.id)).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  const filtering = !!state.query.trim()
  const shows = (list: readonly T[], more: boolean) =>
    more || filtering || list.slice(CHAT_THREADS_SHOWN).some((task) => task.id === state.selected)
  const allLive = shows(live, state.moreLive)
  const doneOpen = done.length > 0 && (state.doneOpen || filtering || done.some((task) => task.id === state.selected))
  const allDone = shows(done, state.moreDone)
  const liveHidden = allLive ? 0 : Math.max(0, live.length - CHAT_THREADS_SHOWN)
  const doneHidden = !doneOpen || allDone ? 0 : Math.max(0, done.length - CHAT_THREADS_SHOWN)
  return {
    live: liveHidden ? live.slice(0, CHAT_THREADS_SHOWN) : live,
    liveHidden,
    liveFolds: state.moreLive && !filtering && live.length > CHAT_THREADS_SHOWN,
    doneCount: done.length,
    doneOpen,
    done: !doneOpen ? [] : doneHidden ? done.slice(0, CHAT_THREADS_SHOWN) : done,
    doneHidden,
    doneFolds: doneOpen && state.moreDone && !filtering && done.length > CHAT_THREADS_SHOWN,
  }
}
