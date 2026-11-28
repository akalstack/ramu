import type { AgentEvent } from '@ramu/shared/types'

/**
 * The reply still being written. The streamed event reaches this a frame before the list's own copy of it, so it is
 * matched by its message as well as by identity: matching by identity alone read the reply as done for that frame,
 * which showed and hid its time and Copy row on every chunk and made the thread jump.
 */
export function isLiveText(event: AgentEvent, live: AgentEvent | null): boolean {
  if (!live) return false
  if (event === live) return true
  return event.kind === 'text' && live.kind === 'text' && !!event.messageId && event.messageId === live.messageId
}
