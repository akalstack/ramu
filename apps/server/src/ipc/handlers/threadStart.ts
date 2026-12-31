import { z } from 'zod'
import { threadWorkModel } from '@ramu/shared/providers/workModel'
import type {
  MessageOrigin,
  PendingThreadStart,
  PullRequestHandoff,
  PullRequestRevert,
  PullRequestStackRebase,
} from '@ramu/shared/types'
import { stackOperations } from '../../workspace/forge/stack'
import type { UpdateBranchResult } from '@ramu/shared/pullRequestConflicts'
import type { ThreadHandover } from '../resolveConflicts'
import { agentSettings } from '../schemas'
import type { MethodTable } from '../types'

const id = z.string().min(1).max(100)
/** The id a device sent the first message under. */
const sentAs = id.optional()

/** The calls that may hand work on a pull request to a new thread, with what its first message is about. */
const HANDED_OVER = {
  'forge.updateBranch': 'Merge conflict on {0}',
  'forge.fixChecks': 'Failing checks on {0}',
  'forge.addressReviews': 'Review comments on {0}',
} as const

/** What `tasks.setup` answered: each repository's setup state. */
const bindingsOf = (result: unknown) =>
  Array.isArray(result) ? (result as { setupState?: string; setupError?: string }[]) : []

/** What a started thread still has to do on the host, by thread id, while the person may already be elsewhere. */
interface Pending {
  start: unknown[]
  /** The sending device's id for the first message. */
  messageId?: string
  link?: { repoId: string; url: string; purpose: 'work' | 'review' }
  state: PendingThreadStart['state']
  error?: string
  at: number
  running?: Promise<void>
  /** Completes the first message before the agent starts (a pull request's description, read from its service). */
  prepare?: () => Promise<void>
}

/**
 * Creates a thread and starts its agent in one call: `tasks.create`, then `tasks.setup` for a worktree, then
 * `agent.start`, each exactly as the separate methods run them (same validation, locks and errors). A phone on a slow
 * link pays one round trip instead of three or four.
 *
 * `thread.start` waits for all of it. A failure after the thread exists is returned, not thrown, with the thread: the
 * caller keeps it (and its worktree) to review or retry. A retry under the same `requestId` finds the same thread, and
 * the call is keyed by `operationKey` like `tasks.create` and `agent.start`.
 *
 * `thread.begin` answers as soon as the thread exists, so it opens and shows in the thread list at once; setting it up
 * and starting the agent go on here even when the person leaves the screen. Until the agent starts, the thread's first
 * message and any failure are read with `thread.pendingStart`; a failure keeps them, and `thread.retryStart` (or a
 * later successful `tasks.setup`, as Retry setup runs) tries again. A thread an agent started reads the same way, through
 * `agentStart`.
 */
