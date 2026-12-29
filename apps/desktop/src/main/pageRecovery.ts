/** This many stops within `STOPS_WITHIN_MS` mean loading the page again does not help, so the person decides. */
const STOPS_BEFORE_ASKING = 3
const STOPS_WITHIN_MS = 2 * 60_000

/** A page whose first bytes are not on screen by now is not coming: it is read from this computer's own disk. */
const LOAD_WITHIN_MS = 20_000
/** What Chromium calls a load that another one took the place of. */
const REPLACED = -3

/** Where the plain page's button leads. Nothing is loaded from it: the window opens its own page again instead. */
export const OPEN_AGAIN_URL = 'https://open-again.invalid/'

/** What this needs of an Electron window. */
export interface PageWindow {
  isDestroyed(): boolean
  readonly webContents: {
    getURL(): string
    reload(): void
    stop(): void
    on(event: 'render-process-gone', listener: (event: unknown, details: { reason: string }) => void): unknown
    on(
      event: 'did-start-navigation',
      listener: (details: { isMainFrame: boolean; isSameDocument: boolean }) => void,
    ): unknown
    on(event: 'did-navigate', listener: () => void): unknown
    on(
      event: 'did-fail-load',
      listener: (event: unknown, code: number, reason: string, url: string, isMainFrame: boolean) => void,
    ): unknown
    on(event: 'will-navigate', listener: (event: { preventDefault(): void }, url: string) => void): unknown
  }
}

/**
 * Loads a window's page again when its process stops, or when it could not be loaded or never began to show, since
 * Electron leaves the window empty. A page that keeps failing is not loaded for ever: a plain page takes its place, with
 * a button to try again.
 */
export function recoverPage(
  window: PageWindow,
  options: {
    /** Loads the window's page from the start. */
    load: () => unknown
    /** Shows the plain page, whose button leads to `OPEN_AGAIN_URL`. */
    showStopped: () => unknown
    /** Notes a load that did not work; a process that stops is noted by the app for every window. */
    failed?: (message: string) => void
    now?: () => number
  },
) {
  const now = options.now ?? Date.now
  const contents = window.webContents
  // A load that fails is told of below, by its own event.
  const show = (page: () => unknown) => void Promise.resolve(page()).catch(() => {})
  let stops: number[] = []
  let loading: ReturnType<typeof setTimeout> | undefined
  const again = (fromStart: boolean) => {
    clearTimeout(loading)
    stops = [...stops.filter((at) => now() - at < STOPS_WITHIN_MS), now()]
    const last = stops.length >= STOPS_BEFORE_ASKING
    if (last) stops = []
    // Electron is still taking the old page down while it tells of it; loading waits until that is over.
    setImmediate(() => {
      if (window.isDestroyed()) return
      if (last) show(options.showStopped)
      // A process that stopped before its page had an address has nothing to reload.
      else if (!fromStart && contents.getURL()) contents.reload()
      else show(options.load)
    })
  }
  contents.on('render-process-gone', (_event, { reason }) => {
    if (reason !== 'clean-exit') again(false)
    else clearTimeout(loading)
  })
  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (!isMainFrame || isSameDocument) return
    clearTimeout(loading)
    loading = setTimeout(() => {
      if (window.isDestroyed()) return
      options.failed?.('A window did not begin to show its page')
      contents.stop()
      again(true)
    }, LOAD_WITHIN_MS)
  })
  contents.on('did-navigate', () => clearTimeout(loading))
  const onFail = (_event: unknown, code: number, reason: string, _url: string, isMainFrame: boolean) => {
    if (!isMainFrame || code === REPLACED) return
    options.failed?.(`A window could not load its page: ${reason} (${code})`)
    again(true)
  }
  contents.on('did-fail-load', onFail)
  contents.on('will-navigate', (event, url) => {
    if (url !== OPEN_AGAIN_URL) return
    event.preventDefault()
    show(options.load)
  })
}

/** How long a page ended from outside waits for the app to say it is quitting: both are often ended at the same moment. */
export const QUIT_SAID_WITHIN_MS = 2_000

/**
 * Whether a stopped page is for the problem log. One that ended by itself on purpose is not, and neither is one ended
 * from outside (`killed`) while Ramu quits, updates or restarts, or the computer shuts down. Any other kill is.
 */
export async function unexpectedStop(
  reason: string,
  quitting: () => boolean,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<boolean> {
  if (reason === 'clean-exit') return false
  if (reason !== 'killed') return true
  if (quitting()) return false
  await wait(QUIT_SAID_WITHIN_MS)
  return !quitting()
}

/** What this computer was like as a window stopped, as lines for the problem log; it groups repeats without them. */
export function stopConditions(at: {
  startedMs: number
  wokeMs: number | null
  freeBytes: number
  totalBytes: number
}) {
  const minutes = (ms: number) => `${Math.round(ms / 60_000)} min`
  const gigabytes = (bytes: number) => (bytes / 1024 ** 3).toFixed(1)
  return [
    `Ramu had been open for ${minutes(at.startedMs)}`,
    at.wokeMs === null
      ? 'The computer had not slept since then'
      : `The computer had been awake for ${minutes(at.wokeMs)}`,
    `${gigabytes(at.freeBytes)} GB of ${gigabytes(at.totalBytes)} GB memory was free`,
  ].join('\n')
}
