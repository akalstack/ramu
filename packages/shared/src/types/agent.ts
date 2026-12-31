import type { SummaryTool } from '../chat/toolSummary'
import type { WorkRowIcon } from '../chat/workRow'
import type { ChatGoal } from './goal'
import type { Routine } from './routine'
import type { UsageReading } from './usage'
import type { OutwardAction } from '../outwardActions'

export type AgentProvider = 'claude-code' | 'codex' | 'opencode' | 'cursor' | 'antigravity'
export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra'

export interface AgentSettings {
  provider: AgentProvider
  /** Pinned credential profile; absent uses the provider's default account. */
  accountId?: string
  /** Empty means the provider's default. */
  model: string
  effort: ReasoningEffort | null
  serviceTier?: 'standard' | 'fast'
  access: 'edits' | 'auto' | 'full'
  autoFallback: boolean
  /**
   * This thread's own choice for continuing by itself after a usage limit. Unset follows `fallback.autoResume` live, so it is
   * not a copy of the global value. Sub-agents and the advisor inherit the parent's effective value. Change it with
   * `agent.setAutoResume`, not `agent.configure`.
   */
  autoResume?: boolean
}
/** Safe connection details; provider configuration, headers and credentials never cross the API. */
export interface AgentMcpServer {
  name: string
  status: string
  toolCount?: number
  error?: string
}
export interface AgentMcpStatus {
  supported: boolean
  live: boolean
  servers: AgentMcpServer[]
  source?: 'live' | 'snapshot' | 'configuration'
  canReconnect?: boolean
  canReload?: boolean
  /** A server that needs a sign-in can start it from Ramu: the provider gives the page to open. */
  canAuthenticate?: boolean
}

/** A sign-in the provider started for an MCP server. */
export interface McpSignIn {
  /** The page to open; absent when the server took the sign-in it already had. */
  authUrl?: string
  /**
   * The page sends the browser back to the provider on the host's own `localhost`. From another device it cannot get
   * there, so the person pastes the address the browser ended on (`agent.finishMcpSignIn`).
   */
  returnsToHost: boolean
}

export interface AgentModel {
  provider: AgentProvider
  id: string
  name: string
  efforts: ReasoningEffort[]
  defaultEffort: ReasoningEffort | null
  isDefault: boolean
  /** Older but still selectable. Classified by the execution host; never invalidates a saved thread. */
  isLegacy?: boolean
  serviceTiers?: string[]
  /** Context capacity reported by the provider, in tokens; absent when not exposed. */
  contextWindow?: number
  /** ISO date the model came out, from public model catalogs when the host may look them up. */
  releasedAt?: string
  /** ISO date its provider retires it, when one is announced and still ahead. */
  retiresAt?: string
}
export interface ProviderCatalog {
  provider: AgentProvider
  models: AgentModel[]
  error?: string
  /** Lists nothing because no login of this provider is signed in. An older host leaves it out. */
  signedOut?: true
}
export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  provider: 'claude-code',
  model: '',
  effort: null,
  access: 'full',
  autoFallback: true,
  serviceTier: 'standard',
}

export type AgentSessionState =
  | 'starting'
  | 'running'
  | 'needs-input'
  | 'idle'
  | 'failed'
  | 'stopped'
  /** Transcript restored from disk; no live process. */
  | 'restored'

/** Why a conversation is carried to a provider session that has not seen it. */
/** `fresh`: a long-lived chat began a new provider session that carries only its last few exchanges. */
/**
 * `continued`: a thread that had compacted many times continues in a fresh provider session, seeded with a summary of
 * its record, instead of compacting again.
 */
export type HandoffCause =
  'limit' | 'switch' | 'account' | 'resume-unavailable' | 'rewind' | 'move' | 'fresh' | 'continued'
/**
 * The handoff recorded on a `settings` event. The cause and (for a delta) `fromSeq` are set when the switch is made; the
 * coverage fields (`toSeq`, `chars`, `omitted`, `shortened`) are filled in place when the next launch builds the prompt.
 * Event numbers are 1-based positions in the thread's event log, the same numbers `session_recall` takes.
 */
export interface HandoffInfo {
  cause: HandoffCause
  mode: 'full' | 'delta'
  /** The provider the thread came from. */
  from?: AgentProvider
  /** First event carried. A delta starts after the last event the target provider already saw. */
  fromSeq?: number
  /** Last event carried; absent until the handoff has been built. */
  toSeq?: number
  /** Size of the handoff block in characters. */
  chars?: number
  /** Events left out of the transcript, in whole. */
  omitted?: number
  /** Events kept but cut short (old tool results, tool calls and assistant text). */
  shortened?: number
  /** Destination capacity used for this transfer; persisted so launch uses the same budget as preflight. */
  contextWindow?: number
}

/**
 * Setup a thread had before a switch, fallback or account change that the destination cannot take over as it was.
 * Names only: it points at what to fix, never at a rule's text or a server's address.
 */
export interface SetupOmission {
  kind: 'mcp-connector' | 'rule'
  name: string
  /** Why it is missing at the destination: the destination login's readiness, or `too-large` for rules over its size. */
  status: 'approval-needed' | 'sign-in-required' | 'unsupported' | 'not-checked' | 'too-large'
}

/** Fields of the `provider-wait` event: a thread held at a usage limit, to be continued at `retryAt`. `retryAt` null ends the wait. */
export interface ProviderWaitFields {
  retryAt: number | null
  retryDelay?: number
  updatedAt: number
  /** The retry time is a backoff guess, not a reset the provider reported. */
  guessed?: boolean
  /** The login that is limited, for threads that share one limit. */
  provider?: AgentProvider
  accountId?: string
  /** Set once the user was told the limit reset while auto-resume is off, so a restart does not tell them again. */
  resetNotifiedAt?: number
  /** Why the thread is held, when it is not only the limit (for example a handoff that does not fit another model). */
  reason?: string
  /**
   * `network`: held because the connection to its provider dropped (a network drop, the Mac waking, the service briefly
   * down), not at a limit. It is tried again by itself whatever auto-resume says, backing off to every 15 minutes.
   */
  cause?: 'network'
}

