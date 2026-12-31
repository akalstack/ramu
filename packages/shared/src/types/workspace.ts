import type { BranchChoice, BranchNamingIntent } from '../workspaceDefaults'
import type { ChatGoal } from './goal'
import type { WorkModel } from '../providers/workModel'
import type { SkillHelper } from './intelligence'
import type { AgentProvider, AgentSessionState, AgentSettings, ThreadHelperSummary, ThreadInputSummary } from './agent'
export type CheckoutMode = 'current' | 'worktree'

export interface Project {
  id: string
  name: string
  /** Workspace folder the project was added from; agents run here.  */
  root: string | null
  createdAt: number
  /** Other names people use for the project; Auto matches them as whole words. */
  aliases?: string[]
  /** One short line about what the project is, shared with Auto's routing model call. */
  description?: string /**
   * Which repository the project is a checkout of (`github.com/owner/repo`), from its remote: the same on every host
   * that has it, so lists across hosts show it once. Absent without a remote, or from a host that does not say.
   */
  repository?: string
  /**
   * False when the project's folder is missing on its host now, such as a drive that is not mounted or a folder moved
   * away. Absent while it is there, and from a host that does not say.
   */
  reachable?: false
}

/** What happens to a thread's finished code change in a project. */
export type FinishedWork = 'pull-request' | 'branch'

/** A project's finished work setting: what the person chose (null: nothing yet) and what applies until then. */
export interface ProjectFinishedWork {
  choice: FinishedWork | null
  fallback: FinishedWork
}

/** A saved command for a project, run from the window bar in a new terminal at the chat's workspace. */
export interface ProjectAction {
  id: string
  name: string
  command: string
  /** Optional shortcut in Ramu's key format, e.g. `mod+shift+r`. */
  keys?: string
  /** Agents running this command wait for room on the host, as for installs, test suites and builds. */
  heavy?: boolean
  /** Repository-defined action; absent for a locally saved override. */
  source?: 'ramu.json' | '.ramu/config.json'
}

/** Management includes hidden commands; ordinary action lists and shortcuts exclude them. */
export interface ProjectActionSettings {
  actions: ProjectAction[]
  hiddenIds: string[]
  customOrder: boolean
}

/** A message in some chat that contains the searched text, with a short excerpt around the first match. */
export interface ChatSearchHit {
  taskId: string
  sessionId: string
  seq: number
  role: 'user' | 'agent'
  snippet: string
}

/** What a folder chosen as a new project turned out to be. */
export type FolderInspection = { kind: 'repo'; root: string; name: string } | { kind: 'none'; root: string }

/** Where an agent for a task runs: a working directory plus any directories outside it. */
export interface AgentScope {
  cwd: string
  additionalDirs: string[]
  /** Binding directories the agent may write to; used to coordinate writers across tasks. */
  covers: string[]
}

export interface Repository {
  id: string
  projectId: string
  /** Display label; unique within a project. */
  name: string
  /** Canonical (realpath) Git top-level directory. */
  root: string
}

export type TaskStatus = 'idle' | 'running' | 'needs-input' | 'ready-for-review' | 'failed' | 'archived'

export interface WorktreeWorkspace {
  id: string
  projectId: string
  name: string
  createdAt: number
  /** The branch its checkout is on; absent before setup made one, and from hosts that don't say. */
  branch?: string
  /** Whether Ramu named that branch after the worktree; older hosts leave it out. */
  branchFromTitle?: boolean
  /** Its checkout is on a commit and no branch; `branch` is then the one it was made with. */
  detached?: true
  /** Where it is: its checkout, or the folder that holds one for each repository. Older hosts leave it out. */
  path?: string
  /** The folder Ramu made for it, which tells it from the project's others. Older hosts leave it out. */
  folder?: string
}

