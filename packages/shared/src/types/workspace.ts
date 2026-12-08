import type { BranchChoice, BranchNamingIntent } from '../workspaceDefaults'
import type { ChatGoal } from './goal'
import type { WorkModel } from '../providers/workModel'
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
export type FolderInspection =
  | { kind: 'repo'; root: string; name: string }
  | { kind: 'workspace'; root: string; name: string; repos: string[] }
  | { kind: 'none'; root: string }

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
}

/** A project-level chat. */
/** What a list needs of a goal: its state and objective, not its evidence or transcript. */
export interface TaskGoalSummary {
  status: Exclude<ChatGoal['status'], 'completed'>
  pausedBy?: ChatGoal['pausedBy']
  objective: string
  /** The main session that owns the goal, so a list can open it exactly. */
  sessionId?: string
  /** A completion claim is waiting for, or running, the verification command. */
  verifying?: boolean
  verificationFailed?: boolean
  reason?: string
}

export type TitleSource = 'prompt' | 'ai' | 'provider' | 'manual'

/**
 * A thread whose agent has not started yet: it waits for room on its host or for the thread it starts after. Its brief
 * and settings can still change, and messages sent meanwhile wait with it; its agent reads them with the brief.
 */
export interface ParkedThread {
  prompt: string
  settings: AgentSettings
  /** Messages it reads after its brief, oldest first. `from` names the thread whose agent sent one; the person's have none. */
  messages: { text: string; at: number; from?: string }[]
  /** Room on its host, with its place in line while it is in line, or the thread it starts after. */
  waiting: { kind: 'room'; position?: number } | { kind: 'thread'; taskId: string; title: string }
}

/**
 * What a thread waits for on its host before it goes on by itself: its turn on the main display or one app, with its
 * place in line (the thread using it is number 1), or room on a host under pressure to start or take its next turn.
 */
export type ThreadHold =
  | { kind: 'screen'; position: number }
  | { kind: 'app'; app: string; position: number }
  /**
   * `next`: the thread already ran and its next turn (a goal's continuation) waits, rather than its start. `why`,
   * `position`, `running` and `limit` say why it waits and where it is in line; an older host leaves them out.
   */
  | {
      kind: 'room'
      host: 'mac' | 'computer'
      next?: boolean
      position?: number
      /** As many agents run as may, or the host is low on memory, its processor is saturated or its disk nearly full. */
      why?: 'agents' | 'memory' | 'processor' | 'disk'
      running?: number
      limit?: number
    }
  /**
   * Heavy commands of this thread (installs, test suites, builds) waiting for room on the host, first in line first.
   * `ahead` counts the heavy commands of any thread before each; `running` of `limit` run now.
   */
  | {
      kind: 'command'
      commands: QueuedCommand[]
      running: number
      limit: number
    }

/** One heavy command waiting its turn. `toolUseId` is the agent's call that runs it, when the provider names one. */
export interface QueuedCommand {
  id: string
  command: string
  ahead: number
  toolUseId?: string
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
  /** Latest of creation and the newest agent session start. */
  lastActiveAt: number
  /** Set while every provider is at its usage limit: when Ramu next tries to continue the chat on its own. */
  waitingUntil?: number | null
  /** What the thread waits for on its host right now; absent or null when nothing holds it. */
  hold?: ThreadHold | null
  /** Its place in the repository's line to deliver; absent or null when it is not in line. */
  delivery?: import('../ship').DeliveryPlace | null
  /** Its last delivery went back to it on a conflict or a failing check; cleared when it joins the line again. */
  deliveryReturn?: import('../ship').DeliveryReturn | null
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
  /** Unresolved requests from main sessions, including forwarded helper input. */
  inputSummary?: ThreadInputSummary | null
  /** Independent helper work after the parent goes idle. Null means none. */
  helperSummary?: ThreadHelperSummary | null
  /**
   * When the host read this task, never moving backwards. A client keeps the newer of two reads of the same task, so a
   * late response cannot bring back stopped or completed work..
   */
  snapshotAt?: number
  /** Latest root execution outcome. */
  executionState?: AgentSessionState
  /** When the turn the main agent is working on began, while it works; the list's "Working for" reads from it. */
  turnStartedAt?: number | null
  /** This host's Ramu chat or one of its topics, which are not listed with threads. */
  kind?: 'ramu-chat' | null
  /** The topic this thread works in, or for a topic's own chat the topic itself; absent for the main chat's threads. */
  topic?: TaskTopic
  /** The routine whose run created this thread. Null for every other thread. */
  routineId?: string | null
  /** The channel whose **Can ask** sender asked for this thread; absent for every other thread. */
  channel?: TaskChannel
  /**
   * Who started this thread, when an agent, a continuation or a terminal did: the starting thread, or null when it
   * has none here. Absent for threads a person started.
   */
  startedFrom?: ThreadOrigin | null
  /**
   * Ramu's chat or its topics following this thread after messaging it, though they did not start it: its reports go to
   * them too. Absent when none follows it.
   */
  followedBy?: { taskId: string; title: string }[]
  /** Ramu's chat or a topic: the follow-ups it waits on, oldest first; empty when it waits on none. */
  followUps?: ChatFollowUp[]
  /**
   * The thread this one reports its outcome to (the chat or thread that started or follows it), while that one is still
   * live to take the report. Its finish and failure reach the person through that chat, not on their own. Absent
   * otherwise.
   */
  reportsTo?: string
  /** The pull request for the thread's branch, from the host's last look; absent when there is none or it is unknown. */
  pullRequest?: import('./forge').TaskPullRequest | null
  /**
   * Where the thread's work lands: its worktree's branch, or the branch its project's checkout has out. Only the task
   * list sets it; null when there is none (no project, a plain folder, detached).
   */
  branch?: string | null
}

