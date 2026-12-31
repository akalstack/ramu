import type { ToolAsk } from '@ramu/shared/chat/toolLog'
import type { EarlierWork as EarlierWorkMarker } from '@ramu/shared/chat/earlierWork'
import type { AgentProvider, AgentQuestion, ChatGoal, Project, QueuedMessage, Task, Routine } from '@ramu/shared/types'

// Native view models; host IDs are kept separately from computer-scoped UI IDs.

/**
 * `paused`: the person turned this connection off; nothing connects or retries until it is turned on again.
 * `hostOutdated`: the host runs an older Ramu and is reached only to update it. `appOutdated`: the host runs a newer
 * Ramu, so this app has to be updated to connect. `keyMissing`: reached only from outside its network, where it takes
 * only encrypted connections, and this phone never got its key; looked for again when the network changes.
 */
export type ComputerStatus =
  'online' | 'connecting' | 'offline' | 'revoked' | 'paused' | 'hostOutdated' | 'appOutdated' | 'keyMissing'

export interface Computer {
  id: string
  name: string
  address: string
  os: 'macos' | 'linux' | 'windows'
  /** What the host runs on, as it reports itself: its icon and the line under its name. Absent until it first answers. */
  system?: import('@ramu/shared/types').DeviceOs
  /**
   * The person renamed this host on the phone, so the name stays theirs; false: it takes the host's own name each time
   * it connects. Absent in a 1.x save that did not record it, decided on the next connection.
   */
  named?: boolean
  /** The Ramu release the host runs, as it last reported it on connecting. */
  version?: string
  status: ComputerStatus
  /** Connecting because the person tried it again after it was offline; it stays listed as offline until it answers. */
  again?: boolean
  /**
   * Connected, but the host has stopped answering for now (it is busy, not gone): what it last sent stays on screen
   * and it catches up by itself. Only ever set while `status` is online.
   */
  busy?: boolean
  lastSeen: number
  error?: string
  /** This phone's role on the host, as the host last reported it. Absent means full access. Advisory: the host enforces it. */
  access?: 'owner' | 'viewer'
  /** What pairing bound: this phone's id on the host and, when the host gave one, its durable id. */
  deviceId?: string
  hostId?: string
  /** The host's sealing key: once held, everything to this host travels sealed to it, whatever the address. */
  sealKey?: string
  /** Other addresses the host named in a proven identity answer; tried only when the saved one stops answering. */
  routes?: string[]
  /**
   * How the phone picks among the routes: `auto` (absent) moves to the fastest that answers (LAN, then VPN, then the
   * internet); `manual` keeps the one the person chose, falling back only when it stops answering.
   */
  routeMode?: 'auto' | 'manual'
}

export type ToolKind = 'read' | 'edit' | 'search' | 'execute' | 'think' | 'fetch' | 'other'
export type ToolStatus = 'in_progress' | 'completed' | 'failed'

/** A resolved approval folded onto the tool call it belongs to. */
export interface TranscriptToolApproval {
  id: string
  toolName: string
  title: string
  detail: string
  approvalCommand?: string
  brief?: import('@ramu/shared/types').ApprovalBrief
  fullAccess?: { reason?: string }
  reviewRule?: string
  outward?: import('@ramu/shared/outwardActions').OutwardAction
  cwd?: string
  outcome: string
  pattern?: string
  saved?: 'project' | 'user' | 'destination'
}