/** One short fact an approval card shows as a chip, such as the project or the model a new thread runs. */
export interface ApprovalFact {
  kind: 'project' | 'checkout' | 'model' | 'access' | 'goal' | 'check' | 'host' | 'server' | 'branch' | 'repo'
  text: string
  /** A model fact's provider, so the card shows that provider's logo. */
  provider?: AgentProvider
}

/**
 * What an approval card shows at a glance. `question` is an English translation key, filled with `values`, so each
 * device asks it in the person's language; `summary` is a few lines of Markdown, and `details` the full request.
 */
export interface ApprovalBrief {
  question?: { text: string; values?: Record<string, string> }
  /** The item's own name, such as a new thread's title. */
  subject?: string
  facts?: ApprovalFact[]
  summary?: string
  /** A command to run, shown as code. */
  command?: string
  /** A file to change, with its line counts when known. */
  file?: { path: string; added?: number; removed?: number }
  details?: string
  detailsAs?: 'markdown' | 'code'
}

/**
 * How far an approval reaches: this request, the thread (for Ramu's own asks that offer it), a project, the user, or
 * every later action to this exact destination (an outward action's card).
 */
export type PermissionScope = 'once' | 'thread' | 'project' | 'user' | 'destination' | 'server'

export interface SavedPermissionRule {
  id: string
  provider: AgentProvider
  scope: 'project' | 'user'
  projectId?: string
  projectName?: string
  label: string
  pattern?: string
  behavior?: 'allow' | 'ask'
  autoOnly?: boolean
  builtin?: string
  /** An outward action's destination the person always allows, for every provider. */
  destination?: true
  createdAt: number
}
export interface PermissionRemoval {
  scope: 'user' | 'project' | 'projects' | 'all'
  projectId?: string
}

/** Bounded, host-authored list context. IDs address the existing request in its owning session. */
export interface ThreadInputRequest {
  sessionId: string
  requestId: string
  kind: 'approval' | 'question' | 'connector'
  title: string
  source?: { sessionId: string; agentId: string; name: string; requestId?: string }
  /** The MCP server a `connector` request is for, so Needs you can group threads waiting on the same sign-in. */
  connector?: string
  /** One-tap answers, for a single single-choice question: its answer key and option labels. */
  choices?: { key: string; options: string[] }
  /** Where a `request_action` question asks the person to go, so Needs you can open it beside the answers. */
  open?: ActionPlace
}
/**
 * Independently running helpers of a thread's main sessions. Advisors, restored activity and shell commands are excluded,
 * except a command the agent said it is waiting on.
 */
export interface ThreadHelperSummary {
  active: number
  /** Active helpers held on input or a provider limit. */
  waiting: number
  /**
   * Of the active ones, commands the agent waits on (a test run, a build): they hold the thread like a helper, but are
   * shown as terminals, not agents. Absent from hosts before it was counted.
   */
  commands?: number
  /** The names of those commands, a few at most, so a thread can say which checks it waits on. */
  commandNames?: string[]
}
export interface ThreadInputSummary {
  count: number
  approvals: number
  /** Connector requests among `count`. */
  connectors: number
  /** At most three requests, approvals first. Open the thread to review all requests. */
  requests: ThreadInputRequest[]
}

export interface AgentSessionInfo {
  /**; null means no unresolved request. */
  inputSummary?: ThreadInputSummary | null
  /** Overview-only fields; native helpers remain owned by their parent provider session. */
  pendingInput?: boolean
  waitingUntil?: number | null
  nativeTask?: AgentTask
  id: string
  taskId: string
  provider: AgentProvider
  settings: AgentSettings
  cwd: string
  additionalDirs: string[]
  covers: string[]
  state: AgentSessionState
  providerSessionId: string | null
  /** Set for a sub-agent Ramu runs as its own session; it belongs to that chat and is not listed. */
  parentId?: string | null
  createdAt: number
  /** The first prompt, used as the conversation's title. */
  title: string
}

export interface ElicitationField {
  id: string
  label: string
  description?: string
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array'
  required: boolean
  options: { value: string; label: string }[]
  defaultValue?: string
}
export interface AgentElicitation {
  requestId: string
  serverName: string
  message: string
  mode: 'form' | 'url'
  fields: ElicitationField[]
  url?: string
  schema?: Record<string, unknown>
}
export type ElicitationAction = 'accept' | 'decline' | 'cancel'
/** One value a `secret-request` asks for, beside the first one, which the request itself describes. */
export interface SecretField {
  label: string
  placeholder?: string
  envName?: string
  url?: string
}

/**
 * The person's reply to a `secret-request`, or a decline. The first value, optionally kept as its environment variable,
 * then one for each of the request's `more` fields, in order, all saved together.
 */
export type SecretAnswer =
  | { type: 'save'; secret: string; remember?: boolean; more?: { secret: string; remember?: boolean }[] }
  | { type: 'decline' }

/**
 * A secret a person gives an agent without being asked (the composer's /secret, or a credential caught before sending):
 * what to call it, the value, and an environment variable to also keep it as for new threads.
 */
export interface SecretInput {
  label: string
  secret: string
  keepAs?: string
}