/**
 * A note Ramu's chat (or a topic) left itself for when each of `threadIds` has sent its final report; the report that
 * completes the set carries it, waking the chat once. `reported` lists the threads that already have.
 */
export interface ChatFollowUp {
  id: string
  note: string
  threadIds: string[]
  reported: string[]
  createdAt: number
}

/** A topic by its id on the thread's host and its title. */
export interface TaskTopic {
  id: string
  title: string
}

/** A project a topic is about: one on this host, or on a linked host it names. */
export interface TopicProject {
  id: string
  name: string
  host?: string
}

/** A chat-app conversation bound to a topic: a thread or forum topic Ramu opened, or a whole group. */
export interface TopicChannelBinding {
  channelId: string
  conversationId: string
  /** The thread or forum topic inside the conversation; empty for a whole group. */
  thread: string
  /** The group's or thread's name, as the chat app gave it. */
  name: string
  /** Where the person opens it, when the app gives a link. */
  link?: string
}

/**
 * A topic chat beside Ramu's chat on one host: a chat with all of Ramu's chat abilities whose context is its topic and
 * projects, and which lists and reports on its own threads only.
 */
export interface RamuTopic {
  id: string
  /** Its own chat, made like Ramu's chat. */
  taskId: string
  title: string
  projects: TopicProject[]
  createdAt: number
  closedAt: number | null
  /** The threads it started or that were moved into it. */
  threadIds: string[]
  /** Chat-app conversations whose owner messages go to it. */
  channels: TopicChannelBinding[]
  /** What its chat is told about the subject, beside the title and projects; its first project is its default. */
  instructions?: string
  /** A short emoji or symbol shown beside its title. */
  icon?: string
  /** The model its chat runs on; absent runs on the main chat's. */
  model?: TopicModel
  /** The folder the person put it in, in Ramu's list; absent leaves it at the top level. */
  folderId?: string
}

/** A folder in Ramu's list that holds topics the person dragged or put there; it has no chat of its own. */
export interface TopicFolder {
  id: string
  title: string
}

/**
 * How the person arranged Ramu's list: folders in order, and topics in order with the folder each is in. Topics left
 * out keep their place; their order and folder are unchanged.
 */
export interface TopicLayout {
  folderIds: string[]
  topics: { id: string; folderId: string | null }[]
}

/** A topic's own model: a provider and a model of it (empty for the provider's default). */
export interface TopicModel {
  provider: import('./agent').AgentProvider
  model: string
}

/** Bounds of a topic's settings, checked by the host and the settings sheet alike. */
export const TOPIC_INSTRUCTIONS_MAX = 4000
export const TOPIC_ICON_MAX = 8

/** A linked channel by its id on the thread's host and the name it had then, such as "Telegram @ramu_bot". */
export interface TaskChannel {
  id: string
  name: string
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

/** Up to one chunk of a file, base64-encoded and gzipped when that made it meaningfully smaller. */
export interface TransferChunk {
  data: string
  gzip: boolean
  /** Bytes of the file this chunk covers, before compression. */
  bytes: number
}

/** What a copy reads from: items in a project on that host, or absolute paths on that host (a desktop drop). */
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
export interface SkillInfo {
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

/** This host's Ramu chat: its thread and the Ramu folder it works in. */
export interface RamuChatInfo {
  taskId: string
  folder: string
  /** The name the person gave the main chat; absent while it has its default name. */
  name?: string
}

/** What clearing a chat did: nothing when it had no conversation yet, else the archived thread that keeps it. */
export type RamuChatCleared = { cleared: false } | { cleared: true; archiveTaskId: string }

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