export interface TranscriptTool {
  kind: 'tool'
  id: string
  tool: ToolKind
  /** The call as the provider named it, for the line that sums up a group of calls the way the desktop does. */
  source: {
    name: string
    kind: import('@ramu/shared/types').AgentToolKind
    title?: string
    summary: string
    ramu?: string
  }
  verb: string
  subject: string
  status: ToolStatus
  /** A short text of what the call returned; a failure's keeps its end. */
  detail?: string
  /** Its input and output were cleared this many days on; only the summary stays. */
  cleared?: number
  /** What the call was given, as text to read. */
  input?: string
  /** The same in the parts a preview draws: the command, its options or an object's fields. */
  ask?: ToolAsk
  /**
   * What the call returned; the parts of it left on the host are read when its log is opened. Absent from a row an
   * older version of the app saved, which has only `detail`.
   */
  output?: import('@ramu/shared/chat/toolLog').ToolOutput
  /** Reads, edits and writes: the full path, file name and line counts behind the compact row. */
  file?: import('@ramu/shared/chat/fileTools').FileToolLine
  /** An edit's changes, shown when its row is opened. */
  diffs?: { path: string; oldText: string | null; newText: string }[]
  /**
   * Images the call returned (a screenshot, a generated or read image), or the image file a read opened, shown when
   * its row is opened as on the desktop. A `uri` that is neither data nor web is a path on the host.
   */
  images?: { uri: string; alt?: string }[]
  /** One of Ramu's own tools: what it did in words, and the few facts that matter, never the raw JSON. */
  ramu?: {
    done: string
    running: string
    subject?: string
    facts: { label: string; value: string }[]
    /** The background command it started. */
    terminal?: string
  }
  /** A resolved approval belonging to this tool call, folded into this row so consecutive tools stay one group. */
  approval?: TranscriptToolApproval
}