export function registerThreadStartHandlers(
  table: MethodTable,
  changed: () => void = () => {},
  agentStart: (taskId: string) => PendingThreadStart | null = () => null,
): MethodTable {
  const part = (name: string) => {
    const method = table[name]
    if (!method) throw new Error(`Missing RPC method ${name}`)
    return method
  }
  const pending = new Map<string, Pending>()
  const create = async (input: { mode: 'current' | 'worktree' }, plan: unknown, start: unknown[]) => {
    const created = part('tasks.create')
    // The agent's settings name the model a branch named Same as thread is named with.
    const settings = agentSettings.safeParse(start[1])
    const creation =
      settings.success && !('threadModel' in input) ? { ...input, threadModel: threadWorkModel(settings.data) } : input
    return (await created.run(...created.args.parse([creation, plan]))) as { id: string; workspaceId?: string | null }
  }
  /** Starts the thread's agent, under the sending device's id for the first message when it gave one. */
  const startAgent = async (taskId: string, start: unknown[], messageId?: string) => {
    const begin = part('agent.start')
    // `agent.start` takes the message id after its start arguments and who started it.
    const [prompt, settings, attachments, context, from] = start
    const args = messageId ? [taskId, prompt, settings, attachments, context, from, messageId] : [taskId, ...start]
    return begin.run(...begin.args.parse(args))
  }
  /** Sets the thread up where it needs it and starts its agent; the entry keeps what failed. */
  const finish = (taskId: string, entry: Pending, setup: boolean): Promise<void> => {
    entry.running ??= (async () => {
      try {
        entry.state = 'setting-up'
        entry.error = undefined
        changed()
        if (entry.prepare) {
          // Without the extra detail the first message still says what to do, so a service that does not answer holds
          // nothing up.
          await entry.prepare().catch(() => {})
          entry.prepare = undefined
        }
        if (setup) {
          const bindings = await part('tasks.setup').run(taskId)
          const failed = bindingsOf(bindings).find((binding) => binding.setupState === 'failed')
          if (failed) throw new Error(failed.setupError || 'Workspace setup failed.')
        }
        entry.state = 'starting'
        changed()
        await startAgent(taskId, entry.start, entry.messageId)
        pending.delete(taskId)
        if (entry.link)
          await Promise.resolve(
            part('forge.linkPullRequest').run(taskId, entry.link.repoId, entry.link.url, entry.link.purpose),
          ).catch(() => {
            // The thread works without the link; its row picks the pull request up from its branch on the next look.
          })
      } catch (error) {
        entry.state = 'failed'
        entry.error = error instanceof Error ? error.message : String(error)
      } finally {
        entry.running = undefined
        changed()
      }
    })()
    return entry.running
  }
  const setupMethod = part('tasks.setup')
  /** Updates under way by pull request, so a second press waits for the first instead of starting another. */
  const updating = new Map<string, Promise<UpdateBranchResult>>()
  const handOver = async (
    method: keyof typeof HANDED_OVER,
    taskId: string,
    repoId: string,
    url: string,
    settings: unknown,
  ): Promise<UpdateBranchResult> => {
    const update = part(method)
    const outcome = (await update.run(...update.args.parse([taskId, repoId, url]))) as
      UpdateBranchResult | { start: ThreadHandover }
    if (!('start' in outcome)) return outcome
    const { prompt, title, projectId, checkout, files, started } = outcome.start
    const from = { kind: 'ramu', title: HANDED_OVER[method], values: { 0: url } }
    const start: unknown[] = [prompt, settings, [], [], from]
    part('agent.start').args.parse(['task', ...start])
    const input = { projectId, title, mode: 'worktree' as const, checkout }
    const task = await create(input, undefined, start)
    const entry: Pending = { start, link: { repoId, url, purpose: 'work' }, state: 'setting-up', at: Date.now() }
    pending.set(task.id, entry)
    void finish(task.id, entry, true)
    started(task.id)
    return { where: 'thread', taskId: task.id, title, conflicts: files, pushed: false }
  }
  const once = (
    method: keyof typeof HANDED_OVER,
    taskId: string,
    repoId: string,
    url: string,
    settings: unknown,
  ): Promise<UpdateBranchResult> => {
    const key = `${method} ${repoId} ${url}`
    const running = updating.get(key) ?? handOver(method, taskId, repoId, url, settings)
    updating.set(key, running)
    return running.finally(() => updating.delete(key))
  }
  return {
    'thread.start': {
      args: z.tuple([
        z.object({ mode: z.enum(['current', 'worktree']) }).passthrough(),
        z.unknown().optional(),
        z.unknown(),
        z.unknown().optional(),
        z.unknown().optional(),
        z.unknown().optional(),
      ]),
      run: async (input: { mode: 'current' | 'worktree'; messageId?: unknown }, plan: unknown, ...start: unknown[]) => {
        const messageId = sentAs.parse(input.messageId)
        const task = await create(input, plan, start)
        try {
          if (input.mode === 'worktree') await part('tasks.setup').run(task.id)
          const session = await startAgent(task.id, start, messageId)
          return { task, session }
        } catch (error) {
          return { task, session: null, error: error instanceof Error ? error.message : String(error) }
        }
      },
    },
    'thread.begin': {
      args: z.tuple([
        z.object({ mode: z.enum(['current', 'worktree']) }).passthrough(),
        z.unknown().optional(),
        z.unknown(),
        z.unknown().optional(),
        z.unknown().optional(),
        z.unknown().optional(),
        z.object({ repoId: id, url: z.string().url().max(2000), purpose: z.enum(['work', 'review']) }).optional(),
      ]),
      run: async (
        input: { mode: 'current' | 'worktree'; workspaceId?: string; messageId?: unknown },
        plan: unknown,
        prompt: unknown,
        settings: unknown,
        attachments: unknown,
        context: unknown,
        link?: Pending['link'],
      ) => {
        const start = [prompt, settings, attachments, context]
        const messageId = sentAs.parse(input.messageId)
        // The same checks agent.start makes, before the thread exists, so a refused message makes no thread.
        part('agent.start').args.parse(['task', ...start])
        const task = await create(input, plan, start)
        const entry: Pending = {
          start,
          ...(messageId ? { messageId } : {}),
          ...(link ? { link } : {}),
          state: 'setting-up',
          at: Date.now(),
        }
        pending.set(task.id, entry)
        // A shared worktree is ready, unless it was gone and the thread got a new one instead.
        const shared = !!input.workspaceId && task.workspaceId === input.workspaceId
        void finish(task.id, entry, input.mode === 'worktree' && !shared)
        return { task }
      },
    },
    // A pull request opened in a thread: the thread already on it, or a new worktree on its branch made at once from
    // what the host already knows. Its description is read while the thread sets up, so nothing waits on the screen
    // that asked.
    'thread.beginPullRequest': {
      args: z.tuple([id, id, z.string().url().max(2000), z.enum(['work', 'review']), id, z.unknown().optional()]),
      run: async (
        taskId: string,
        repoId: string,
        url: string,
        purpose: 'work' | 'review',
        projectId: string,
        settings: unknown,
      ): Promise<{ task: { id: string } } | { existing: string }> => {
        const handoff = part('forge.pullRequestHandoff')
        const read = async (description: boolean) =>
          (await handoff.run(...handoff.args.parse([taskId, repoId, url, purpose, description]))) as PullRequestHandoff
        const quick = await read(false)
        if (quick.existing) return { existing: quick.existing.taskId }
        if (!quick.checkout) throw new Error('This pull request comes from a fork that cannot be checked out here.')
        // Ramu writes this first message from the pull request, so it shows as Ramu's and not as the person's words.
        const from = {
          kind: 'ramu',
          title: purpose === 'review' ? 'Review the pull request {0}' : 'Work on the pull request {0}',
          values: { 0: quick.title },
        }
        const start: unknown[] = [quick.prompt, settings, [], [], from]
        part('agent.start').args.parse(['task', ...start])
        const input = { projectId, title: quick.title, mode: 'worktree' as const, checkout: quick.checkout }
        const task = await create(input, undefined, start)
        const entry: Pending = {
          start,
          link: { repoId, url, purpose },
          state: 'setting-up',
          at: Date.now(),
          prepare: async () => {
            start[0] = (await read(true)).prompt
          },
        }
        pending.set(task.id, entry)
        void finish(task.id, entry, true)
        return { task }
      },
    },
    // A revert that conflicts goes on in a new worktree on its branch, whose agent resolves it and opens the pull request.
    'thread.beginRevert': {
      args: z.tuple([id, id, z.string().url().max(2000), id, z.unknown().optional()]),
      run: async (
        taskId: string,
        repoId: string,
        url: string,
        projectId: string,
        settings: unknown,
      ): Promise<PullRequestRevert> => {
        const revert = part('forge.revertPullRequest')
        const outcome = (await revert.run(...revert.args.parse([taskId, repoId, url]))) as PullRequestRevert & {
          prompt?: string
        }
        if (outcome.kind !== 'conflicts') return outcome
        const { prompt, ...conflicts } = outcome
        const from = { kind: 'ramu', title: 'Finish the revert {0}', values: { 0: conflicts.title } }
        const start: unknown[] = [prompt ?? '', settings, [], [], from]
        part('agent.start').args.parse(['task', ...start])
        const input = {
          projectId,
          title: conflicts.title,
          mode: 'worktree' as const,
          checkout: { repoId, branch: conflicts.branch },
        }
        const task = await create(input, undefined, start)
        const entry: Pending = { start, state: 'setting-up', at: Date.now() }
        pending.set(task.id, entry)
        void finish(task.id, entry, true)
        return { ...conflicts, taskId: task.id }
      },
    },
    // A layer that conflicts goes on in a new worktree on its branch, whose agent resolves it and pushes it.
    'thread.beginStackRebase': {
      args: z.tuple([id, id, z.string().url().max(2000), id, z.unknown().optional()]),
      run: async (
        taskId: string,
        repoId: string,
        url: string,
        projectId: string,
        settings: unknown,
      ): Promise<PullRequestStackRebase> => {
        const rebase = part('forge.rebaseStack')
        const outcome = (await rebase.run(...rebase.args.parse([taskId, repoId, url]))) as PullRequestStackRebase & {
          prompt?: string
        }
        if (outcome.kind !== 'conflicts') return outcome
        const { prompt, ...conflicts } = outcome
        const title = `Rebase #${conflicts.number} onto the stack`
        const from = { kind: 'ramu', title: 'Finish rebasing #{0}', values: { 0: String(conflicts.number) } }
        const start: unknown[] = [prompt ?? '', settings, [], [], from]
        part('agent.start').args.parse(['task', ...start])
        const input = { projectId, title, mode: 'worktree' as const, checkout: { repoId, branch: conflicts.branch } }
        const task = await create(input, undefined, start)
        const entry: Pending = { start, state: 'setting-up', at: Date.now() }
        pending.set(task.id, entry)
        void finish(task.id, entry, true)
        const operation = stackOperations.of(repoId, url)
        if (operation) operation.taskId = task.id
        return { ...conflicts, taskId: task.id }
      },
    },
    // Conflicts with no thread on the pull request go on in a new worktree on its branch, whose agent resolves them.
    'forge.updateBranch': {
      args: z.tuple([id, z.string().min(1).max(200), z.string().url().max(2000), z.unknown().optional()]),
      run: (taskId: string, repoId: string, url: string, settings: unknown): Promise<UpdateBranchResult> =>
        once('forge.updateBranch', taskId, repoId, url, settings),
    },
    // Failing checks with no thread on the pull request start one on its branch the same way.
    'forge.fixChecks': {
      args: z.tuple([id, z.string().min(1).max(200), z.string().url().max(2000), z.unknown().optional()]),
      run: (taskId: string, repoId: string, url: string, settings: unknown): Promise<UpdateBranchResult> =>
        once('forge.fixChecks', taskId, repoId, url, settings),
    },
    'forge.addressReviews': {
      args: z.tuple([id, z.string().min(1).max(200), z.string().url().max(2000), z.unknown().optional()]),
      run: (taskId: string, repoId: string, url: string, settings: unknown): Promise<UpdateBranchResult> =>
        once('forge.addressReviews', taskId, repoId, url, settings),
    },
    'thread.pendingStart': {
      args: z.tuple([id]),
      run: (taskId: string): PendingThreadStart | null => {
        const entry = pending.get(taskId)
        if (!entry) return agentStart(taskId)
        const settings = agentSettings.safeParse(entry.start[1])
        return {
          prompt: typeof entry.start[0] === 'string' ? entry.start[0] : '',
          ...(entry.start[4] ? { from: entry.start[4] as MessageOrigin } : {}),
          ...(settings.success ? { settings: settings.data } : {}),
          state: entry.state,
          ...(entry.messageId ? { messageId: entry.messageId } : {}),
          ...(entry.error ? { error: entry.error } : {}),
          at: entry.at,
        }
      },
    },
    'thread.retryStart': {
      args: z.tuple([id]),
      run: async (taskId: string) => {
        const entry = pending.get(taskId)
        if (!entry) return
        await finish(taskId, entry, true)
        if (entry.state === 'failed') throw new Error(entry.error ?? 'The agent did not start.')
      },
    },
    // Retry setup in the thread finishes a start that was waiting on it.
    'tasks.setup': {
      ...setupMethod,
      run: async (...args: unknown[]) => {
        const result = await setupMethod.run(...args)
        const taskId = args[0] as string
        const entry = pending.get(taskId)
        const ready = bindingsOf(result).every((binding) => binding.setupState === 'ready')
        if (entry && !entry.running && entry.state === 'failed' && ready) void finish(taskId, entry, false)
        return result
      },
    },
  }
}
