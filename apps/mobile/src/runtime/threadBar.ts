import { useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'

/** The height of a compact native navigation bar below the status bar, the least the transcript keeps clear. */
const BAR_HEIGHT = 44

// Read once when the app loads, so a thread opened later does not start see-through and then turn solid.
let reduced = false
const listeners = new Set<() => void>()
function set(next: boolean) {
  reduced = next
  for (const listener of listeners) listener()
}
if (AccessibilityInfo.isReduceTransparencyEnabled) {
  void AccessibilityInfo.isReduceTransparencyEnabled().then(set)
  AccessibilityInfo.addEventListener('reduceTransparencyChanged', set)
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * The thread's native bar over its transcript. It is see-through only where UIKit keeps what passes under it quiet
 * (Liquid Glass, with Reduce Transparency off); elsewhere it is solid and takes its own room, so nothing is inset.
 */
export function useThreadBar({
  glass,
  inPane,
  headerHeight,
  safeTop,
}: {
  glass: boolean
  inPane: boolean
  headerHeight: number
  safeTop: number
}): { clear: boolean; inset: number } {
  const solid = useSyncExternalStore(subscribe, () => reduced)
  const clear = glass && !inPane && !solid
  return { clear, inset: clear ? Math.max(headerHeight, safeTop + BAR_HEIGHT) : 0 }
}