export type TranscriptItem = (
  | {
      kind: 'error'
      id: string
      message: string
      /** How many times this same error happened back to back, shown once. */
      repeats?: number
    }
  /** What a sub-agent sent back to the thread: who, how it ended (finished, failed, says…), and its words. */
  | {
      kind: 'report'
      id: string
      name: string
      verb: string
      body: string
      /** Sent with the message before it. */ joined?: true
    }
  | {
      kind: 'user'
      id: string
      text: string
      at: number
      attachments?: import('@ramu/shared/types').Attachment[]
      /** The host's sequence number, which a revision names. */ seq?: number
      /** The text as sent, including any hidden <ramu-context>. */ raw?: string
      /** Another thread sent it, so it shows as a note from that thread, not the person's bubble. */
      from?: import('@ramu/shared/types').MessageOrigin
      /** Steered into a running turn, which it continues instead of starting a new one. */
      steered?: true
      /** An update sent in one request with the message before it. */
      joined?: true
      /** The id the message was sent under, and those taken with it; see the `user` event. */
      messageId?: string
      mergedIds?: string[]
    }
  /** An image the agent returned (MCP or tool content). */
  | {
      kind: 'interactive'
      id: string
      reference: import('@ramu/shared/interactive').InteractiveReference
      /** The newest version and its row, when a later version replaced this one. */
      replacedBy?: { itemId: string; version: number; changes?: string }
      /** The version this one replaced, for carrying values over. */
      previous?: import('@ramu/shared/interactive').InteractiveReference
      update?: import('@ramu/shared/interactiveRevisions').InteractiveUpdate
    }
  | { kind: 'image'; id: string; uri: string; alt?: string }
  /** A theme the agent drafted with `propose_theme`; the person previews it before anything changes. */
  | {
      kind: 'theme'
      id: string
      theme: import('@ramu/shared/theme').RamuTheme
      assets?: import('@ramu/shared/theme').ThemeAssetSources
    }
  /** An agent's inline card at its newest version, drawn with the app's own controls. */
  | { kind: 'inline-ui'; id: string; surface: import('@ramu/shared/chat/inlineUi').InlineSurface }
  /** Threads this thread's agent started; each row opens one. */
  | {
      kind: 'threads'
      id: string
      threads: import('@ramu/shared/types').StartedThread[]
      request?: import('@ramu/shared/types').ReportRequest
    }
  /** Small event rows of one family back to back, drawn as one row named by the first (`eventRows.ts`). */
  | {
      kind: 'events'
      id: string
      family: import('@ramu/shared/chat/eventRuns').EventFamily
      items: TranscriptItem[]
    }
  /** Small lines of different kinds with nothing between them, as one line that counts them and opens to each. */
  | { kind: 'updates'; id: string; items: TranscriptItem[] }
  /** Pull request writes the agent asked for in one turn; the card is read from the host by id. */
  | { kind: 'pull-request-writes'; id: string; cardId: string }
  /** A request a thread split across projects; the card is read from the host by id. */
  | { kind: 'work-split'; id: string; splitId: string }
  | { kind: 'routine'; id: string; routine: Routine }
  | { kind: 'review-draft'; id: string; url: string; number: number; repoId: string; drafts: 'review' | 'replies' }
  /** A finished recording of the thread's test device or a browser tab. */
  | { kind: 'recording'; id: string; recording: import('@ramu/shared/recording').ThreadRecording }
  | { kind: 'settings-change'; id: string; cardId: string }
  /** A repository an agent renamed. */
  | {
      kind: 'repository-rename'
      id: string
      event: Extract<import('@ramu/shared/types').AgentEvent, { kind: 'repository-rename' }>
    }
  /** A tool Ramu suggests from what the thread did. */
  | { kind: 'tool-suggestion'; id: string; cardId: string }
  /** This thread continues on another host. */
  | { kind: 'continued'; id: string; event: import('@ramu/shared/continuation').ContinuedEvent }
  /** Another thread edited the same file in this checkout during the turn. */
  | { kind: 'checkout-clash'; id: string; path: string; taskId: string }
  /** Files of the reply above that went to a chat app. */
  | {
      kind: 'files-sent'
      id: string
      app: import('@ramu/shared/types').ChannelKind
      files: import('@ramu/shared/types').Attachment[]
    }
  | { kind: 'project-started'; id: string; taskId: string; title: string; moved?: number }
  | { kind: 'project-chosen'; id: string; repositories: { id: string; name: string }[] }
  | { kind: 'project-context'; id: string; repositories: { id: string; name: string }[]; suggested?: true }
  /** What the turn changed, as one combined diff, folded under "Changes in this turn". */
  | { kind: 'turn-diff'; id: string; diff: string }
  /** `seq` is the host's event number of a main agent's reply, which Fork from here names. */
  /** `quiet` marks the note a turn was cut off on, drawn in the quieter text colour (see `turnNotes.ts`). */
  | { kind: 'text'; id: string; text: string; seq?: number; quiet?: true }
  /** Reasoning the provider shared: live while it streams, then folded to "Thought" as on the desktop. */
  | { kind: 'thinking'; id: string; text: string }
  /** Work from earlier in a long thread, read from its host when opened. */
  | ({ id: string } & EarlierWorkMarker)
  | TranscriptTool
  /**
   * Consecutive tools, with the reasoning and finished background commands between them; `entries` keeps arrival
   * order, `tools` only the calls.
   */
  | {
      kind: 'tools'
      id: string
      tools: TranscriptTool[]
      entries: (
        | TranscriptTool
        | { kind: 'thinking'; id: string; text: string; at?: number }
        | Extract<TranscriptItem, { kind: 'note' }>
      )[]
      /** Every step on its own row instead of under one headline: the person opened the line that holds them. */
      listed?: true
    }
  | { kind: 'plan'; id: string; entries: { content: string; status: 'pending' | 'in_progress' | 'completed' }[] }
  | {
      kind: 'agents'
      id: string
      earlier?: boolean
      agents: (import('@ramu/shared/types').AgentTask & {
        id: string
        type: string
        log?: string
      })[]
    }
  | {
      kind: 'question'
      id: string
      questions: AgentQuestion[]
      answers?: Record<string, string>
      submitted?: Record<string, string>
      outcome?: string
      reason?: string
      responseMode?: 'message' | 'ramu'
      grouping?: 'together' | 'independent'
    }
  /** A question a thread this one started asks the person, answerable here too; the answer goes to that thread. */
  | {
      kind: 'thread-question'
      id: string
      taskId: string
      title: string
      requestId: string
      /** What the answer is needed for, previewed once the question has ended, as on the desktop. */
      dependsOn?: string
      questions: AgentQuestion[]
      responseMode?: 'message' | 'ramu'
      grouping?: 'together' | 'independent'
      /** False once the question no longer waits, with how it ended. */
      open: boolean
      outcome?: string
    }
  | {
      kind: 'permission'
      id: string
      /** Tool name as reported by the provider or Ramu. Absent in items cached by older app versions. */
      toolName?: string
      /** Matching tool call id when the host reported it. */
      toolUseId?: string
      title: string
      command: string
      /** Full unclipped command when present. */
      approvalCommand?: string
      /** Structured brief from the host, keeping unclipped command/path/details for expanded view. */
      brief?: import('@ramu/shared/types').ApprovalBrief
      /** What the card shows: the question, the item's name, its facts, summary and details. */
      view: import('@ramu/shared/approvalCard').ApprovalView
      /** The folder the agent works in. */
      cwd?: string
      decision?: 'allow' | 'deny'
      /** Raw resolution outcome ('allowed', 'allowed-thread', 'allowed-project', 'denied', 'cancelled', 'expired'…). */
      outcome?: string
      /** Saved command pattern when one was recorded at resolution time. */
      pattern?: string
      /** Where an approval was saved, so it can be forgotten. */
      saved?: 'project' | 'user' | 'destination'
      /** Sending, commenting, pushing, publishing, paying or deleting, in full, with Ramu's own checks. */
      outward?: import('@ramu/shared/outwardActions').OutwardAction
      /** Someone who can ask in a chat app made this call: their name and words, and the call in plain words. */
      asker?: { name: string; wrote: string; server: string; tool: string; values: string }
      /** The request can be remembered: for this user, and also for this project when it names one. */
      rememberable?: { project: boolean }
      /** Wider rules the agent offers beside this exact request. */
      patterns?: string[]
      /** A rule that makes this host always ask, shown so the person knows why. */
      reviewRule?: string
      /** Full access still asks for this request; `reason` says why when the host knows. */
      fullAccess?: { reason?: string }
      /** An MCP tool set to Ask: Always allow switches it to Allow. */
      always?: boolean
      /** The MCP server whose tools can all be always allowed with it. */
      alwaysServer?: string
      /** A production deploy: Allow production deploys in this thread is offered beside Allow once. */
      productionDeploy?: boolean
      /** Always in this thread is offered: the host lets this request through without asking until the thread ends. */
      inThread?: boolean
      /** A new project: its folder name and where it goes, which the person can change before creating. */
      projectLocation?: { name: string; parent: string }
      /** A host the agent named that is not linked yet; a computer links it, then Continue lets the agent go on. */
      hostLink?: { name: string; fromName?: string }
    }
  | {
      kind: 'elicitation'
      id: string
      request: import('@ramu/shared/types').AgentElicitation
      outcome?: string
      /** What was sent for each field once the form was submitted. */
      answers?: Record<string, string>
    }
  | {
      kind: 'secret'
      id: string
      request: Extract<import('@ramu/shared/types').AgentEvent, { kind: 'secret-request' }>
      outcome?: string
    }
  | {
      kind: 'changes'
      id: string
      /** The turn's newest change review, which View opens, as on the desktop's end-of-turn Changes card. */
      reviewId: string
      /**
       * Each file once, opening in the newest review that changed it. `binary`: no line counts, as on the desktop, which
       * says Binary instead.
       */
      files: { id: string; reviewId: string; path: string; additions: number; deletions: number; binary: boolean }[]
      additions: number
      deletions: number
      undone: boolean
    }
  | { kind: 'goal'; id: string; objective: string; turns: number; detail?: string }
  /** What a learning review would save from the turn above it, waiting for Apply or Dismiss. */
  | { kind: 'learning'; id: string; jobId: string; line: import('@ramu/shared/learningReviews').LearningLine }
  /** What the turn above did with the person's memory: the notes it used and saved, and what was learned from it. */
  | {
      kind: 'memory'
      id: string
      used: import('@ramu/shared/chat/memoryUse').MemoryNoteRef[]
      saved: import('@ramu/shared/chat/memoryUse').SavedMemoryNote[]
      /** The message that started the turn, which a "Not relevant" mark is made for. */
      request: string
      /** The reviews that saved something, which `withMemoryRows` adds. */
      learned?: import('@ramu/shared/types').LearningJob[]
    }
  /** Turn boundary from a provider result or a terminal state; drives the Worked-for fold and is never drawn. */
  | {
      kind: 'end'
      id: string
      ended: boolean
      interrupted: boolean
      /** Ended with an error rather than a clean answer or user stop. */
      failed?: boolean
      /** A goal carried on by itself after this result: the work after it is the goal's next turn. */
      carried?: true
      /** The agent picked the work up again by itself after this result and carried this turn on (`resumedTurns`). */
      continues?: true
    }
  /** A status line between turns, as on the desktop: settings changed, continued after restart, context compacted. */
  | {
      kind: 'note'
      id: string
      /** What happened to the thread, drawn as a divider with the ones beside it. */
      divider?: import('@ramu/shared/chat/threadDivider').DividerEvent
      /** The agent went on after it, so it folds with the turn's work. */
      within?: true
      /** Something that happened and asks nothing, so it may fold among other small lines. */
      quiet?: true
      /** English, for search and previews. */
      title: string
      /** The catalog copy behind `title`; drawn with translate() so the note follows the app language. */
      titleCopy?: { text: string; values?: import('@ramu/shared/i18n').TranslationValues }
      /** The detail is Ramu's own catalog copy rather than text from the person or an agent, so it is translated. */
      detailIsCopy?: true
      /** What fills the detail's places when it is catalog copy. */
      detailValues?: import('@ramu/shared/i18n').TranslationValues
      detail?: string
      failed?: boolean
      /** Set on a goal's turning-point note, so the title follows the app language. */
      goalNote?: import('@ramu/shared/chat/goalHistory').GoalChangeType
      /** The goal a turning-point note is about. */
      objective?: string
      wait?: boolean
      /** Set on the note a done, archived or late-started thread leaves, drawn with its provider and Undo. */
      thread?: import('@ramu/shared/chat/threadCard').ThreadNoteEvent
      /** Set on the usage-limit note: when it is expected to lift, and whether that time is only a guess. */
      limit?: {
        retryAt: number
        guessed: boolean
        provider?: import('@ramu/shared/types').AgentProvider
        /** The login it waits for. */
        accountId?: string
        /** Held by a dropped connection, not a limit; it is tried again by itself. */
        network?: true
      }
      settings?: import('@ramu/shared/types').AgentSettings
      previous?: import('@ramu/shared/types').AgentSettings
      /** Set when the person made the change rather than Ramu at a limit, with when they did. */
      chosen?: { at?: number }
      /** A model change waiting for the next send: shown at the end of the chat, with no switch-back action. */
      pending?: boolean
      /** A model change the host holds until the provider's own sub-agents and background commands finish. */
      held?: boolean
      /** How many times this same note happened back to back, shown once. */
      repeats?: number
      /** The mark drawn before the title, as the desktop's rows carry one. */
      icon?: NoteIcon
      /** A background command's note: drawn as a goal's note is, its first line in the row and the whole when opened. */
      /** `id`: the command the provider ran, whose output the host can still have. */
      command?: { text: string; state: 'finished' | 'failed' | 'stop'; id?: string }
    }
  /** A finished turn's routine steps folded under a row like "Worked for 12m 48s". */
  | {
      kind: 'summary'
      id: string
      label: string
      /**
       * The thread is still at work under this turn, so the row counts up from `since` instead of showing `label`.
       * `text` is translated already, except its `{0}`, which takes the time. While the turn waits it stands at `worked`.
       */
      running?: { since: number; text: string; worked?: number }
      /** The turn stands still until the person answers. */
      asks?: true
      /** What a finished turn's time leaves out ("Waited for you 8h 3m"), told on press and hold. */
      waited?: string
      /**
       * The top of a turn drawn at work: the first of its steps shown as they come, or none yet, and with tool calls
       * hidden the first step left out of its older ones (see `earlier`).
       */
      live?: { from?: string; open?: string }
      /** The line of a turn that would have none with tool calls shown, dropped when hiding them leaves it empty. */
      bare?: true
      /** Opened, some of its steps stand further down, under a message sent into the turn. */
      under?: true
      /** A running turn's older steps in one line ("8 earlier steps"), with the first step left open after them. */
      earlier?: { open: string }
      items: TranscriptItem[]
    }
) & { at?: number; requestSource?: { sessionId: string; agentId: string; name: string; requestId?: string } }

