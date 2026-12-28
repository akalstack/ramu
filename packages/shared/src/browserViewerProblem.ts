/** The one thing a viewer offers when the browser cannot be shown or used. */
export type BrowserNextStep = 'retry' | 'reconnect' | 'reopen'

export interface BrowserViewerProblem {
  /** Short app copy in English, translated where it is drawn. */
  text: string
  next: BrowserNextStep | null
}

const GENERIC = 'The browser could not do that. Try again.'

/**
 * Turns a browser viewer's failure (a host refusal, a lost connection, a frame that would not come) into a short
 * message and its next step, so the viewer never shows a blank page, a raw error or nothing at all. Refusals the person
 * must settle elsewhere (permissions, pairing) keep their own wording and offer no step here.
 */
export function browserViewerProblem(error: string): BrowserViewerProblem {
  const message = error.replace(/^(Error|TypeError|BrowserError):\s*/i, '').trim()
  if (!message) return { text: GENERIC, next: 'retry' }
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
    return { text: 'The page may have changed. Check it before acting again.', next: 'retry' }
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

/** The label of a next step's button. */
export const BROWSER_NEXT_STEP_LABEL: Record<BrowserNextStep, string> = {
  retry: 'Retry',
  reconnect: 'Reconnect',
  reopen: 'Open again',
}
