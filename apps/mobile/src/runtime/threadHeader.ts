/**
 * Whether a thread's top bar is the native stack header (the one Home and the other pushed screens use), so the push
 * transition, the back swipe and the back history menu are UIKit's. Set to false to return iOS to the floating glass
 * pills; Android always keeps its own bar.
 */
export const NATIVE_THREAD_HEADER = true

/** The height of a compact native navigation bar below the status bar. */
export const NATIVE_BAR_HEIGHT = 44

/** True when the thread draws the native bar on this platform; every other platform keeps the floating header. */
export function nativeThreadHeader(os: string, enabled: boolean = NATIVE_THREAD_HEADER): boolean {
  return enabled && os === 'ios'
}

/**
 * How far down the transcript starts. The floating header takes no room and leaves a little air; the transparent native
 * bar floats over the transcript too, so it starts exactly below the status bar and the bar, with no air that would move.
 */
export function threadHeaderInset({
  native,
  safeTop,
  floatingInset,
}: {
  native: boolean
  safeTop: number
  floatingInset: number
}): number {
  return native ? Math.max(0, safeTop) + NATIVE_BAR_HEIGHT : floatingInset
}
