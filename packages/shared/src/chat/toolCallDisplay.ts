/**
 * Whether a thread's transcript shows the agent's work or only the conversation. Kept on each device: one person may
 * follow every step on the desktop and read only the replies on the phone.
 */
export type ToolCallDisplay = 'shown' | 'hidden'

/** The stored value of a device that chose to hide tool calls; anything else, nothing saved included, shows them. */
export const TOOL_CALLS_HIDDEN = 'hidden'

/** Reads a saved choice: tool calls show unless this device hid them. */
export const toolCallDisplayOf = (saved: string | null | undefined): ToolCallDisplay =>
  saved === TOOL_CALLS_HIDDEN ? 'hidden' : 'shown'

/** What a transcript row is to the choice to hide tool calls. Each app sorts its own rows into these. */
export type TranscriptRowRole =
  /** The person's messages, the agent's replies and messages from other threads. */
  | 'message'
  /** Approvals, questions, secret requests and forms, waiting or answered. */
  | 'request'
  /** Errors, a failed result, and a tool call, sub-agent or command that failed. */
  | 'failure'
  /** What a turn changed. */
  | 'changes'
  /** A finished turn's line naming what it came to. */
  | 'summary'
  /** Anything else put in the thread for the person: cards, plans, goals and status notes. */
  | 'other'
  /** A tool call or a group of them, a command that ended well, and earlier work left on the host. */
  | 'tool'
  /** The line at the top of a running turn counting how long it has worked. */
  | 'working'
  /** A sub-agent at work or done. */
  | 'helper'
  /** The agent's reasoning. */
  | 'thinking'

/** The agent's work: what hiding tool calls takes out of the transcript. */
const WORK: ReadonlySet<TranscriptRowRole> = new Set(['tool', 'working', 'helper', 'thinking'])

/**
 * Whether a row is drawn. With tool calls hidden only the agent's work goes; what needs the person and what went wrong
 * always stay, so the apps sort a failed call as a failure, not as a tool. While a turn runs with its work hidden, the
 * thread's one live status line still says the agent is at work.
 */
export const transcriptRowShown = (role: TranscriptRowRole, display: ToolCallDisplay): boolean =>
  display === 'shown' || !WORK.has(role)
