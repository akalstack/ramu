/** The one thing a viewer offers when the browser cannot be shown or used. */
export type BrowserNextStep = 'retry' | 'setup' | 'reload' | 'refresh' | 'reconnect' | 'reopen'

export interface BrowserViewerProblem {
  /** Short app copy in English, translated where it is drawn. */
  text: string
  /** What fills the numbered places of `text`. */
  values?: Record<string, string>
  next: BrowserNextStep | null
}

const GENERIC = 'The browser could not do that. Try again.'
const SILENT = 'Nothing answers at {0}. Is the server running?'
const SLOW = 'The page took too long to answer. Try again.'
const STOPPED = 'This page stopped working. Reload it.'
const REPLACED = 'Another page started loading instead.'

/** The first line of a browser engine's error, without the log it adds or the addresses and texts it quotes. */
const engineLine = (error: string) =>
  error
    .split('\n')[0]!
    .replace(/"[^"]*"|\bhttps?:\/\/\S+/g, '…')
    .trim()

const hostOf = (address: string | undefined) => {
  try {
    return address ? new URL(address).host : ''
  } catch {
    return ''
  }
}

/**
 * What a browser engine's own error (Playwright's or Electron's) means, as a sentence for people and agents; null when
 * it is not one of the known ones. `address` is where the page was going, for the errors that do not say.
 */
export function plainBrowserError(error: string, address?: string): string | null {
  const line = engineLine(error)
  if (/ERR_CONNECTION_REFUSED/.test(line)) {
    const host = hostOf(address ?? /https?:\/\/[^\s"']+/.exec(error)?.[0])
    return host ? SILENT.replace('{0}', host) : 'The page did not load. Try again.'
  }
  if (/Timeout \d+ms exceeded|ERR_(CONNECTION_)?TIMED_OUT/.test(line)) return SLOW
  if (/(page|context|browser) has been closed|not attached to an active page|(page|target) crashed/i.test(line))
    return STOPPED
  if (/ERR_ABORTED|interrupted by another navigation/.test(line)) return REPLACED
  return null
}

/** Whether a load ended only because another one took its place, which is no failure to the person who started both. */
export const isReplacedLoad = (error: string): boolean =>
  (plainBrowserError(error) ?? engineLine(error)).includes(REPLACED)

/**
 * Turns a browser viewer's failure (a host refusal, a lost connection, a frame that would not come) into a short
 * message and its next step, so the viewer never shows a blank page, a raw error or nothing at all. Refusals the person
 * must settle elsewhere (permissions, pairing) keep their own wording and offer no step here.
 */
export function browserViewerProblem(error: string): BrowserViewerProblem {
  const raw = error.replace(/^(Error|TypeError|BrowserError):\s*/i, '').trim()
  if (!raw) return { text: GENERIC, next: 'retry' }
  const plain = plainBrowserError(raw)
  // An older host left the tab on a page that was gone, where a reload cannot help.
  if (plain === STOPPED) return { text: 'This tab was closed.', next: 'reopen' }
  const message = plain ?? raw
  if (message === STOPPED) return { text: STOPPED, next: 'reload' }
  const silent = /^Nothing answers at (\S+)\. Is the server running\?$/.exec(message)
  if (silent) return { text: SILENT, values: { 0: silent[1]! }, next: 'retry' }
  // Before the words below: these name the host's network and permissions, and opening the page again runs setup again.
  if (/\bretry Setup\b/i.test(message)) return { text: message, next: 'setup' }
  if (/browser tab is closed|tab (was|is) closed|no such tab|tab .*not found/i.test(message))
    return { text: 'This tab was closed.', next: 'reopen' }
  if (
    /viewer disconnected|connection is slow|socket|network|timed? ?out waiting|not connected|offline|ECONN/i.test(
      message,
    )
  )
    return { text: 'Lost the connection to the browser. Reconnect to see the page again.', next: 'reconnect' }
  if (/set aside to save memory/i.test(message))
    return { text: 'This page was set aside to save memory.', next: 'retry' }
  if (/timed out and may have run|run ended/i.test(message))
    return { text: 'The page may have changed. Check it before acting again.', next: 'refresh' }
  if (/browser operation failed|frame is unavailable|could not load|failed to load|net::ERR_/i.test(message))
    return { text: 'The page did not load. Try again.', next: 'retry' }
  if (/busy/i.test(message)) return { text: 'The browser is busy. Try again in a moment.', next: 'retry' }
  if (/not granted|pair this device|permission|allow/i.test(message)) return { text: message, next: null }
  // The host's own refusals are sentences meant for people; anything else is not shown as it came.
  if (/^[A-Z].{3,200}[.…]$/.test(message) && !/\bat \w+ \(|\n|undefined|null|\{/.test(message))
    return { text: message, next: 'retry' }
  return { text: GENERIC, next: 'retry' }
}

/**
 * Whether the host refused something only because someone else has the page. The viewer's control bar already says who,
 * and offers Take over, so it stands out for a moment instead of a second message.
 */
export const isControlRefusal = (error: string): boolean =>
  /browser control changed|take (control|over)|not the controller|is using this (page|tab)|return this tab/i.test(error)

/**
 * What the service log keeps of a failure the viewer has no words for, or null when it has some. The page's own text,
 * what was typed and an address's query stay out of it.
 */
export function unknownBrowserError(error: string): string | null {
  if (browserViewerProblem(error).text !== GENERIC) return null
  return (
    error
      .split('\n')[0]!
      .replace(/(Browser page operation failed):.*/, '$1')
      .replace(/(https?:\/\/[^\s"'?#]*)[^\s"']*/g, '$1')
      .replace(/"(?!https?:)[^"]*"|'[^']*'/g, '…')
      .slice(0, 300)
      .trim() || 'no message'
  )
}

/** An action of the person's that failed, kept until it no longer matters. */
export interface FailedBrowserAction {
  error: string
  /** Does the same again. */
  again?: () => void
  /** How many pages the tab had loaded, as of the first list read begun after the failure. */
  loads?: number
}

/** Whether the tab has loaded a page since the action failed. `tab` comes from a list read begun after the failure. */
export function loadedSince(failed: FailedBrowserAction, tab: { loads?: number } | undefined): boolean {
  if (tab?.loads === undefined) return false
  failed.loads ??= tab.loads
  return failed.loads !== tab.loads
}

/** The label of a next step's button. */
export const BROWSER_NEXT_STEP_LABEL: Record<BrowserNextStep, string> = {
  retry: 'Retry',
  setup: 'Set up',
  reload: 'Reload',
  refresh: 'Refresh',
  reconnect: 'Reconnect',
  reopen: 'Open again',
}
