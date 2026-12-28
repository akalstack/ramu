import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import type { AgentProvider, Project } from '@ramu/shared/types'
import { cleanLabel } from '@ramu/shared/text'
import { translate } from '@ramu/shared/i18n'
import type { FolderProblem, RepositoryFolderPlan } from '@ramu/shared/workspace/repositoryRename'
import { copySavedSessions, dropSavedSessions, type LostSession } from '../agent/folderFollow'
import { followFolderSettings } from '../agent/folderSettings'
import { accountEnvironment } from '../agent/projectSetup'

import {
  folderNameProblem,
  folderPairs,
  folderRenameProblem,
  renameRepositoryFolder,
  swapPairs,
} from '../workspace/repositoryFolder'
import { isInside, ramuFolder } from '../workspace/ramuFolder'
import type { HandlerContext } from './types'

export interface RenameRepositoryOptions {
  /** Renames the folder on this host too. */
  folder?: boolean
  /** The folder's new name where it is not the repository's, as when a rename is undone. */
  folderName?: string
}

interface SessionRow {
  id: string
  task_id: string
  provider: AgentProvider
  cwd: string
  additional_dirs: string
  covers: string
  provider_session_id: string | null
  settings: string
}

const MAX_NAMED = 5

export const inWords = ({ text, values }: FolderProblem): string => translate('en', text, values)

