/** The one thing a computer or test device viewer offers when its screen cannot be shown or used. */
export type ScreenNextStep = 'retry' | 'reconnect' | 'settings' | 'close'

/** The label of a next step's button. */
export const SCREEN_NEXT_STEP_LABEL: Record<ScreenNextStep, string> = {
  retry: 'Retry',
  reconnect: 'Reconnect',
  settings: 'Open settings',
  close: 'Close',
}

/**
 * Failures the host reports to viewers in these exact words, so each one has a known meaning and next step on every
 * device. The host keeps the underlying detail in its log.
 */
export const SCREEN_ERRORS = {
  screenRecording: 'Ramu needs Screen Recording on the host. Allow it in System Settings → Privacy & Security.',
  accessibility:
    'Ramu needs Accessibility on the host to click and type. Allow it in System Settings → Privacy & Security.',
  capture: 'The screen could not be captured. Try again.',
  input: 'Your last input may not have reached the screen. Check the screen before trying again.',
} as const

export interface ScreenViewerProblem {
  /** Short app copy in English, translated where it is drawn. */
  text: string
  next: ScreenNextStep | null
  /** What the host said, when it differs from `text`: for a Details disclosure, never the main message. */
  detail?: string
}

const OFFLINE =
  /did not answer in time|socket is not connected|connection (was )?(lost|closed|dropped)|ECONNRESET|ECONNREFUSED|not reachable|timed out|network request failed/i

