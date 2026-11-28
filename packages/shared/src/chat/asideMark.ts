import type { Aside } from '../types'

/**
 * What a thread's Aside button (on the phone, its pill) shows: nothing without an aside, a quiet mark while it has one, and an unread mark while
 * an answer arrived after the aside was last open on this device, so an answer that came in after closing is not missed.
 */
export function asideMark(asides: readonly Aside[], seenAt: number): 'unread' | 'present' | null {
  if (!asides.length) return null
  const answered = Math.max(
    0,
    ...asides.flatMap((aside) =>
      aside.messages.filter((message) => message.role === 'assistant').map((message) => message.at),
    ),
  )
  return answered > seenAt ? 'unread' : 'present'
}

/** Where a device remembers when it last had a thread's aside open. Kept on the device, never synced. */
export const asideSeenKey = (host: string, sessionId: string) => `aside-seen:${host}:${sessionId}`