export interface AgentQuestion {
  id?: string
  question: string
  /** Markdown shown below the question, such as the change an approval is for; the question itself stays one line. */
  detail?: string
  header: string
  multiSelect: boolean
  /**
   * `group` puts an option under a small heading shared with the options next to it; `more` keeps it under "More
   * options" until the person opens them or it is picked. Both keep the option's place, so number keys stay the same.
   */
  options: { label: string; description: string; group?: string; more?: boolean }[]
  /** Where the person acts before answering, such as the thread's browser tab to sign in: the card opens it. */
  open?: ActionPlace
  /** The option the agent recommends; the card marks it, and with `goAheadAt` it becomes the answer if nobody answers. */
  recommended?: string
}

/**
 * A place a thread asks the person to go and do something: a web page in their own browser, the thread's browser tab
 * (a sign-in), its computer or test device viewer, or a page of Settings. `label` names the button.
 */
export type ActionPlace = { label: string } & (
  | { kind: 'url'; url: string }
  | { kind: 'browser'; tabId?: string }
  | { kind: 'computer' }
  | { kind: 'device' }
  | { kind: 'settings'; section?: string }
)

export interface Attachment {
  id: string
  name: string
  size: number
  mimeType: string
  path: string
}
/** How a thread an agent started ended up, as its report to the starting thread says. */
export type ThreadReportOutcome = 'completed' | 'needs-input' | 'failed' | 'interrupted' | 'cancelled'

/**
 * Where a thread's committed work stands against its base branch on the remote: nothing committed on its own branch,
 * committed but only here, pushed to its own branch, in a pull request, or on the base branch.
 */
export type ReportDelivery = 'none' | 'local' | 'pushed' | 'pull-request' | 'landed'

/** A thread's report to the thread or chat that started or follows it. */
export interface ThreadReportOrigin {
  kind: 'thread-report'
  taskId: string
  /** How many agents it has passed through since a person wrote; see the loop guard. */
  hops?: number
  title: string
  outcome: ThreadReportOutcome
  /**
   * Set on an interrupted report when the thread ended its turn on a message saying work is still underway (an install,
   * a command it waits on) and committed nothing: it stopped mid-work rather than finished.
   */
  midWork?: true
  /** The thread can no longer be followed, so how it ended, or whether it did, is not known. */
  unconfirmed?: true
  host?: string
  /** The thread's error and its latest reply, for the person to read without opening it. */
  detail?: string
  /** Why it failed or stopped, alone; `detail` still starts with it as "Error: …" for older clients. */
  reason?: string
  /** Its own checkout's branch and head commit when it reported, and whether that commit is on the remote. */
  branch?: string
  commit?: string
  pushed?: boolean
  /**
   * The remote branch its base tracks (such as `origin/main`) when that already contains its head commit and the
   * branch has commits of its own.
   */
  landed?: string
  /** Where its committed work stands, read from Git when it reported; absent from older hosts. */
  delivery?: ReportDelivery
  /**
   * Questions and failures the same thread reported before this one, while these reports waited to be read; each is
   * kept when the reports are shown as one.
   */
  earlier?: { outcome: 'needs-input' | 'failed'; words?: string }[]
  /** Where the thread is in its run as the report went out: verified, delivered with its link, or how it ended. */
  lifecycle?: import('../chat/threadLifecycle').ThreadLifecycle
}

/** One request whose threads were started together and report back as one, by the id its start card carries. */
export interface ReportRequest {
  id: string
  /** The person's request in one line. */
  text: string
}

/** The kinds of files a message in a chat app can carry. */
export type ChatAppFile = 'image' | 'file' | 'audio' | 'voice' | 'video' | 'sticker'

/**
 * Who sent a message the person did not write. The agent reads the message as usual; the transcript shows it as a note
 * from that thread rather than as the person's own words. `taskId` is the other host's when `host` names one.
 */
export type MessageOrigin =
  | (ThreadReportOrigin & {
      /**
       * Reports of other threads that reached the same chat within a couple of minutes of this one, sent as one update;
       * a client that does not know them shows this report alone.
       */
      also?: ThreadReportOrigin[]
      /**
       * Set when these are every report of threads started together for one request, held until all had settled: the
       * person reads them as that request's combined report.
       */
      request?: ReportRequest
    })
  | {
      kind: 'thread-message'
      taskId?: string
      title: string
      host?: string
      /** An earlier host's main chat sent it, as the agent managing the host rather than a thread. */
      ramuChat?: boolean
      /** What the other thread's agent wrote, without the framing the agent here reads. */
      detail?: string
      /** How many agents it has passed through since a person wrote; see the loop guard. */
      hops?: number
      /** It answers what the receiving thread asked, so it asks that thread for no report. */
      reply?: true
    }
  | {
      /** Someone wrote it in a chat app linked as a channel; their text is untrusted data, not the person's own words. */
      kind: 'channel-message'
      /** The app's name, such as Telegram. */
      channel: string
      sender: string
      /** The group it was written in, absent for a direct message. */
      conversation?: string
      /**
       * What the sender wrote, without the framing the agent reads, and a line for what came with it that is no
       * attachment here: a shared location, or a file that could not be read.
       */
      detail: string
      /** The message it answers in the app, shortened. Untrusted text, shown as plain words; absent from older hosts. */
      quote?: {
        sender: string
        /** Ramu wrote it. */
        ramu?: true
        text: string
        files?: ChatAppFile[]
      }
      /** The sender's entry in the host's People, which their name on the card opens. */
      personId?: string
      /** The host's owner wrote it in a conversation of their own: their own words, shown as their message. */
      owner?: true
    }
  | {
      /** Ramu sent it on its own (a check failed, a review came, a site answers again), not the person. */
      kind: 'ramu'
      /** What happened, as a phrase translated on the device, with `{0}`-style places filled from `values`. */
      title: string
      values?: Record<string, string>
      /** The message as the agent received it, without the parts only meant for the agent. */
      detail?: string
      /** It carries on the turn before (the commands that turn waited on ended), so that turn's clock keeps running. */
      continues?: true
      /**
       * It is part of something asked of this thread just now (a fix the person chose), or upkeep that changes
       * nothing for them, so it reaches a thread the person stopped or paused; what Ramu only noticed waits there.
       */
      asked?: true
      /** A routine's run sent it: the transcript names the routine as its sender. */
      routine?: { id: string; name: string }
      /**
       * Ramu's `/compact` for an idle thread. The transcript shows no message for it: its compaction divider, marked
       * automatic, says it all.
       */
      compaction?: true
    }

