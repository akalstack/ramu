import type { TurnClock } from './lib/turnClock'
import type { ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import type { goalChanges } from '@ramu/shared/chat/goalHistory'
import type { QuestionState } from '@ramu/shared/chat/questions'
import type { MatchedApproval, RequestResolution, SavedApprovalScope } from '@ramu/shared/chat/resolvedApprovals'
import type { AgentEvent, AgentQuestion, AgentTask, Attachment, ViewDescriptor } from '@ramu/shared/types'

/** The chat view descriptor. */
export type AgentViewDesc = Extract<ViewDescriptor, { kind: 'agent' }>
/** A tool call event. */
export type ToolUse = Extract<AgentEvent, { kind: 'tool-use' }>
/** The result event of a tool call. */
export type ToolResult = Extract<AgentEvent, { kind: 'tool-result' }>

/** One user message and everything the agent did in answer to it. */
export type Turn = {
  key: number
  user: Block | null
  items: Block[]
  ended: boolean
  /** Stopped by the person or reported as interrupted by the provider. */
  interrupted?: boolean
  /** Neither a result nor a state says how it ended. */
  unreported?: boolean
  /** The turn after it began with a message from the person. */
  nextMessage?: boolean
  /** Ended with an error rather than a clean answer or user stop. */
  failed?: boolean
  startedAt?: number
  /** Its start is not loaded yet, so how long it took is not known. */
  cut?: boolean
  endedAt?: number
  /**
   * Where the agent picked the work up again by itself after a result and carried on this turn (see `resumedTurns`):
   * a message from Ramu or another thread, or its first output. Each starts a "Continued for" part.
   */
  resumes?: Block[]
}

/** The open aside: the passage the next question is about, if any. keepFocus leaves the caret in the chat's composer. */
export type AsideTarget = {
  quote: string
  from: 'assistant' | 'user'
  keepFocus?: boolean
  /** A question to ask as it opens. */
  ask?: string
}

/** The sent message being edited in place: its sequence number, text and attachments. */
export type MessageEdit = { seq: number; text: string; files: Attachment[] }

/** Everything the transcript's turns and blocks share: the chat's data, its run state and the handlers they call. */
export interface TranscriptContext {
  /** Told where the running turn's counting line is. */
  turnClock: TurnClock
  /** The key each delivered steer was sent under, by its sequence (see steerRows). */
  steerKeys?: ReadonlyMap<string, string>
  sessionId: string
  /** The agent's working directory, so paths in the transcript can be shown relative to it. */
  cwd: string
  taskId: string | undefined
  blocks: Block[]
  results: Map<string, ToolResult>
  outcomes: Map<string, string>
  resolutions?: ReadonlyMap<string, RequestResolution>
  toolApprovals?: ReadonlyMap<string, MatchedApproval>
  questionStates: Map<string, QuestionState>
  /** What each question request asked, by request id. */
  askedQuestions: Map<string, AgentQuestion[]>
  goalNotes: ReturnType<typeof goalChanges>
  /** The text message the provider is still streaming. */
  liveText: AgentEvent | null
  /** Whether the chat's session can take messages. */
  live: boolean
  working: boolean
  /** The agent session is still starting. */
  starting?: boolean
  /** The host is unreachable, so it cannot say the turn still runs: the turn stays open, and nothing counts. */
  offline: boolean
  needsInput: boolean
  /** Working, or waiting on your input. */
  busyAgent: boolean
  /** The latest tools row of a running turn; its headline follows the newest call. */
  statusGroup: Block | undefined
  /** Hidden draws only the conversation, without the agent's work; absent shows everything. */
  toolCalls?: import('@ramu/shared/chat/toolCallDisplay').ToolCallDisplay
  /** Whether the last turn was stopped by you or reported as interrupted. */
  stopped: boolean
  /** Whether the session is currently in the failed state. */
  failed?: boolean
  /** Whether the service went away and came back without the agent picking the thread up again. */
  restored?: boolean
  /** Whether the thread has an active goal whose clock spans turns. */
  goalActive?: boolean
  /** Server/event-derived start time of the current run, used when a running turn's start is not loaded yet. */
  turnStartedAt?: number | null
  /** What the host says that run has waited out, for a turn whose start is not loaded. */
  turnPaused?: import('@ramu/shared/types').TurnPaused | null
  /** The thread's waits, which its turns' times leave out. */
  pauses?: readonly import('@ramu/shared/chat/turnPauses').TurnPause[]
  /** Sub-agents are still at work, which keeps the thread working after the main agent's result. */
  helpersWorking: boolean
  /** Active sub-agents or awaited background commands holding the turn. */
  waitingOn?: readonly import('@ramu/shared/chat/turnHeadline').WorkingWait[]
  /** The newest assistant message, which keeps its hover actions visible. */
  latestAssistant: Block | undefined
  /** Which reports and questions of started threads their own rows show, and which are drawn where they arrived. */
  reports: import('@ramu/shared/chat/reportPlaces').ReportPlaces<Block>
  /** Whether a source message was requested, so folded work keeps its block indexes for navigation. */
  hasSourceSeq: boolean
  eventSequences: Map<AgentEvent, number>
  /** Replies offer Fork from here: the thread's own transcript, on a device that may change it. */
  canFork?: boolean
  /** The transcript is one of the person's chats, where a reply offers Start a thread from this instead. */
  chat?: boolean
  /** Every document's versions in this chat, so only the newest is a full card. */
  interactive: {
    revisions: Map<string, import('@ramu/shared/interactiveRevisions').InteractiveRevision>
    updates: Map<string, import('@ramu/shared/interactiveRevisions').InteractiveUpdate>
  }
  claimArrival?: (event: AgentEvent) => boolean
  /** Whether a row arrived while this chat was open, so a reply writes out from its first word. */
  freshArrival?: (event: AgentEvent) => boolean
  onBackground: ((toolUseId: string) => void | Promise<void>) | undefined
  onForgetApproval?: (requestId: string, scope: SavedApprovalScope) => void | Promise<void>
  onOpenAgent: (agentId: string | null) => void
  onOpenAgentInNewTab?: (agentId: string) => void
  onOpenGoal?: () => void
  readOnly?: boolean
  onStopTask: (task: AgentTask) => void
  onOpenQuestion: (requestId: string) => void
  onReviewAccess: () => void
  onRetry?: () => void
  /** Opens Continue in new thread (or chat), from an error only that gets past. */
  onContinue?: () => void
  onEditMessage?: (text: string, files: Attachment[], seq?: number) => void
}
