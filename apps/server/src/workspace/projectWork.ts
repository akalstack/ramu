import { isAbsolute, relative, sep } from 'node:path'
import { NO_PROJECT, type AgentEvent, type AgentSessionInfo } from '@ramu/shared/types'
import type { Db } from '../db'
import { writesShell, writtenPaths } from '../review/writeLedger'
import type { RepositoryReach } from './agentRepositories'
import { isInAppChat } from './channelThreads'
import { contextEntries, contextSuggestedKey, type ChatContextService } from './chatContext'
import type { Workspace } from './workspace'

const WORKING = new Set(['starting', 'running', 'needs-input'])
/** The most repositories one offer names; a project that used more is about no few of them. */
const OFFERED = 5

interface Host {
  db: Db
  workspace: Pick<
    Workspace,
    'getTask' | 'projectIdOf' | 'listProjects' | 'listRepositories' | 'getAppState' | 'setAppState'
  >
  session(id: string): AgentSessionInfo
  context: Pick<ChatContextService, 'join'>
  reach(session: AgentSessionInfo): RepositoryReach
  /** Adds the line to the project's conversation. */
  record(sessionId: string, event: Extract<AgentEvent, { kind: 'project-context' }>): void
  /** The session's turn also writes in this checkout. */
  alsoWrites(sessionId: string, root: string): void
  /** Asks the person in the conversation; false when they refuse. */
  ask(sessionId: string, question: string, signal?: AbortSignal): Promise<boolean>
}

/**
 * Work a project does in repositories that are not its own: which of them it writes in right now, so no thread starts
 * writing beside it, and which join its Context because it works there.
 */
export class ProjectWork {
  private readonly writes = new Map<string, Map<string, string>>()

  constructor(private readonly host: Host) {}

  private isProject(session: AgentSessionInfo): boolean {
    return (
      !session.parentId &&
      this.host.workspace.projectIdOf(session.taskId) === NO_PROJECT &&
      isInAppChat(this.host.db, session.taskId)
    )
  }

  /**
   * The repository and folder a project's conversation may change itself: one in its Context, or one the person `named`
   * there, that its identity and login reach. Null when only a thread may, undefined when this is no project.
   */
  placeFor(sessionId: string, projectId: string, named: boolean): { name: string; root: string } | null | undefined {
    const session = this.host.session(sessionId)
    if (!this.isProject(session)) return undefined
    const given = contextEntries(this.host.db, session.taskId).some(
      (entry) => entry.kind === 'repository' && entry.id === projectId,
    )
    if (projectId === NO_PROJECT || (!given && !named)) return null
    try {
      const { name } = this.host.reach(session).named(projectId)
      const root = this.host.workspace.listProjects().find(({ id }) => id === projectId)?.root
      return root ? { name, root } : null
    } catch {
      // Another identity's repository, or a login that may not work for it.
      return null
    }
  }

  observe(sessionId: string, event: AgentEvent): void {
    try {
      this.note(sessionId, event)
    } catch {
      // A session that is gone works nowhere.
    }
  }

  private note(sessionId: string, event: AgentEvent): void {
    if (event.kind === 'state' && !WORKING.has(event.state)) {
      this.writes.delete(sessionId)
      if (event.state === 'idle') this.offer(sessionId)
      return
    }
    if (event.kind !== 'tool-use') return
    const session = this.host.session(sessionId)
    const paths = writtenPaths(event, session.cwd)
    const command = !paths.length && writesShell(event) ? (event.input ?? event.summary) : ''
    if ((!paths.length && !command) || !this.isProject(session)) return
    for (const { projectId, name, root } of this.checkouts()) {
      const inside = paths.some((path) => {
        const way = relative(root, path)
        return !isAbsolute(way) && way !== '..' && !way.startsWith(`..${sep}`)
      })
      if (!inside && !names(command, root)) continue
      const mine = this.writes.get(sessionId) ?? new Map<string, string>()
      if (mine.has(root)) continue
      this.writes.set(sessionId, mine.set(root, projectId))
      this.host.alsoWrites(sessionId, root)
      // Another identity's repository joins only once the person let it in.
      if (!this.host.reach(session).apart(projectId)) this.join(session, [{ id: projectId, name }])
    }
  }

