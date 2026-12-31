import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
// Project / task / binding model. Every surface (editor, diff, terminal, agent)
// takes its working directory from a RepositoryBinding, never from the repo root.
import type { ArchivedBy } from '@ramu/shared/archivedThreads'
import { visibleReply } from '@ramu/shared/chat/visibleReply'
import { branchForTitle, validBranchName, type BranchChoice } from '@ramu/shared/workspaceDefaults'
import { hostDisks } from '../background/disks'
import { StaleRead } from '../background/staleRead'
import { forgetReadOnly } from '../agent/readOnlyThreads'
import { scopeKey } from '../background/threadScopes'
import {
  askerThreadKey,
  channelThreadKey,
  conversationThreadKey,
  isConversationThread,
  isInAppChat,
  keptThreadKey,
} from './channelThreads'
import { heldTasks, pauseExemptKey, pauseKey } from './chatPause'
import { chatContextKey, contextRemovedKey, contextSuggestedKey } from './chatContext'
import { projectNamingKey } from './projectNaming'
import { chatInstructionsKey, threadInstructionsKey, toldInstructionsKey } from './chatInstructions'
import { ChoreTrash } from '../background/choreTrash'
import { Scratchpads } from './scratchpad'
import { DEFAULT_SCRATCHPAD_CAP_MB, SCRATCHPAD_REPO, scratchpadThreadOf } from '@ramu/shared/workspace/scratchpad'
import {
  allocateFolder,
  driveAway,
  folderIdentity,
  folderNamingKey,
  ramuFolder,
  removeIfEmpty,
  threadFolderKey,
  type FolderNaming,
} from './ramuFolder'
import {
  claimOn,
  folderClaims,
  inRamuFolder,
  measureFolder,
  removeEmptyTree,
  unlinkedFolders,
  unlinkedStays,
  type UnlinkedFolder,
} from './projectFolder'
import { foldersInUse } from '../background/worktreeOwners'
import type { FolderChoice, FolderOutcome, ProjectFolder } from '@ramu/shared/projectFolder'
import { KeyedLock } from '../ipc/keyedLock'
import { eachLimited } from '../eachLimited'
import { randomUUID } from 'node:crypto'
import { clipText, cleanLabel } from '@ramu/shared/text'
import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { access, mkdir, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import type { Db } from '../db'
import type { SettingsStore } from '../settings/settingsStore'
import { loadProjectConfig } from './projectConfig'
import { skillExportRoot } from './threadFolder'
import { claimOf, ownerName, writeOwner, type Claim } from './ownership'
import { adminDir, removeWorktree } from './worktreeRemoval'
import { restoreWorktrees, type RestoredWorktree } from './worktreeRestore'
import { statDevice, WorktreeRoots } from './worktreeRoots'
import * as gitCli from './git'
import { NO_PROJECT, type ProjectGroup, type ThreadFolder } from '@ramu/shared/types'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
import { folderCtx, folderCtxChat, isFolderCtx } from '@ramu/shared/workspace/folderContext'
import { folderName, isSystemFolder } from '@ramu/shared/workspace/hostFolders'
import type { OwnFolder } from '@ramu/shared/workspace/projectPlace'
import { bodiesOf } from '../agent/eventBodies'
import type {
  AgentScope,
  BindingSetupState,
  CheckoutMode,
  CreateTaskInput,
  FolderInspection,
  Project,
  Repository,
  RepositoryBinding,
  Task,
  TaskChannel,
  TaskContext,
  TaskStatus,
  TaskUiState,
  ThreadOrigin,
  WorktreePlanEntry,
  WorktreeWorkspace,
} from '@ramu/shared/types'

interface BindingRow {
  task_id: string
  repo_id: string
  repo_name: string
  mode: CheckoutMode
  cwd: string
  task_branch: string | null
  base_ref: string | null
  setup_state: BindingSetupState
  setup_error: string | null
}

/**
 * Whether a starting or following thread still takes its threads' reports, as the host's report loop decides: not once
 * stopped or failed, and after a restart only a chat app conversation's thread, which lives on to keep track of its threads.
 */
const takesReports = (state: string, taskId: string) => `(${state} NOT IN ('stopped', 'failed')
  AND (${state} != 'restored'
    OR EXISTS (SELECT 1 FROM app_state a WHERE a.key = 'channel-conversation-thread:' || ${taskId})))`

/**
 * Where the person dragged a thread in their own order. Kept beside the tables rather than in a new column, so a Ramu
 * from before manual sorting still opens the profile, and the order is there again on the way back.
 */
const PLACE_KEY = 'thread-place:'
/** The group the person put a project in, kept as its place is and for the same reason. */
const GROUP_KEY = 'project-group:'

// An asker's thread names the thread of the conversation it is listed beside, which can start after it.
const CHANNEL = `(SELECT json_patch(CASE WHEN json_extract(a.value, '$.asksIn') IS NULL THEN a.value
      ELSE json_patch(json_remove(a.value, '$.asksIn'), json_object('beside',
        (SELECT json_extract(c.value, '$') FROM app_state c
          WHERE c.key = 'channel-conversation:' || json_extract(a.value, '$.asksIn')))) END,
      CASE WHEN EXISTS (SELECT 1 FROM app_state r WHERE r.key = 'read-only-thread:' || t.id) THEN '{"asks":true}' ELSE '{}' END)
    FROM app_state a WHERE a.key = 'channel-thread:' || t.id) AS channel`

const STARTED_FROM = `(SELECT json_object('groupId', l.group_id, 'taskId', l.source_task_id, 'title', COALESCE(st.title, l.source_title),
      'host', l.source_host)
    FROM thread_links l LEFT JOIN tasks st ON st.id = l.source_task_id WHERE l.target_task_id = t.id
      -- A thread started with nothing to report back to (depth 0, no source) counts as the person's own.
      AND (l.source_task_id IS NOT NULL OR l.source_title IS NOT NULL OR l.source_host IS NOT NULL OR l.depth > 0)) AS startedFrom`

const REPORTS_AND_AWAY = `COALESCE(
    (SELECT l.source_task_id FROM thread_links l JOIN agent_sessions ls ON ls.id = l.source_session_id
      -- A thread parked until there is room or another thread lands reports once it starts, so it lists under its
      -- chat from the moment it is made rather than appearing there only when its agent begins.
      WHERE l.target_task_id = t.id
        AND (l.target_session_id IS NOT NULL OR EXISTS (SELECT 1 FROM app_state p WHERE p.key = 'room-start:' || t.id))
        AND ${takesReports('ls.state', 'l.source_task_id')}),
    (SELECT f.follower_task_id FROM thread_followers f WHERE f.target_task_id = t.id
      AND ${takesReports(
        `(SELECT fs.state FROM agent_sessions fs WHERE fs.task_id = f.follower_task_id AND fs.parent_session_id IS NULL
        ORDER BY fs.created_at DESC, fs.rowid DESC LIMIT 1)`,
        'f.follower_task_id',
      )}
      ORDER BY f.created_at LIMIT 1)) AS reportsTo,
  (SELECT json_group_array(r.remote_task_id) FROM remote_threads r
    WHERE r.source_task_id = t.id AND r.state = 'started' AND r.remote_task_id IS NOT NULL) AS startedElsewhere`

const TASK_COLUMNS = `t.id, t.project_id AS projectId, t.title, t.title_generation_state AS titleGenerationState, t.title_source AS titleSource, t.mode, t.workspace_id AS workspaceId, t.status, t.created_at AS createdAt, t.pinned_at AS pinnedAt, t.done_at AS doneAt,
  (SELECT CAST(p.value AS INTEGER) FROM app_state p WHERE p.key = '${PLACE_KEY}' || t.id) AS position,
  (SELECT p.value FROM app_state p WHERE p.key = '${GROUP_KEY}' || t.id) AS "group",
  t.archived_at AS archivedAt, t.archived_by AS archivedBy,
  COALESCE((SELECT MAX((SELECT COALESCE(json_extract(e.event, '$.at'), s.created_at)
      FROM agent_events e INDEXED BY agent_events_activity WHERE e.session_id = s.id
      AND json_extract(e.event, '$.kind') IN ('user', 'result')
      AND json_extract(e.event, '$.steered') IS NULL
      AND json_extract(e.event, '$.agentId') IS NULL
      ORDER BY json_extract(e.event, '$.at') DESC LIMIT 1))
    FROM agent_sessions s WHERE s.task_id = t.id AND s.parent_session_id IS NULL), t.created_at) AS lastActiveAt,
  (SELECT MIN(w.retryAt) FROM (SELECT (SELECT json_extract(e.event, '$.retryAt') FROM agent_events e
      WHERE e.session_id = s.id AND json_extract(e.event, '$.kind') = 'provider-wait' ORDER BY e.seq DESC LIMIT 1) AS retryAt
    FROM agent_sessions s WHERE s.task_id = t.id AND s.parent_session_id IS NULL) w) AS waitingUntil,
  (SELECT json_extract(value, '$') FROM app_state WHERE key = 'branch-fallback:' || t.id) AS branchNamingFallback,
  EXISTS (SELECT 1 FROM bindings b JOIN created_branches c ON c.repo_id = b.repo_id AND c.name = b.task_branch
    WHERE b.task_id = t.workspace_id AND c.from_title = 1) AS branchFromTitle,
  (SELECT r.routine_id FROM routine_runs r WHERE r.task_id = t.id LIMIT 1) AS routineId,
  ${CHANNEL},
  EXISTS (SELECT 1 FROM app_state WHERE key = 'channel-kept-thread:' || t.id) AS kept,
  CASE
    WHEN EXISTS (SELECT 1 FROM app_state WHERE key = 'thread-instructions:' || t.id) THEN 'started'
    WHEN EXISTS (SELECT 1 FROM app_state WHERE key = 'channel-conversation-thread:' || t.id
        AND json_extract(value, '$.channelId') = '${IN_APP_CHAT_ID}')
      THEN CASE WHEN EXISTS (SELECT 1 FROM app_state WHERE key = 'chat-instructions:' || t.id) THEN 'set' ELSE 'none' END
  END AS instructions,
  CASE WHEN EXISTS (SELECT 1 FROM app_state WHERE key = 'channel-conversation-thread:' || t.id
      AND json_extract(value, '$.channelId') = '${IN_APP_CHAT_ID}')
    THEN COALESCE((SELECT json_array_length(value) FROM app_state WHERE key = 'chat-context:' || t.id), 0)
  END AS contextItems,
  CASE WHEN EXISTS (SELECT 1 FROM app_state WHERE key = 'channel-conversation-thread:' || t.id
      AND json_extract(value, '$.channelId') = '${IN_APP_CHAT_ID}')
    THEN json_object(
      'items', json(COALESCE((SELECT value FROM app_state WHERE key = 'chat-context:' || t.id), '[]')),
      'removed', json(COALESCE((SELECT value FROM app_state WHERE key = 'chat-context-removed:' || t.id), '[]')))
  END AS context,
  ${STARTED_FROM},
  (SELECT json_group_array(json_object('taskId', f.follower_task_id, 'title', ft.title))
    FROM thread_followers f JOIN tasks ft ON ft.id = f.follower_task_id WHERE f.target_task_id = t.id) AS followedBy,
  ${REPORTS_AND_AWAY}`

/** A project's Context as its list row carries it, each folder with the name its views open it by. */
function contextOf(taskId: string, text: string): TaskContext {
  const { items, removed } = JSON.parse(text) as { items: ChatContextItem[]; removed: string[] }
  return {
    items: items.map((item) => (item.kind === 'folder' ? { ...item, ctx: folderCtx(taskId, item.path) } : item)),
    removed,
  }
}

/**
 * SQLite returns the origin and the channel as JSON text; a thread nobody else started has no origin, a local origin
 * names no host, and only a channel's threads name a channel.
 */
function taskOf(
  row: Omit<Task, 'branchNamingFallback'> & {
    branchNamingFallback?: unknown
    startedFrom?: unknown
    channel?: unknown
    kept?: unknown
    followedBy?: unknown
    reportsTo?: unknown
    startedElsewhere?: unknown
    archivedBy?: unknown
    instructions?: unknown
    contextItems?: unknown
    context?: unknown
    branchFromTitle?: unknown
    group?: unknown
  },
): Task {
  const {
    startedFrom,
    channel,
    kept,
    followedBy,
    reportsTo,
    startedElsewhere,
    archivedBy,
    instructions,
    contextItems,
    context,
    group,
    ...rest
  } = row
  const elsewhere = typeof startedElsewhere === 'string' ? (JSON.parse(startedElsewhere) as string[]) : []
  const followers = typeof followedBy === 'string' ? (JSON.parse(followedBy) as Task['followedBy']) : undefined
  const task: Task = {
    ...rest,
    branchFromTitle: !!row.branchFromTitle,
    group: typeof group === 'string' ? (JSON.parse(group) as ProjectGroup) : null,
    // SQLite has no booleans, and an app refuses the whole thread list over a 1 in place of true.
    branchNamingFallback: !!row.branchNamingFallback,
    ...(typeof instructions === 'string' ? { instructions: instructions as Task['instructions'] } : {}),
    ...(typeof contextItems === 'number' ? { contextItems } : {}),
    ...(typeof context === 'string' ? { context: contextOf(row.id, context) } : {}),
    // Only a chat in the app is paused as a whole, so only it says that it is not.
    ...(instructions === 'none' || instructions === 'set' ? { paused: false } : {}),
    ...(followers?.length ? { followedBy: followers } : {}),
    archivedBy: typeof archivedBy === 'string' ? (JSON.parse(archivedBy) as ArchivedBy) : null,
    ...(typeof reportsTo === 'string' ? { reportsTo } : {}),
    ...(elsewhere.length ? { startedElsewhere: elsewhere } : {}),
    ...(typeof channel === 'string'
      ? { channel: { ...(JSON.parse(channel) as TaskChannel), ...(kept ? { kept: true as const } : {}) } }
      : {}),
  }
  if (typeof startedFrom !== 'string') return task
  const { host, ...origin } = JSON.parse(startedFrom) as ThreadOrigin
  return { ...task, startedFrom: host ? { ...origin, host } : origin }
}

export const PROJECT_PREFIX = 'project:'
export const WORKTREE_PREFIX = 'worktree:'
export const isWorktreeCtx = (ctx: string) => ctx.startsWith(WORKTREE_PREFIX)
export const isProjectCtx = (ctx: string) => ctx.startsWith(PROJECT_PREFIX)

const PROJECT_PARENT = 'project-parent'
/** What a deleted thread keeps of its last result, and how many deleted threads are remembered. */
const DELETED_RESULT_CHARS = 600
/** Repositories of one project fetched, planned or set up at once for a new thread. */
const REPOSITORY_SETUPS = 4
/** Checkouts whose HEAD is read at once for a list of worktrees. */
const HEAD_READS = 8
const DELETED_THREADS_KEPT = 5000
const USUAL_PROJECT_FOLDERS = ['Projects', 'Developer', 'Code', 'code', 'src', 'dev', 'repos', 'workspace'] as const
const pathExists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )
/** The bindings whose folder is still on disk. */
const onDisk = async <T extends { cwd: string }>(bindings: T[]) => {
  const present = await Promise.all(bindings.map((binding) => pathExists(binding.cwd)))
  return bindings.filter((_, index) => present[index])
}
const isDirectory = (path: string) => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}
function isWithin(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'task'
  )
}

