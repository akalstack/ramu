import { conversationLoad, type ConversationLoad } from '@ramu/shared/chat/conversationLoad'
import type { ComputerStatus } from './types'

/** A host that is not online and not being connected to cannot answer; a chat on it says so instead of loading. */
const away = (status: ComputerStatus | undefined) => status !== 'online' && status !== 'connecting'

/**
 * What an open thread shows in place of its rows. `openReady` is the session whose opening read has settled; until it
 * is this one, the thread is loading. Rows the phone holds always show at once.
 */
export function openThreadLoad({
  held,
  sessionId,
  openReady,
  status,
  error,
}: {
  held: boolean
  sessionId: string | null | undefined
  openReady: string | null
  status: ComputerStatus | undefined
  error: string | null
}): ConversationLoad {
  return conversationLoad({
    shown: held,
    loading: !!sessionId && openReady !== sessionId,
    connecting: status === 'connecting',
    offline: away(status),
    error: !!error,
  })
}

/**
 * A thread the phone does not hold: still loading while its host is connecting, its list has not been read or the
 * thread itself is being read from the host (an archived thread or an old finished one, which the list leaves out), away
 * while the host is, and deleted only once the host has said it has no such thread.
 */
export function missingThread(
  status: ComputerStatus | undefined,
  read: string | undefined,
  lookup: 'reading' | 'deleted' | null = null,
) {
  // A host this phone is not paired with: nothing here can say what became of the thread.
  if (!status) return 'missing' as const
  if (status === 'connecting' || (status === 'online' && !read)) return 'loading' as const
  if (away(status)) return 'offline' as const
  if (lookup === 'deleted') return 'deleted' as const
  // Not asked yet, or being asked: either way, not known to be gone.
  return 'loading' as const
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
