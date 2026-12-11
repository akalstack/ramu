/**
 * The one loading rule every list and page follows, on the desktop and the phone alike:
 *
 * - Whatever is already known (kept, cached or last read) shows at once and is refreshed in place. A refresh never
 *   brings a skeleton back.
 * - Only a true first load, with nothing known yet, shows a skeleton, in the shape of what it replaces, and only once it
 *   has lasted `SKELETON_DELAY_MS`: a quick load shows nothing before its content.
 * - Spinners belong inside the button or action that is running, never in place of content.
 */
export type LoadState = 'ready' | 'first-load' | 'empty' | 'offline' | 'error'

/** A load this quick is not worth a placeholder: the content replaces it before it can be read. */
export const SKELETON_DELAY_MS = 300

export function loadState({
  hasData,
  loading,
  offline = false,
  error = false,
}: {
  /** Something is known to show: rows, a cached copy, the last read. */
  readonly hasData: boolean
  /** A read is on its way (the first one, or a refresh). */
  readonly loading: boolean
  /** The source cannot be reached now; it reads again by itself once it can. */
  readonly offline?: boolean
  /** The last read failed for another reason. */
  readonly error?: boolean
}): LoadState {
  if (hasData) return 'ready'
  // An unreachable host explains a failed or unfinished read better than the error it caused.
  if (offline) return 'offline'
  if (error) return 'error'
  return loading ? 'first-load' : 'empty'
}

/** Whether known data is being read again behind what is shown: said quietly in place, never with a skeleton. */
export const isRefreshing = ({ hasData, loading }: { readonly hasData: boolean; readonly loading: boolean }) =>
  hasData && loading

/** Whether a first load has lasted long enough, `waitedMs` after it began, to show its skeleton. */
export const shouldShowSkeleton = (state: LoadState, waitedMs: number) =>
  state === 'first-load' && waitedMs >= SKELETON_DELAY_MS
