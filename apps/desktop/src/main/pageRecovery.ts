/** This many stops within `STOPS_WITHIN_MS` mean loading the page again does not help, so the person decides. */
const STOPS_BEFORE_ASKING = 3
const STOPS_WITHIN_MS = 2 * 60_000

/** Where the plain page's button leads. Nothing is loaded from it: the window opens its own page again instead. */
export const OPEN_AGAIN_URL = 'https://open-again.invalid/'

/** What this needs of an Electron window. */
export interface PageWindow {
  isDestroyed(): boolean
  readonly webContents: {
    getURL(): string
    reload(): void
    on(event: 'render-process-gone', listener: (event: unknown, details: { reason: string }) => void): unknown
    on(event: 'will-navigate', listener: (event: { preventDefault(): void }, url: string) => void): unknown
  }
}

/**
 * Loads a window's page again when its process stops, since Electron leaves the window empty. A page that keeps
 * stopping is not loaded for ever: a plain page takes its place, with a button to try again.
 */
export function recoverPage(
  window: PageWindow,
  options: {
    /** Loads the window's page from the start. */
    load: () => unknown
    /** Shows the plain page, whose button leads to `OPEN_AGAIN_URL`. */
    showStopped: () => unknown
    now?: () => number
  },
) {
  const now = options.now ?? Date.now
  let stops: number[] = []
  window.webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit') return
    stops = [...stops.filter((at) => now() - at < STOPS_WITHIN_MS), now()]
    const last = stops.length >= STOPS_BEFORE_ASKING
    if (last) stops = []
    // Electron is still taking the old process down while it tells of it; loading waits until that is over.
    setImmediate(() => {
      if (window.isDestroyed()) return
      if (last) options.showStopped()
      // A process that stopped before its page had an address has nothing to reload.
      else if (window.webContents.getURL()) window.webContents.reload()
      else options.load()
    })
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== OPEN_AGAIN_URL) return
    event.preventDefault()
    options.load()
  })
}