/** A project-level chat. */
/** What a list needs of a goal: its state and objective, not its evidence or transcript. */
export interface TaskGoalSummary {
  status: Exclude<ChatGoal['status'], 'completed'>
  pausedBy?: ChatGoal['pausedBy']
  waiting?: ChatGoal['waiting']
  objective: string
  /** The main session that owns the goal, so a list can open it exactly. */
  sessionId?: string
  reason?: string
}

export type TitleSource = 'prompt' | 'ai' | 'provider' | 'manual'

/**
 * A thread whose agent has not started yet: it waits for room on its host or for the thread it starts after. Its brief
 * and settings can still change, and messages sent meanwhile wait with it; its agent reads them with the brief.
 */
export interface ParkedThread {
  /** The first message its agent reads once it starts. */
  prompt: string
  /** Who wrote that first message: absent when the person did, so it shows as theirs. Older hosts leave it out. */
  from?: import('./agent').MessageOrigin
  settings: AgentSettings
  /** The files that go with the first message. */
  attachments?: import('./agent').Attachment[]
  /** Its host keeps files with a waiting message. Older hosts leave it out, so a device does not offer to attach. */
  takesFiles?: boolean
  /**
   * Messages it reads after the first, oldest first. `from` names the thread whose agent sent one; `origin` says who
   * sent it on hosts that keep it. The person's have neither.
   */
  messages: {
    text: string
    at: number
    from?: string
    origin?: import('./agent').MessageOrigin
    attachments?: import('./agent').Attachment[]
  }[]
  /**
   * Room on its host, with its place in line while it is in line, or the thread it starts after; `stopped` when a Stop
   * took it out of the line, or it could not start (`reason`, absent on older hosts), and only Start now puts it back.
   * With `after`, the thread it was to start after was marked done before it finished.
   */
  waiting:
    | { kind: 'room'; position?: number }
    | { kind: 'thread'; taskId: string; title: string }
    | { kind: 'stopped'; reason?: string; after?: { taskId: string; title: string } }
}

/** A thread's commands the host suspended while it was short of memory. A host still on 1.1 also does for the processor. */
export interface PausedCommands {
  commands: number
  why: 'memory' | 'processor'
  since: number
  /** The commands themselves, without credentials, where the host can tell which they are. */
  names?: string[]
}

/**
 * What a thread waits for on its host before it goes on by itself: its turn on the main display or one app, with its
 * place in line (the thread using it is number 1), or room on a host under pressure to start or take its next turn.
 */
export type ThreadHold =
  | { kind: 'screen'; position: number }
  | { kind: 'app'; app: string; position: number }
  /**
   * `next`: the thread already ran and its next turn (a goal's continuation) waits, rather than its start. `why` and
   * `position` say why it waits and where it is in line; an older host leaves them out.
   */
  | {
      kind: 'room'
      host: 'mac' | 'computer'
      next?: boolean
      position?: number
      why?: import('../resources').WaitReason
      /** The full disk's name, when it has one of its own. */
      disk?: string
      /** When this thread started waiting for room, in epoch milliseconds. */
      since?: number
      /**
       * Its turn goes on, but the host stayed under pressure and suspended this many of its heavy commands; they resume
       * by themselves once the host is calm. Set only then, and never with a place in line.
       */
      paused?: PausedCommands
    }
  /**
   * Heavy commands of this thread (installs, test suites, builds) waiting for room on the host, first in line first.
   * `ahead` counts the heavy commands of any thread before each, and `why` says what the host is short of.
   */
  | {
      kind: 'command'
      commands: QueuedCommand[]
      why?: import('../resources').WaitReason
      /** The full disk's name, when it has one of its own. */
      disk?: string
      /** It launches an app or a browser. */
      app?: boolean
      /** What apps before 1.1 say of it: how many run, twice. Nothing else reads these. */
      running: number
      limit: number
      /** When the thread's first queued command joined the line, in epoch milliseconds. */
      since?: number
    }

