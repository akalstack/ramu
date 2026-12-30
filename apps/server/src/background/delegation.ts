import { withoutEmails } from '@ramu/shared/providers/providers'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { clipText } from '@ramu/shared/text'
import { providerName } from '@ramu/shared/providers/providers'
import { NO_PROJECT, type AgentSessionInfo, type AgentSettings, type Task } from '@ramu/shared/types'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import type { NativeFork } from '../agent/sessionStarter'
import { isHelperThread, isReadOnlyThread, refuseInHelper } from '../agent/readOnlyThreads'
import { RequestReplay } from '../agent/requestReplay'
import { agentSettings } from '../ipc/schemas'
import { providerAdapter } from '../providers/adapters'
import type { SubagentGate } from './subagentGate'
import { REPOSITORY_INPUT, type RepositoryReach } from '../workspace/agentRepositories'
import type { Workspace } from '../workspace/workspace'
import { FORK_KINDS, nativeFork } from './threadForks'
import { BRIEF, MAX_DEPTH, type ThreadService } from './threads'

/**
 * A delegated helper on the caller's own provider starts as a fork of the caller's provider session, with the whole
 * conversation, only while that conversation is at most this many tokens. The fork's system prompt is the helper's, not
 * the caller's, so none of the conversation is served from the caller's prompt cache: the child pays for all of it as
 * new input on its first request and carries it on every turn after. Up to about a fifth of a 200K window that costs
 * less than the caller writing a long brief and the helper reading again the files the caller already read; past it most
 * of the conversation has nothing to do with one piece of work, so a written brief is cheaper and keeps the helper on it.
 */
export const FORK_CONTEXT_LIMIT = 40_000

/** The most helpers one thread runs at once. */
export const MAX_DELEGATES = 5

const WORKING = new Set(['starting', 'running', 'needs-input'])

/** What delegating needs from the rest of the host. */
export interface DelegationHost {
  db: Db
  agents: Pick<AgentService, 'get' | 'list' | 'rowsOfKinds' | 'context' | 'threadsStarted'>
  workspace: Pick<Workspace, 'getTask' | 'listProjects' | 'projectFolder'>
  threads: Pick<
    ThreadService,
    | 'start'
    | 'plan'
    | 'depthOf'
    | 'stopStarted'
    | 'localModel'
    | 'currentSettings'
    | 'checkAllowed'
    | 'contextOf'
    | 'workingInCheckout'
  >
  /** The repositories a session may name for a helper; absent in tests that never name one. */
  reach?: (session: AgentSessionInfo) => RepositoryReach
  /** The person's Subagents setting and what the host and plan have left; absent in tests that do not limit them. */
  subagents?: Pick<SubagentGate, 'mode' | 'denied' | 'admit' | 'gone'>
}

/** The thread's helpers still working, by thread. */
export function helpersAtWork(db: Db, agents: Pick<AgentService, 'list'>, taskId: string): string[] {
  const rows = db.prepare('SELECT target_task_id AS id FROM thread_links WHERE source_task_id = ?').all(taskId) as {
    id: string
  }[]
  return rows
    .map((row) => row.id)
    .filter((id) => {
      if (!isHelperThread(db, id)) return false
      const session = agents
        .list(id)
        .filter((entry) => !entry.parentId)
        .at(-1)
      return !!session && WORKING.has(session.state)
    })
}

/** What `delegate` takes, bounded at the boundary. */
export const delegateInput = {
  task: BRIEF.describe(
    'A complete brief: the goal, what to look at or change, what you already know, and what to answer with. Unless the helper forks this conversation, it has not seen it.',
  ),
  title: z.string().trim().min(1).max(200).optional(),
  model: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .describe('A model handle from agent_models. Leave it out to run on your own model, as your own sub-agent.'),
  effort: agentSettings.shape.effort.unwrap().optional(),
  writes: z.boolean().optional().describe('true: it may change files in this checkout. Default: it only reads.'),
  worktree: z
    .boolean()
    .optional()
    .describe('true: it changes code in a worktree of its own, on its own branch. Only when asked or when it must.'),
  repository: z.string().trim().min(1).max(200).optional().describe(`Where the helper works. ${REPOSITORY_INPUT}`),
  requestId: z
    .string()
    .min(1)
    .max(120)
    .optional()
    .describe('Any unique string; sending the same call again returns the first result instead of repeating it.'),
}