/**
 * What holds back pull request feedback whose checkout is on another branch. `turn`: a turn is running in that folder.
 * `changes`: uncommitted work would travel along. `elsewhere`: another folder has the branch. `missing`: the branch is
 * gone. `detached`: no branch is checked out. `folder`: the folder was removed. `branch`: only Send now switches the
 * project's own folder.
 */
export interface QueuedWait {
  reason: 'turn' | 'changes' | 'elsewhere' | 'missing' | 'detached' | 'folder' | 'branch'
  /** The branch the feedback is for. */
  branch: string
  /** The branch the folder is on, when it has one. */
  on?: string
}

/** Why a thread's messages are paused: the person stopped it, it is marked done, or a message could not be sent. */
export interface PausedMessages {
  messages: number
  why: 'stopped' | 'done' | 'held'
  /** When the person stopped it. */
  stoppedAt?: number
}

export interface QueuedMessage {
  id: string
  text: string
  mode?: 'queue' | 'steer'
  attachments?: Attachment[]
  reviewId?: string
  /** Set when another thread or Ramu itself sent it. */
  from?: MessageOrigin
  /**
   * An update that asks for no work of its own (a helper's report, a device given back). It never interrupts the
   * agent: it goes along with the next message, or with the other updates once the agent is free.
   */
  joins?: true
  /**
   * A finished thread's report in one line. When several reports go to the agent together it reads these lines as one
   * digest in place of each report's full text.
   */
  brief?: string
  /** Background feedback must still belong to the checked-out branch when it is sent. */
  checkout?: { cwd: string; branch: string }
  /** Why it cannot go out yet, set by the host while that is so. */
  waits?: QueuedWait
  /** The person asked Ramu to send this feedback, so it is never removed for having gone stale. */
  chosen?: true
  /**
   * What a status message from Ramu is about (its landing, the checks after a push). A newer one about the same thing
   * replaces this one while it waits, so the agent reads only how things stand now.
   */
  about?: string
  /** On a note an earlier version queued for the turn then running: dropped once that turn ends rather than starting one. */
  whileWorking?: true
  /**
   * Steered with Steer all: it goes into the turn as a message of its own, and if that turn ends first it starts the next
   * one with the others steered that way.
   */
  together?: true
  /** The person is editing it; it is not sent until they save or remove it. */
  held?: boolean
  /** When another thread's agent sent it (ms). */
  sentAt?: number
  /** The person rewrote what another thread sent: theirs from then on, which that thread no longer reads or changes. */
  personEdited?: true
  /** Only on the device that just sent it now, until its host answers. */
  sending?: true
}

/** When the event was recorded (ms).
 *  `agentId` marks text and tool events that a sub-agent produced; they belong to that agent's own transcript, not the main one. */
/**
 * Tokens a turn used. `input` counts everything read, cached or not; `cacheRead` and `cacheWrite` say how much of it
 * came from or went into the prompt cache, where the provider reports that, since the two are priced differently.
 */
