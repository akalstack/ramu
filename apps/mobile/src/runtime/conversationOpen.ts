import { conversationLoad, holdsTurn } from '@ramu/shared/chat/conversationLoad'
import type { ComputerStatus } from './types'

/** A host that is not online and not being connected to cannot answer; a chat on it says so instead of loading. */
const away = (status: ComputerStatus | undefined) => status !== 'online' && status !== 'connecting'

/**
 * How long a thread may say it is loading before it says the host has not answered, with Retry. A read that answers
 * later still opens the thread by itself.
 */
export const OPEN_LIMIT_MS = 20_000

/** What the thread screen draws: its rows, what stands in for a thread not started yet, or one of the stated states. */
type ThreadViewState = 'rows' | 'start' | 'loading' | 'empty' | 'offline' | 'error'

export interface ThreadView {
  state: ThreadViewState
  /**
   * Whether `state` is drawn over the list rather than in it: the list keeps its rows invisible until it has laid them
   * out at their end, so until then something else has to be on screen.
   */
  over: boolean
}

/**
 * The one rule for what an open thread shows. Every state draws something: a thread is never a bare background. Rows
 * this phone holds show as soon as the list can draw them, without waiting for the host; the read behind them only
 * adds to them.
 */
export function threadView({
  rows,
  rowsVisible,
  start,
  starting,
  sessionId,
  openReady,
  transcriptRead,
  status,
  error,
  late,
}: {
  /** The list has rows to draw. Held items are not enough: they can all fold away or be hidden. */
  rows: boolean
  /** The list has laid its rows out and shows them. */
  rowsVisible: boolean
  /** The thread waits to start and shows its first message in place of rows. */
  start: boolean
  /** Its agent is about to run, so having no rows yet does not make it an empty thread. */
  starting: boolean
  sessionId: string | null | undefined
  /** The session whose opening read has ended. */
  openReady: string | null
  /** The whole transcript has arrived. A read that was cut short ends too, and says nothing about the thread. */
  transcriptRead: boolean
  status: ComputerStatus | undefined
  error: string | null
  /** The thread has been loading for `OPEN_LIMIT_MS`. */
  late: boolean
}): ThreadView {
  if (rows) return rowsVisible ? { state: 'rows', over: false } : { state: late ? 'error' : 'loading', over: true }
  if (start) return { state: 'start', over: false }
  const load = conversationLoad({
    shown: false,
    loading: !!sessionId && (openReady !== sessionId || !transcriptRead),
    connecting: status === 'connecting',
    offline: away(status),
    error: !!error,
  })
  if (load === 'loading') return late ? { state: 'error', over: false } : { state: 'loading', over: true }
  if (load === 'empty' && starting && !late) return { state: 'loading', over: true }
  return { state: load === 'ready' ? 'empty' : load, over: false }
}

/**
 * The rows an open thread may draw of those this phone holds: none while they are only a piece of a turn and the thread
 * was not read whole, so the screen says that it loads, or why it could not, in place of work without its message.
 */
export const drawableItems = <T extends { kind: string }>(
  items: readonly T[],
  transcriptRead: boolean,
): readonly T[] => (transcriptRead || holdsTurn(items) ? items : [])

/** What became of a thread a host was asked for: here now, deleted by the host's own record, or not known to it. */
export type ThreadFound = 'here' | 'deleted' | 'project-deleted' | 'missing'

/** What the phone knows of a thread it asked the host for by itself. */
export type ThreadLookup = 'reading' | 'failed' | Exclude<ThreadFound, 'here'> | null

/**
 * A thread the phone does not hold: still loading while its host is connecting, its list has not been read or the
 * thread itself is being read from the host (an archived thread or an old finished one, which the list leaves out), away
 * while the host is, failed once that read did or took too long, and deleted only once the host has said it deleted it.
 * One the host merely does not know is `unknown`.
 */
export function missingThread(
  status: ComputerStatus | undefined,
  read: string | undefined,
  lookup: ThreadLookup = null,
  late = false,
) {
  // A host this phone is not paired with: nothing here can say what became of the thread.
  if (!status) return 'missing' as const
  const loading = late ? ('error' as const) : ('loading' as const)
  if (status === 'connecting' || (status === 'online' && !read)) return loading
  if (away(status)) return 'offline' as const
  if (lookup === 'deleted' || lookup === 'project-deleted') return lookup
  if (lookup === 'missing') return 'unknown' as const
  if (lookup === 'failed') return 'error' as const
  // Not asked yet, or being asked: either way, not known to be gone.
  return loading
}

/** Whether the host should be asked for a thread the phone does not hold: it is reachable and its list was read. */
export const shouldLookUpThread = (status: ComputerStatus | undefined, read: string | undefined) =>
  status === 'online' && !!read

/**
 * Where the opening cover centres its loading mark, between `top` and the message box (`bottom`), from the cover's own
 * top in the window. Before that is measured (or if it never is) the cover counts as starting at the window's top, so
 * the mark is drawn at once and only moves if the measurement differs.
 */
export function coverMarkBox(top: number, offset: number | null, windowHeight: number, bottom: number) {
  const from = Math.max(top, offset ?? 0)
  return { top: from - (offset ?? 0), height: Math.max(0, windowHeight - bottom - from) }
}