type DelegateArgs = z.infer<z.ZodObject<typeof delegateInput>>

export const DELEGATE_DESCRIPTION = `Hand one piece of this thread's work to a helper on another model or provider, or where your runtime has no sub-agents. Write task as a complete brief. Ramu starts the helper in this checkout, or in that of the repository you name, and its answer comes into this turn; on your own model (no model, effort or worktree) the call only returns the brief for your own sub-agent tool. It only reads unless writes is true; worktree true gives it its own branch. It never has more access than this thread and cannot start agents. delegate_cancel stops one.`

/**
 * `delegate`: work a thread splits off inside itself. On the caller's own provider and settings it is the runtime's own
 * sub-agent, which Ramu only describes; otherwise a helper thread on the caller's checkout that reports into its turn,
 * stops with it, never has more access and starts no agents of its own.
 */
export class Delegation {
  constructor(private readonly host: DelegationHost) {}

  private readonly replays = new RequestReplay<unknown>()

  register(server: McpServer, sessionId: string): void {
    const session = this.host.agents.get(sessionId)
    // Ramu's own sub-sessions and helpers do their work themselves.
    if (session.parentId || isHelperThread(this.host.db, session.taskId)) return
    if (this.host.subagents?.mode() === 'off') return
    server.registerTool(
      'delegate',
      { description: DELEGATE_DESCRIPTION, inputSchema: delegateInput },
      (args: DelegateArgs) =>
        reply(() =>
          args.requestId
            ? this.replays.run(`${sessionId}:${args.requestId}`, () => this.delegate(sessionId, args))
            : this.delegate(sessionId, args),
        ),
    )
    server.registerTool(
      'delegate_cancel',
      {
        description:
          'Stop a helper delegate started in this thread, by its threadId, when its work is no longer needed. Your own sub-agents stop with your sub-agent tool instead.',
        inputSchema: { threadId: z.string().trim().min(1).max(100) },
      },
      ({ threadId }: { threadId: string }) => reply(() => this.cancel(sessionId, threadId)),
    )
  }

