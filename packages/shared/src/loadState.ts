/**
 * The one loading rule every list and page follows, on the desktop and the phone alike:
 *
 * - Whatever is already known (kept, cached or last read) shows at once and is refreshed in place. A refresh never
 *   brings a loading line back.
 * - Only a true first load, with nothing known yet, says it is loading, in one quiet line and only once it has lasted
 *   `LOADING_DELAY_MS`: a quick load shows nothing before its content. Nothing draws the shape of content that has not
 *   arrived.
 * - Spinners belong inside the button or action that is running, never in place of content.
 */
export type LoadState = 'ready' | 'first-load' | 'empty' | 'offline' | 'error'

/** A load this quick is not worth mentioning: the content replaces it before it can be read. */
export const LOADING_DELAY_MS = 300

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

/** Whether known data is being read again behind what is shown: said quietly in place, never with a loading line. */
export const isRefreshing = ({ hasData, loading }: { readonly hasData: boolean; readonly loading: boolean }) =>
  hasData && loading

/** Whether a first load has lasted long enough, `waitedMs` after it began, to say it is loading. */
export const shouldShowLoading = (state: LoadState, waitedMs: number) =>
  state === 'first-load' && waitedMs >= LOADING_DELAY_MS
