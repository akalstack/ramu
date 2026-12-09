import { existsSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { z } from 'zod'
import { removalCommands, removalReview } from '@ramu/shared/chat/taskRemoval'
import { briefLine } from '@ramu/shared/morningBrief'
import { BRIEF_DRAFT_MAX } from '@ramu/shared/briefAccounts'
import { ramuMessage } from '@ramu/shared/chat/visibleMessage'
import { DEFAULT_AGENT_SETTINGS, type ModelPreferences } from '@ramu/shared/types'
import { resolveWorkModel, upkeepChoice, withWorkModel } from '@ramu/shared/providers/workModel'
import { folderBytes, ThreadCleanup } from '../../background/threadCleanup'
import { MorningBriefs } from '../../background/morningBrief'
import { BriefAccountsReader } from '../../background/briefAccounts'
import { CALENDAR_SERVERS, MAIL_SERVERS } from '../../connectors/suites/watch'
import * as gitCli from '../../workspace/git'
import { threadOps } from '../threadOps'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/**
 * How often cleanup looks; how often what it holds is checked again, since the host does not watch Git refs and a
 * thread can commit, push or be archived between reads; and how often the brief checks whether its time has come.
 */
const CLEANUP_EVERY = 3_600_000
const HELD_EVERY = 60_000
const BRIEF_EVERY = 60_000

/**
 * Cleanup without asking, and the morning brief: both from the host's own state, with no model call but the brief's one
 * pass over the mail of the accounts the person chose.
 */
export const registerCleanupHandlers: RegisterHandlers = (ctx) => {
  const { host, workspace, terminals, routines, notices, loadPreferences, activity, lock, notifyBrief } = ctx
  const { plugins, agents, ramuChat } = ctx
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
  const accounts = plugins
    ? new BriefAccountsReader({
        parts: async () => {
          const chosen = new Set(loadPreferences().morningBriefAccounts)
          if (!chosen.size) return []
          const installed = plugins.list()
          const parts = await plugins.suiteParts([...MAIL_SERVERS, ...CALENDAR_SERVERS], null)
          return parts.flatMap((entry) => {
            const plugin = installed.find((item) => item.id === entry.source.split(':')[0])
            if (!plugin || !chosen.has(plugin.id)) return []
            const account = plugin.credentials.find((slot) => slot.account)?.account ?? entry.part.label
            return [{ ...entry, account }]
          })
        },
        analyze: async (prompt) => {
          const settings = withWorkModel(
            DEFAULT_AGENT_SETTINGS,
            resolveWorkModel(upkeepChoice(loadPreferences().intelligence), {
              models: workspace.getAppState<ModelPreferences | null>('model-preferences', null),
            }),
          )
          return (await agents.analyze(prompt, settings, 30_000, { timeoutMs: 120_000, defer: true, purpose: 'brief' }))
            .message
        },
        getState: (key, fallback) => workspace.getAppState(key, fallback),
        setState: (key, value) => workspace.setAppState(key, value),
      })
    : null
  const briefs = new MorningBriefs({
    ...(accounts ? { accounts } : {}),
    time: () => loadPreferences().morningBrief,
    threads,
    projects: () => workspace.listProjects(),
    results: () => workspace.lastResults(),
    archived: () =>
      new Set([...workspace.cleanupMarks()].flatMap(([taskId, marks]) => (marks.archivedAt ? [taskId] : []))),
    reply: (taskId) => workspace.lastReply(taskId),
    routines: () => routines.list(),
    cleanup: () => cleanup.week(),
    notices: () => notices?.list() ?? [],
    getState: (key, fallback) => workspace.getAppState(key, fallback),
    setState: (key, value) => workspace.setAppState(key, value),
    deliver: (brief, previousDay) => {
      if (previousDay) notices?.dismiss(`brief:${previousDay}`)
      const body = briefLine(brief)
      notices?.raise({
        id: `brief:${brief.day}`,
        taskId: '',
        sessionId: '',
        kind: 'brief',
        title: 'Morning brief',
        body,
        at: brief.at,
      })
      notifyBrief?.(`brief:${brief.day}`, 'Morning brief', body)
    },
    dismiss: (day) => notices?.dismiss(`brief:${day}`),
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
  setInterval(
    () => void briefs.tick().catch((error: unknown) => console.error('Sending the morning brief:', error)),
    BRIEF_EVERY,
  ).unref()
  return {
    'threads.brief': { args: z.tuple([]), run: () => briefs.today() },
    'threads.dismissBrief': {
      args: z.tuple([z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
      run: (day: string) => briefs.dismiss(day),
    },
    'threads.briefDraft': {
      args: z.tuple([z.string().min(1).max(1000), z.string().max(BRIEF_DRAFT_MAX)]),
      run: (itemId: string, draft: string) => accounts?.saveDraft(itemId, draft),
    },
    'threads.briefDone': {
      args: z.tuple([z.string().min(1).max(1000)]),
      run: (itemId: string) => accounts?.done(itemId),
    },
    'threads.briefSend': {
      args: z.tuple([z.string().min(1).max(1000), z.string().trim().min(1).max(BRIEF_DRAFT_MAX)]),
      run: async (itemId: string, draft: string): Promise<{ taskId: string }> => {
        if (!accounts || !ramuChat) throw new Error('This host cannot send mail.')
        const { prompt, subject } = accounts.send(itemId, draft)
        // Ramu's chat sends it with the mail connector's send tool, which asks the person on its approval card.
        const chat = await ramuChat.ensure()
        const session = agents.list(chat.taskId).findLast((entry) => !entry.parentId)
        if (!session) throw new Error('Ramu’s chat is not ready yet.')
        await agents.submit(
          session.id,
          prompt,
          'queue',
          [],
          undefined,
          false,
          ramuMessage('Send the reply to {0}', { '0': subject }),
        )
        return { taskId: chat.taskId }
      },
    },
    'threads.held': { args: z.tuple([]), run: () => cleanup.held() },
    'threads.keep': { args: z.tuple([id]), run: (taskId: string) => cleanup.keep(taskId) },
    'threads.pushHeld': { args: z.tuple([id]), run: (taskId: string) => cleanup.push(taskId) },
    'threads.discardHeld': { args: z.tuple([id]), run: (taskId: string) => cleanup.discard(taskId) },
    'threads.undoCleanup': { args: z.tuple([]), run: () => cleanup.undo() },
  }
}
