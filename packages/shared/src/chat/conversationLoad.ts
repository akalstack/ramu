/**
 * What a thread's conversation pane shows in place of its messages, the same on the desktop and the phone. It is the
 * loading rule (`loadState`) for a conversation: rows already on screen always win, a kept or cached copy is shown at
 * once and refreshed behind it, and only a first read says the conversation is loading.
 */
export type ConversationLoad = 'ready' | 'loading' | 'empty' | 'offline' | 'error'

/**
 * Whether these rows hold a turn from its start. A host sends the last rows of a long thread first, and in a turn longer
 * than that they are only its work: neither what was asked nor what came of it, which must not pass for the conversation.
 */
export const holdsTurn = (rows: readonly { readonly kind: string }[]): boolean =>
  rows.some(({ kind }) => kind === 'user')

export function conversationLoad({
  shown,
  loading,
  connecting = false,
  offline,
  error,
}: {
  /** Something of the conversation is on screen: rows, the message being sent, or its empty-chat start. */
  readonly shown: boolean
  /** The first read from the host has not finished. */
  readonly loading: boolean
  /** The host is being connected to; a read waits for it, or runs again once it is connected. */
  readonly connecting?: boolean
  /** The conversation's host cannot be reached now (and is not being connected to). */
  readonly offline: boolean
  /** The last read failed for another reason. */
  readonly error: boolean
}): ConversationLoad {
  if (shown) return 'ready'
  // An unreachable host explains a failed or unfinished read better than the error it caused, and the chat reads again
  // by itself once the host is back.
  if (offline) return 'offline'
  if (connecting) return 'loading'
  if (error) return 'error'
  if (loading) return 'loading'
  return 'empty'
}