type ProjectRow = Omit<Project, 'aliases' | 'description'> & { aliases: string; description: string }

/** Git refuses two branches that differ only in case here, or one named inside another. */
function branchClashes(branch: string, names: readonly string[]): boolean {
  const wanted = branch.toLowerCase()
  return names.some((other) => {
    const name = other.toLowerCase()
    return name === wanted || name.startsWith(`${wanted}/`) || wanted.startsWith(`${name}/`)
  })
}

function freeBranch(stem: string, names: readonly string[]): string {
  let branch = stem
  for (let n = 2; branchClashes(branch, names); n++) {
    if (n > 1000) throw new Error('No available worktree branch name')
    branch = `${stem}-${n}`
  }
  return branch
}

/** Aliases are stored as JSON; empty routing fields are left out. */
function projectOf(row: ProjectRow): Project {
  let aliases: string[] = []
  try {
    const parsed: unknown = JSON.parse(row.aliases)
    if (Array.isArray(parsed)) aliases = parsed.filter((alias): alias is string => typeof alias === 'string')
  } catch {
    // A damaged value only loses routing hints; the project itself is untouched.
  }
  const { aliases: _a, description, ...project } = row
  return { ...project, ...(aliases.length ? { aliases } : {}), ...(description ? { description } : {}) }
}

/** A repository's worktree in one isolated workspace, with the threads that work there. */
export interface RepositoryCopy {
  workspaceId: string
  name: string
  cwd: string
  /** Its worktree is not made yet. */
  pending: boolean
  /** The workspace holds no other repository. */
  only: boolean
  threads: { id: string; title: string }[]
}

/** Whether a worktree is still there: a folder Git no longer has as a checkout is only leftovers. */
export const copyOnDisk = (cwd: string) => existsSync(join(cwd, '.git'))

/** Names what still uses a repository, for a client that disconnects it without showing the threads first. */
export function repositoryInUse(repoName: string, uses: { name: string; threads: { title: string }[] }[]): string {
  const names = uses.flatMap((use) => (use.threads.length ? use.threads.map((thread) => thread.title) : [use.name]))
  const more = names.length > 5 ? ` and ${names.length - 5} more` : ''
  const listed = names.slice(0, 5).map((name) => `“${name}”`)
  return `Threads still have their own copy of ${repoName}: ${listed.join(', ')}${more}. Disconnect it from an up-to-date Ramu app, which can remove those copies and keep their branches.`
}

/** Why a chat is never given a project; older apps show it as the error of the action they tried. */
export const CHAT_PROJECT_REFUSAL =
  'A project is not moved into a repository. Start a thread in the repository instead.'

export class Workspace {
  settingsStore?: SettingsStore
  /** Told about each repository a project gains, so threads already working in its folder reach it too. */
  repositoryAdded?: (repo: Repository) => void
  private readonly allocation = new KeyedLock()
  private readonly owner: string
  private readonly skillExports: string | undefined
  /** Where chores and deleted threads with no project put files, so they can be undone. */
  readonly trash: ChoreTrash
  /** Each thread's scratch folder, beside the worktrees and outside every checkout. */
  readonly scratchpads: Scratchpads
  private readonly roots: WorktreeRoots
  constructor(
    readonly db: Db,
    /** Directory under which task-owned worktrees are created. */
    private readonly worktreesRoot: string,
    /** A project on another volume gets its worktrees on that volume, so dependencies link instead of copying. */
    worktreesByVolume = false,
    /** This copy's data folder, which names what it makes among other copies sharing `worktreesRoot`. */
    userData = '',
  ) {
    this.owner = ownerName(userData)
    this.skillExports = userData ? skillExportRoot(userData) : undefined
    this.trash = new ChoreTrash(db)
    this.roots = new WorktreeRoots(worktreesRoot, worktreesByVolume, (path) =>
      // A network drive whose server is gone would hold the whole service up.
      hostDisks.away(path) ? null : statDevice(path),
    )
    this.scratchpads = new Scratchpads(
      join(worktreesRoot, '..', 'scratch'),
      () =>
        this.getAppState<{ scratchpadCapMb?: number }>('app-preferences', {}).scratchpadCapMb ??
        DEFAULT_SCRATCHPAD_CAP_MB,
      this.owner,
    )
  }

  /** Whose a scratchpad folder is: by its mark, else by this copy's record of having deleted its thread. */
  scratchpadClaim(name: string): Claim {
    const marked = this.scratchpads.claim(name)
    if (marked !== 'unknown') return marked
    return this.deletedThread(name) ? 'mine' : 'unknown'
  }

  /** This copy's record of having deleted a thread; null when it has none, or let it go for newer ones. */
  deletedThread(taskId: string): { project: boolean } | null {
    const row = this.db.prepare('SELECT project_id AS projectId FROM deleted_threads WHERE task_id = ?').get(taskId) as
      { projectId: string } | undefined
    return row ? { project: row.projectId === NO_PROJECT } : null
  }

  /** Whose a worktree is: by the mark Git keeps with it, else by this copy having a worktree at that path. */
  async worktreeClaim(cwd: string): Promise<Claim> {
    const admin = await adminDir(cwd)
    const marked = admin ? claimOf(join(admin, 'ramu-owner'), this.owner) : 'unknown'
    if (marked !== 'unknown') return marked
    const real = await realpath(cwd).catch(() => cwd)
    const recorded = this.db
      .prepare("SELECT 1 FROM bindings WHERE mode = 'worktree' AND setup_state = 'ready' AND cwd IN (?, ?)")
      .get(cwd, real)
    return recorded ? 'mine' : 'unknown'
  }

  /**
   * Every folder where Deliver's lander kept its checkouts, one beside each worktrees folder. Nothing writes there any
   * more; Free up space lists what is left so it can be removed.
   */
  landerRoots(): string[] {
    return this.worktreeRoots().map((root) => join(dirname(root), 'landers'))
  }

  /** Every folder thread worktrees are made in: the default one and one per other volume holding a project. */
  worktreeRoots(): string[] {
    return this.roots.all(
      this.listProjects().flatMap((project) => this.listRepositories(project.id).map((repo) => repo.root)),
    )
  }

  // ---- Projects & repositories ----

  projectConfiguration(projectId: string) {
    return loadProjectConfig(this.getProject(projectId).root)
  }

  listProjects(): Project[] {
    return this.db
      .prepare(
        "SELECT id, name, root, created_at AS createdAt, aliases, description FROM projects WHERE id != 'no-project' ORDER BY position IS NULL, position, created_at",
      )
      .all()
      .map((row) => projectOf(row as unknown as ProjectRow))
  }