  async delegate(sessionId: string, args: DelegateArgs): Promise<Record<string, unknown>> {
    const { agents, workspace, threads } = this.host
    const caller = agents.get(sessionId)
    refuseInHelper(this.host.db, caller.taskId)
    const denied = this.host.subagents?.denied(sessionId)
    if (denied) throw new Error(denied)
    const worktree = args.worktree === true
    const writes = worktree || args.writes === true
    const own = threads.currentSettings(caller)
    const settings = args.model || args.effort ? await threads.localModel(own, args.model, args.effort) : own
    const title = args.title ?? clipText(args.task.split('\n')[0]!.trim(), 80)
    const sameSettings =
      settings.provider === own.provider &&
      (settings.model ?? null) === (own.model ?? null) &&
      (settings.effort ?? null) === (own.effort ?? null)
    const subagents = providerAdapter(own.provider).native?.subagentModel
    const callerTask = workspace.getTask(caller.taskId)
    const elsewhere = this.elsewhere(caller, callerTask, args.repository)
    if (sameSettings && !worktree && subagents) {
      const model = own.model ? subagents(own.model) : null
      if (elsewhere) {
        const busy = writes ? threads.workingInCheckout(elsewhere.id, caller.taskId) : null
        if (busy)
          throw new Error(
            `"${busy}" works in ${elsewhere.name}'s checkout. Pass worktree true, start a thread there, or wait for it.`,
          )
        return {
          subagent: {
            title,
            ...(model ? { model } : {}),
            prompt: `Work in ${elsewhere.folder} (the repository ${elsewhere.name}). Read its AGENTS.md or CLAUDE.md first and follow it.\n\n${args.task}`,
            writes,
          },
          next: `Run it now with your own sub-agent tool (Claude's Agent tool, Codex's spawn_agent)${model ? ' on that model' : ''}, with that prompt; add what it needs from this conversation, since it has not seen it. It works in ${elsewhere.name}'s own folder${writes ? ' and may change files there' : ' and only reads'}. Nothing was started in Ramu.`,
        }
      }
      return {
        subagent: { title, ...(model ? { model } : {}), prompt: args.task, writes },
        next: `Run it now with your own sub-agent tool (Claude's Agent tool, Codex's spawn_agent)${model ? ' on that model' : ''}, with that prompt; add what it needs from this conversation, since it has not seen it. It works in this checkout${writes ? ' and may change files there' : ' and only reads'}. Nothing was started in Ramu.`,
      }
    }
    if (settings.provider !== own.provider) threads.checkAllowed(settings)
    // localModel keeps the caller's access; a helper never runs with more.
    if (ACCESS_RANK[settings.access] > ACCESS_RANK[own.access])
      throw new Error('A helper cannot have more access than this thread.')
    const depth = threads.depthOf(caller.taskId) + 1
    if (depth > MAX_DEPTH)
      throw new Error('This thread is too deep in a chain of started threads to start a helper. Do the work yourself.')
    const running = helpersAtWork(this.host.db, agents, caller.taskId)
    if (running.length >= MAX_DELEGATES)
      throw new Error(
        `This thread already has ${running.length} helpers working. Wait for their answers, or stop one with delegate_cancel.`,
      )
    if (writes && !worktree && !elsewhere && running.some((child) => this.writesIn(child, callerTask)))
      throw new Error('A helper already changes files in this checkout. Wait for it, or pass worktree true.')
    const projectName =
      callerTask.projectId === NO_PROJECT
        ? 'No project'
        : (workspace.listProjects().find((project) => project.id === callerTask.projectId)?.name ??
          callerTask.projectId)
    const brief = helperBrief(args.task, writes && !worktree)
    const [planned] = worktree
      ? await threads.plan(
          [{ prompt: brief, title, checkout: 'worktree', ...(elsewhere ? { project: elsewhere.id } : {}) }],
          callerTask,
          settings,
        )
      : elsewhere
        ? await threads.plan(
            [{ prompt: brief, title, checkout: 'current', project: elsewhere.id, readOnly: !writes }],
            callerTask,
            settings,
          )
        : [
            {
              prompt: brief,
              title,
              projectId: callerTask.projectId,
              projectName,
              mode: callerTask.mode,
              // The caller's own checkout, read (or changed) in place: no new worktree, setup or install.
              workspaceId: callerTask.workspaceId,
              readOnly: !writes,
            },
          ]
    if (!planned) throw new Error('Could not plan the helper.')
    const fork = worktree || elsewhere ? null : this.forkOf(caller, callerTask, settings, args.task, writes)
    // Counted from here until its own agent shows as working, so calls made together do not all find room.
    const callId = `helper:${randomUUID()}`
    const refused = this.host.subagents?.admit({ taskId: caller.taskId, sessionId, settings, callId, helper: true })
    if (refused) throw new Error(refused.reason)
    const started = await threads
      .start([{ ...planned, helper: true, ...(fork ? { fork } : {}) }], {
        source: { taskId: caller.taskId, sessionId },
        settings,
        context: threads.contextOf(caller, callerTask),
        depth,
      })
      .finally(() => this.host.subagents?.gone(callId))
    const child = started[0]
    if (!child || child.error) throw new Error(child?.error ?? 'The helper could not start.')
    agents.threadsStarted(sessionId, started)
    return {
      threadId: child.taskId,
      title: child.title,
      model: `${providerName(settings.provider)} ${settings.model ?? ''}`.trim(),
      context: fork ? 'forked' : 'brief',
      checkout: planned.mode === 'worktree' && (worktree || elsewhere) ? 'worktree' : 'shared',
      ...(elsewhere ? { repository: elsewhere.name } : {}),
      ...(planned.checkoutNote ? { note: planned.checkoutNote } : {}),
      writes,
      next: 'Its answer comes into this turn when it finishes, or starts your next turn when you are idle; carry on meanwhile or end your turn, and do not poll. delegate_cancel stops it.',
    }
  }

