import { existsSync } from 'node:fs'
import { removalCommands } from '@ramu/shared/chat/taskRemoval'
import type { RepositoryHold, RepositoryUse } from '@ramu/shared/workspace/repositoryRemoval'
import { coversPath } from '../agent/covers'
import * as gitCli from '../workspace/git'
import { copyOnDisk, repositoryInUse, type RepositoryCopy } from '../workspace/workspace'
import type { HandlerContext } from './types'

const WORKING_STATES = ['starting', 'running', 'needs-input']

/** Work that only this worktree holds; commits on its branch are safe, since the branch stays. */
async function unsavedIn(cwd: string): Promise<RepositoryHold | null> {
  try {
    if ((await gitCli.status(cwd)).entries.length) return 'changes'
    return !(await gitCli.currentBranch(cwd)) && (await gitCli.unsavedCommits(cwd)) ? 'commits' : null
  } catch {
    return 'unreadable'
  }
}

/** Disconnecting a repository that threads may still have a worktree of. */
export function repositoryRemoval({
  workspace,
  agents,
  terminals,
  admission,
  lock,
  watchers,
}: Pick<HandlerContext, 'workspace' | 'agents' | 'terminals' | 'admission' | 'lock' | 'watchers'>) {
  /** A workspace's terminals belong to its threads or, opened from the workspace itself, to its own context. */
  const contexts = (copy: RepositoryCopy) => [
    ...copy.threads.map((thread) => thread.id),
    `worktree:${copy.workspaceId}`,
  ]
  const shellsIn = (copy: RepositoryCopy) =>
    contexts(copy).flatMap((context) =>
      terminals.listShells(context).filter((shell) => coversPath([copy.cwd], shell.cwd)),
    )
  const working = (copy: RepositoryCopy) =>
    copy.threads.some(
      ({ id }) =>
        agents.list(id).some((session) => WORKING_STATES.includes(session.state)) || admission?.waiting(id) === true,
    ) ||
    contexts(copy).some((context) => removalCommands(terminals.listBackground(context)).length > 0) ||
    shellsIn(copy).some((shell) => !shell.exited && shell.running)

  /** Null for a record whose worktree is already gone, unless its threads are about to work there and nowhere else. */
  const useOf = async (root: string, copy: RepositoryCopy): Promise<RepositoryUse | null> => {
    const present = copyOnDisk(copy.cwd)
    const busy = working(copy)
    if (!present && !(copy.only && (busy || copy.pending))) return null
    // With the repository's own folder gone, Git can read nothing here: the files stay and only the record goes.
    const readable = present && existsSync(root)
    return {
      id: copy.workspaceId,
      name: copy.name,
      threads: copy.threads,
      branch: readable ? await gitCli.currentBranch(copy.cwd).catch(() => null) : null,
      hold: busy || !present ? 'working' : readable ? await unsavedIn(copy.cwd) : null,
    }
  }
  const review = async (repoId: string): Promise<RepositoryUse[]> => {
    const { root } = workspace.getRepository(repoId)
    const uses = await Promise.all(workspace.repositoryCopies(repoId).map((copy) => useOf(root, copy)))
    return uses.filter((use) => use !== null)
  }

  /** Its sessions stop reaching for the copy, or move to the project's checkout when it was all they had. */
  const settle = async (copy: RepositoryCopy) => {
    for (const { id } of copy.threads) {
      watchers.release(id)
      try {
        const scope = workspace.agentScope(id)
        for (const session of agents.list(id))
          if (!session.parentId && session.cwd !== scope.cwd)
            await agents.relocate(session.id, scope, 'Its repository was disconnected from the project')
      } catch (error) {
        console.error('Moving a thread whose repository was disconnected:', error)
      }
      agents.uncoverRepository(id, copy.cwd)
      // A resting process was started with the old folders; the next message starts it with the new ones.
      agents.releaseIdle(id)
    }
    watchers.release(`worktree:${copy.workspaceId}`)
  }

  /**
   * Disconnects the repository, first taking it out of the workspaces in `approved`. Everything is checked again under
   * the locks and before anything goes, so work that began since the review keeps every copy.
   */
  const remove = async (repoId: string, approved: readonly string[] = []) => {
    const repo = workspace.getRepository(repoId)
    const recorded = workspace.repositoryCopies(repoId)
    if (!recorded.length) return workspace.removeRepository(repoId)
    const folders = recorded.map((copy) => copy.cwd)
    await lock.runMany([`repo:${repo.root}`, ...folders.map((cwd) => `checkout:${cwd}`)], () =>
      agents.withWorkspaceReservation(folders, async () => {
        const uses = await review(repoId)
        const unseen = uses.filter((use) => !approved.includes(use.id))
        if (unseen.length)
          throw new Error(
            approved.length
              ? 'The threads that use this repository changed. Review them again.'
              : repositoryInUse(repo.name, unseen),
          )
        if (uses.some((use) => use.hold))
          throw new Error(
            'A thread that uses this repository is working or has unsaved work. Review the threads again.',
          )
        const detached: RepositoryCopy[] = []
        try {
          for (const copy of workspace.repositoryCopies(repoId)) {
            for (const shell of shellsIn(copy)) terminals.close(shell.id)
            await workspace.detachRepository(copy.workspaceId, repoId)
            detached.push(copy)
          }
          workspace.removeRepository(repoId)
        } finally {
          // After the repository itself is gone, so a thread that now reads the project does not reach for it either.
          for (const copy of detached) await settle(copy)
        }
      }),
    )
  }
  return { review, remove }
}