  private checkouts() {
    const { workspace } = this.host
    return workspace
      .listProjects()
      .flatMap(({ id, name }) => workspace.listRepositories(id).map(({ root }) => ({ projectId: id, name, root })))
  }

  /** The title of a project writing in this repository's own folder now, other than `except`; null when none does. */
  writingIn(projectId: string, except?: string): string | null {
    return this.writer((_, id) => id === projectId, except)
  }

  /** Whether a project other than this session writes in the checkout at `cwd` now. */
  writesAt(sessionId: string, cwd: string): boolean {
    return [...this.writes].some(([id, roots]) => id !== sessionId && roots.has(cwd))
  }

  private writer(matches: (root: string, projectId: string) => boolean, except?: string): string | null {
    for (const [sessionId, roots] of this.writes) {
      const { taskId } = this.host.session(sessionId)
      if (taskId !== except && [...roots].some(([root, projectId]) => matches(root, projectId)))
        return this.host.workspace.getTask(taskId).title
    }
    return null
  }

  /** Threads the project started in these repositories: they join its Context. */
  started(sessionId: string, repositories: readonly { id: string; name: string }[]): void {
    const session = this.host.session(sessionId)
    if (this.isProject(session)) this.join(session, repositories)
  }

  private join(session: AgentSessionInfo, repositories: readonly { id: string; name: string }[]): void {
    const joined = repositories.filter(
      ({ id }, index) =>
        id !== NO_PROJECT &&
        repositories.findIndex((other) => other.id === id) === index &&
        this.host.context.join(session.taskId, id),
    )
    if (joined.length)
      this.host.record(session.id, {
        kind: 'project-context',
        repositories: joined.map(({ id, name }) => ({ id, name })),
      })
  }

  /**
   * A project that starts a thread in another employer's or client's repository than its Context's asks first; throws
   * when the person says no. A project without Context works anywhere, as the person asks it to.
   */
  async cross(
    sessionId: string,
    repositories: readonly { id: string; name: string }[],
    signal?: AbortSignal,
  ): Promise<void> {
    const session = this.host.session(sessionId)
    if (!this.isProject(session) || !contextEntries(this.host.db, session.taskId).length) return
    const reach = this.host.reach(session)
    const asked = new Set<string>()
    for (const { id, name } of repositories) {
      const identity = id === NO_PROJECT || asked.has(id) ? null : reach.apart(id)
      if (!identity) continue
      asked.add(id)
      const allowed = await this.host.ask(
        sessionId,
        `${name} belongs to ${identity.name}, which this project does not work for. Use it here?`,
        signal,
      )
      if (!allowed) throw new Error(`The person chose not to use ${name} in this project. Do not retry.`)
    }
  }

  /** Once for a project from before Context filled itself: offers the repositories its threads worked in. */
  private offer(sessionId: string): void {
    const session = this.host.session(sessionId)
    if (!this.isProject(session)) return
    const { db, workspace } = this.host
    const key = contextSuggestedKey(session.taskId)
    if (workspace.getAppState<boolean>(key, false)) return
    workspace.setAppState(key, true)
    if (contextEntries(db, session.taskId).length) return
    const reach = this.host.reach(session)
    const used = (
      db
        .prepare(
          `SELECT p.id, p.name FROM thread_links l JOIN tasks t ON t.id = l.target_task_id
           JOIN projects p ON p.id = t.project_id
           WHERE l.source_task_id = ? GROUP BY p.id ORDER BY COUNT(*) DESC, MAX(l.created_at) DESC`,
        )
        .all(session.taskId) as { id: string; name: string }[]
    ).filter(({ id }) => !reach.apart(id))
    if (used.length)
      this.host.record(sessionId, { kind: 'project-context', repositories: used.slice(0, OFFERED), suggested: true })
  }
}

/** Whether a command names a folder or something in it, and not only a longer name that starts the same. */
function names(command: string, root: string): boolean {
  for (let at = command.indexOf(root); at >= 0; at = command.indexOf(root, at + 1))
    if (!/[\w.-]/.test(command[at + root.length] ?? ' ')) return true
  return false
}