/** One heavy command waiting its turn. `toolUseId` is the agent's call that runs it, when the provider names one. */
export interface QueuedCommand {
  id: string
  command: string
  ahead: number
  toolUseId?: string
  /** What the command does, in the agent's words, when the provider gives it; an older host leaves it out. */
  description?: string
}

/** Where a thread works: a repository's own checkout, or one of its worktrees. */
export interface ThreadFolder {
  projectId: string
  workspaceId?: string
}

/** What the person gave a project to work with, as its thread list row carries it. */
export interface TaskContext {
  /** In the order they were added. `ctx` is what file views and terminals open the folder by. */
  items: ({ kind: 'repository'; id: string } | { kind: 'folder'; path: string; ctx: string })[]
  /** Repositories the person took out, which work there does not bring back. */
  removed: string[]
}

/** A group the person made for their projects. Each project in it carries it whole, so it spans hosts. */
export interface ProjectGroup {
  id: string
  name: string
  /** Its place among the groups. */
  place: number
  /** When its name or place was last changed: where two projects disagree, the newest counts. */
  at: number
}

export interface Task {
  id: string
  projectId: string
  title: string
  /** Execution-host title work, synchronized across clients; absent until the host starts it. */
  titleGenerationState?: 'idle' | 'pending' | 'complete' | 'failed'
  /**
   * Where the title came from: the first message, a model Ramu asked, the provider's own name for the session, or the
   * person. A manual title is never replaced.
   */
  titleSource?: TitleSource
  mode: CheckoutMode
  workspaceId: string | null
  status: TaskStatus
  createdAt: number
  /** When the chat was pinned to the top of the sidebar, or null. */
  pinnedAt: number | null
  /** When the user marked this thread done, or null while it is active. */
  doneAt?: number | null
  /** When it was archived; null or absent while it is not, and on threads archived before this was recorded. */
  archivedAt?: number | null
  /** Who archived it, for the bar an archived thread opens with; null when that was not recorded. */
  archivedBy?: import('../archivedThreads').ArchivedBy | null
  /**
   * When the thread last moved: its newest message or the end of its newest turn, whichever is later, or its creation.
   * A thread that just finished a long turn reads as recent rather than as old as the message that started it. A
   * message steered into running work joins that work, so the thread keeps its place in the list while it runs.
   */
  lastActiveAt: number
  /** Set while every provider is at its usage limit: when Ramu next tries to continue the chat on its own. */
  waitingUntil?: number | null
  /** What the thread waits for on its host right now; absent or null when nothing holds it. */
  hold?: ThreadHold | null
  /** What its main agent does right now ("Running" + "pnpm test"), while it works; only the task list sets it. */
  step?: import('../chat/agentActivity').AgentStep | null
  /** Another thread it waits to see delivered before it starts or reads a message, with that thread's title. */
  waitsOn?: { threadId: string; title?: string } | null
  /**
   * Where the thread is in its run (queued, running, waiting on something, verified, delivered, archived), as its host
   * read it with what only the host observes: checks it saw pass after the last change and work on the remote. Only the
   * task list sets it; a client recomputes the state from fresher live parts with `threadLifecycle(task, goal,
   * task.lifecycle)`.
   */
  lifecycle?: import('../chat/threadLifecycle').ThreadLifecycle
  /** Whether Ramu named its branch after its title, so the branch says nothing more; older hosts leave it out. */
  branchFromTitle?: boolean
  /** Naming failed during this thread's initial workspace creation. */
  branchNamingFallback?: boolean | null
  /**
   * The thread's unfinished goal, for list views. Null
   * means there is none (or it is complete).
   */
  goalState?: TaskGoalSummary | null
  /**
   * Every agent that has worked in the thread (model handoffs included), oldest first, the leading one last. Only
   * the task list sets it.
   */
  providers?: AgentProvider[]
  /**
   * What its agent starts on while it has none yet: it waits for room, for another thread or for the person's
   * approval (`threads.parked`), or the thread that started it is still setting it up (`thread.pendingStart`). Absent once its agent runs, and from older hosts. Read it with
   * `threadSettings`, never next to a default.
   */
  startSettings?: AgentSettings
  /** The login its agent runs or starts on, `default` being the provider's main one. Absent from older hosts. */
  accountId?: string
  /** The usage limit that keeps a thread whose agent has done nothing yet from starting; absent once it works. */
  startLimit?: import('../chat/startLimit').StartLimit
  /** The usage limit that holds a thread with work done; `startLimit` covers one without. */
  heldAt?: import('../chat/startLimit').StartLimit
  /** Where a usage limit moved it before its agent did anything, while it is still there. */
  startMove?: import('../chat/startLimit').StartMove
  /** Unresolved requests from main sessions, including forwarded helper input. */
  inputSummary?: ThreadInputSummary | null
  /** Why a failed thread stopped, in one line. Null for any other thread; older hosts send none. */
  failure?: string | null
  /** Independent helper work after the parent goes idle. Null means none. */
  helperSummary?: ThreadHelperSummary | null
  /**
   * When the host read this task, never moving backwards. A client keeps the newer of two reads of the same task, so a
   * late response cannot bring back stopped or completed work..
   */
  snapshotAt?: number
  /** Where the person dragged it in their own order; null or absent until they have. Older hosts send none. */
  position?: number | null
  /** The group the person put this project in; null in none. Older hosts, which keep no groups, send none. */
  group?: ProjectGroup | null
  /** Messages wait in a paused queue, so nothing continues until the person says. */
  queueHeld?: boolean
  /**
   * The thread's main agent session: its settings, and how far its transcript is (`cursor` is what `agent.changes`
   * counts by, `lastSeq` its last event), so a client reads only the transcripts that changed since it last did. Only
   * the task list sets it; null before an agent starts, absent from older hosts.
   */
  mainSession?: { id: string; settings: AgentSettings; cursor: number; lastSeq: number } | null
  /** The person's Stop is what paused it. */
  queueStopped?: boolean
  /** Latest root execution outcome. */
  executionState?: AgentSessionState
  /** When the turn the main agent is working on began, while it works; the list's timer reads from it. */
  turnStartedAt?: number | null
  /** What that turn has waited out, which its clock leaves out; absent from hosts before it was recorded. */
  turnPaused?: import('./agent').TurnPaused | null
  /**
   * What sets the wait until `waitingUntil` apart from a usage limit the thread goes on after: with `stops`, auto-resume
   * is off, so once the limit resets it goes on only when the person says so; with `network`, the connection to the
   * provider dropped and is tried again then.
   */
  waitingWhy?: 'stops' | 'network'
  /** The routine whose run created this thread. Null for every other thread. */
  routineId?: string | null
  /**
   * Standing instructions: a chat in the app has none or some, and a thread it started says it got them. Absent for
   * every other thread, and from a host that has no such instructions.
   */
  instructions?: 'none' | 'set' | 'started'
  /**
   * How many repositories and folders the person gave a chat in the app as context. Absent for every other thread, and
   * from a host that has no such context.
   */
  contextItems?: number
  /** What that context holds, for lists that put it first. Absent where `contextItems` is, and from an older host. */
  context?: TaskContext
  /**
   * A pause holds this thread. A chat in the app says false while it is not paused; absent from every other thread that
   * runs, and from a host that cannot pause.
   */
  paused?: boolean
  /** The channel this thread belongs to: a conversation's own, or a **Can ask** sender's; absent for every other thread. */
  channel?: TaskChannel
  /**
   * Who started this thread, when an agent, a continuation or a terminal did: the starting thread, or null when it
   * has none here. Absent for threads a person started.
   */
  startedFrom?: ThreadOrigin | null
  /**
   * Threads that did not start this one and still get its reports: ones awaiting a reply to a message, and ones the
   * person asked to follow it. Absent when there are none.
   */
  followedBy?: { taskId: string; title: string }[]
  /**
   * The thread this one reports its outcome to (the chat or thread that started or follows it), while that one is still
   * live to take the report. Its finish and failure reach the person through that chat, not on their own. Absent
   * otherwise.
   */
  reportsTo?: string
  /**
   * Ids of the threads this one's agent started on other hosts, as those hosts know them, so a list showing several
   * hosts keeps them under this thread. Absent when there are none.
   */
  startedElsewhere?: string[]
  /** The pull request for the thread's branch, from the host's last look; absent when there is none or it is unknown. */
  pullRequest?: import('./forge').TaskPullRequest | null
  /**
   * Where the thread's work lands: its worktree's branch, or the branch its project's checkout has out. Only the task
   * list sets it; null when there is none (no project, a plain folder, detached).
   */
  branch?: string | null
  /**
   * A chat's latest message as one short line, for its row in the Chats section. Only the task list sets it, and only
   * on chats; absent from older hosts and null before the first message.
   */
  lastMessagePreview?: import('../chat/lastMessagePreview').LastMessagePreview | null
  /**
   * The threads this one waits on (those it started or asked whose report is still to come, and the one whose delivery
   * it waits for), with their titles and where they stand, so its row names them. Only the task list sets it, empty
   * when it waits on none.
   */
  waitingOn?: import('../chat/waitedThreads').WaitedThread[]
}

