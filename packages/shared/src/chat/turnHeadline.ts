import type { AgentSessionState, AgentToolKind, PauseCause } from '../types'

/** A sub-agent or awaited background command holding the turn after the main reply. */
export interface WorkingWait {
  name: string
  /** Whether this wait is a background command rather than a sub-agent. */
  isCommand?: boolean
}

export interface WorkingHeadlineOptions {
  elapsed?: string
  goal?: boolean
  /** The thread's agent session is still starting. */
  starting?: boolean
  /** The agent is actively reasoning (or starting its turn before any tool call or reply). */
  thinking?: boolean
  /** Sub-agents or awaited background commands holding the turn. */
  waitingOn?: readonly WorkingWait[]
}

/**
 * How a finished turn came out. `interrupted`: the service went away while it ran. `continued`: the person's next
 * message took it over before it reported anything.
 */
export type TurnOutcome = 'worked' | 'stopped' | 'failed' | 'interrupted' | 'continued'

export interface TurnOutcomeEvidence {
  /** Provider result explicitly reported a failure. */
  resultFailed?: boolean
  /** Provider result explicitly reported a stop/interruption. */
  resultInterrupted?: boolean
  /** A terminal state marker or error item recorded a failure (when no result settled the turn). */
  endedFailed?: boolean
  /** A terminal state marker recorded a stop (when no result settled the turn). */
  endedStopped?: boolean
  /** Whether this is the thread's latest turn, so live thread state applies to it. */
  isLast?: boolean
  /** The thread's current state (e.g. `'stopped'` by the person, or `'failed'`). */
  threadState?: AgentSessionState
  /** Explicit thread-level stop (e.g. Stop pressed in this client before the state event arrives). */
  threadStopped?: boolean
  /** Explicit thread-level failure. */
  threadFailed?: boolean
  /** The turn's last reply is its answer (`answered`), so it ended well whatever else is missing. */
  answered?: boolean
  /** Neither a result nor a state says how the turn ended. */
  unreported?: boolean
  /** The turn after it began with a message from the person. */
  nextMessage?: boolean
}

type Say = (text: string, values?: Record<string, string>) => string