  /** The repository a helper was asked to work in, when it is not the caller's own. */
  private elsewhere(caller: AgentSessionInfo, callerTask: Task, repository?: string) {
    if (!repository) return null
    if (!this.host.reach) throw new Error('This thread cannot name another repository here.')
    const { id, name } = this.host.reach(caller).named(repository)
    if (id === callerTask.projectId) return null
    const project = this.host.workspace.listProjects().find((entry) => entry.id === id)
    const folder = project && this.host.workspace.projectFolder(project)
    if (!folder) throw new Error(`${name} has no folder on this host.`)
    return { id, name, folder }
  }

  async cancel(sessionId: string, threadId: string): Promise<{ stopped: boolean }> {
    const caller = this.host.agents.get(sessionId)
    const linked = this.host.db
      .prepare('SELECT 1 FROM thread_links WHERE source_task_id = ? AND target_task_id = ?')
      .get(caller.taskId, threadId)
    if (!linked || !isHelperThread(this.host.db, threadId))
      throw new Error(`No helper ${threadId} was delegated from this thread. Check the threadId delegate returned.`)
    const { stopped } = await this.host.threads.stopStarted([threadId], true)
    return { stopped: stopped > 0 }
  }

  private writesIn(childId: string, callerTask: Task): boolean {
    if (isReadOnlyThread(this.host.db, childId)) return false
    try {
      const child = this.host.workspace.getTask(childId)
      return child.projectId === callerTask.projectId && child.workspaceId === callerTask.workspaceId
    } catch {
      return false
    }
  }

  /**
   * The caller's provider session forked at its latest reply, for a helper on the same provider and login in the same
   * checkout while the conversation is short (see FORK_CONTEXT_LIMIT). A thread with no project has a folder of its own
   * per thread, where the provider would not find the session, so it is always briefed.
   */
  private forkOf(
    caller: AgentSessionInfo,
    callerTask: Task,
    settings: AgentSettings,
    task: string,
    writes: boolean,
  ): NativeFork | null {
    if (callerTask.projectId === NO_PROJECT || settings.provider !== caller.settings.provider) return null
    if (!forkFits(this.host.agents.context(caller.id)?.used)) return null
    // Every delegate call comes through here, so only the replies and session starts are read, not the transcript.
    const rows = this.host.agents.rowsOfKinds(caller.id, FORK_KINDS)
    const reply = rows.findLast(({ event }) => event.kind === 'text' && !event.agentId && !!event.text.trim())
    if (!reply) return null
    return nativeFork(caller, rows, reply.seq, forkedBrief(task, writes))
  }
}

/** Whether a conversation of `used` tokens is short enough to fork; an unknown size is briefed. */
export const forkFits = (used: number | null | undefined): boolean =>
  typeof used === 'number' && used >= 0 && used <= FORK_CONTEXT_LIMIT

const ACCESS_RANK: Record<AgentSettings['access'], number> = { edits: 0, auto: 1, full: 2 }

/** A helper that writes beside its caller is told so, since a helper otherwise only reads. */
function helperBrief(task: string, sharedWriter: boolean): string {
  return sharedWriter
    ? `${task}\n\nYou may change files in this checkout, which the thread that started you shares: change only what this request covers, and do not commit, push or start servers unless it says so.`
    : task
}

/** The first message of a helper forked from its caller's conversation, which it already has. */
function forkedBrief(task: string, writes: boolean): string {
  return `You are now a helper forked from the conversation above, to do one piece of that work and answer with the result. Do only this request; ${writes ? 'you may change files in this checkout, which the thread that started you shares, but do not commit, push or start servers unless it says so' : 'only read: do not edit files, commit or push'}.\n\n${task}`
}

async function reply(work: () => Promise<unknown>) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] }
  } catch (error) {
    return {
      isError: true,
      content: [{ type: 'text' as const, text: withoutEmails(error instanceof Error ? error.message : String(error)) }],
    }
  }
}