/** A plain sentence a person can read, as the host's own refusals are, rather than a tool's output or a stack. */
const SENTENCE = (text: string) =>
  /^[A-Z].{3,240}[.…]$/.test(text) &&
  !/\bat \w+ \(|\n|undefined|null|\{|Command failed|errno|exit code|stderr/i.test(text)

const GENERIC = 'The screen could not be shown. Try again.'

/**
 * Turns a viewer's failure (a host refusal, a lost connection, a capture or input that failed) into a short message and
 * the one next step, so a viewer never shows a raw error, a blank screen or nothing at all. `device` says the screen is
 * a test device, whose settings and wording differ from a computer's. Refusals settled elsewhere (this device's own
 * permissions, control changing hands) keep their own wording and offer no step here.
 */
export function screenViewerProblem(error: unknown, context: { device?: boolean } = {}): ScreenViewerProblem {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const message = raw
    .replace(/^Error invoking remote method '[^']+': /, '')
    .replace(/^(Error|TypeError|ComputerRefusal):\s*/i, '')
    .trim()
  const known = (text: string, next: ScreenNextStep | null): ScreenViewerProblem =>
    message && message !== text ? { text, next, detail: message } : { text, next }
  if (!message) return { text: GENERIC, next: 'retry' }
  const ambiguous = (error as { ambiguous?: unknown; notSent?: unknown } | null)?.ambiguous === true
  const notSent = (error as { notSent?: unknown } | null)?.notSent === true
  if (ambiguous || notSent || OFFLINE.test(message))
    return known('Can’t reach the host. Reconnect to see the screen again.', 'reconnect')
  if (/\bUnknown method\b/.test(message))
    return known('This host runs an older Ramu that can’t do this yet. Update it, or restart its service.', null)
  if (
    message.includes(SCREEN_ERRORS.input) ||
    /may or may not have run|input did not run|did not take input/i.test(message)
  )
    return known(SCREEN_ERRORS.input, null)
  if (/Screen Recording/i.test(message)) return known(SCREEN_ERRORS.screenRecording, 'settings')
  if (/Accessibility|assistive access/i.test(message)) return known(SCREEN_ERRORS.accessibility, 'settings')
  if (/login window/i.test(message))
    return known('This Mac is at its login window. Sign in there, then retry.', 'retry')
  if (/This Mac is locked/i.test(message)) return known('This Mac is locked. Unlock it, then retry.', 'retry')
  if (/test device is gone|test device was given back|device back before|test device’s screen ended/i.test(message))
    return known('This test device was given back. The agent opens a new one when it needs it.', 'close')
  if (/session was closed|No computer is granted|not granted to this thread/i.test(message))
    return known(
      context.device
        ? 'This test device is no longer open in this thread.'
        : 'This screen is no longer shared with this thread.',
      'close',
    )
  if (/Test devices are not set up|Set up test devices first/i.test(message))
    return known('Test devices are not set up on this host.', 'settings')
  if (/Test devices are turned off/i.test(message))
    return known('Test devices are turned off on this host.', 'settings')
  if (/Turn on computer use/i.test(message)) return known('Computer use is turned off on this host.', 'settings')
  if (/Too many viewers/i.test(message))
    return known('Too many viewers are watching this screen. Close one elsewhere, then retry.', 'retry')
  if (
    message.includes(SCREEN_ERRORS.capture) ||
    /could not be captured|No screen frame|screen stream|No video arrived|not an image|screencapture|simctl|screencap|could not be streamed/i.test(
      message,
    )
  )
    return known(SCREEN_ERRORS.capture, 'retry')
  // This device's own permission, pairing and control refusals say what to do; the viewer shows them beside their action.
  if (/not granted access|Pair an owner|permission|controls this computer|controlling this computer/i.test(message))
    return { text: message, next: null }
  if (SENTENCE(message)) return { text: message, next: 'retry' }
  return { text: GENERIC, next: 'retry', detail: message }
}

/** How long a viewer waits for the first picture before saying it is slow, and offering Retry. */
export const SCREEN_SLOW_START_MS = 15_000

export type ScreenViewState = 'connecting' | 'slow' | 'live' | 'video' | 'stalled' | 'offline' | 'problem'

/** The words under the screen's name for each state, so the desktop and the phone say the same thing. */
export const SCREEN_STATE_LABEL: Record<ScreenViewState, string> = {
  connecting: 'Connecting…',
  slow: 'Still connecting…',
  live: 'Live',
  video: 'Live video',
  stalled: 'Last frame',
  offline: 'Reconnecting…',
  problem: 'Not available',
}

/**
 * A viewer's state and the problem it shows, from what it knows: whether the host is reachable, its last error, the
 * picture it has and how long it has waited. A lost host comes first, then an error, then a picture that stopped
 * updating, then a first picture that is slow to come.
 */
export function screenView(input: {
  online: boolean
  /** The last failure reading the screen, if the next read has not cleared it. */
  error: unknown
  video: boolean
  hasFrame: boolean
  /** The shown picture is older than the host should let it be. */
  stale: boolean
  /** How long the viewer has waited for its first picture. */
  waitedMs: number
  device?: boolean
}): { state: ScreenViewState; label: string; problem: ScreenViewerProblem | null } {
  const view = (state: ScreenViewState, problem: ScreenViewerProblem | null = null) => ({
    state,
    label: SCREEN_STATE_LABEL[state],
    problem,
  })
  if (!input.online)
    return view('offline', { text: 'Can’t reach the host. Reconnect to see the screen again.', next: 'reconnect' })
  if (input.error) return view('problem', screenViewerProblem(input.error, { device: input.device }))
  if (input.video) return view('video')
  if (input.hasFrame && input.stale) return view('stalled', { text: 'The picture stopped updating.', next: 'retry' })
  if (input.hasFrame) return view('live')
  if (input.waitedMs >= SCREEN_SLOW_START_MS)
    return view('slow', { text: 'The screen is taking longer than usual to appear.', next: 'retry' })
  return view('connecting')
}

/** A screen's state as its viewer's one status: what is wrong or waited for, and nothing while the picture is fine. */
export function screenStatus(state: ScreenViewState): { error?: string; connecting?: string } {
  if (state === 'problem' || state === 'stalled') return { error: SCREEN_STATE_LABEL[state] }
  if (state === 'live' || state === 'video') return {}
  return { connecting: SCREEN_STATE_LABEL[state] }
}