const MAX_SUBJECT_LEN = 32

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${space >= Math.floor(max * 0.55) ? cut.slice(0, space) : cut}…`
}

function waitingLabel(waitingOn: readonly WorkingWait[], say: Say): string {
  if (waitingOn.length === 1) return say('Waiting on {0}', { 0: truncate(waitingOn[0]!.name, MAX_SUBJECT_LEN) })
  if (waitingOn.every((entry) => entry.isCommand)) return say('Running {0} commands', { 0: String(waitingOn.length) })
  if (waitingOn.every((entry) => !entry.isCommand)) return say('Waiting on {0} agents', { 0: String(waitingOn.length) })
  return say('Waiting on {0} tasks', { 0: String(waitingOn.length) })
}

/**
 * A running turn's line. Counting, it says only how long ("Working for 14m 37s"): the rows under it already show each
 * call. Without `elapsed` it names the phase: starting, the helpers it waits on, thinking or working.
 */
export function workingHeadline(
  say: Say,
  { elapsed, goal = false, starting = false, thinking = false, waitingOn }: WorkingHeadlineOptions = {},
): string {
  if (elapsed !== undefined) return say(goal ? 'Working on goal for {0}' : 'Working for {0}', { 0: elapsed })
  if (starting) return say('Starting…')
  if (waitingOn?.length) return waitingLabel(waitingOn, say)
  return say(thinking ? 'Thinking' : goal ? 'Working on goal' : 'Working')
}

/**
 * The line of a turn that stands still, with how long it has worked so far when that is known: "Waiting for you · worked
 * 14m 37s". What else it can wait for is said above the message box.
 */
export function pausedHeadline(say: Say, why: PauseCause, worked?: string): string {
  if (why === 'person')
    return worked === undefined ? say('Waiting for you') : say('Waiting for you · worked {0}', { 0: worked })
  return worked === undefined ? say('Paused') : say('Paused · worked {0}', { 0: worked })
}

/** What holds for the line at the end of the chat while the thread is at work. */
export interface StatusLineState {
  /** The host is unreachable, so this is only what it last said. */
  offline?: boolean
  /** Why the turn is not moving (it waits for the screen, or for room to run a command), already worded. */
  held?: string
  compacting?: boolean
  /** The message is on its way and the host has not taken it yet. */
  sending?: boolean
  starting?: boolean
  /** The latest call, worded, where tool calls are hidden and no row names it. */
  call?: string
  /** A row at the end of the chat shows that very call, so the line does not repeat it. */
  callShown?: boolean
  /** A row at the end of the chat shows the thought the turn is on. */
  thoughtShown?: boolean
  /** The person's message is the last thing in the chat: what the turn is at is said under it. */
  messageLast?: boolean
  waitingOn?: readonly WorkingWait[]
  thinking?: boolean
  goal?: boolean
  /** The turn stands still, so its time does too. */
  paused?: PauseCause
  /** The line at the top of the turn, which says that it works and counts its time, is on screen. */
  clockShown?: boolean
}

/** Whether the line at the end of the chat says the latest call, and so carries its mark and its button. */
export const saysCall = (state: StatusLineState): boolean =>
  state.call !== undefined &&
  !state.callShown &&
  !state.offline &&
  state.held === undefined &&
  !state.paused &&
  !state.compacting &&
  !state.sending &&
  !state.starting

/**
 * The line at the end of the chat, the same on the desktop and the phone. The turn's time is said once on screen: by the
 * line at its top while that is in view, else by this one, so the end of a long turn still says how long it has run.
 * Null when there is nothing to add: the top already says that the turn works, or what an absent host last knew.
 */
export function statusLine(say: Say, state: StatusLineState, elapsed?: string): string | null {
  const { goal, waitingOn, clockShown } = state
  const thinking = state.thinking && !state.thoughtShown
  if (state.offline) return clockShown ? null : `${say('Last known')} · ${workingHeadline(say, { goal })}`
  if (state.held !== undefined) return state.held
  const time = clockShown ? undefined : elapsed
  const timed = (words: string) => (time === undefined ? words : `${words} · ${time}`)
  if (state.paused) return clockShown ? null : pausedHeadline(say, state.paused, elapsed)
  if (state.compacting) return timed(say('Compacting context…'))
  if (state.sending) return say('Sending…')
  if (state.starting) return say('Starting…')
  if (saysCall(state)) return timed(state.call!)
  if (waitingOn?.length) return timed(waitingLabel(waitingOn, say))
  // Under "Working for 3s" a second "Working" would say the same thing twice.
  if (clockShown && !thinking && !state.messageLast) return null
  return workingHeadline(say, { elapsed: time, goal, thinking })
}

/**
 * Decides a finished turn's outcome from explicit evidence only. A missing provider result (catching up, history cut,
 * a provider that omits result events, or going idle while waiting on a background command) never implies a stop:
 * without explicit failure or stop evidence the outcome is the neutral `'worked'`. A turn that ended mid-work with
 * nothing reported says what did end it, when that is known: the person's next message, or the service restarting.
 */
export function turnOutcome({
  resultFailed = false,
  resultInterrupted = false,
  endedFailed = false,
  endedStopped = false,
  isLast = false,
  threadState,
  threadStopped = false,
  threadFailed = false,
  answered = true,
  unreported = false,
  nextMessage = false,
}: TurnOutcomeEvidence = {}): TurnOutcome {
  if (resultFailed || endedFailed || (isLast && (threadFailed || threadState === 'failed'))) return 'failed'
  if (resultInterrupted || endedStopped || (isLast && (threadStopped || threadState === 'stopped'))) return 'stopped'
  if (unreported && !answered) {
    if (nextMessage) return 'continued'
    if (isLast && threadState === 'restored') return 'interrupted'
  }
  return 'worked'
}

/**
 * A finished turn's summary line, with how long it took when known: "Worked for 1m 23s" (or "Worked"),
 * "Stopped after 12s" (or "Stopped"), "Failed after 8s" (or "Failed"), "Interrupted after 4m" (or "Interrupted"), or
 * "Continued with your next message".
 */
export function outcomeHeadline(outcome: TurnOutcome, say: Say, elapsed?: string): string {
  if (outcome === 'failed') return elapsed === undefined ? say('Failed') : say('Failed after {0}', { 0: elapsed })
  if (outcome === 'stopped') return elapsed === undefined ? say('Stopped') : say('Stopped after {0}', { 0: elapsed })
  if (outcome === 'interrupted')
    return elapsed === undefined ? say('Interrupted') : say('Interrupted after {0}', { 0: elapsed })
  if (outcome === 'continued') return say('Continued with your next message')
  return elapsed === undefined ? say('Worked') : say('Worked for {0}', { 0: elapsed })
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/**
 * What a finished turn's calls did, in a few words: "Ran 6 commands, changed 3 files, read 12 files". Only commands,
 * file changes and reads count; the first words of each part after the first are lowercase so the line reads as one.
 * Empty when the turn made none of them.
 */
export function toolCountsLine(kinds: readonly AgentToolKind[], say: Say): string {
  const count = (...of: AgentToolKind[]) => kinds.filter((kind) => of.includes(kind)).length
  const part = (n: number, one: string, many: string) =>
    n === 0 ? [] : [n === 1 ? say(one) : say(many, { 0: String(n) })]
  return [
    ...part(count('execute'), 'Ran a command', 'Ran {0} commands'),
    ...part(count('edit', 'delete', 'move'), 'Changed a file', 'Changed {0} files'),
    ...part(count('read'), 'Read a file', 'Read {0} files'),
  ]
    .map((text, index) => (index === 0 ? text : lower(text)))
    .join(', ')
}
