/**
 * Whether a thread's transcript shows the agent's work or only the conversation. Kept on each device: one person may
 * follow every step on the desktop and read only the replies on the phone.
 */
export type ToolCallDisplay = 'shown' | 'hidden'

/** The stored value of a device that chose to hide tool calls in threads; anything else, nothing saved included, shows them. */
export const TOOL_CALLS_HIDDEN = 'hidden'

/** The stored value of a device that chose to show tool calls in chats; anything else, nothing saved included, hides them. */
export const CHAT_TOOL_CALLS_SHOWN = 'shown'

/**
 * Reads the saved choice for threads: tool calls show unless this device hid them. It is the one key older apps know,
 * so what a person chose before the split is their choice for threads.
 */
export const toolCallDisplayOf = (saved: string | null | undefined): ToolCallDisplay =>
  saved === TOOL_CALLS_HIDDEN ? 'hidden' : 'shown'

/** Reads the saved choice for chats, kept under its own key: chats hide tool calls unless this device showed them. */
export const chatToolCallDisplayOf = (saved: string | null | undefined): ToolCallDisplay =>
  saved === CHAT_TOOL_CALLS_SHOWN ? 'shown' : 'hidden'

/** What a transcript belongs to: a chat with Ramu, or a thread of work. */
export type ToolCallScope = 'chats' | 'threads'

/** What a transcript row is to the choice to hide tool calls. Each app sorts its own rows into these. */
export type TranscriptRowRole =
  /** The person's messages, the agent's replies and messages from other threads. */
  | 'message'
  /** Approvals, questions, secret requests and forms, waiting or answered. */
  | 'request'
  /** Errors, a failed result, and a sub-agent that failed. */
  | 'failure'
  /** What a turn changed. */
  | 'changes'
  /** A finished turn's line naming what it came to. */
  | 'summary'
  /** Anything else put in the thread for the person: cards, plans, goals and status notes. */
  | 'other'
  /** A tool call or a group of them and a command, however they ended, and earlier work left on the host. */
  | 'tool'
  /** The line at the top of a running turn counting how long it has worked. */
  | 'working'
  /** A sub-agent at work or done. */
  | 'helper'
  /** The agent's reasoning. */
  | 'thinking'

/** The agent's work: what hiding tool calls takes out of the transcript. */
const WORK: ReadonlySet<TranscriptRowRole> = new Set(['tool', 'helper', 'thinking'])

/**
 * Whether a row is drawn. With tool calls hidden only the agent's work goes, failed calls with it, since the agent deals
 * with those itself; what needs the person and errors stay. While a turn runs with its work hidden, its line at the top
 * still counts, and the thread's one live status line names its latest call.
 */
export const transcriptRowShown = (role: TranscriptRowRole, display: ToolCallDisplay): boolean =>
  display === 'shown' || !WORK.has(role)