/** A linked channel by its id on the thread's host and the name it had then, such as "Telegram @ramu_bot". */
export interface TaskChannel {
  id: string
  name: string
  /**
   * The owner's direct-message thread with the app, kept while the app is linked: it can't be done, archived or
   * deleted, and `/clear` starts it over. A group's, Slack thread's or forum topic's thread is an ordinary one.
   */
  kept?: true
  /** A chat with Ramu inside the app rather than in a chat app (`IN_APP_CHAT_ID`); nothing is sent anywhere. */
  inApp?: true
  /** On a **Can ask** sender's thread: the thread of the conversation they write in, which it is listed beside. */
  beside?: string
  /** The thread answers someone who may only ask, so it runs only on `ASKER_PROVIDERS`. */
  asks?: true
}

export interface ThreadOrigin {
  groupId: string
  taskId: string | null
  title: string | null
  /** The other host whose agent started this thread; `title` then names its thread there. Absent for local origins. */
  host?: string | null
}

export type BindingSetupState = 'ready' | 'pending' | 'failed'

/** Task + repository + mode + the working directory every surface must use. */
export interface RepositoryBinding {
  /** A plain folder supports files and terminals, without Git controls. */
  folderOnly?: boolean
  /** A project folder that is not a Git repository yet; Source Control offers to initialize it. */
  notGit?: boolean
  taskId: string
  repoId: string
  repoName: string
  mode: CheckoutMode
  /** Canonical working directory: the repo root (current) or the task worktree. */
  cwd: string
  /** Task branch for worktree bindings; null for current-checkout bindings. */
  taskBranch: string | null
  /**
   * The branch a current-checkout binding has checked out now, so lists can say where a thread's work lands; null when
   * detached. Only the task's bindings list sets it.
   */
  checkedOut?: string | null
  baseRef: string | null
  setupState: BindingSetupState
  setupError: string | null
}