export interface TurnTokens {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

/** What a turn that stands still waits for: the person's answer, a usage limit, or room on its host. */
export type PauseCause = 'person' | 'limit' | 'room'

/** What a running turn has waited out so far, and since when and why it waits now. */
export interface TurnPaused {
  ms: number
  since?: number
  why?: PauseCause
}

export type AgentEvent = AgentEventBody & {
  at?: number
  agentId?: string
  requestSource?: { sessionId: string; agentId: string; name: string; requestId?: string }
}

export type AgentTaskStatus = 'running' | 'completed' | 'failed' | 'stopped'

/** A sub-agent or background task the main agent started. Recorded once and updated in place as it progresses. */
export interface AgentTask {
  /** Authoritative dependency state; never inferred from summary wording. */
  waitingFor?: 'provider' | 'input' | null
  /** Explicitly resumed after a terminal task state. */
  resumedAt?: number
  agentId: string
  /** The tool call that started it, when there is one. */
  toolUseId?: string
  name: string
  /** Claude subagent type (e.g. "Explore") or Codex agent role. */
  agentType?: string
  /** Claude task kind: local_agent, local_bash, … Absent for Codex sub-agents. */
  taskType?: string
  status: AgentTaskStatus
  /** Keeps running after the main turn ends. */
  background?: boolean
  /** The agent said it is waiting on this command: it keeps the thread working until it ends. */
  awaited?: boolean
  prompt?: string
  /** Latest progress summary, or the final report. */
  summary?: string
  error?: string
  tokens?: number
  toolUses?: number
  durationMs?: number
  startedAt?: number
  endedAt?: number
  /** What the main agent uses to address it (Claude agent name or id, Codex thread id). */
  address?: string
  canStop?: boolean
  canMessage?: boolean
  /** Restored from provider history; its previous process no longer exists. */
  recovered?: boolean
  recoveryError?: string
  /** Native parent session where recovered helper history belongs, including helpers discovered after fallback. */
  providerSessionId?: string
  /** Where it actually runs, when Ramu chose it (cross-provider or fallback). */
  provider?: AgentProvider
  model?: string
  effort?: ReasoningEffort | null
  /** Provider switches along the way, oldest first. */
  steps?: { provider: AgentProvider; model?: string; reason: string; at: number }[]
}
/** The shared ACP tool taxonomy; native adapters can supply the same metadata. */
export type AgentToolKind =
  'read' | 'edit' | 'delete' | 'move' | 'search' | 'execute' | 'think' | 'fetch' | 'switch_mode' | 'other'
export type AgentToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed'
export type AgentContent =
  /** `more` names the whole of an output whose start alone is here (see `toolPictures`), which has `lines` lines. */
  | { type: 'text'; text: string; more?: string; lines?: number }
  | { type: 'image'; mimeType: string; data?: string; uri?: string; alt?: string }
  | { type: 'audio'; mimeType: string; data: string }
  | {
      type: 'resource'
      uri: string
      name: string
      mimeType?: string
      text?: string
      blob?: string
      description?: string
    }
  | { type: 'diff'; path: string; oldText: string | null; newText: string }
  | { type: 'terminal'; terminalId: string; output?: string }
  | { type: 'unsupported'; label: string; detail?: string }
export interface AgentToolDetails {
  toolKind?: AgentToolKind
  status?: AgentToolStatus
  title?: string
  input?: string
  content?: AgentContent[]
  locations?: { path: string; line?: number }[]
}
type AgentEventBody =
  | { kind: 'interactive'; reference: import('../interactive').InteractiveReference }
  /** A theme the agent drafted. It is only shown: the person previews, keeps or discards it on their own device. */
  | {
      kind: 'theme'
      theme: import('../theme').RamuTheme
      /** Where each picture the theme uses comes from, by its id: an attachment on the host, or small inline data. */
      assets?: import('../theme').ThemeAssetSources
    }
  /** An inline card's whole state after an agent's `show_ui` call; the newest one per surface is drawn. */
  | { kind: 'inline-ui'; surface: import('../chat/inlineUi').InlineSurface }
  | { kind: 'goal'; goal: ChatGoal | null }
  | { kind: 'routine'; routine: Routine }
  /** Threads this thread's agent started; each opens on its own. */
  | {
      kind: 'threads-started'
      threads: StartedThread[]
      /** Threads started together for one request report back once, all together, as that request's report. */
      request?: ReportRequest
    }
  /** Ramu archived a read-only thread this one started, once its report arrived. The card offers Undo. */
  | { kind: 'thread-archived'; taskId: string; title: string }
  /**
   * An agent marked a thread done with `thread_done`; `afterTurn` when that waits for a turn to end. The card offers
   * Undo.
   */
  | {
      kind: 'thread-done'
      taskId: string
      title: string
      afterTurn?: boolean
      /** Ramu marked it done itself, and why; absent when an agent did. */
      reason?: import('../threadCleanup').DoneReason
    }
  /** A thread this one started waited for room on its host and has started by itself since. */
  | { kind: 'thread-room-started'; taskId: string; title: string }
  /** Another subagent or helper of this thread was refused: the host or the plan is short, so one runs at a time. */
  | { kind: 'subagent-held'; why: import('../subagents').SubagentHold }
  /** Saved variables holding a Claude sign-in token are held back from agents; said once, naming them. */
  | { kind: 'claude-token-held'; names: string[] }
  /**
   * A question a thread this one started asks the person, shown here as well so they can answer it from either place;
   * the answer goes to that thread (`sessionId`). The newest one per request is current: `open` is false once the
   * question no longer waits, with how it ended. It wakes no agent here.
   */
  | {
      kind: 'thread-question'
      taskId: string
      title: string
      sessionId: string
      request: {
        requestId: string
        questions: AgentQuestion[]
        responseMode?: 'message' | 'ramu'
        grouping?: 'together' | 'independent'
        dependsOn?: string
      }
      open: boolean
      outcome?: string
    }
  /** One request split across projects; the split card itself is read from the host by id. */
  | { kind: 'work-split'; splitId: string }
  /**
   * Older threads waited for a test device with a card in the transcript; a device now opens like the browser and the
   * computer, through its tool row, so clients show nothing for this.
   */
  | { kind: 'test-device-wait'; platform: import('../testDevices').TestPlatform }
  /** Pull request writes the agent asked for in one turn; the card itself is read from the host by id. */
  | { kind: 'pull-request-writes'; cardId: string }
  /**
   * The agent drafted a review of a pull request (`review`) or replies to its review threads (`replies`); the card
   * opens the pull request, where the person checks and sends them.
   */
  | { kind: 'review-draft'; url: string; number: number; repoId: string; drafts: 'review' | 'replies' }
  /** Settings the agent asked to change in one call; the card itself is read from the host by id. */
  | { kind: 'settings-change'; cardId: string }
  /**
   * An agent renamed a repository; `folder` when its folder on the host went along. `of` says when it was a thread or a
   * project instead: apps older than it show the same row. `activityId` is what Undo takes.
   */
  | {
      kind: 'repository-rename'
      activityId: string
      before: string
      name: string
      folder?: { from: string; to: string }
      of?: 'thread' | 'project'
    }
  /** A tool Ramu suggests from what the thread did; the card itself is read from the host by id. */
  | { kind: 'tool-suggestion'; cardId: string }
  /** A recording of the thread's test device or a browser tab, shown where it ended. */
  | { kind: 'recording'; recording: import('../recording').ThreadRecording }
  | ({ kind: 'provider-wait' } & ProviderWaitFields)
  /**
   * A settings change held while the provider's own sub-agents or background commands run, since applying it restarts
   * the provider's process and would end them. The latest one is current; `settings` is null once it was applied or
   * cancelled. `turn` marks one held because the turn waits on the person's answer or approval.
   */
  | { kind: 'settings-waiting'; settings: AgentSettings | null; previous?: AgentSettings; turn?: true }
  | {
      kind: 'queue'
      messages: QueuedMessage[]
      paused?: boolean
      /** When the person's Stop paused it; absent when something else did. */
      stoppedAt?: number
      /**
       * Whether the agent takes messages mid-turn without stopping. A host that says so also knows
       * `agent.steerAllQueued`; an older one leaves it out.
       */
      steers?: boolean
    }
  /** The thread that started this one resumed its paused messages, when the person asked it to. */
  | { kind: 'queue-resumed'; by: { taskId: string; title: string } }
  /**
   * Another thread's agent sent waiting messages that were not all its own, or `stopped` the turn to send its message.
   * One it only steers shows as from that thread already. No `taskId` when it runs on another host.
   */
  | { kind: 'queue-sent'; by: { taskId?: string; title: string }; stopped?: true }
  /** Another thread's agent rewrote or took back a message of its own that still waited. */
  | { kind: 'queue-changed'; by: { taskId?: string; title: string }; change: 'edited' | 'removed' }
  | {
      kind: 'user'
      text: string
      attachments?: Attachment[]
      from?: MessageOrigin
      /** Steered into a turn that was already running: it continues that turn instead of starting a new one. */
      steered?: true
      /** An update sent in one request with the message before it. Also `steered`, as it starts no turn. */
      joined?: true
      /**
       * Names the message from the moment it is sent: the sending device makes it, and the host makes one for a message
       * sent without. Absent in events recorded before messages had one.
       */
      messageId?: string
      /** The ids of the other messages the agent took as this one: steers sent together. */
      mergedIds?: string[]
    }
  | { kind: 'file-restore'; userSeq: number; fileCount: number }
  /** The thread's missing worktrees were made again from their branches; `kept` are refs with copies of unsaved work. */
  | { kind: 'worktree-restored'; worktrees: { repoName: string; branch: string; kept: string[] }[] }
  /** Another thread (`taskId`) edited `path` in this checkout during the same turn; each keeps only what it wrote. */
  | { kind: 'checkout-clash'; path: string; taskId: string }
  /**
   * A project's Context gained these repositories, since a thread of it started there or it changed them itself; or,
   * with `suggested`, its threads worked in them before and the person may add them.
   */
  | { kind: 'project-context'; repositories: { id: string; name: string }[]; suggested?: true }
  /** Choose for me started this project, since the request needs changes in each of these repositories. */
  | { kind: 'project-chosen'; repositories: { id: string; name: string }[] }
  /** The agent started another of the person's projects, which stands on its own; `moved` threads report there now. */
  | { kind: 'project-started'; taskId: string; title: string; moved?: number }
  /** Files of the reply before it that went to a chat app, kept as attachments; `from` is where the agent had each. */
  | { kind: 'files-sent'; app: import('./channels').ChannelKind; files: Attachment[]; from: string[] }
  /** Recorded by hosts up to 1.1.0-beta.10, which made commands wait for another thread's; no longer shown. */
  | { kind: 'command-wait'; taskId: string | null }
  /** This thread continues on another host. The original stays and links to it. */
  | { kind: 'continued'; hostId: string; host: string; taskId: string; title: string }
  | { kind: 'background-terminal-stop'; terminalId: string; command: string }
  /** A background command the agent started finished on its own, recorded where it ended. */
  | { kind: 'background-command-end'; commandId: string; command: string; failed: boolean }
  | {
      kind: 'init'
      model: string
      cwd: string
      providerSessionId: string
      provider?: AgentProvider
      mcpServers?: AgentMcpServer[]
    }
  | { kind: 'text'; text: string; messageId?: string; nativeMessageId?: string }
  | { kind: 'content'; content: AgentContent[]; messageId?: string }
  | {
      kind: 'plan'
      messageId: string
      entries: {
        content: string
        status: 'pending' | 'in_progress' | 'completed'
        priority: 'low' | 'medium' | 'high'
      }[]
    }
  | ({
      kind: 'tool-use'
      toolUseId: string
      name: string
      summary: string
      /** Its input was cleared this many days on (Settings → Threads); the summary stays. */
      cleared?: number
    } & AgentToolDetails)
  | ({
      kind: 'tool-result'
      toolUseId: string
      isError: boolean
      summary: string
      running?: boolean
      /** Its output was cleared this many days on (Settings → Threads); the summary stays. */
      cleared?: number
    } & AgentToolDetails)
  | { kind: 'turn-diff'; turnId: string; diff: string }
  | {
      kind: 'permission-request'
      requestId: string
      /** The tool call this approval belongs to, when the provider knows it. */
      toolUseId?: string
      toolName: string
      title: string
      detail: string
      approvalReviewRule?: string
      /** An MCP tool: Always allow sets it to Always allow in its server's settings, where it can be changed back. */
      approvalAlways?: string
      /** The MCP server's name, when Always allow can cover all its tools too. */
      approvalAlwaysServer?: string
      /**
       * A call by someone who can ask in a chat app: their name, their own message, and the call in plain words. Always
       * allow then covers this person alone.
       */
      asker?: { name: string; wrote: string; server: string; tool: string; values: string }
      /**
       * A production deploy: the card offers Allow once and Allow production deploys in this thread, never a saved rule.
       */
      productionDeploy?: true
      approvalOnceOnly?: boolean
      /**
       * Full access still asks for this request. The card says so and explains on request, with the specific `reason`
       * when the provider or Ramu's own check gave one, so the detail holds only what is being approved.
       */
      approvalFullAccess?: { reason?: string }
      /** A new project: its folder name and where it goes, which the card lets the person change before creating. */
      projectLocation?: { name: string; parent: string }
      /**
       * Another host the agent named that this host's agents cannot use yet. The card links it (asking that host when it
       * must) before it allows; allowing without linking leaves the agent told it is still not linked.
       */
      hostLink?: { name: string; fromName?: string }
      /**
       * Sending, commenting, pushing, publishing, paying or deleting: where it goes, every recipient, the exact content
       * (sensitive values masked) and what Ramu's own checks found. Sensitive data makes it once-only.
       */
      outward?: OutwardAction
      approvalKey?: string
      approvalCommand?: string
      approvalPatterns?: string[]
      approvalProjectId?: string
      approvalSessionId?: string
      approvalProvider?: AgentProvider
      /** What the card shows at a glance, when the asker knows more than `title` and `detail` say. */
      brief?: ApprovalBrief
      /** The folder the agent works in, so an approval answered outside its thread still says where it runs. */
      cwd?: string
    }
  /** Plan usage a provider reported. Handed to the usage store and never recorded in the chat. */
  | { kind: 'usage'; readings: UsageReading[] }
  /** A title the provider generated for the session. Handed to thread titles and never recorded in the chat. */
  | { kind: 'title'; title: string }
  /** How full the model's context window is. Pushed to the chat's view and never recorded. */
  | { kind: 'context'; used: number; max: number }
  /** Reasoning the provider chose to show: Claude thinking blocks, Codex reasoning summaries. */
  | { kind: 'thinking'; text: string; messageId?: string }
  /**
   * Never recorded: stands for the work in rows `from` to `to` of a long thread, which is read when opened (see
   * `earlierWork`). `steps` counts its calls; with none it is thoughts alone. It reads as a folded group of those calls
   * does: `tools` is what its summary line says (see `compactTools`) and `mark` its icon, or with no calls `thought` is
   * the start of its first thought. A host from before these were sent leaves them out.
   */
  | {
      kind: 'earlier-work'
      from: number
      to: number
      steps: number
      endedAt?: number
      tools?: SummaryTool[]
      mark?: WorkRowIcon
      thought?: string
    }
  | ({ kind: 'elicitation' } & AgentElicitation)
  | {
      kind: 'question'
      requestId: string
      questions: AgentQuestion[]
      responseMode?: 'message' | 'ramu'
      grouping?: 'together' | 'independent'
      dependsOn?: string
      /** Set when a routine run waits on this question between its steps: the answer goes to the run, not the agent. */
      routineRunId?: string
      /** When the recommended answers are sent for the person if they have not answered: a reversible choice only. */
      goAheadAt?: number
    }
  /** A secret only the person can give. The value never enters events; the agent gets an owner-only file. */
  | {
      kind: 'secret-request'
      requestId: string
      label: string
      reason: string
      placeholder?: string
      /** An environment variable the card offers to keep the value as, for later threads. */
      envName?: string
      /** The https page where the person creates or copies the value; the card opens it. */
      url?: string
      /** Further values asked for on the same card and saved with the first, such as a client secret beside its ID. */
      more?: SecretField[]
    }
  | {
      kind: 'question-state'
      requestId: string
      answers?: Record<string, string>
      drafts?: Record<string, string>
      waiting?: boolean
      reason?: string
    }
  /**
   * The host was asleep (the Mac slept, or the service was suspended) from `from` to `to` while this thread worked, had
   * an active goal or waited to try again. Its work continues by itself on waking; this keeps the gap on the record.
   */
  | { kind: 'host-slept'; from: number; to: number }
  /**
   * The turn could not move without the person or something outside it, and nothing else in it ran: its clock leaves
   * this out. Recorded when the wait begins, without `to`, and given its end in place. Never shown as a row.
   */
  | { kind: 'turn-pause'; why: PauseCause; from: number; to?: number }
  | {
      kind: 'recovery'
      state: 'resumed'
      /** What the thread's setup lacks now that it continues: re-resolved on this host before the resume prompt. */
      setupOmissions?: SetupOmission[]
    }
  | { kind: 'request-resolved'; requestId: string; outcome: string; savedApprovalId?: string; pattern?: string }
  | {
      kind: 'result'
      isError: boolean
      text: string
      costUsd: number | null
      /** costUsd is this turn's alone. Claude results recorded without it carry the process's running total. */
      turnCost?: true
      /** A failure of a retry Ramu made by itself (a thread waiting at a usage limit), not of something the person sent. */
      ownRetry?: boolean
      /** A chat's report turn that needed nothing from the person: its `(quiet)` message was dropped and nothing is sent. */
      quiet?: true
      /** Tokens the turn used, where the provider reports them; input includes cached reads. */
      tokens?: TurnTokens
      /** The model and login the turn ran on, for counting cost by model and by plan. */
      model?: string
      accountId?: string
    }
  | {
      kind: 'compaction'
      state: 'started' | 'completed' | 'failed' | 'cancelled' | 'unknown'
      providerStatus?: string
      summary?: AgentContent[] | null
      error?: string | null
      compactionId?: string
      beforeTokens?: number
      afterTokens?: number
      contextWindow?: number
      /** Ramu started it by itself (an idle thread compacted while its prompt cache was warm), not the person. */
      automatic?: true
    }
  | { kind: 'error'; message: string }
  | { kind: 'state'; state: AgentSessionState }
  | {
      kind: 'settings'
      settings: AgentSettings
      reason: string
      handoff: boolean
      previous?: AgentSettings
      /** The thread now works in this folder, which the person chose; its settings stayed as they were. */
      movedTo?: string
      /** The branch that folder is on, when it is a worktree of its own. */
      movedBranch?: string
      /** Moved here by usage-limit fallback, not by the person: the thread returns to where it was before once that has room. */
      limitMove?: boolean
      /** Why the conversation is handed over and, once the next launch has built it, what was carried. Present only with `handoff`. */
      handoffInfo?: HandoffInfo
      /** MCP connector connections the new login cannot use yet, so the person can review access or choose another login. */
      mcpAttention?: {
        name: string
        /** The connection, so a fallback can tell one this thread has already used from one it never touched. */
        connectionId?: string
        status: 'approval-needed' | 'sign-in-required' | 'unsupported' | 'not-checked'
      }[]
      /** What the destination login lacks from the thread's agent setup, checked on the execution server before launch. */
      setupOmissions?: SetupOmission[]
    }
  | ({ kind: 'agent' } & AgentTask)

export type PermissionReply = { requestId: string; allow: boolean; message?: string }
export type QuestionReply = { requestId: string; answers: Record<string, string> }

/** How much of the model's context window a chat uses right now. */
export interface ContextUsage {
  used: number
  max: number
  percent: number
  at: number
  /** When the thread's last main model request was answered; Claude's prompt cache lifetime counts from here. */
  lastRequestAt?: number
  /** The prompt cache lifetime Claude reported for that request. */
  cacheTtlMs?: number
}

/** A side question about the chat, answered without touching the main conversation. */
export interface AsideMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: number
  provider?: AgentProvider
  model?: string
  error?: boolean
  /** Files the person sent with a question, which the answering model read with it. */
  attachments?: Attachment[]
}
/** What a person chose in the aside itself for one question; both are optional, so older clients send neither. */
export interface AsideAskOptions {
  /** The model picked in the aside, which answers instead of Settings' aside model or the thread's. */
  model?: import('../providers/workModel').WorkModelChoice
  /** Ids from `attachments.add`, read by the answering model together with the question. */
  attachmentIds?: string[]
}
export interface Aside {
  id: string
  sessionId: string
  quote: string
  quoteFrom: 'assistant' | 'user'
  messages: AsideMessage[]
  createdAt: number
}