  /** Saves a drag-and-drop order. Ids not listed keep their relative order after the listed ones. */
  reorderProjects(ids: string[]): Project[] {
    const known = new Set(this.listProjects().map((project) => project.id))
    const update = this.db.prepare('UPDATE projects SET position = ? WHERE id = ?')
    this.db.exec('BEGIN')
    try {
      ids.filter((id) => known.has(id)).forEach((id, index) => update.run(index, id))
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return this.listProjects()
  }

  createProject(name: string, root: string | null = null): Project {
    const project: Project = { id: randomUUID(), name: cleanLabel(name), root, createdAt: Date.now() }
    if (!project.name) throw new Error('Repository name is required')
    this.db
      .prepare('INSERT INTO projects (id, name, root, created_at) VALUES (?, ?, ?, ?)')
      .run(project.id, project.name, project.root, project.createdAt)
    return project
  }

  /**
   * Where a new or cloned project goes: the folder the person last chose on this host, else the folder holding most of
   * their repositories, else a usual projects folder that exists, else `~/Projects`. Never the home folder itself.
   * `create` makes `~/Projects` when that is the answer, for a caller about to put a project there.
   */
  newProjectParent(create = false): string {
    const chosen = this.chosenProjectParent()
    if (chosen) return chosen
    const home = homedir()
    const counts = new Map<string, number>()
    for (const project of this.listProjects())
      for (const entry of this.listRepositories(project.id)) {
        const parent = dirname(entry.root)
        if (parent !== home && parent.startsWith(home + sep)) counts.set(parent, (counts.get(parent) ?? 0) + 1)
      }
    const busiest = [...counts].sort((a, b) => b[1] - a[1])[0]
    if (busiest) return busiest[0]
    for (const name of USUAL_PROJECT_FOLDERS) {
      const folder = join(home, name)
      if (isDirectory(folder)) return folder
    }
    const fallback = join(home, USUAL_PROJECT_FOLDERS[0])
    if (create) mkdirSync(fallback, { recursive: true })
    return fallback
  }

  /** The folder the person last put a new project in, while it still exists; shared by every device and the agents. */
  chosenProjectParent(): string | null {
    const saved = this.getAppState<string | null>(PROJECT_PARENT, null)
    return saved && isDirectory(saved) ? saved : null
  }

  rememberProjectParent(folder: string): void {
    this.setAppState(PROJECT_PARENT, folder)
  }

  /**
   * A No project thread joins a project at its current checkout. Current-checkout threads keep no bindings of their
   * own, so changing the project is the whole move; the caller moves the agent's session.
   */
  moveTaskToProject(taskId: string, projectId: string): Task {
    const task = this.getTask(taskId)
    if (isConversationThread(this.db, taskId)) throw new Error(CHAT_PROJECT_REFUSAL)
    if (task.projectId !== NO_PROJECT) throw new Error('Only a thread with no repository can move into a repository.')
    this.getProject(projectId)
    if (!this.listRepositories(projectId).length) throw new Error('This repository has no folder')
    this.db.prepare('UPDATE tasks SET project_id = ? WHERE id = ?').run(projectId, taskId)
    return this.getTask(taskId)
  }

  /**
   * Checks that a thread can work in `place`: a repository's own checkout, or one of its worktrees that is ready and
   * still on disk.
   */
  async checkPlace(place: ThreadFolder): Promise<void> {
    if (place.projectId === NO_PROJECT) throw new Error('Choose a repository or a folder.')
    this.getProject(place.projectId)
    let ctx = `${PROJECT_PREFIX}${place.projectId}`
    if (place.workspaceId) {
      if (this.getWorktreeWorkspace(place.workspaceId).projectId !== place.projectId)
        throw new Error('That worktree is not in this repository.')
      ctx = `${WORKTREE_PREFIX}${place.workspaceId}`
    }
    const bindings = this.listBindings(ctx)
    if (
      !bindings.length ||
      bindings.some((binding) => binding.setupState !== 'ready') ||
      (await onDisk(bindings)).length !== bindings.length
    )
      throw new Error('That folder is not there now.')
  }

  /**
   * Puts a thread in another folder and returns what its agent may reach there. Only the thread's own row changes: the
   * folder it leaves, a worktree included, stays as it is. The caller moves the agent's session.
   */
  placeTask(taskId: string, { projectId, workspaceId }: ThreadFolder): AgentScope {
    if (isConversationThread(this.db, taskId)) throw new Error(CHAT_PROJECT_REFUSAL)
    const before = this.getTask(taskId)
    const update = this.db.prepare('UPDATE tasks SET project_id = ?, workspace_id = ?, mode = ? WHERE id = ?')
    update.run(projectId, workspaceId ?? null, workspaceId ? 'worktree' : 'current', taskId)
    try {
      return this.agentScope(taskId)
    } catch (error) {
      update.run(before.projectId, before.workspaceId, before.mode, taskId)
      throw error
    }
  }

  /**
   * Puts a chat that was bound to a project back to no project. Only a chat whose thread has no worktree binding
   * qualifies; the caller checks that the project's checkout holds no changes and moves the agent's session.
   */
  returnTaskToChat(taskId: string): Task {
    const task = this.getTask(taskId)
    if (!isConversationThread(this.db, taskId))
      throw new Error('Only a project’s conversation can be made a project again.')
    if (task.projectId === NO_PROJECT) throw new Error('This is already a project.')
    if (this.listBindings(taskId).some((binding) => binding.mode === 'worktree'))
      throw new Error('This thread has a worktree, so it cannot become a project again.')
    this.db.prepare('UPDATE tasks SET project_id = ? WHERE id = ?').run(NO_PROJECT, taskId)
    return this.getTask(taskId)
  }

  /** Whether a folder is, or is inside, a Git repository. Reads only; changes nothing. */
  async inspectFolder(dir: string): Promise<FolderInspection> {
    const root = await realpath(dir)
    const top = await gitCli.topLevel(root).then(
      (p) => realpath(p),
      () => null,
    )
    return top ? { kind: 'repo', root: top, name: basename(top) } : { kind: 'none', root }
  }

  /** Adds one folder: the Git repository it is in, or the folder itself. Repositories inside it are not added with it. */
  async addProjectFromFolder(dir: string): Promise<{ project: Project; repositories: Repository[] }> {
    const found = await this.inspectFolder(dir)
    // An agent given a filesystem root or a system folder as its project would work across the whole computer.
    if (isSystemFolder(found.root, process.platform))
      throw new Error(`${found.root} is a system folder. Choose a folder inside it instead.`)
    const existing = this.listProjects().find((p) => p.root === found.root)
    if (existing) return { project: existing, repositories: this.listRepositories(existing.id) }
    // Not a Git repository: the folder itself becomes the project, and Changes offers to initialize it.
    const project = this.createProject(basename(found.root), found.root)
    const repository =
      found.kind === 'none'
        ? this.addFolderRepository(project.id, found.root)
        : await this.addRepository(project.id, found.root)
    return { project, repositories: [repository] }
  }

  /**
   * Where a task's agent runs. Worktree tasks use the task folder holding every worktree.
   * Current-checkout tasks use the project's workspace folder, or the first repository for a
   * single-repository project; repositories outside that folder are passed as extra directories.
   */
  agentScope(ctx: string): AgentScope {
    if (
      ctx === `${PROJECT_PREFIX}${NO_PROJECT}` ||
      (!isProjectCtx(ctx) && !isWorktreeCtx(ctx) && this.projectIdOf(ctx) === NO_PROJECT)
    ) {
      const cwd = realpathSync(this.noProjectFolder(ctx, true)!)
      return { cwd, additionalDirs: [], covers: [cwd] }
    }
    const bindings = this.listBindings(ctx)
    if (!bindings.length) throw new Error('This repository has no folder')
    const notReady = bindings.find((b) => b.setupState !== 'ready')
    if (notReady) throw new Error(`${notReady.repoName} worktree is not ready (${notReady.setupState})`)
    const covers = bindings.map((b) => b.cwd)
    let cwd: string
    if (bindings[0]!.mode === 'worktree') {
      const parents = new Set(covers.map((c) => dirname(c)))
      cwd = parents.size === 1 ? [...parents][0]! : covers[0]!
    } else {
      const root = this.getProject(this.projectIdOf(ctx)).root
      cwd = root && existsSync(root) ? root : covers[0]!
    }
    const additionalDirs = covers.filter((c) => !isWithin(cwd, c))
    return { cwd, additionalDirs, covers }
  }

  /**
   * Where a terminal opens in a context: where its agent works, except that a repository whose folder is gone is said
   * so instead of standing in another of its folders.
   */
  terminalFolder(ctx: string): string {
    const root =
      isProjectCtx(ctx) && this.projectIdOf(ctx) !== NO_PROJECT && this.getProject(this.projectIdOf(ctx)).root
    return root || this.agentScope(ctx).cwd
  }

  /**
   * Where a context works, for reading alone: a thread with no repository that has no folder yet gets none made, and is
   * read as the Ramu folder.
   */
  readScope(ctx: string): AgentScope {
    if (this.projectIdOf(ctx) !== NO_PROJECT || this.noProjectFolder(ctx, false)) return this.agentScope(ctx)
    const cwd = ramuFolder()
    return { cwd, additionalDirs: [], covers: [cwd] }
  }

  /** The folder a project stands for: the one it was added from, else its first repository's. */
  projectFolder(project: Pick<Project, 'id' | 'root'>): string | null {
    return project.root ?? this.listRepositories(project.id)[0]?.root ?? null
  }

  /** Projects as lists show them, each marked `reachable: false` while its folder is missing. */
  listProjectsWithReach(): Promise<Project[]> {
    return Promise.all(
      this.listProjects().map(async (project) => {
        const folder = this.projectFolder(project)
        return folder && !(await pathExists(folder)) ? { ...project, reachable: false as const } : project
      }),
    )
  }

  listRepositories(projectId: string): Repository[] {
    return this.db
      .prepare('SELECT id, project_id AS projectId, name, root FROM repositories WHERE project_id = ? ORDER BY name')
      .all(projectId) as unknown as Repository[]
  }

  getRepository(id: string): Repository {
    const repo = this.db
      .prepare('SELECT id, project_id AS projectId, name, root FROM repositories WHERE id = ?')
      .get(id) as unknown as Repository | undefined
    if (!repo) throw new Error(`Unknown repository ${id}`)
    return repo
  }

  /** Registers an existing repository. Reads Git metadata only; never mutates the checkout. */
  async addRepository(projectId: string, dir: string): Promise<Repository> {
    this.getProject(projectId)
    const root = await realpath(await gitCli.topLevel(await realpath(dir)))
    const existing = this.listRepositories(projectId)
    const dup = existing.find((r) => r.root === root)
    if (dup) return dup
    let name = basename(root)
    const names = new Set(existing.map((r) => r.name))
    for (let n = 2; names.has(name); n++) name = `${basename(root)}-${n}`
    const repo: Repository = { id: randomUUID(), projectId, name, root }
    this.db
      .prepare('INSERT INTO repositories (id, project_id, name, root) VALUES (?, ?, ?, ?)')
      .run(repo.id, projectId, name, root)
    this.repositoryAdded?.(repo)
    return repo
  }

  /**
   * Connects a repository to an entry that has none, for the apps up to 1.1.0-rc.8 that still offer it. An entry holds
   * one repository, so a second is refused; one that an older version gave several keeps them.
   */
  async connectRepository(projectId: string, dir: string): Promise<Repository> {
    const held = this.listRepositories(projectId)
    if (!held.length) return this.addRepository(projectId, dir)
    const { root } = await this.inspectFolder(dir)
    const same = held.find((repo) => repo.root === root)
    if (same) return same
    throw new Error(
      `${this.getProject(projectId).name} already has its repository. Add ${root} as a repository of its own, and start a project for work across both.`,
    )
  }

  /** Registers a plain folder as the project's only repository entry; it works as files and terminals until initialized. */
  private addFolderRepository(projectId: string, root: string): Repository {
    const repo: Repository = { id: randomUUID(), projectId, name: basename(root), root }
    this.db
      .prepare('INSERT INTO repositories (id, project_id, name, root) VALUES (?, ?, ?, ?)')
      .run(repo.id, projectId, repo.name, root)
    return repo
  }

  getProject(id: string): Project {
    const p = this.db
      .prepare('SELECT id, name, root, created_at AS createdAt, aliases, description FROM projects WHERE id = ?')
      .get(id) as unknown as ProjectRow | undefined
    if (!p) throw new Error(`Unknown repository ${id}`)
    return projectOf(p)
  }

  listWorkspaces(projectId?: string): WorktreeWorkspace[] {
    return projectId ? this.readWorkspaces('WHERE w.project_id = ?', projectId) : this.readWorkspaces('')
  }

  private readWorkspaces(where: string, ...values: string[]): WorktreeWorkspace[] {
    // A worktree's repositories share its branch name, so the first one set says it.
    const rows = this.db
      .prepare(
        `SELECT w.id, w.project_id AS projectId, w.name, w.created_at AS createdAt,
          (SELECT b.task_branch FROM bindings b WHERE b.task_id = w.id AND b.task_branch IS NOT NULL ORDER BY b.repo_id LIMIT 1) AS branch,
          EXISTS (SELECT 1 FROM bindings b JOIN created_branches c ON c.repo_id = b.repo_id AND c.name = b.task_branch
            WHERE b.task_id = w.id AND c.from_title = 1) AS branchFromTitle,
          (SELECT b.cwd FROM bindings b WHERE b.task_id = w.id AND b.mode = 'worktree' ORDER BY b.repo_id LIMIT 1) AS cwd,
          (SELECT COUNT(*) FROM bindings b WHERE b.task_id = w.id AND b.mode = 'worktree') AS checkouts
        FROM workspaces w ${where} ORDER BY w.created_at DESC`,
      )
      .all(...values) as unknown as (Omit<WorktreeWorkspace, 'branch' | 'branchFromTitle'> & {
      branch: string | null
      branchFromTitle: number
      cwd: string | null
      checkouts: number
    })[]
    // Each checkout is in the folder made for the worktree, under its repository's name (`planWorktrees`).
    return rows.map(({ branch, branchFromTitle, cwd, checkouts, ...row }) => ({
      ...row,
      ...(branch ? { branch, branchFromTitle: !!branchFromTitle } : {}),
      ...(cwd ? { path: checkouts > 1 ? dirname(cwd) : cwd, folder: basename(dirname(cwd)) } : {}),
    }))
  }

  /** The worktrees as their lists show them, each on the branch its checkout has out now rather than the one it began on. */
  async listWorktrees(): Promise<WorktreeWorkspace[]> {
    const worktrees = this.listWorkspaces()
    await eachLimited(worktrees, HEAD_READS, async (worktree) => {
      const cwd = this.listBindings(`${WORKTREE_PREFIX}${worktree.id}`).find((binding) => binding.taskBranch)?.cwd
      if (!cwd) return
      const branch = await gitCli.checkedOutBranch(cwd)
      if (branch) {
        if (branch !== worktree.branch) worktree.branchFromTitle = false
        worktree.branch = branch
      } else if (await gitCli.isDetached(cwd)) worktree.detached = true
    })
    return worktrees
  }

  getWorktreeWorkspace(id: string): WorktreeWorkspace {
    const workspace = this.readWorkspaces('WHERE w.id = ?', id)[0]
    if (!workspace) throw new Error('Unknown isolated workspace')
    return workspace
  }

  /** A shared display label only; thread titles, refs, bindings and paths retain their identities. */
  renameWorktreeWorkspace(id: string, name: string, before: string): WorktreeWorkspace {
    const label = cleanLabel(name)
    if (!label || label.length > 200) throw new Error('Workspace name must be between 1 and 200 characters')
    const workspace = this.getWorktreeWorkspace(id)
    if (workspace.name === label) return workspace
    const updated = this.db.prepare('UPDATE workspaces SET name = ? WHERE id = ? AND name = ?').run(label, id, before)
    if (!updated.changes) throw new Error('Workspace name changed elsewhere. Reopen the name editor to review it.')
    return { ...workspace, name: label }
  }

  /**
   * Removes an isolated workspace no thread uses any more: its worktrees, when they hold no uncommitted changes, and
   * its record. Branches are kept. One a thread still uses goes with that thread, through `deleteTask`.
   */
  async removeUnusedWorkspace(id: string): Promise<void> {
    this.getWorktreeWorkspace(id)
    const used = (this.db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ?').get(id) as { n: number }).n
    if (used) throw new Error('This isolated workspace is used by threads. Delete those threads to remove it.')
    const owned = await onDisk(
      this.listBindings(`${WORKTREE_PREFIX}${id}`).filter((binding) => binding.mode === 'worktree'),
    )
    const dirty: string[] = []
    for (const binding of owned) if ((await gitCli.status(binding.cwd)).entries.length) dirty.push(binding.repoName)
    if (dirty.length)
      throw new Error(
        `Not removed: ${dirty.join(', ')} ${dirty.length > 1 ? 'have' : 'has'} uncommitted changes in the worktree. Commit or discard them first.`,
      )
    for (const binding of owned) await this.removeCheckout(this.getRepository(binding.repoId).root, binding.cwd)
    this.forgetWorkspace(id)
  }

  /** Drops an isolated workspace's record; a thread still in it reads the project's checkout from then on. */
  private forgetWorkspace(id: string): void {
    this.db.exec('BEGIN')
    try {
      this.db.prepare("UPDATE tasks SET workspace_id = NULL, mode = 'current' WHERE workspace_id = ?").run(id)
      this.db.prepare('DELETE FROM bindings WHERE task_id = ?').run(id)
      this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM app_state WHERE key = ?').run(`ui:worktree:${id}`)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  /** Removes one of Ramu's worktrees so that a restart part way leaves nothing half removed. */
  removeCheckout(repoRoot: string, cwd: string, discardChanges = false): Promise<void> {
    return removeWorktree(repoRoot, cwd, {
      roots: this.worktreeRoots(),
      discardChanges,
      owner: this.owner,
      skillExports: this.skillExports,
    })
  }

  /**
   * A thread gives up its own worktrees: each clean one is removed with its branch (when main or the Git host has every
   * commit on it), and the thread then reads the project's checkout like a thread that never had one. A worktree with
   * changes, or one other threads share, stays as it is.
   */
  async releaseWorktrees(
    taskId: string,
    remove: (root: string, cwd: string, branch: string | null) => Promise<void>,
    /** Removes worktrees with changes too, once the caller has kept those changes elsewhere. */
    force = false,
  ): Promise<boolean> {
    const task = this.getTask(taskId)
    const workspaceId = task.workspaceId
    if (!workspaceId) return false
    const shared = (
      this.db
        .prepare('SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ? AND id != ?')
        .get(workspaceId, taskId) as { n: number }
    ).n
    if (shared) return false
    const owned = await onDisk(this.listBindings(taskId).filter((binding) => binding.mode === 'worktree'))
    if (!force) for (const binding of owned) if ((await gitCli.status(binding.cwd)).entries.length) return false
    for (const binding of owned) await remove(this.getRepository(binding.repoId).root, binding.cwd, binding.taskBranch)
    this.forgetWorkspace(workspaceId)
    return true
  }

  private missingWorktrees(ctx: string): RepositoryBinding[] {
    if (!this.workspaceIdOf(ctx)) return []
    return this.listBindings(ctx).filter(
      (binding) => binding.mode === 'worktree' && binding.setupState === 'ready' && !existsSync(binding.cwd),
    )
  }

  /** Whether a folder of the thread's own worktrees, already made once, is not on disk. */
  worktreeMissing(taskId: string): boolean {
    return this.missingWorktrees(taskId).length > 0
  }

  /**
   * Makes the missing worktrees of a thread or an isolated workspace again, on their own branches, and says which; an
   * empty list when none is missing. All of them or none: it throws with the reason in words, having changed nothing.
   */
  bringWorktreesBack(ctx: string): Promise<RestoredWorktree[]> {
    const workspaceId = this.workspaceIdOf(ctx)
    if (!workspaceId) return Promise.resolve([])
    return this.allocation.run(`setup:${workspaceId}`, () =>
      restoreWorktrees(
        this.missingWorktrees(ctx).map((binding) => ({
          repoName: binding.repoName,
          root: this.getRepository(binding.repoId).root,
          cwd: binding.cwd,
          branch: binding.taskBranch!,
        })),
        {
          // What Ramu kept of a removed folder is named after a thread that worked in it.
          names: (
            this.db.prepare('SELECT id FROM tasks WHERE workspace_id = ?').all(workspaceId) as { id: string }[]
          ).map((task) => task.id),
          roots: this.worktreeRoots(),
          owner: this.owner,
        },
      ),
    )
  }

  workspaceIdOf(ctx: string): string | null {
    return isWorktreeCtx(ctx)
      ? this.getWorktreeWorkspace(ctx.slice(WORKTREE_PREFIX.length)).id
      : isProjectCtx(ctx) || isFolderCtx(ctx)
        ? null
        : this.taskPlace(ctx).workspaceId
  }

  /** Where a thread belongs, alone: asked for every thread at once, and a whole thread takes a dozen reads. */
  private taskPlace(id: string): { projectId: string; workspaceId: string | null } {
    const row = this.db.prepare('SELECT project_id AS projectId, workspace_id AS workspaceId FROM tasks WHERE id = ?')
    const place = row.get(id) as { projectId: string; workspaceId: string | null } | undefined
    if (!place) throw new Error(`Unknown thread ${id}`)
    return place
  }

  // ---- Chats ----

  listTasks(projectId?: string): Task[] {
    const sql = `SELECT ${TASK_COLUMNS} FROM tasks t ${projectId ? 'WHERE project_id = ?' : ''} ORDER BY created_at`
    const stmt = this.db.prepare(sql)
    return this.withPause(((projectId ? stmt.all(projectId) : stmt.all()) as unknown as Task[]).map(taskOf))
  }

  /** Grows with every row this service writes, so a read made again can tell that nothing changed since. */
  writes(): number {
    return (this.db.prepare('SELECT total_changes() AS writes').get() as { writes: number }).writes
  }

  /** These threads as `listTasks` gives them, for a page of a long list. */
  tasksById(ids: readonly string[]): Task[] {
    const sql = `SELECT ${TASK_COLUMNS} FROM tasks t WHERE t.id IN (SELECT value FROM json_each(?)) ORDER BY created_at`
    return this.withPause((this.db.prepare(sql).all(JSON.stringify(ids)) as unknown as Task[]).map(taskOf))
  }

  /** The threads that are not archived and may work in this repository: in a worktree of it, or in its project's folders. */
  tasksOn(repoId: string): Task[] {
    const rows = this.db
      .prepare(
        `SELECT id FROM tasks WHERE status != 'archived' AND (
           (workspace_id IS NULL AND project_id = (SELECT project_id FROM repositories WHERE id = ?1))
           OR workspace_id IN (SELECT task_id FROM bindings WHERE repo_id = ?1))`,
      )
      .all(repoId) as { id: string }[]
    return rows.length ? this.tasksById(rows.map((row) => row.id)) : []
  }

  /** What decides which list each thread that is not archived is in, and when it was done: a fraction of `listTasks`. */
  listPlaces() {
    const sql = `SELECT t.id, t.project_id AS projectId, t.title, t.status, t.done_at AS doneAt, ${CHANNEL},
      ${STARTED_FROM}, ${REPORTS_AND_AWAY}
      FROM tasks t WHERE t.status != 'archived' ORDER BY created_at`
    type Place = Pick<
      Task,
      'id' | 'projectId' | 'title' | 'status' | 'doneAt' | 'channel' | 'startedFrom' | 'reportsTo' | 'startedElsewhere'
    >
    return (this.db.prepare(sql).all() as unknown as Task[]).map((row): Place => taskOf(row))
  }

  /**
   * Where each thread's work lands, for thread lists: a worktree thread's own branch, or the branch its project's
   * checkout has out. Several repositories go by the first in name order, as bindings do. Threads without a branch
   * (no project, a plain folder, a worktree still being set up) are absent.
   */
  private readonly branchReads = new Map<string, StaleRead<string | null>>()

  /**
   * A checkout's branch, for the thread list. It is read again each time, so a switch shows at once; but `git` can take
   * seconds on a busy host, and then the list gets the branch read last rather than wait.
   */
  private checkedOut(root: string): Promise<string | null> {
    let read = this.branchReads.get(root)
    if (!read) {
      read = new StaleRead(() => gitCli.checkedOutBranch(root), { freshMs: 0, lateMs: 250 })
      this.branchReads.set(root, read)
    }
    return read.get()
  }

  async threadBranches(tasks: Task[]): Promise<Map<string, string>> {
    const worktreeBranches = new Map<string, string>()
    const rows = this.db
      .prepare(
        `SELECT b.task_id AS workspaceId, b.task_branch AS branch FROM bindings b
         JOIN repositories r ON r.id = b.repo_id WHERE b.task_branch IS NOT NULL ORDER BY r.name`,
      )
      .all() as unknown as { workspaceId: string; branch: string }[]
    for (const row of rows)
      if (!worktreeBranches.has(row.workspaceId)) worktreeBranches.set(row.workspaceId, row.branch)
    const projectIds = [
      ...new Set(
        tasks.filter((task) => task.mode === 'current' && task.projectId !== NO_PROJECT).map((task) => task.projectId),
      ),
    ]
    const checkedOut = new Map(
      await Promise.all(
        projectIds.map(async (projectId) => {
          const first = this.listRepositories(projectId)[0]
          return [projectId, first ? await this.checkedOut(first.root) : null] as const
        }),
      ),
    )
    const branches = new Map<string, string>()
    for (const task of tasks) {
      const branch = task.workspaceId ? worktreeBranches.get(task.workspaceId) : checkedOut.get(task.projectId)
      if (branch) branches.set(task.id, branch)
    }
    return branches
  }

  /**
   * The open threads a chat started or follows since `since` (when it was last cleared), newest first, with the
   * branch each works on: what the chat's work note lists. Read from the task list's own tables, never transcripts.
   */
  chatWork(taskId: string, since: number, limit = 50): Task[] {
    return this.withPause(
      (
        this.db
          .prepare(
            `SELECT ${TASK_COLUMNS},
             (SELECT b.task_branch FROM bindings b WHERE b.task_id = t.workspace_id AND b.task_branch IS NOT NULL
               LIMIT 1) AS branch
           FROM tasks t WHERE t.status != 'archived' AND t.done_at IS NULL AND t.id IN (
             SELECT target_task_id FROM thread_links WHERE source_task_id = ? AND created_at >= ?
             UNION SELECT target_task_id FROM thread_followers WHERE follower_task_id = ? AND created_at >= ?)
           ORDER BY t.created_at DESC LIMIT ?`,
          )
          .all(taskId, since, taskId, since, limit) as unknown as Task[]
      ).map(taskOf),
    )
  }

  getTask(id: string): Task {
    const t = this.findTask(id)
    if (!t) throw new Error(`Unknown thread ${id}`)
    return t
  }

  /**
   * Every thread's own columns, without the activity and links `listTasks` works out per thread: for callers
   * that only match ids, titles, projects or status.
   */
  listTaskBasics(): Pick<Task, 'id' | 'projectId' | 'title' | 'mode' | 'workspaceId' | 'status'>[] {
    return this.db
      .prepare(
        'SELECT id, project_id AS projectId, title, mode, workspace_id AS workspaceId, status FROM tasks ORDER BY created_at',
      )
      .all() as unknown as Pick<Task, 'id' | 'projectId' | 'title' | 'mode' | 'workspaceId' | 'status'>[]
  }

  /** The thread, or null when there is none: one row, so a caller never reads the whole thread list to look one up. */
  findTask(id: string): Task | null {
    const t = this.db.prepare(`SELECT ${TASK_COLUMNS} FROM tasks t WHERE id = ?`).get(id) as unknown as Task | undefined
    return t ? this.withPause([taskOf(t)])[0]! : null
  }

  /** Marks what a pause holds; a chat says whether it is paused at all. */
  private withPause(tasks: Task[]): Task[] {
    const held = heldTasks(this.db)
    return held.size ? tasks.map((task) => (held.has(task.id) ? { ...task, paused: true } : task)) : tasks
  }

  /** Only the thread's status, for a check made often: a whole thread takes a dozen reads. Throws when there is none. */
  taskStatus(id: string): TaskStatus {
    const row = this.db.prepare('SELECT status FROM tasks WHERE id = ?').get(id) as { status: TaskStatus } | undefined
    if (!row) throw new Error(`Unknown thread ${id}`)
    return row.status
  }

  hasTask(id: string): boolean {
    return this.db.prepare('SELECT 1 FROM tasks WHERE id = ?').get(id) !== undefined
  }

  /** Whether a thread other than `taskId` works in the isolated workspace. */
  sharesWorkspace(workspaceId: string, taskId: string): boolean {
    return (
      this.db.prepare('SELECT 1 FROM tasks WHERE workspace_id = ? AND id != ? LIMIT 1').get(workspaceId, taskId) !==
      undefined
    )
  }

  setTaskStatus(id: string, status: TaskStatus): void {
    this.db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run(status, id)
  }

  renameTask(id: string, title: string): Task {
    const t = cleanLabel(title)
    if (!t) throw new Error('Thread title is required')
    this.getTask(id)
    this.db
      .prepare(
        "UPDATE tasks SET title = ?, title_source = 'manual', title_revision = title_revision + 1, title_generation_state = 'idle', title_needs_refinement = 0 WHERE id = ?",
      )
      .run(t, id)
    this.db.prepare('DELETE FROM task_title_jobs WHERE task_id = ?').run(id)
    this.db.prepare('DELETE FROM task_title_waits WHERE task_id = ?').run(id)
    this.titled?.(id, 'manual')
    return this.getTask(id)
  }

  /** Told after a thread's title changes, by the person (`manual`) or by naming (`generated`). Set by the host. */
  titled?: (taskId: string, kind: 'manual' | 'generated') => void
  /** A thread with no repository got its folder on disk, so views that found none read it again. */
  folderMade?: (taskId: string) => void

  /** Apply only to the captured revision; deliberate edits and newer requests always win. */
  setGeneratedTitle(
    id: string,
    title: string,
    force = false,
    revision?: number,
    needsRefinement = false,
    source: 'prompt' | 'ai' | 'provider' = 'ai',
  ): Task {
    this.getTask(id)
    const cleaned = cleanLabel(title)
    if (!cleaned) return this.getTask(id)
    const applied = this.db
      .prepare(
        `UPDATE tasks SET title = ?, title_source = ?, title_revision = title_revision + 1,
        title_generation_state = 'complete', title_needs_refinement = ?
        WHERE id = ? AND (title_source != 'manual' OR ?) AND (? IS NULL OR title_revision = ?)`,
      )
      .run(cleaned, source, needsRefinement ? 1 : 0, id, force ? 1 : 0, revision ?? null, revision ?? null).changes
    this.db
      .prepare(
        'DELETE FROM task_title_jobs WHERE task_id = ? AND revision < (SELECT title_revision FROM tasks WHERE id = ?)',
      )
      .run(id, id)
    this.db
      .prepare(
        'DELETE FROM task_title_waits WHERE task_id = ? AND revision < (SELECT title_revision FROM tasks WHERE id = ?)',
      )
      .run(id, id)
    if (applied) this.titled?.(id, 'generated')
    return this.getTask(id)
  }

  titleSource(id: string): 'prompt' | 'ai' | 'provider' | 'manual' {
    return (
      (
        this.db.prepare('SELECT title_source AS source FROM tasks WHERE id = ?').get(id) as
          { source: 'prompt' | 'ai' | 'provider' | 'manual' } | undefined
      )?.source ?? 'prompt'
    )
  }

  /** Puts back the name a thread had before an agent renamed it to `renamed`, and whether that name was automatic. */
  undoRename(id: string, before: string, source: ReturnType<Workspace['titleSource']>, renamed: string): Task {
    if (this.getTask(id).title !== renamed) throw new Error('It was renamed again since. Rename it from its menu.')
    return source === 'manual'
      ? this.renameTask(id, before)
      : this.setGeneratedTitle(id, before, true, undefined, false, source)
  }

  setPinned(id: string, pinned: boolean): Task {
    this.getTask(id)
    this.db.prepare('UPDATE tasks SET pinned_at = ? WHERE id = ?').run(pinned ? Date.now() : null, id)
    // It moves to another part of the list, where it arrives as a new row does.
    this.db.prepare('DELETE FROM app_state WHERE key = ?').run(PLACE_KEY + id)
    return this.getTask(id)
  }

  /** Saves where the person dragged threads; one deleted meanwhile is left out. */
  reorderTasks(places: readonly (readonly [string, number])[]): void {
    const save = this.db.prepare(
      'INSERT OR REPLACE INTO app_state (key, value) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM tasks WHERE id = ?)',
    )
    this.db.exec('BEGIN')
    try {
      for (const [id, place] of places) save.run(PLACE_KEY + id, JSON.stringify(place), id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Saves which group each project is in; one deleted meanwhile is left out. */
  groupTasks(groups: readonly (readonly [string, ProjectGroup | null])[]): void {
    const save = this.db.prepare(
      'INSERT OR REPLACE INTO app_state (key, value) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM tasks WHERE id = ?)',
    )
    const drop = this.db.prepare('DELETE FROM app_state WHERE key = ?')
    this.db.exec('BEGIN')
    try {
      for (const [id, group] of groups)
        if (group) save.run(GROUP_KEY + id, JSON.stringify(group), id)
        else drop.run(GROUP_KEY + id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  setDone(id: string, done: boolean): Task {
    this.getTask(id)
    if (done) this.keepConversation(id)
    this.db.prepare('UPDATE tasks SET done_at = ? WHERE id = ?').run(done ? Date.now() : null, id)
    return this.getTask(id)
  }

  /**
   * The owner's direct-message thread with a chat app lives as long as the app is linked: it is never done, archived or
   * deleted, and `/clear` starts it over instead.
   */
  private keepConversation(id: string): void {
    if (this.db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(keptThreadKey(id)))
      throw new Error(
        'This is your direct-message thread with a linked chat app, kept while the app is linked. Send /clear in it to start over.',
      )
  }

  /** Archiving hides a task; files, branches and worktrees stay exactly as they are. `by` says who archived it. */
  setArchived(id: string, archived: boolean, by: ArchivedBy = { kind: 'person' }): Task {
    if (archived) this.keepConversation(id)
    this.setTaskStatus(id, archived ? 'archived' : 'idle')
    this.db
      .prepare('UPDATE tasks SET archived_at = ?, archived_by = ? WHERE id = ?')
      .run(archived ? Date.now() : null, archived ? JSON.stringify(by) : null, id)
    return this.getTask(id)
  }

  /** A person has these threads on screen, on some device; cleanup counts a thread opened since it was done as wanted. */
  markOpened(ids: readonly string[], at = Date.now()): void {
    const update = this.db.prepare('UPDATE tasks SET opened_at = MAX(COALESCE(opened_at, 0), ?) WHERE id = ?')
    for (const id of new Set(ids)) update.run(at, id)
  }

  /** The thread's own latest message in its newest main session, by the kind index rather than its whole transcript. */
  lastReply(taskId: string): string | null {
    const row = this.db
      .prepare(
        `SELECT json_extract(e.event, '$.text') AS text FROM agent_events e
         WHERE e.session_id = (SELECT s.id FROM agent_sessions s WHERE s.task_id = ? AND s.parent_session_id IS NULL
             ORDER BY s.created_at DESC LIMIT 1)
           AND json_extract(e.event, '$.kind') = 'text' AND json_extract(e.event, '$.agentId') IS NULL
         ORDER BY e.seq DESC LIMIT 1`,
      )
      .get(taskId) as { text: string | null } | undefined
    return row?.text == null ? null : visibleReply(row.text)
  }

  /** When each thread's last result came, from its main sessions' result events. */
  lastResults(): Map<string, number> {
    const rows = this.db
      .prepare(
        `SELECT s.task_id AS taskId, MAX(json_extract(e.event, '$.at')) AS at
         FROM agent_sessions s JOIN agent_events e ON e.session_id = s.id
         WHERE s.parent_session_id IS NULL AND json_extract(e.event, '$.kind') = 'result'
         GROUP BY s.task_id`,
      )
      .all() as { taskId: string; at: number | null }[]
    return new Map(rows.flatMap((row) => (row.at ? [[row.taskId, row.at] as const] : [])))
  }

  /** When each thread was last opened and archived, for cleanup; null when it never was. */
  cleanupMarks(): Map<string, { openedAt: number | null; archivedAt: number | null }> {
    const rows = this.db.prepare('SELECT id, opened_at AS openedAt, archived_at AS archivedAt FROM tasks').all() as {
      id: string
      openedAt: number | null
      archivedAt: number | null
    }[]
    return new Map(rows.map(({ id, ...marks }) => [id, marks]))
  }

  /**
   * Deletes the task's record and transcripts. Repositories are never touched. With
   * removeWorktrees, task-owned worktrees are removed first, and only if they have no
   * uncommitted changes unless `discardChanges` says the person chose to lose them; their branches are kept. Callers
   * stop agents and terminals first. A small record (title, project, last result, `links`) stays for session search.
   * The thread's own folder goes to the trash unless `folder` keeps it; returns what became of it, null without one.
   */
  async deleteTask(
    id: string,
    removeWorktrees: boolean,
    options: { discardChanges?: boolean; links?: string[]; remember?: boolean; folder?: FolderChoice } = {},
  ): Promise<FolderOutcome | null> {
    const chat = this.getTask(id)
    this.keepConversation(id)
    const workspaceId = chat.workspaceId
    const shared = workspaceId
      ? (
          this.db
            .prepare('SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ? AND id != ?')
            .get(workspaceId, id) as { n: number }
        ).n
      : 0
    if (removeWorktrees && shared)
      throw new Error(
        'This isolated workspace is used by other threads. Delete only this thread or remove the other threads first.',
      )
    if (removeWorktrees) {
      const owned = await onDisk(this.listBindings(id).filter((b) => b.mode === 'worktree' && b.setupState === 'ready'))
      const dirty: string[] = []
      if (!options.discardChanges)
        for (const b of owned) if ((await gitCli.status(b.cwd)).entries.length) dirty.push(b.repoName)
      if (dirty.length) {
        throw new Error(
          `Not deleted: ${dirty.join(', ')} ${dirty.length > 1 ? 'have' : 'has'} uncommitted changes in the worktree. Commit or discard them first.`,
        )
      }
      for (const b of owned) await this.removeCheckout(this.getRepository(b.repoId).root, b.cwd, options.discardChanges)
    }
    // Before its records go: a folder of its own Context inside it keeps it too.
    const folder = await this.ownProjectFolder(id)
    const result = this.db
      .prepare(
        `SELECT json_extract(e.event, '$.text') AS text FROM agent_sessions s JOIN agent_events e ON e.session_id = s.id
         WHERE s.task_id = ? AND s.parent_session_id IS NULL AND json_extract(e.event, '$.kind') = 'result'
           AND json_extract(e.event, '$.isError') IS NOT 1
         ORDER BY json_extract(e.event, '$.at') DESC LIMIT 1`,
      )
      .get(id) as { text: string | null } | undefined
    const sessions = this.db.prepare('SELECT id FROM agent_sessions WHERE task_id = ?').all(id) as { id: string }[]
    this.db.exec('BEGIN')
    try {
      // A thread that only held a conversation for a while, given back since, leaves no record of its own.
      if (options.remember !== false)
        this.db
          .prepare(
            `INSERT OR REPLACE INTO deleted_threads (task_id, project_id, project_name, title, result, links, deleted_at)
           VALUES (?, ?, (SELECT name FROM projects WHERE id = ?), ?, ?, ?, ?)`,
          )
          .run(
            id,
            chat.projectId,
            chat.projectId,
            chat.title,
            result?.text ? clipText(result.text.trim(), DELETED_RESULT_CHARS) : null,
            JSON.stringify((options.links ?? []).slice(0, 10)),
            Date.now(),
          )
      // Only the newest records stay, so years of cleanup cannot grow the profile without end.
      this.db
        .prepare(
          'DELETE FROM deleted_threads WHERE task_id NOT IN (SELECT task_id FROM deleted_threads ORDER BY deleted_at DESC LIMIT ?)',
        )
        .run(DELETED_THREADS_KEPT)
      this.db
        .prepare('DELETE FROM agent_events WHERE session_id IN (SELECT id FROM agent_sessions WHERE task_id = ?)')
        .run(id)
      this.db.prepare('DELETE FROM agent_sessions WHERE task_id = ?').run(id)
      this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
      this.db
        .prepare('DELETE FROM app_state WHERE key IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          `branch-fallback:${id}`,
          `thread-subject:${id}`,
          scopeKey(id),
          `pull-request-review:${id}`,
          threadFolderKey(id),
          PLACE_KEY + id,
          GROUP_KEY + id,
          folderNamingKey(id),
          channelThreadKey(id),
          askerThreadKey(id),
          conversationThreadKey(id),
          chatInstructionsKey(id),
          chatContextKey(id),
          contextRemovedKey(id),
          contextSuggestedKey(id),
          projectNamingKey(id),
          threadInstructionsKey(id),
          toldInstructionsKey(id),
          pauseKey(id),
          pauseExemptKey(id),
          // Messages held for another thread's delivery.
          `message-after:${id}`,
        )
      forgetReadOnly(this.db, id)
      // Threads it started keep their group; they only lose the link back to a thread that no longer exists.
      this.db.prepare('DELETE FROM thread_links WHERE target_task_id = ?').run(id)
      this.db
        .prepare('UPDATE thread_links SET source_task_id = NULL, source_session_id = NULL WHERE source_task_id = ?')
        .run(id)
      // Threads it started on other hosts keep running there; this host just stops following them.
      this.db
        .prepare('UPDATE remote_threads SET source_task_id = NULL, source_session_id = NULL WHERE source_task_id = ?')
        .run(id)
      if (removeWorktrees && workspaceId) {
        this.db.prepare('DELETE FROM bindings WHERE task_id = ?').run(workspaceId)
        this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspaceId)
        this.db.prepare('DELETE FROM app_state WHERE key = ?').run(`ui:worktree:${workspaceId}`)
      }
      this.db.exec('COMMIT')
      // Its tools' large output is kept beside the profile, where deleting its rows does not reach.
      for (const session of sessions) bodiesOf(this.db)?.drop(session.id)
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    // Its scratchpad held only what its agent made along the way; callers stopped its agents and commands first.
    await this.scratchpads
      .remove(id)
      .catch((error: unknown) => console.error('Removing a deleted thread’s scratchpad:', error))
    // The thread's own folder in the Ramu folder stays recoverable from the trash rather than lingering or vanishing.
    // Left behind, the person is told where; callers with nobody waiting leave it to the log.
    return folder ? this.giveUpFolder(id, chat.title, folder, options.folder ?? 'trash') : null
  }

  private async giveUpFolder(
    id: string,
    title: string,
    folder: ProjectFolder,
    choice: FolderChoice,
  ): Promise<FolderOutcome | null> {
    const outcome = { path: folder.path, name: folder.name }
    if (folder.state === 'kept')
      return { ...outcome, state: 'kept', kept: folder.kept, ...(folder.by ? { by: folder.by } : {}) }
    try {
      // Read again: its agent may have written there while it was stopped.
      const { files, more } = await measureFolder(folder.path, 1)
      if (!files && !more) {
        await removeEmptyTree(folder.path)
        return null
      }
      if (choice === 'keep') return { ...outcome, state: 'kept' }
      const step = await this.trash.trashFolders(id, [folder.path], `Folder of the deleted thread "${title}"`)
      return { ...outcome, state: 'trashed', stepId: step.id }
    } catch (error) {
      console.error('Moving a deleted thread’s folder to the trash:', error)
      const reason = error instanceof Error && error.cause ? error.cause : error
      return { ...outcome, state: 'failed', error: reason instanceof Error ? reason.message : String(reason) }
    }
  }

  /**
   * What deleting the thread would do with its own folder: only one Ramu made for it, still in the Ramu folder and
   * needed by nothing else, may go. Null when it has none.
   */
  async ownProjectFolder(taskId: string): Promise<ProjectFolder | null> {
    const path = this.getAppState<string | null>(threadFolderKey(taskId), null)
    if (!path) return null
    const folder = {
      path,
      name: basename(path),
      files: 0,
      bytes: 0,
      // The computer's own trash keeps it until the person empties it.
      trashDays: this.trash.system ? 0 : this.trash.keepDays(),
    }
    if (!(await pathExists(path))) return driveAway(path) ? { ...folder, state: 'kept', kept: 'away' } : null
    if (!inRamuFolder(path)) return { ...folder, state: 'kept', kept: 'place' }
    const claim = claimOn(path, folderClaims(this.db, this.runningInRamuFolder()), taskId)
    if (claim) return { ...folder, state: 'kept', kept: claim.why, ...(claim.by ? { by: claim.by } : {}) }
    // One that cannot be read is not empty as far as Ramu knows.
    const { more, ...held } = await measureFolder(path).catch(() => ({ files: 0, bytes: 0, more: true }))
    return { ...folder, ...held, ...(more ? { more } : {}), state: held.files || more ? 'files' : 'none' }
  }

  /** Folders in the Ramu folder nothing is linked to, for Free up space. */
  unlinkedFolders(now = Date.now()): Promise<UnlinkedFolder[]> {
    return unlinkedFolders(folderClaims(this.db, this.runningInRamuFolder(), true), now)
  }

  /** Moves leftover folders to the trash, each with files as a step of its own; returns why any stayed, by path. */
  async trashUnlinked(folders: readonly UnlinkedFolder[], now = Date.now()): Promise<Map<string, string>> {
    const stayed = new Map<string, string>()
    const claims = folderClaims(this.db, this.runningInRamuFolder(), true)
    const inUse = await foldersInUse(folders.map(({ path }) => path))
    const going: UnlinkedFolder[] = []
    for (const folder of folders) {
      const why = inUse?.has(folder.path) ? 'A running program uses it.' : await unlinkedStays(folder, claims, now)
      if (why) stayed.set(folder.path, why)
      else going.push(folder)
    }
    const empty = going.filter((folder) => folder.empty).map(({ path }) => path)
    for (const paths of [
      ...(empty.length ? [empty] : []),
      ...going.filter((folder) => !folder.empty).map(({ path }) => [path]),
    ])
      try {
        await this.trash.trashFolders('', paths, 'Folders not linked to any project')
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        for (const path of paths) if (await pathExists(path)) stayed.set(path, reason)
      }
    return stayed
  }

  /** Commands and programs running inside the Ramu folder. Set by the host, which owns the terminals. */
  runningInRamuFolder: () => { taskId: string; cwd: string; what: string }[] = () => []

  renameProject(id: string, name: string): Project {
    const n = cleanLabel(name)
    if (!n) throw new Error('Repository name is required')
    this.getProject(id)
    this.db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(n, id)
    return this.getProject(id)
  }

  /** Aliases and a description help Auto choose this project; blank values are dropped and lengths are bounded. */
  setProjectRouting(id: string, aliases: string[], description: string): Project {
    this.getProject(id)
    const clean = [...new Set(aliases.map(cleanLabel).filter(Boolean))].slice(0, 8)
    this.db
      .prepare('UPDATE projects SET aliases = ?, description = ? WHERE id = ?')
      .run(JSON.stringify(clean), description.trim().slice(0, 280), id)
    return this.getProject(id)
  }

  /** Removes the project from Ramu only. Folders on disk are untouched. */
  removeProject(id: string): void {
    this.getProject(id)
    const tasks = this.listTasks(id)
    if (tasks.length)
      throw new Error(`Delete this repository's ${tasks.length} thread${tasks.length > 1 ? 's' : ''} first.`)
    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM bindings WHERE task_id IN (SELECT id FROM workspaces WHERE project_id = ?)').run(id)
      this.db.prepare('DELETE FROM workspaces WHERE project_id = ?').run(id)
      this.db.prepare('DELETE FROM repositories WHERE project_id = ?').run(id)
      this.db.prepare('DELETE FROM projects WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM app_state WHERE key = ?').run(`ui:${PROJECT_PREFIX}${id}`)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  /** Every isolated workspace recorded with a copy of this repository, whether or not the copy is still on disk. */
  repositoryCopies(repoId: string): RepositoryCopy[] {
    const copies = this.db
      .prepare(
        `SELECT b.task_id AS workspaceId, COALESCE(w.name, '') AS name, b.cwd, b.setup_state = 'pending' AS pending,
           (SELECT COUNT(*) FROM bindings o WHERE o.task_id = b.task_id) = 1 AS only
         FROM bindings b LEFT JOIN workspaces w ON w.id = b.task_id
         WHERE b.repo_id = ? AND b.mode = 'worktree' ORDER BY w.created_at DESC`,
      )
      .all(repoId) as { workspaceId: string; name: string; cwd: string; pending: number; only: number }[]
    const threads = this.db.prepare('SELECT id, title FROM tasks WHERE workspace_id = ? ORDER BY created_at')
    return copies.map((copy) => ({
      ...copy,
      pending: !!copy.pending,
      only: !!copy.only,
      threads: threads.all(copy.workspaceId) as { id: string; title: string }[],
    }))
  }

  /**
   * Takes one repository out of an isolated workspace: its worktree goes, refused while that holds unsaved work, and
   * its branch and the workspace's other repositories stay. A workspace left with none is forgotten, so its threads
   * read the project's checkout. A copy whose folder or repository is gone from disk only loses its record.
   */
  detachRepository(workspaceId: string, repoId: string): Promise<void> {
    return this.allocation.run(`setup:${workspaceId}`, async () => {
      const copy = this.repositoryCopies(repoId).find((entry) => entry.workspaceId === workspaceId)
      if (!copy) return
      const { root } = this.getRepository(repoId)
      if (copyOnDisk(copy.cwd) && existsSync(root)) await this.removeCheckout(root, copy.cwd)
      if (copy.only) this.forgetWorkspace(workspaceId)
      else this.db.prepare('DELETE FROM bindings WHERE task_id = ? AND repo_id = ?').run(workspaceId, repoId)
    })
  }

  /** Disconnects a repository from the project; refused while an isolated workspace is recorded with a copy of it. */
  removeRepository(id: string): void {
    const copies = this.repositoryCopies(id)
    if (copies.length) throw new Error(repositoryInUse(this.getRepository(id).name, copies))
    this.db.prepare("DELETE FROM bindings WHERE repo_id = ? AND mode = 'current'").run(id)
    this.db.prepare('DELETE FROM repositories WHERE id = ?').run(id)
  }

  async worktreeUnavailable(projectId: string): Promise<string | null> {
    this.getProject(projectId)
    const repos = this.listRepositories(projectId)
    if (!repos.length) return 'This repository has no folder'
    for (const repo of repos) {
      if (!(await pathExists(join(repo.root, '.git')))) return `${repo.name} is not a Git repository`
      if (!(await gitCli.headOid(repo.root))) return `${repo.name} has no commits to branch from`
    }
    return null
  }

  /** Worktree paths and branch names that createTask would use, shown to the user before creation. */
  async planWorktrees(
    projectId: string,
    title: string,
    repoIds: string[],
    prefix = 'ramu/',
    choice?: BranchChoice,
    baseBranch?: string,
    checkout?: CreateTaskInput['checkout'],
    /** Branches to start from by repository, before `baseBranch`. */
    bases?: ReadonlyMap<string, string>,
  ): Promise<WorktreePlanEntry[]> {
    if (choice && (!validBranchName(choice.name) || choice.name.length > 160))
      throw new Error('Invalid Git branch name')
    const project = this.getProject(projectId)
    const slug = slugify(title)
    // The first repository's volume: a project's repositories usually share one.
    const first = repoIds[0] ? this.getRepository(repoIds[0]).root : null
    const root = first ? this.roots.rootFor(first) : this.worktreesRoot
    const taskDir = await this.uniqueDir(join(root, slugify(project.name), slug))
    const suffix = basename(taskDir).slice(slug.length) // "" or "-2", "-3"...
    // Each repository fetches its default branch over the network, so a project of several plans them side by side.
    const plan: (WorktreePlanEntry | undefined)[] = []
    // Folders of one project can be worktrees of one Git repository, which then needs a branch for each of them.
    const sources = await this.gitSources(projectId)
    const existing = new Map<string, string[]>()
    await eachLimited(repoIds, REPOSITORY_SETUPS, async (repoId, index) => {
      const repo = this.getRepository(repoId)
      if (repo.projectId !== projectId) throw new Error(`Repository ${repo.name} is not part of this repository`)
      if (!(await pathExists(join(repo.root, '.git'))))
        throw new Error(`${repo.name} is not a Git repository. Initialize it in Changes to use isolated worktrees.`)
      if (checkout?.repoId === repoId) {
        plan[index] = await this.checkoutPlan(repo, checkout, join(taskDir, repo.name))
        return
      }
      // A full local ref (refs/heads/…) is another thread's branch here, which may not be pushed; a repository of the
      // project without it starts from its current branch. With no base named, the remote's default branch is fetched
      // first, so the thread does not start from a stale or unrelated checkout.
      const from = bases?.get(repoId) ?? baseBranch
      const base = !from
        ? await gitCli.freshDefaultBranch(repo.root)
        : from.startsWith('refs/heads/')
          ? await gitCli.localBranch(repo.root, from)
          : await gitCli.fetchedBranch(repo.root, from)
      const baseOid = base?.oid ?? (await gitCli.headOid(repo.root))
      const baseRef = base?.ref ?? (await gitCli.currentBranch(repo.root)) ?? baseOid
      if (!baseRef || !baseOid) throw new Error(`${repo.name} has no commits to branch from`)
      existing.set(repoId, await this.takenBranches(repo, sources))
      plan[index] = { repoId, repoName: repo.name, baseRef, baseOid, taskBranch: '', path: join(taskDir, repo.name) }
    })
    // Named one at a time in the order asked, so a preview and the creation after it agree.
    const claimed = new Map<string, string[]>()
    for (const entry of plan) {
      if (!entry) continue
      const source = sources.get(entry.repoId)!
      const taken = claimed.get(source) ?? []
      claimed.set(source, taken)
      if (checkout?.repoId !== entry.repoId) {
        const stem = choice ? choice.name : `${branchForTitle(title, prefix)}${suffix}`
        // A manual name is refused when someone else holds it, and suffixed only for a sibling folder of this thread.
        const elsewhere = existing.get(entry.repoId)!
        if (choice?.source === 'manual' && branchClashes(choice.name, elsewhere))
          throw new Error(`Branch ${choice.name} is already taken in ${entry.repoName}`)
        entry.taskBranch = freeBranch(stem, [...elsewhere, ...taken, ...(checkout ? [checkout.branch] : [])])
      }
      taken.push(entry.taskBranch)
    }
    return plan.filter((entry) => entry !== undefined)
  }

  /**
   * Notes a branch Ramu makes. It has no commit until Git made it, so a branch of that name someone else makes first
   * never counts as Ramu's.
   */
  private recordBranch(repoId: string, name: string, made: { fromTitle: boolean } | { startOid: string }): void {
    if ('startOid' in made)
      this.db
        .prepare(
          `INSERT INTO created_branches (repo_id, name, start_oid) VALUES (?, ?, ?)
           ON CONFLICT (repo_id, name) DO UPDATE SET start_oid = excluded.start_oid`,
        )
        .run(repoId, name, made.startOid)
    else
      this.db
        .prepare('INSERT OR REPLACE INTO created_branches (repo_id, name, from_title) VALUES (?, ?, ?)')
        .run(repoId, name, made.fromTitle ? 1 : 0)
  }

  /** The branches Ramu made in a repository, each with the commit it was made on. */
  createdBranches(repoId: string): Map<string, string> {
    const rows = this.db
      .prepare('SELECT name, start_oid AS oid FROM created_branches WHERE repo_id = ? AND start_oid IS NOT NULL')
      .all(repoId) as { name: string; oid: string }[]
    return new Map(rows.map((row) => [row.name, row.oid]))
  }

  forgetBranches(repoId: string, names: string[]): void {
    const forget = this.db.prepare('DELETE FROM created_branches WHERE repo_id = ? AND name = ?')
    for (const name of names) forget.run(repoId, name)
  }

  /** Each Git repository folder of a project with the repository it belongs to. */
  private async gitSources(projectId: string): Promise<Map<string, string>> {
    const sources = new Map<string, string>()
    await eachLimited(this.listRepositories(projectId), REPOSITORY_SETUPS, async (repo) => {
      if (await pathExists(join(repo.root, '.git'))) sources.set(repo.id, await gitCli.commonGitDir(repo.root))
    })
    return sources
  }

  /** Branch names a new one in `repo` must not clash with: Git's, and those reserved by worktrees still pending. */
  private async takenBranches(repo: Repository, sources: Map<string, string>): Promise<string[]> {
    const shared = [...sources].filter(([, source]) => source === sources.get(repo.id)).map(([id]) => id)
    const reserved = shared.flatMap(
      (id) =>
        this.db
          .prepare("SELECT task_branch AS branch FROM bindings WHERE repo_id = ? AND mode = 'worktree'")
          .all(id) as { branch: string }[],
    )
    return [...(await gitCli.branches(repo.root)), ...reserved.map((b) => ({ name: b.branch }))].map((b) => b.name)
  }

  /**
   * A thread made when two folders of one Git repository got the same branch name: the one still to be set up takes the
   * next free name, so Retry finishes it.
   */
  private async renameSiblingBranch(taskId: string, binding: RepositoryBinding, repo: Repository): Promise<void> {
    const sibling = this.listBindings(taskId).find(
      (other) =>
        other.repoId !== binding.repoId && other.taskBranch === binding.taskBranch && other.setupState === 'ready',
    )
    if (!sibling) return
    const sources = await this.gitSources(this.projectIdOf(taskId))
    if (sources.get(sibling.repoId) !== sources.get(binding.repoId)) return
    binding.taskBranch = freeBranch(binding.taskBranch!, await this.takenBranches(repo, sources))
    this.db
      .prepare('UPDATE bindings SET task_branch = ? WHERE task_id = ? AND repo_id = ?')
      .run(binding.taskBranch, this.workspaceIdOf(taskId)!, binding.repoId)
  }

  private async uniqueDir(base: string): Promise<string> {
    let dir = base
    const existingNames = new Set(
      (await pathExists(dirname(base))) ? (await readdir(dirname(base))).map((name) => name.toLowerCase()) : [],
    )
    const reserved = new Set(
      (this.db.prepare("SELECT cwd FROM bindings WHERE mode = 'worktree'").all() as { cwd: string }[]).map((b) =>
        dirname(b.cwd).toLowerCase(),
      ),
    )
    for (
      let n = 2;
      existingNames.has(basename(dir).toLowerCase()) || (await pathExists(dir)) || reserved.has(dir.toLowerCase());
      n++
    ) {
      if (n > 1000) throw new Error('No available worktree directory')
      dir = `${base}-${n}`
    }
    return dir
  }

  /**
   * Creates the task and its bindings. Current-checkout bindings are ready immediately and
   * touch nothing in Git. Worktree bindings are recorded as pending; call setupTask to create them.
   */
  private readonly preparingNames = new Map<string, { fingerprint: string; promise: Promise<Task> }>()

  createTask(
    input: CreateTaskInput,
    plan?: WorktreePlanEntry[],
    prepareName?: () => Promise<BranchChoice>,
    /**
     * When the workspace to share has a missing folder that cannot be brought back, start in a new worktree from its
     * branch instead of refusing. The caller then sets the new one up: the task's workspace is not the one asked for.
     */
    elseNewWorktree = false,
  ): Promise<Task> {
    const fingerprint = JSON.stringify(input)
    if (input.requestId) {
      const previous = this.getAppState<{ taskId: string; fingerprint: string } | null>(
        `task-request:${input.requestId}`,
        null,
      )
      if (previous)
        return previous.fingerprint === fingerprint
          ? Promise.resolve(this.getTask(previous.taskId))
          : Promise.reject(new Error('Creation request was already used with different inputs'))
      const preparing = this.preparingNames.get(input.requestId)
      if (preparing)
        return preparing.fingerprint === fingerprint
          ? preparing.promise
          : Promise.reject(new Error('Creation request was already used with different inputs'))
    }
    // Slow inference stays outside the global allocation lock. Allocation rechecks idempotency.
    const promise = (async () => {
      let bases: Map<string, string> | undefined
      let place = input
      if (input.workspaceId && this.worktreeMissing(`${WORKTREE_PREFIX}${input.workspaceId}`))
        try {
          await this.bringWorktreesBack(`${WORKTREE_PREFIX}${input.workspaceId}`)
        } catch (error) {
          if (!elseNewWorktree) throw error
          bases = await this.branchesOf(input.workspaceId)
          place = { ...input, workspaceId: undefined }
        }
      const choice =
        place.mode === 'worktree' && !place.workspaceId ? (place.branchChoice ?? (await prepareName?.())) : undefined
      const allocate = () =>
        this.allocation.run('create', () => this.allocateTask(place, fingerprint, plan, choice, bases))
      try {
        return await allocate()
      } catch (error) {
        // Another process on this database claimed the same folder or branch between planning and claiming it. The
        // re-plan sees the other claim and picks a free name; a second collision is reported as it is.
        if (!/UNIQUE constraint failed: bindings\./.test(String(error))) throw error
        return await allocate()
      }
    })()
    if (input.requestId) {
      const key = input.requestId
      this.preparingNames.set(key, { fingerprint, promise })
      void promise.finally(() => this.preparingNames.delete(key)).catch(() => {})
    }
    return promise
  }

  /** Where a new worktree can start from each branch of an isolated workspace: those still in their repository. */
  private async branchesOf(workspaceId: string): Promise<Map<string, string>> {
    const branches = new Map<string, string>()
    for (const { repoId, taskBranch } of this.listBindings(`${WORKTREE_PREFIX}${workspaceId}`)) {
      const { root } = this.getRepository(repoId)
      if (!taskBranch) continue
      if (await gitCli.branchExists(root, taskBranch)) branches.set(repoId, `refs/heads/${taskBranch}`)
      else if (await gitCli.fetchedBranch(root, taskBranch).catch(() => null)) branches.set(repoId, taskBranch)
    }
    return branches
  }

  /** A worktree on an existing branch: the local one when it is there, otherwise created from the fetched remote head. */
  private async checkoutPlan(
    repo: Repository,
    checkout: NonNullable<CreateTaskInput['checkout']>,
    path: string,
  ): Promise<WorktreePlanEntry> {
    if (!validBranchName(checkout.branch) || checkout.branch.length > 160) throw new Error('Invalid Git branch name')
    const taken = this.db
      .prepare("SELECT 1 FROM bindings WHERE repo_id = ? AND mode = 'worktree' AND lower(task_branch) = lower(?)")
      .get(repo.id, checkout.branch)
    if (taken) throw new Error(`${checkout.branch} is already open in another thread's worktree.`)
    if (await gitCli.branchExists(repo.root, checkout.branch)) {
      const oid = (await gitCli.git(repo.root, ['rev-parse', '--verify', `refs/heads/${checkout.branch}`])).trim()
      return {
        repoId: repo.id,
        repoName: repo.name,
        baseRef: checkout.branch,
        baseOid: oid,
        taskBranch: checkout.branch,
        path,
      }
    }
    const fetched = checkout.fetchRef
      ? await gitCli.fetchedRef(repo.root, checkout.fetchRef, checkout.branch)
      : await gitCli.fetchedBranch(repo.root, checkout.branch)
    return {
      repoId: repo.id,
      repoName: repo.name,
      baseRef: fetched.ref,
      baseOid: fetched.oid,
      taskBranch: checkout.branch,
      path,
    }
  }

  private async allocateTask(
    input: CreateTaskInput,
    fingerprint: string,
    plan?: WorktreePlanEntry[],
    choice?: BranchChoice,
    bases?: ReadonlyMap<string, string>,
  ): Promise<Task> {
    const requestKey = input.requestId ? `task-request:${input.requestId}` : null
    if (requestKey) {
      const previous = this.getAppState<{ taskId: string; fingerprint: string } | null>(requestKey, null)
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          throw new Error('Creation request was already used with different inputs')
        return this.getTask(previous.taskId)
      }
    }
    const title = cleanLabel(input.title)
    if (!title) throw new Error('Thread title is required')
    // Repositories belong to the project: a task always covers all of them.
    const repos = this.listRepositories(input.projectId)
    if (!repos.length && input.projectId !== NO_PROJECT) throw new Error('This repository has no folder')
    if (input.projectId === NO_PROJECT && (input.mode !== 'current' || input.workspaceId))
      throw new Error('Threads without a repository cannot use worktrees')

    if (input.workspaceId) {
      const existing = this.getWorktreeWorkspace(input.workspaceId)
      if (input.mode !== 'worktree' || existing.projectId !== input.projectId)
        throw new Error('Isolated workspace is not in this repository')
      const bindings = this.listBindings(`worktree:${existing.id}`)
      if (
        !bindings.length ||
        bindings.some((b) => b.setupState !== 'ready') ||
        (await onDisk(bindings)).length !== bindings.length
      )
        throw new Error('This isolated workspace is not ready')
      for (const b of bindings)
        if (!(await this.registeredWorktree(this.getRepository(b.repoId).root, b.cwd)))
          throw new Error(`${b.repoName} is no longer a registered worktree`)
      if (plan) throw new Error('An existing workspace does not need a worktree plan')
    }
    if (input.mode === 'worktree' && !input.workspaceId) {
      const expected = plan
      plan = await this.planWorktrees(
        input.projectId,
        title,
        repos.map((r) => r.id),
        input.branchPrefix,
        choice,
        input.baseBranch,
        input.checkout,
        bases,
      )
      if (expected) {
        if (expected.length !== repos.length || !repos.every((r) => expected.some((p) => p.repoId === r.id)))
          throw new Error('Worktree plan does not match the selected repositories')
        for (const entry of expected) {
          const actual = plan.find((p) => p.repoId === entry.repoId)!
          if (entry.baseOid && entry.baseOid !== actual.baseOid)
            throw new Error('Repository HEAD changed since preview. Review the worktree plan and try again.')
          // Paths and branch names are advisory. Only the server allocates mutation targets.
        }
      }
    }

    const task: Task = {
      id: randomUUID(),
      projectId: input.projectId,
      title,
      mode: input.mode,
      workspaceId: input.mode === 'worktree' ? (input.workspaceId ?? randomUUID()) : null,
      status: 'idle',
      createdAt: Date.now(),
      pinnedAt: null,
      position: null,
      lastActiveAt: Date.now(),
    }
    const insertBinding = this.db.prepare(
      `INSERT INTO bindings (task_id, repo_id, mode, cwd, task_branch, base_ref, setup_state, setup_error)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
    )
    this.db.exec('BEGIN')
    try {
      if (input.mode === 'worktree' && !input.workspaceId)
        this.db
          .prepare('INSERT INTO workspaces (id, project_id, name, created_at) VALUES (?, ?, ?, ?)')
          .run(task.workspaceId!, task.projectId, title, task.createdAt)
      this.db
        .prepare(
          'INSERT INTO tasks (id, project_id, title, mode, status, created_at, workspace_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(task.id, task.projectId, task.title, task.mode, task.status, task.createdAt, task.workspaceId)
      // Current-checkout tasks store no bindings; they follow the project's repositories live.
      if (input.mode === 'worktree' && !input.workspaceId) {
        for (const repo of repos) {
          const p = plan!.find((e) => e.repoId === repo.id)!
          insertBinding.run(task.workspaceId!, repo.id, 'worktree', p.path, p.taskBranch, p.baseRef, 'pending')
          if (input.checkout?.repoId !== repo.id)
            this.recordBranch(repo.id, p.taskBranch, { fromTitle: !choice || choice.source === 'fallback' })
        }
      }
      if (plan && task.workspaceId && !input.workspaceId)
        this.setAppState(
          `worktree-bases:${task.workspaceId}`,
          Object.fromEntries(plan.map((p) => [p.repoId, p.baseOid])),
        )
      const checkout = input.checkout && plan?.find((entry) => entry.repoId === input.checkout!.repoId)
      if (checkout && task.workspaceId)
        // The branch already exists or comes from the remote, so setup adopts it instead of claiming a new one.
        this.setAppState(`worktree-checkout:${task.workspaceId}:${checkout.repoId}`, {
          upstream:
            !input.checkout!.fetchRef && checkout.baseRef.startsWith('refs/remotes/')
              ? checkout.baseRef.slice('refs/remotes/'.length)
              : null,
        })
      if (choice?.source === 'fallback') {
        task.branchNamingFallback = true
        this.setAppState(`branch-fallback:${task.id}`, true)
      }
      if (requestKey) this.setAppState(requestKey, { taskId: task.id, fingerprint })
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return task
  }

  /** Creates pending worktrees. Safe to call again after a partial failure: only unfinished bindings run. */
  setupTask(taskId: string): Promise<RepositoryBinding[]> {
    return this.allocation.run(`setup:${this.workspaceIdOf(taskId) ?? taskId}`, () => this.setupBindings(taskId))
  }

  private async setupBindings(taskId: string): Promise<RepositoryBinding[]> {
    const pending = this.listBindings(taskId).filter((b) => b.mode === 'worktree' && b.setupState !== 'ready')
    // Each repository's worktree is its own Git work, so a project of several sets them up side by side.
    // Folders of one repository go one at a time: Git's worktree commands trip over each other there.
    const repositories = new KeyedLock()
    await eachLimited(pending, REPOSITORY_SETUPS, async (b) => {
      const repo = this.getRepository(b.repoId)
      const common = await gitCli.commonGitDir(repo.root).catch(() => repo.root)
      await repositories.run(common, () => this.setupBinding(taskId, b, repo))
    })
    return this.listBindings(taskId)
  }

  private async setupBinding(taskId: string, b: RepositoryBinding, repo: Repository): Promise<void> {
    try {
      const workspaceId = this.workspaceIdOf(taskId)!
      const baseOid = this.getAppState<Record<string, string>>(`worktree-bases:${workspaceId}`, {})[b.repoId]
      const ownershipKey = `worktree-branch:${workspaceId}:${b.repoId}`
      const registered = await this.registeredWorktree(repo.root, b.cwd)
      if (!registered) {
        const managed = this.worktreeRoots().find((candidate) => isWithin(candidate, b.cwd))
        if (!managed) throw new Error('Worktree directory escaped the managed root')
        await mkdir(managed, { recursive: true })
        const root = await realpath(managed)
        let ancestor = dirname(b.cwd)
        while (!(await pathExists(ancestor))) ancestor = dirname(ancestor)
        if (!isWithin(root, await realpath(ancestor))) throw new Error('Worktree directory escaped the managed root')
        await mkdir(join(b.cwd, '..'), { recursive: true })
        if (!isWithin(root, await realpath(dirname(b.cwd))))
          throw new Error('Worktree directory escaped the managed root')
        await this.renameSiblingBranch(taskId, b, repo)
        await gitCli.git(repo.root, ['check-ref-format', '--branch', b.taskBranch!])
        const adopted = this.getAppState<{ upstream: string | null } | null>(
          `worktree-checkout:${workspaceId}:${b.repoId}`,
          null,
        )
        if (adopted && (await gitCli.branchExists(repo.root, b.taskBranch!))) {
          // A pull request's existing local branch: worked on as it is.
        } else if (await gitCli.branchExists(repo.root, b.taskBranch!)) {
          const owned = this.getAppState<string | null>(ownershipKey, null)
          const actual = (await gitCli.git(repo.root, ['rev-parse', '--verify', `refs/heads/${b.taskBranch!}`])).trim()
          if (!owned || owned !== actual)
            throw new Error(
              'Worktree branch already exists without matching ownership. Resolve the conflict before retrying setup.',
            )
        } else {
          const oid = baseOid ?? (await gitCli.git(repo.root, ['rev-parse', '--verify', b.baseRef!])).trim()
          await gitCli.git(repo.root, ['branch', '--', b.taskBranch!, oid])
          this.setAppState(ownershipKey, oid)
          this.recordBranch(b.repoId, b.taskBranch!, { startOid: oid })
        }
        await gitCli.worktreeAddExistingBranch(repo.root, b.cwd, b.taskBranch!)
        const admin = await adminDir(b.cwd)
        if (admin) writeOwner(join(admin, 'ramu-owner'), this.owner)
        if (adopted?.upstream)
          await gitCli
            .git(repo.root, ['branch', `--set-upstream-to=${adopted.upstream}`, '--', b.taskBranch!])
            .catch(() => {
              // Pushing still sets the upstream on first push; tracking is a convenience here.
            })
      } else if ((await gitCli.currentBranch(b.cwd)) !== b.taskBranch) {
        throw new Error('Registered worktree no longer uses its recorded branch')
      }
      const cwd = await realpath(b.cwd)
      this.db
        .prepare(
          "UPDATE bindings SET cwd = ?, setup_state = 'ready', setup_error = NULL WHERE task_id = ? AND repo_id = ?",
        )
        .run(cwd, this.workspaceIdOf(taskId)!, b.repoId)
    } catch (err) {
      this.db
        .prepare("UPDATE bindings SET setup_state = 'failed', setup_error = ? WHERE task_id = ? AND repo_id = ?")
        .run(err instanceof Error ? err.message : String(err), this.workspaceIdOf(taskId)!, b.repoId)
    }
  }

  private async registeredWorktree(repoRoot: string, path: string): Promise<boolean> {
    if (!(await pathExists(path))) return false
    const target = await realpath(path)
    const paths = await gitCli.worktreePaths(repoRoot)
    for (const p of paths) if ((await realpath(p).catch(() => null)) === target) return true
    return false
  }

  /**
   * The plain folder of a project's Context that `ctx` names, or null when it names none. Taken out of Context it opens
   * nothing any more, so a client can reach only folders the person gave the project.
   */
  private contextFolder(ctx: string): string | null {
    if (!isFolderCtx(ctx)) return null
    const chat = folderCtxChat(ctx)
    const held = this.getAppState<ChatContextItem[]>(chatContextKey(chat), [])
    const folder = held.find((item) => item.kind === 'folder' && folderCtx(chat, item.path) === ctx)
    if (folder?.kind !== 'folder') throw new Error('That folder is no longer in this project’s Context.')
    return folder.path
  }

  /**
   * The project a context belongs to; a context is a task id, "project:<id>" (the workspace view), "worktree:<id>", or
   * "folder:<task id>:<hash>" for a plain folder in a project's Context.
   */
  projectIdOf(ctx: string): string {
    if (this.contextFolder(ctx)) return NO_PROJECT
    if (isWorktreeCtx(ctx)) return this.getWorktreeWorkspace(ctx.slice(WORKTREE_PREFIX.length)).projectId
    return isProjectCtx(ctx) ? this.getProject(ctx.slice(PROJECT_PREFIX.length)).id : this.taskPlace(ctx).projectId
  }

  /**
   * Working directories for a context. The workspace view and current-checkout tasks use the
   * project's repositories live; worktree tasks use their own worktrees.
   */
  listBindings(ctx: string): RepositoryBinding[] {
    const workspaceId = this.workspaceIdOf(ctx)
    if (!workspaceId) {
      return this.listRepositories(this.projectIdOf(ctx)).map((r) => ({
        // A folder without Git has files and terminals only, until it is initialized.
        ...(existsSync(join(r.root, '.git')) ? {} : { folderOnly: true, notGit: true }),
        taskId: ctx,
        repoId: r.id,
        repoName: r.name,
        mode: 'current',
        cwd: r.root,
        taskBranch: null,
        baseRef: null,
        setupState: 'ready',
        setupError: null,
      }))
    }
    const rows = this.db
      .prepare(
        `SELECT b.*, r.name AS repo_name FROM bindings b JOIN repositories r ON r.id = b.repo_id
         WHERE b.task_id = ? ORDER BY r.name`,
      )
      .all(workspaceId) as unknown as BindingRow[]
    return rows.map((row) => ({ ...toBinding(row), taskId: ctx }))
  }

  /** The threads on this host that `taskId` started, oldest first. */
  startedThreadIds(taskId: string): string[] {
    return (
      this.db
        .prepare(
          'SELECT target_task_id AS id FROM thread_links WHERE source_task_id = ? AND source_host IS NULL GROUP BY target_task_id ORDER BY MIN(created_at)',
        )
        .all(taskId) as { id: string }[]
    ).map((row) => row.id)
  }

  /** The folders of `taskId`'s checkout that are still on disk. */
  async checkoutsOnDisk(taskId: string): Promise<RepositoryBinding[]> {
    return onDisk(this.explorerBindings(taskId).filter((binding) => binding.setupState === 'ready'))
  }

  /** Every thread's worktree folders, in one read, for telling what a thread's work started from them. */
  threadWorktrees(): { taskId: string; path: string }[] {
    return this.db
      .prepare(
        `SELECT t.id AS taskId, b.cwd AS path FROM tasks t JOIN bindings b ON b.task_id = t.workspace_id
         WHERE b.mode = 'worktree'`,
      )
      .all() as unknown as { taskId: string; path: string }[]
  }

  /** Folders Ramu manages for every thread: worktrees, project-free chat folders and scratchpads. */
  managedFolders(): string[] {
    return [...this.worktreeRoots(), join(this.worktreesRoot, '..', 'chats'), this.scratchpads.root]
  }

  /** What a view that only looks reads: it never makes a project-free thread's folder, so one without has none. */
  explorerBindings(ctx: string): RepositoryBinding[] {
    if (this.projectIdOf(ctx) === NO_PROJECT && !this.noProjectFolder(ctx, false)) return []
    return this.fileBindings(ctx)
  }

  /**
   * The folder a context with no project works in, or null when it has none yet and `allocate` is off. The No project
   * view uses the Ramu folder itself. Each other thread gets `<Ramu folder>/<its title>` the first time it
   * needs one, remembered so a rename does not move it (a chat's does, see `ChatFolderNames`); a thread that already had
   * a folder among Ramu's data keeps it.
   */
  private noProjectFolder(ctx: string, allocate: boolean): string | null {
    const existing = (folder: string) => {
      if (existsSync(folder)) return folder
      if (!allocate) return null
      // Made anyway, it would hide what the drive holds, or fail in the system's own words.
      if (driveAway(folder))
        throw new Error(`The drive with this folder is not connected: ${folder}. Connect it first.`)
      mkdirSync(folder, { recursive: true })
      if (!isProjectCtx(ctx)) this.folderMade?.(ctx)
      return folder
    }
    if (isProjectCtx(ctx)) return existing(ramuFolder())
    const given = this.contextFolder(ctx)
    if (given) {
      // The person's own folder: never made for them when it is gone.
      if (existsSync(given)) return given
      if (!allocate) return null
      throw new Error(
        driveAway(given)
          ? `The drive with this folder is not connected: ${given}. Connect it first.`
          : `This folder is not there any more: ${given}`,
      )
    }
    const task = this.getTask(ctx)
    const saved = this.getAppState<string | null>(threadFolderKey(task.id), null)
    if (saved) {
      const folder = existing(saved)
      const naming = folder ? this.getAppState<FolderNaming>(folderNamingKey(task.id), {}) : null
      // Back in use, so one that goes missing from now on is missed.
      if (naming?.emptied)
        this.setAppState(folderNamingKey(task.id), { ...naming, emptied: false } satisfies FolderNaming)
      return folder
    }
    const legacy = join(this.worktreesRoot, '..', 'chats', task.id)
    if (existsSync(legacy)) return legacy
    if (!allocate) return null
    const claimed = this.db
      .prepare("SELECT value FROM app_state WHERE key LIKE 'thread-folder:%' AND key != ?")
      .all(threadFolderKey(task.id)) as { value: string }[]
    const folder = allocateFolder(
      ramuFolder(),
      task.title,
      new Set(claimed.map((row) => resolve(JSON.parse(row.value) as string))),
    )
    this.setAppState(threadFolderKey(task.id), folder)
    // A chat made before it has a title ("New chat") gets its folder now, for its first message; its title names it later.
    this.setAppState(folderNamingKey(task.id), {
      ...folderIdentity(folder),
      provisional: isInAppChat(this.db, task.id) && this.titleSource(task.id) === 'prompt',
    } satisfies FolderNaming)
    this.folderMade?.(task.id)
    return folder
  }

  /** Every finished project-free thread's empty folder, for the start-up sweep. Returns how many were removed. */
  removeEmptyFinishedThreadFolders(): number {
    const rows = this.db
      .prepare(`SELECT id FROM tasks WHERE project_id = ? AND (done_at IS NOT NULL OR status = 'archived')`)
      .all(NO_PROJECT) as { id: string }[]
    return rows.filter((row) => this.removeEmptyThreadFolder(row.id)).length
  }

  /**
   * A project-free thread that is done or archived gives back its folder in the Ramu folder when it never put anything
   * there, so threads that wrote nothing (or wrote elsewhere) leave no empty folders behind. The folder stays claimed:
   * opening the thread again makes it at the same place. A folder with anything in it is never touched.
   */
  removeEmptyThreadFolder(taskId: string): boolean {
    const saved = this.getAppState<string | null>(threadFolderKey(taskId), null)
    if (!saved || !removeIfEmpty(saved)) return false
    this.setAppState(folderNamingKey(taskId), {
      ...this.getAppState<FolderNaming>(folderNamingKey(taskId), {}),
      emptied: true,
    } satisfies FolderNaming)
    return true
  }

  /** Where a project-free thread's own folder is and whether it is there. Only looks: it never makes one. */
  ownFolder(taskId: string): OwnFolder {
    const path = this.getTask(taskId).projectId === NO_PROJECT ? this.existingThreadFolder(taskId) : null
    if (path) return { path, state: 'ready' }
    const saved = this.getAppState<string | null>(threadFolderKey(taskId), null)
    const place = saved ?? ramuFolder()
    if (driveAway(place)) return { path: place, state: 'away' }
    const emptied = this.getAppState<FolderNaming>(folderNamingKey(taskId), {}).emptied
    return { path: saved, state: saved && !emptied ? 'missing' : 'unmade' }
  }

  /** A project-free thread's folder when it has one already; never makes one, so listing threads changes nothing. */
  existingThreadFolder(taskId: string): string | null {
    return this.noProjectFolder(taskId, false)
  }

  /** File surfaces also expose each project-free chat's existing working folder. */
  fileBindings(ctx: string): RepositoryBinding[] {
    if (this.projectIdOf(ctx) !== NO_PROJECT) return this.listBindings(ctx)
    return [
      {
        taskId: ctx,
        repoId: 'general',
        repoName: isFolderCtx(ctx) ? folderName(this.contextFolder(ctx)!) : 'Thread files',
        folderOnly: true,
        cwd: this.agentScope(ctx).cwd,
        mode: 'current',
        taskBranch: null,
        baseRef: null,
        setupState: 'ready',
        setupError: null,
      },
    ]
  }

  /**
   * A thread's scratchpad as a folder its file views read and change, or null when `repoId` names none in `ctx`. A bare
   * {@link SCRATCHPAD_REPO} is the context's own thread; a {@link scratchpadRepoId} names a thread working in `ctx`,
   * whose checkout's file tabs other threads share. It is not one of `fileBindings`, so the Explorer's tree, search and
   * Changes never include it.
   */
  scratchpadBinding(ctx: string, repoId: string = SCRATCHPAD_REPO): RepositoryBinding | null {
    const thread = scratchpadThreadOf(repoId, ctx)
    if (!thread || isProjectCtx(thread) || isWorktreeCtx(thread) || isFolderCtx(thread)) return null
    const row = this.db
      .prepare('SELECT project_id AS projectId, workspace_id AS workspaceId FROM tasks WHERE id = ?')
      .get(thread) as { projectId: string; workspaceId: string | null } | undefined
    if (!row) return null
    const checkout = row.workspaceId ? `${WORKTREE_PREFIX}${row.workspaceId}` : `${PROJECT_PREFIX}${row.projectId}`
    if (thread !== ctx && ctx !== checkout) return null
    return {
      taskId: ctx,
      repoId,
      repoName: 'Scratchpad',
      folderOnly: true,
      cwd: this.scratchpads.pathOf(thread),
      mode: 'current',
      taskBranch: null,
      baseRef: null,
      setupState: 'ready',
      setupError: null,
    }
  }

  /** The binding for (context, repo), which must be ready before any surface may use it. */
  getBinding(ctx: string, repoId: string): RepositoryBinding {
    if (scratchpadThreadOf(repoId, ctx)) {
      const scratchpad = this.scratchpadBinding(ctx, repoId)
      if (!scratchpad) throw new Error('Only a thread has a scratchpad.')
      return scratchpad
    }
    const binding = this.fileBindings(ctx).find((b) => b.repoId === repoId)
    if (!binding) throw new Error('That folder is not part of this repository')
    if (binding.setupState !== 'ready')
      throw new Error(`${binding.repoName} worktree is not ready (${binding.setupState})`)
    return binding
  }

  /**
   * The checkout an agent's tool works on for a repository: the thread's own, else the repository's own folder. Its
   * `taskId` is the place that owns the checkout, as every Git and forge call takes it.
   */
  checkoutOf(ctx: string, repoId: string): RepositoryBinding {
    if (this.listBindings(ctx).some((binding) => binding.repoId === repoId)) return this.getBinding(ctx, repoId)
    return this.getBinding(`${PROJECT_PREFIX}${this.getRepository(repoId).projectId}`, repoId)
  }

  // ---- UI state ----

  getTaskUi(ctx: string): TaskUiState {
    if (isProjectCtx(ctx) || isWorktreeCtx(ctx) || isFolderCtx(ctx))
      return this.getAppState<TaskUiState>(`ui:${ctx}`, { views: [], activeViewId: null })
    const row = this.db.prepare('SELECT ui_state FROM tasks WHERE id = ?').get(ctx) as
      { ui_state: string | null } | undefined
    if (!row) throw new Error(`Unknown thread ${ctx}`)
    return row.ui_state ? (JSON.parse(row.ui_state) as TaskUiState) : { views: [], activeViewId: null }
  }

  setTaskUi(ctx: string, ui: TaskUiState): void {
    if (isProjectCtx(ctx) || isWorktreeCtx(ctx) || isFolderCtx(ctx)) return this.setAppState(`ui:${ctx}`, ui)
    this.db.prepare('UPDATE tasks SET ui_state = ? WHERE id = ?').run(JSON.stringify(ui), ctx)
  }

  getAppState<T>(key: string, fallback: T): T {
    if (this.settingsStore && key === 'app-preferences') return this.settingsStore.preferences() as T
    if (this.settingsStore && key === 'model-preferences') return (this.settingsStore.models() ?? fallback) as T
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
    return row ? (JSON.parse(row.value) as T) : fallback
  }

  setAppState(key: string, value: unknown): void {
    if (this.settingsStore && key === 'app-preferences') return this.settingsStore.set(value)
    if (this.settingsStore && key === 'model-preferences') return this.settingsStore.set(undefined, value)
    this.db
      // The same value again changes nothing, so it does not write the page to disk either.
      .prepare(
        'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value IS NOT excluded.value',
      )
      .run(key, JSON.stringify(value))
  }
}

function toBinding(r: BindingRow): RepositoryBinding {
  return {
    taskId: r.task_id,
    repoId: r.repo_id,
    repoName: r.repo_name,
    mode: r.mode,
    cwd: r.cwd,
    taskBranch: r.task_branch,
    baseRef: r.base_ref,
    setupState: r.setup_state,
    setupError: r.setup_error,
  }
}