export interface WorktreePlanEntry {
  baseOid?: string

  repoId: string
  repoName: string
  baseRef: string
  taskBranch: string
  path: string
}

export interface CreateTaskInput {
  requestId?: string
  branchPrefix?: string
  branchNaming?: BranchNamingIntent
  branchChoice?: BranchChoice
  /**
   * Start from this branch on the remote, fetched first, instead of the repository's current branch; a full local ref
   * (`refs/heads/…`) starts from that local branch as it is.
   */
  baseBranch?: string

  /**
   * Work on an existing branch instead of a new one, in a new worktree: a pull request's head. `fetchRef` names the
   * remote ref to fetch when the branch is not on the remote under its own name (a pull request from a fork).
   */
  checkout?: { repoId: string; branch: string; fetchRef?: string }
  /** Reuse an isolated workspace instead of creating new worktrees. */
  workspaceId?: string
  projectId: string
  title: string
  mode: CheckoutMode
  /** The model and login the thread will run on, which a branch named Same as thread is named with. */
  threadModel?: WorkModel
}

export interface DirEntry {
  name: string
  /** Path relative to the binding cwd, POSIX separators. */
  path: string
  kind: 'file' | 'dir'
}

/** One item of a copy between hosts. `path` starts with the chosen item's own name and uses POSIX separators. */
export interface TransferEntry {
  /** Which chosen item this belongs to, in the order they were chosen. */
  root: number
  path: string
  kind: 'file' | 'dir' | 'link'
  size: number
  /** Permission bits, so scripts stay executable. */
  mode: number
  /** A link's target, recreated as written. */
  target?: string
}