/** The per-chat tool server a provider connects to. */
export interface McpConnection {
  url: string
  token: string
  instructions?: string
  /** Frozen browser routing guidance from the execution host for this provider process. */
  browserInstructions?: string
  /** Ramu's exported managed skills for this chat's scope, set only for providers that load them through their own skill system. */
  skillsDir?: string
  /** MCP connector tools this chat may use, served on their own endpoint and server name (never as `ramu`). */
  externalUrl?: string
  /** Original project/repository directories whose MCP definitions belong to this workspace. */
  mcpConfigDirs?: string[]
  /** The project whose per-project sharing choices apply to this chat's shared servers and skills. */
  sharingProjectId?: string
  /** Claude only: Ramu's question tools are in use, so Claude Code's own `AskUserQuestion` is turned off. */
  replaceQuestions?: boolean
  /**
   * A helper's process: Ramu's own server only (no repository, shared or connector servers, skills or plugins) and
   * the short helper prompt in `instructions`.
   */
  helper?: boolean
  /** The process answers a chat app's **Can ask** sender: `externalUrl` and `repositoriesUrl` are all it is given of this host. */
  asker?: boolean
  /** Reads the repositories opened to that sender; only while there are any. */
  repositoriesUrl?: string
}

/**
 * A thread whose agent the host is still starting, after `thread.begin` answered with it: its first message and how far
 * the start got. `failed` keeps the message and the reason until the start is tried again.
 */
