import { useEffect, useSyncExternalStore } from 'react'
import type { Aside } from '@ramu/shared/types'
import { asideMark, asideSeenKey } from '@ramu/shared/chat/asideMark'
import { deviceStorage } from '../../../deviceStorage'

/**
 * The thread's Aside mark on this device: nothing, present, or unread while an answer came after it was last open.
 * While the aside is open, what it shows counts as seen.
 */
export function useAsideMark(host: string, sessionId: string, asides: readonly Aside[], open: boolean) {
  const key = asideSeenKey(host, sessionId)
  const seenAt = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((changed) => changed === key && listener()),
    () => Number(deviceStorage.getItem(key) ?? 0),
  )
  useEffect(() => {
    if (open && asides.length) deviceStorage.setItem(key, String(Date.now()))
  }, [open, asides, key])
  return asideMark(asides, seenAt)
}