export interface TransferManifest {
  entries: TransferEntry[]
  bytes: number
}

/** Up to `MEDIA_CHUNK_BYTES` of a file from `offset`, base64; an empty `data` means the end. */
export interface MediaChunk {
  data: string
  /** The whole file's size, so a reader knows when it has everything and can show progress. */
  size: number
  /** When the file last changed (ms), so a copy made earlier can be told from a newer file. An older host leaves it out. */
  modifiedAt?: number
}

/** Up to one chunk of a file, base64-encoded and gzipped when that made it meaningfully smaller. */
export interface TransferChunk {
  data: string
  gzip: boolean
  /** Bytes of the file this chunk covers, before compression. */
  bytes: number
}

/**
 * What a copy reads from: items as a thread on that host shows them (in its folders, or outside them as
 * `HOST_FILES_REPO`), or absolute paths on that host (a desktop drop).
 */
export type TransferSource = { taskId: string; repoId: string; paths: string[] } | { paths: string[] }

/** Where a copy lands: a folder of a project, or that host's Downloads folder. */
export type TransferTarget = { taskId: string; repoId: string; dir: string } | { downloads: true }

export interface FileContent {
  content: string
  /** sha256 of the bytes on disk when read; used to refuse silent overwrites. */
  hash: string
}

/** Editor settings resolved from .editorconfig; anything the files do not set is left out. */
export interface EditorConfigProps {
  indentStyle?: 'space' | 'tab'
  indentSize?: number | 'tab'
  tabWidth?: number
  endOfLine?: 'lf' | 'crlf'
  insertFinalNewline?: boolean
  trimTrailingWhitespace?: boolean
}

export type SaveResult = { ok: true; hash: string } | { ok: false; reason: 'changed-on-disk'; diskHash: string }

/** Internal scope ID; omitted from the user project list. */
export const NO_PROJECT = 'no-project'
/** New thread's Auto choice: no project yet; the first prompt picks one. Never stored on a thread. */
export const AUTO_PROJECT = 'auto-project'
/** A skill a thread can use; its `SkillHelper` fields say how it runs when a message names it with `@name`. */
export interface SkillInfo extends SkillHelper {
  name: string
  description: string
  path: string
  /** Written by Ramu from the person's own threads, not installed or authored. */
  learned?: true
}
export interface FileContext {
  repoId: string
  path: string
  content?: string
  /** Other open tabs are references; their content is fetched only when the agent needs it. */
  referenceOnly?: boolean
  selection?: {
    startLine: number
    startColumn: number
    endLine: number
    endColumn: number
    side?: 'original' | 'modified'
  }
  diff?: { staged: boolean | 'all'; oid?: string; stash?: boolean }
  source: 'tab' | 'mention'
}

/** A chore step the host can undo: files moved to the trash, or originals copied before a change. */
export interface ChoreStep {
  id: string
  taskId: string
  at: number
  /** Why the agent took the step, in its words. */
  why: string
  kind: 'trash' | 'backup'
  /** How many files or folders the step holds. */
  count: number
  undone: boolean
}