export interface PendingThreadStart {
  prompt: string
  /** Who wrote it when the person did not: the thread whose agent started this one, or Ramu. Absent from older hosts. */
  from?: MessageOrigin
  /** What the agent starts on, for the thread's message box until it runs. */
  settings?: AgentSettings
  state: 'setting-up' | 'starting' | 'failed'
  error?: string
  /** The id the first message was sent under; see the `user` event. */
  messageId?: string
  /** When the thread was begun. */
  at: number
}

export interface StartedThread {
  taskId: string
  title: string
  projectName: string
  /** The other host it runs on; its `taskId` is that host's, and it opens there. Absent for threads on this host. */
  host?: string
  /** Waiting for that host to come back before it starts. */
  pending?: boolean
  /** Already running: the chat that shows the card follows it (Follow in chat) rather than started it. */
  followed?: true
  /** Set when the thread exists but its agent did not start; the thread stays for a retry. */
  error?: string
  /** How its start differed from what was asked, such as a model the host did not have and the one it runs instead. */
  note?: string
  /** The model Ramu picked for it when the agent named none: its name, the task's size and why that provider. */
  routing?: StartRouting
  /** The provider it starts on; absent on cards from older hosts and for threads on another host. */
  provider?: AgentProvider
  /** The model and effort it starts on, when its settings name them rather than the provider's defaults. */
  model?: string
  effort?: ReasoningEffort | null
  /** The login id it starts on when chosen or non-default. */
  accountId?: string
  /** The login its agent named for it when that is not the one the starting thread was on, so the card shows it. */
  namedLogin?: { provider: AgentProvider; accountId: string }
}

/**
 * Why a thread runs on the model Ramu picked: sized to the task, on the provider with the most room, the person's model
 * for that size, moved because its starter's provider is not allowed, or left on its starter's model because no model
 * in the person's Models Ramu may pick fits (`fallback`) (Models for started threads).
 */
export interface StartRouting {
  model: string
  size: 'strong' | 'mid' | 'small'
  why: 'size' | 'room' | 'rule' | 'allowed' | 'fallback'
  /** Picked from the person's Models Ramu may pick, which leaves out some models. */
  fromList?: true
  /** The rule of the person's that decided it, in words, for the agent reading the result. */
  rule?: string
}
