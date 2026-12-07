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

/** Ramu's chat or a topic before the host has said which thread it is. */
export function ramuChatLoad(status: ComputerStatus | undefined, error: string | null): ConversationLoad {
  return conversationLoad({
    shown: false,
    loading: true,
    connecting: status === 'connecting',
    offline: away(status),
    error: !!error,
  })
}

/**
 * A thread the phone does not hold: still loading while its host is connecting or its list has not been read, away
 * while the host is, and missing only once a read host does not list it.
 */
export function missingThread(status: ComputerStatus | undefined, read: string | undefined) {
  if (status === 'connecting' || (status === 'online' && !read)) return 'loading' as const
  if (status && away(status)) return 'offline' as const
  return 'missing' as const
}
