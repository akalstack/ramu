import { existsSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { z } from 'zod'
import { removalCommands, removalReview } from '@ramu/shared/chat/taskRemoval'
import { folderBytes, ThreadCleanup } from '../../background/threadCleanup'
import * as gitCli from '../../workspace/git'
import { conversationThreadKey } from '../../workspace/channelThreads'
import { threadOps } from '../threadOps'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/**
 * How often cleanup looks, and how often what it holds is checked again, since the host does not watch Git refs and a
 * thread can commit, push or be archived between reads.
 */
const CLEANUP_EVERY = 3_600_000
const HELD_EVERY = 60_000

/** Cleanup without asking, from the host's own state with no model call. */
export const registerCleanupHandlers: RegisterHandlers = (ctx) => {
  const { host, workspace, terminals, loadPreferences, activity, lock } = ctx
  const { deleteThread, threadSummaries, setDone, setArchived } = threadOps(ctx)
  const threads = () => threadSummaries((tasks) => tasks)
  /** The worktrees a thread alone uses: removing the thread removes these. */
  const ownWorktrees = (taskId: string) => {
    const task = workspace.getTask(taskId)
    if (!task.workspaceId) return []
    if (workspace.listTasks().some((other) => other.id !== taskId && other.workspaceId === task.workspaceId)) return []
    return workspace
      .listBindings(taskId)
      .filter((binding) => binding.mode === 'worktree' && binding.setupState === 'ready' && existsSync(binding.cwd))
  }
  const cleanup = new ThreadCleanup({
    threads,
    lasting: (taskId) => workspace.getAppState(conversationThreadKey(taskId), null) !== null,
    archived: () =>
      new Set(
        workspace
          .listTasks()
          .filter((task) => task.status === 'archived')
          .map((task) => task.id),
      ),
    marks: () => workspace.cleanupMarks(),
    results: () => workspace.lastResults(),
    commandsLive: (taskId) => removalCommands(terminals.listBackground(taskId)).length > 0,
    unsaved: async (taskId) => {
      for (const binding of ownWorktrees(taskId)) {
        if ((await gitCli.status(binding.cwd)).entries.length) return 'uncommitted'
        if (await gitCli.unsavedCommits(binding.cwd)) return 'unpushed'
      }
      return null
    },
    markDone: (taskId) => void setDone(taskId, true),
    archive: setArchived,
    remove: async (taskId, discardChanges) => {
      const worktrees = ownWorktrees(taskId)
      let bytes = 0
      for (const binding of worktrees) bytes += await folderBytes(binding.cwd)
      await deleteThread(
        taskId,
        worktrees.length > 0,
        discardChanges ? removalReview(terminals.listBackground(taskId)) : undefined,
        discardChanges,
      )
      return { worktrees: worktrees.length, bytes }
    },
    push: async (taskId) => {
      const worktrees = ownWorktrees(taskId)
      await lock.runMany(
        worktrees.map((binding) => `checkout:${binding.cwd}`),
        async () => {
          for (const binding of worktrees) if (await gitCli.unsavedCommits(binding.cwd)) await gitCli.push(binding.cwd)
        },
      )
    },
    disk: async () => {
      const disk = await statfs(host.userData).catch(() => null)
      return disk ? { free: disk.bavail * disk.bsize, total: disk.blocks * disk.bsize } : null
    },
    archivedDays: () => loadPreferences().cleanupArchivedDays,
    getState: (key, fallback) => workspace.getAppState(key, fallback),
    setState: (key, value) => workspace.setAppState(key, value),
    changed: () => host.send('workspace:changed', {}),
  })
  const sweep = () =>
    void activity
      .run('Cleaning up threads', undefined, () => cleanup.run())
      .catch((error: unknown) => console.error('Cleaning up threads:', error))
  setTimeout(sweep, 30_000).unref()
  setInterval(sweep, CLEANUP_EVERY).unref()
  setInterval(
    () => void cleanup.held().catch((error: unknown) => console.error('Checking threads held from cleanup:', error)),
    HELD_EVERY,
  ).unref()
  return {
    'threads.held': { args: z.tuple([]), run: () => cleanup.held() },
    'threads.keep': { args: z.tuple([id]), run: (taskId: string) => cleanup.keep(taskId) },
    'threads.pushHeld': { args: z.tuple([id]), run: (taskId: string) => cleanup.push(taskId) },
    'threads.discardHeld': { args: z.tuple([id]), run: (taskId: string) => cleanup.discard(taskId) },
    'threads.undoCleanup': { args: z.tuple([]), run: () => cleanup.undo() },
  }
}