/** What a status line is about, for its mark. */
export type NoteIcon = 'compaction' | 'folder' | 'recovery' | 'stop' | 'command' | 'message' | 'answers' | 'card'

export interface Chat extends Task {
  executionState?: import('@ramu/shared/types').AgentSessionState
  compacting?: boolean
  /** The agent's own background commands still running, listed with its helpers so they can be seen and stopped. */
  commands?: import('@ramu/shared/types').AgentTask[]
  /** Background commands the agent said it was waiting on, running or ended: they keep the last turn's clock going. */
  awaited?: import('@ramu/shared/types').AgentTask[]
  activityLabel?: string | null
  /** The person stopped its turn and the host has not said so yet. */
  stopping?: boolean
  /** When the running turn began, for its elapsed time. */
  turnStartedAt?: number | null
  /** The thread's waits, which its turns' times leave out. */
  pauses?: readonly import('@ramu/shared/chat/turnPauses').TurnPause[]
  /** What the agent is doing now, for the line above the composer. */
  step?: import('@ramu/shared/chat/agentActivity').AgentStep | null
  /** The agent is reasoning, or has shown nothing yet this turn. */
  thinking?: boolean
  /** The running turn's latest actions, for the working sheet. */
  steps?: import('@ramu/shared/chat/agentActivity').TurnStep[]
  /** The running turn's newest call in plain words, for the status line while tool calls are hidden. */
  call?: import('@ramu/shared/chat/agentActivity').LatestCall | null
  /** A message sent into the turn at work is still the last thing in it. */
  messageLast?: boolean
  taskId: string
  sessionId: string | null
  computerId: string
  provider: AgentProvider
  model: string
  effort: string
  settings?: import('@ramu/shared/types').AgentSettings
  preview: string
  /** The opening of the main agent's latest reply as one plain line, for the thread's row. */
  lastReply?: string
  items: TranscriptItem[]
  queue: QueuedMessage[]
  /** The host holds queued messages until resumed (after a stop or an error), as on the desktop. */
  queuePaused?: boolean
  /** The person's Stop is what paused it. */
  queueStopped?: boolean
  /** Whether the agent takes messages mid-turn, as its host says; an older host does not. */
  queueSteers?: boolean
  goal: ChatGoal | null
  /** How far its transcript was when the phone last read it (`transcriptMark`); absent until read, and from older hosts. */
  readMark?: string
  branch: string
  /** Created while its computer was offline; it exists only on the phone until the outbox sends it. */
  pending?: boolean
}

export interface MobileProject extends Project {
  computerId: string
  kind: 'repo' | 'workspace'
  repos: string[]
}

export interface DiffLine {
  type: 'ctx' | 'add' | 'del' | 'hunk'
  text: string
  /** On a hunk row that stands for collapsed unchanged lines: how many, so the row is drawn in the reader's language. */
  skipped?: number
  old?: number
  new?: number
}
export interface ChangedFile {
  path: string
  repo: string
  repoId?: string
  /** The review's id for this file, which comments name. */ fileId?: string
  status: 'modified' | 'added' | 'deleted'
  additions: number
  deletions: number
  lines: DiffLine[]
}

export const STANDALONE = 'no-project'
export const providerNames: Record<AgentProvider, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  cursor: 'Grok Build',
  antigravity: 'Antigravity',
}