/** Renames a repository in Ramu and, when asked, its folder on this host with everything that holds the folder's path. */
export function repositoryRename({
  workspace,
  agents,
  terminals,
  admission,
  servers,
  learning,
  pullRequestWatches,
  lock,
  watchers,
  host,
}: Pick<
  HandlerContext,
  | 'workspace'
  | 'agents'
  | 'terminals'
  | 'admission'
  | 'servers'
  | 'learning'
  | 'pullRequestWatches'
  | 'lock'
  | 'watchers'
  | 'host'
>) {
  const { db } = workspace
  /** Folders Ramu runs from or keeps its data in: renaming one away would pull the ground from under it. */
  const ownFolders = () => [
    process.cwd(),
    process.execPath,
    ...(process.argv[1] ? [process.argv[1]] : []),
    host.userData,
    homedir(),
    ramuFolder(),
    ...workspace.worktreeRoots(),
    ...workspace.managedFolders(),
  ]

  const folderOf = (projectId: string) => {
    const project = workspace.getProject(projectId)
    const repositories = workspace.listRepositories(projectId)
    return { project, repositories, from: project.root ?? repositories[0]?.root ?? null }
  }

  const problemOf = (projectId: string, folderName: string): RepositoryFolderPlan => {
    const { repositories, from } = folderOf(projectId)
    if (!from) throw new Error('This repository has no folder.')
    const to = join(dirname(from), folderName)
    const problem =
      repositories.length > 1 || (repositories[0] && repositories[0].root !== from)
        ? { text: 'It brings several folders together, so only the name can change.', values: {} }
        : (folderNameProblem(folderName) ??
          (to === from ? null : folderRenameProblem(db, projectId, from, to, ownFolders())))
    return { from, to, problem }
  }

  /** The sessions and threads that reach into the folder or one of the repository's worktrees. */
  const usersOf = (projectId: string, from: string) => {
    const copies = workspace.listRepositories(projectId).flatMap((repo) => workspace.repositoryCopies(repo.id))
    const folders = [...new Set([...folderPairs(from, from).map(([path]) => path), ...copies.map((copy) => copy.cwd)])]
    const sessions = (
      db
        .prepare(
          'SELECT id, task_id, provider, cwd, additional_dirs, covers, provider_session_id, settings FROM agent_sessions',
        )
        .all() as unknown as SessionRow[]
    ).filter((row) =>
      [row.cwd, ...(JSON.parse(row.additional_dirs) as string[]), ...(JSON.parse(row.covers) as string[])].some(
        (path) => folders.some((folder) => isInside(folder, path)),
      ),
    )
    const taskIds = [
      ...new Set([
        ...sessions.map((row) => row.task_id),
        ...copies.flatMap((copy) => copy.threads.map((thread) => thread.id)),
      ]),
    ]
    return { copies, folders, sessions, taskIds }
  }

  const threadName = (taskId: string) => {
    const title = workspace.findTask(taskId)?.title
    return title ? `the thread “${title}”` : 'a thread'
  }

  /** What works in the folder or a worktree now, in words; read with nothing awaited. */
  const workersOf = ({ folders, taskIds }: ReturnType<typeof usersOf>): string[] => [
    ...taskIds.filter((id) => agents.folderInUse(id) || admission?.waiting(id) === true).map(threadName),
    ...terminals.runningIn(folders).map(({ taskId, what }) => {
      const thread = workspace.findTask(taskId)?.title
      return thread ? `${what} in “${thread}”` : `${what} in a terminal`
    }),
  ]

  /** Servers and other programs its threads left running, which no terminal shows any more. */
  const leftRunning = async (taskIds: readonly string[]): Promise<string[]> => {
    if (!servers) return []
    const mine = new Set(taskIds)
    const [listening, leftovers] = await Promise.all([servers.list(), servers.leftovers()])
    return [
      ...listening
        .filter((server) => mine.has(server.taskId) && !server.daemon)
        .map((server) => `${server.name ?? server.process} on port ${server.port}`),
      ...leftovers.filter((entry) => entry.taskId && mine.has(entry.taskId) && !entry.container).map((e) => e.name),
    ]
  }

  const refuseWorkers = (workers: readonly string[]) => {
    const named = [...new Set(workers)]
    if (!named.length) return
    const more = named.length - MAX_NAMED
    throw new Error(
      `Nothing was renamed, because this is still working in the folder or one of its worktrees: ${named.slice(0, MAX_NAMED).join(', ')}${more > 0 ? ` and ${more} more` : ''}. Try again once it has finished or was stopped.`,
    )
  }

  /** What renaming the folder would do, for the person to read first. */
  const plan = (projectId: string, name: string): RepositoryFolderPlan => {
    const { from, to, problem } = problemOf(projectId, cleanLabel(name))
    return { from, to, problem }
  }

  const renameFolder = async (projectId: string, name: string, folderName: string): Promise<Project> => {
    const asked = problemOf(projectId, folderName)
    if (asked.problem) throw new Error(`Nothing was renamed. ${inWords(asked.problem)}`)
    const { from, to } = asked
    if (from === to) return workspace.renameProject(projectId, name)
    const first = usersOf(projectId, from)
    refuseWorkers([...workersOf(first), ...(await leftRunning(first.taskIds))])
    const reserved = [
      ...new Set([
        ...first.folders,
        to,
        ...first.sessions.flatMap((row) => [row.cwd, ...(JSON.parse(row.covers) as string[])]),
      ]),
    ]
    return lock.runMany([`repo:${from}`, ...first.folders.map((cwd) => `checkout:${cwd}`)], () =>
      agents.withWorkspaceReservation(reserved, async () => {
        // The reservation keeps new turns out, so what rests now rests until the end.
        refuseWorkers(workersOf(usersOf(projectId, from)))
        await agents.restThreads(first.taskIds)
        const pairs = folderPairs(from, to)
        const lost: LostSession[] = []
        for (const row of first.sessions) {
          const cwd = swapPairs(row.cwd, pairs)
          if (cwd !== row.cwd) lost.push(...copySavedSessions(db, row, row.cwd, cwd))
          await new Promise((next) => setImmediate(next))
        }
        // Checked again with nothing awaited before the rename, so nothing can start in the folder in between.
        const users = usersOf(projectId, from)
        refuseWorkers(workersOf(users))
        const { problem } = problemOf(projectId, folderName)
        if (problem) throw new Error(`Nothing was renamed. ${inWords(problem)}`)
        for (const id of [...users.taskIds, `project:${projectId}`]) watchers.release(id)
        renameRepositoryFolder(db, projectId, name, from, to)
        dropSavedSessions(db, lost)
        const moved = (path: string) => swapPairs(path, pairs)
        for (const [a, b] of pairs) terminals.followFolder(null, a, b)
        learning?.followFolder(moved)
        pullRequestWatches?.folderMoved()
        const logins = new Set(
          users.sessions.map(
            (row) =>
              `${row.provider}\0${(JSON.parse(row.settings) as { accountId?: string }).accountId ?? 'default'}` as const,
          ),
        )
        for (const login of logins) {
          const [provider, accountId] = login.split('\0') as [AgentProvider, string]
          try {
            followFolderSettings(provider, accountEnvironment(provider, accountId), pairs.at(-1)!, moved)
          } catch (error) {
            // The provider asks once more whether the folder is trusted; the rename stands.
            console.warn(`Could not take ${provider}'s settings of ${from} along:`, error)
          }
        }
        host.send('workspace:changed', {})
        host.send('fs:changed', { cwd: from, path: '' })
        for (const taskId of users.taskIds) host.send('term:changed', { taskId })
        return workspace.getProject(projectId)
      }),
    )
  }

  const rename = async (projectId: string, name: string, options: RenameRepositoryOptions = {}): Promise<Project> => {
    const clean = cleanLabel(name)
    if (!options.folder) return workspace.renameProject(projectId, clean)
    if (!clean) throw new Error('Repository name is required')
    return renameFolder(projectId, clean, options.folderName ?? clean)
  }
  return { plan, rename }
}
