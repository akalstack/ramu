import { access } from 'node:fs/promises'
import { z } from 'zod'
import { removalCommands, removalReview } from '@ramu/shared/chat/taskRemoval'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import { ARCHIVED_DELETE_MAX, type ArchivedRef } from '@ramu/shared/archivedDeletion'
import { ArchivedDeletionJob } from '../../background/archivedDeletion'
import { ThreadCleanup } from '../../background/threadCleanup'
import { deleteMergedBranches } from '../../background/mergedBranches'
import * as gitCli from '../../workspace/git'
import { conversationThreadKey } from '../../workspace/channelThreads'
import { WRITING_STATES } from '../../agent/constants'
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
  const { host, workspace, agents, terminals, loadPreferences, activity, lock } = ctx
  const { deleteThread, threadSummaries, setDone, setArchived } = threadOps(ctx)
  const threads = () => threadSummaries((tasks) => tasks)
  /** The worktrees a thread alone uses: removing the thread removes these. */
  const ownWorktrees = async (taskId: string) => {
    const task = workspace.getTask(taskId)
    if (!task.workspaceId) return []
    if (workspace.sharesWorkspace(task.workspaceId, taskId)) return []
    const ready = workspace
      .listBindings(taskId)
      .filter((binding) => binding.mode === 'worktree' && binding.setupState === 'ready')
    const present = await Promise.all(
      ready.map((binding) =>
        access(binding.cwd).then(
          () => true,
          () => false,
        ),
      ),
    )
    return ready.filter((_, index) => present[index])
  }
  const unsaved = async (taskId: string) => {
    for (const binding of await ownWorktrees(taskId)) {
      if ((await gitCli.status(binding.cwd)).entries.length) return 'uncommitted'
      if (await gitCli.unsavedCommits(binding.cwd)) return 'unpushed'
    }
    return null
  }
  const cleanup = new ThreadCleanup({
    threads,
    // A chat's thread, or one a routine sends into, is still in use however long it has been quiet.
    lasting: (taskId) =>
      workspace.getAppState(conversationThreadKey(taskId), null) !== null || !!ctx.routines?.sendsInto(taskId),
    marks: () => workspace.cleanupMarks(),
    results: () => workspace.lastResults(),
    commandsLive: (taskId) => removalCommands(terminals.listBackground(taskId)).length > 0,
    unsaved,
    staysOpen: async (taskId) => !!(await ctx.threads?.staysOpen(taskId)),
    markDone: (taskId, reason) => {
      setDone(taskId, true)
      ctx.threads?.sayDone(taskId, reason)
    },
    archive: (taskId, archived) => void setArchived(taskId, archived, { kind: 'ramu' }),
    remove: async (taskId, discardChanges) => {
      await deleteThread(
        taskId,
        (await ownWorktrees(taskId)).length > 0,
        discardChanges ? removalReview(terminals.listBackground(taskId)) : undefined,
        discardChanges,
      )
    },
    push: async (taskId) => {
      const worktrees = await ownWorktrees(taskId)
      await lock.runMany(
        worktrees.map((binding) => `checkout:${binding.cwd}`),
        async () => {
          for (const binding of worktrees) if (await gitCli.unsavedCommits(binding.cwd)) await gitCli.push(binding.cwd)
        },
      )
    },
    days: () => {
      const { doneArchiveDays, cleanupArchivedDays } = loadPreferences()
      return { done: doneArchiveDays, archived: cleanupArchivedDays }
    },
    getState: (key, fallback) => workspace.getAppState(key, fallback),
    setState: (key, value) => workspace.setAppState(key, value),
    changed: () => host.send('workspace:changed', {}),
  })
  /** When the person turned it on, the merged branches Ramu made go from every project's repositories. */
  const deleteBranches = async () => {
    if (!loadPreferences().deleteMergedBranches) return
    const kept = new Set(workspace.getAppState<{ kept?: string[] }>('thread-cleanup', {}).kept)
    const keep = new Set(
      workspace
        .listTasks()
        .filter((task) => task.pinnedAt !== null || kept.has(task.id))
        .flatMap((task) => workspace.listBindings(task.id).flatMap((binding) => binding.taskBranch ?? [])),
    )
    for (const project of workspace.listProjects())
      for (const repo of workspace.listRepositories(project.id))
        await deleteMergedBranches(repo.root, workspace.createdBranches(repo.id), keep).then(
          (names) => {
            workspace.forgetBranches(repo.id, names)
            if (names.length) console.warn(`Cleanup: deleted merged branches ${names.join(', ')} in ${repo.root}.`)
          },
          (error: unknown) => console.error(`Deleting merged branches in ${repo.root}:`, error),
        )
  }
  const sweep = () =>
    void activity
      .run('Cleaning up threads', undefined, async () => {
        await cleanup.run()
        const { toolDetailsDays, chatHistoryDays } = loadPreferences()
        await ctx.historyTrim?.run({ toolDetailsDays, chatHistoryDays })
        await deleteBranches()
      })
      .catch((error: unknown) => console.error('Cleaning up threads:', error))
  setTimeout(sweep, 30_000).unref()
  setInterval(sweep, CLEANUP_EVERY).unref()
  setInterval(
    () => void cleanup.held().catch((error: unknown) => console.error('Checking threads held from cleanup:', error)),
    HELD_EVERY,
  ).unref()
  const archivedDeletion = new ArchivedDeletionJob(
    {
      thread: (taskId) => {
        const task = workspace.listTasks().find((entry) => entry.id === taskId)
        return task ? { status: task.status, archivedAt: task.archivedAt ?? null } : null
      },
      kept: (taskId) => cleanup.isKept(taskId),
      working: (taskId) => agents.list(taskId).some((session) => WRITING_STATES.includes(session.state)),
      unsaved,
      remove: async (taskId, check) => {
        // A worktree other threads share stays with them, as cleanup leaves it; the last one is checked and takes it.
        const { workspaceId } = workspace.getTask(taskId)
        const owns = !!workspaceId && !workspace.sharesWorkspace(workspaceId, taskId)
        await deleteThread(taskId, owns, undefined, false, check)
      },
      changed: () => host.send('workspace:changed', {}),
    },
    (work) => activity.run('Deleting archived threads', undefined, work),
  )
  return {
    'tasks.archivedRefs': {
      args: z.tuple([]),
      run: () =>
        workspace
          .listTasks()
          .filter(isArchivedThread)
          .slice(0, ARCHIVED_DELETE_MAX)
          .map((task) => ({ id: task.id, archivedAt: task.archivedAt ?? null })),
    },
    'tasks.deleteArchived': {
      args: z.tuple([z.array(z.object({ id, archivedAt: z.number().nullable() })).max(ARCHIVED_DELETE_MAX)]),
      run: (refs: ArchivedRef[]) => archivedDeletion.start(refs),
    },
    'tasks.archivedDeletion': { args: z.tuple([]), run: () => archivedDeletion.status() },
    'threads.held': { args: z.tuple([]), run: () => cleanup.held() },
    'threads.keep': { args: z.tuple([id]), run: (taskId: string) => cleanup.keep(taskId) },
    'threads.pushHeld': { args: z.tuple([id]), run: (taskId: string) => cleanup.push(taskId) },
    'threads.discardHeld': { args: z.tuple([id]), run: (taskId: string) => cleanup.discard(taskId) },
  }
}
