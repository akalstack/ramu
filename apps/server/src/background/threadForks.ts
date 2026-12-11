import { randomUUID } from 'node:crypto'
import { translate } from '@ramu/shared/i18n'
import { clipText } from '@ramu/shared/text'
import {
  FORK_GROUP,
  forkHasOwnCheckout,
  forkRequest,
  forkTranscript,
  forkedFrom,
  mergeBackMessage,
  type MergeBackResult,
} from '@ramu/shared/chat/threadFork'
import type { AgentEvent, AgentSessionInfo, AppPreferences, StartedThread, Task } from '@ramu/shared/types'
import type { AgentService } from '../agent'
import type { NativeFork } from '../agent/sessionStarter'
import type { Workspace } from '../workspace/workspace'
import type { ShipService } from './ship'
import type { ThreadService } from './threads'

/** What forking and merging back need from the rest of the host. */
export interface ThreadForksHost {
  agents: Pick<AgentService, 'get' | 'list' | 'events' | 'rowsOfKinds' | 'submit'>
  workspace: Pick<Workspace, 'getTask' | 'listProjects' | 'listBindings' | 'getAppState'>
  threads: Pick<ThreadService, 'start' | 'depthOf'>
  ship?: Pick<ShipService, 'deliver'>
  /** Calls another method of this host, as the person would: Merge back marks the fork done through it. */
  invoke(method: string, args: unknown[]): Promise<unknown>
}

const WORKING = new Set(['starting', 'running'])

/**
 * **Fork from here** and **Merge back**: a new thread from one of a thread's replies, in the same checkout and on the
 * same model, and the one message that brings its outcome back. The fork is linked to its thread like a thread it
 * started, without reporting back on its own: the person decides when its result goes back.
 */
export class ThreadForks {
  constructor(private readonly host: ThreadForksHost) {}

  async fork(sessionId: string, replySeq: number): Promise<StartedThread> {
    const { agents, workspace, threads } = this.host
    const session = agents.get(sessionId)
    if (session.parentId) throw new Error('Fork from a reply in the thread itself, not in a helper.')
    const task = workspace.getTask(session.taskId)
    const events = agents.events(sessionId)
    const reply = events[replySeq - 1]
    if (!reply || reply.kind !== 'text' || reply.agentId || !reply.text.trim())
      throw new Error('That reply is no longer in this thread.')
    const transcript = forkTranscript(events, replySeq)
    const native = nativeFork(
      session,
      events.map((event, index) => ({ seq: index + 1, event })),
      replySeq,
      forkRequest(task.title, null),
    )
    const language = workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).language
    const title = clipText(translate(language === 'id' ? 'id' : 'en', 'Fork: {0}', { '0': task.title }), 200)
    const project = workspace.listProjects().find((entry) => entry.id === task.projectId)
    const [started] = await threads.start(
      [
        {
          prompt: forkRequest(task.title, transcript),
          title,
          projectId: task.projectId,
          projectName: project?.name ?? task.projectId,
          mode: task.mode,
          // The same checkout: a fork tries another direction on the same files, not on a copy.
          workspaceId: task.workspaceId,
          ...(native ? { fork: native } : {}),
        },
      ],
      {
        // Linked without a session to report to, so the fork's turns never reach its thread by themselves.
        source: { taskId: task.id, sessionId: null },
        groupId: `${FORK_GROUP}${randomUUID()}`,
        settings: session.settings,
        depth: threads.depthOf(task.id),
        personsBrief: true,
      },
    )
    if (!started || started.error) throw new Error(started?.error ?? 'The fork could not start.')
    return started
  }

  /**
   * Sends the fork's source thread one message with the fork's latest reply and a link to it. `deliver` also takes a
   * fork working in its own worktree along the project's Deliver mode; `done` marks the fork done unless it is being
   * delivered, which moves it to Done once it lands.
   */
  async mergeBack(forkTaskId: string, options: { deliver?: boolean; done?: boolean }): Promise<MergeBackResult> {
    const { agents, workspace } = this.host
    const fork = workspace.getTask(forkTaskId)
    const sourceId = forkedFrom(fork.startedFrom) ? fork.startedFrom?.taskId : null
    if (!sourceId) throw new Error('Only a fork can be merged back into the thread it came from.')
    let source: Task
    try {
      source = workspace.getTask(sourceId)
    } catch {
      throw new Error('The thread this fork came from is gone, so there is nothing to merge back into.')
    }
    if (source.status === 'archived')
      throw new Error('The thread this fork came from is archived. Restore it, then merge back.')
    const forkSession = mainSession(agents.list(forkTaskId))
    if (!forkSession) throw new Error('The fork has no agent yet, so it has nothing to merge back.')
    if (WORKING.has(forkSession.state))
      throw new Error('The fork is still working. Merge back once its turn has ended.')
    // Only its replies are read: the fork's whole transcript is not needed to find the last one.
    const last = agents
      .rowsOfKinds(forkSession.id, ['text'])
      .findLast(({ event }) => event.kind === 'text' && !event.agentId && !!event.text.trim())
    const reply = last?.event
    if (!last || reply?.kind !== 'text') throw new Error('The fork has no reply to merge back yet.')
    const target = mainSession(agents.list(source.id))
    if (!target) throw new Error('The thread this fork came from has no agent to read it.')
    const own = forkHasOwnCheckout(fork, source)
    if (options.deliver && !own)
      throw new Error('The fork works in the same checkout as its thread, so its changes are already there.')
    if (options.deliver) {
      if (!this.host.ship) throw new Error('This host cannot deliver threads.')
      await this.host.ship.deliver(forkTaskId)
    }
    const delivering = !!options.deliver
    const { text, detail } = mergeBackMessage({
      fork: { taskId: fork.id, title: fork.title, sessionId: forkSession.id },
      reply: { text: reply.text, seq: last.seq },
      changes: own
        ? {
            kind: 'branch',
            branch: workspace.listBindings(forkTaskId).find((binding) => binding.taskBranch)?.taskBranch ?? null,
            delivering,
          }
        : { kind: 'shared' },
    })
    await agents.submit(target.id, text, 'queue', [], undefined, false, {
      kind: 'thread-message',
      taskId: fork.id,
      title: fork.title,
      detail,
    })
    const done = !!options.done && !delivering && !fork.doneAt
    if (done) await this.host.invoke('tasks.done', [forkTaskId, true])
    return { threadId: source.id, delivering, done }
  }
}

/** A thread's own agent: the newest session that is not a helper. */
const mainSession = (sessions: AgentSessionInfo[]) => sessions.filter((session) => !session.parentId).at(-1)

/**
 * A row of the transcript with its place in it. A fork reads only the replies and the session starts
 * (`FORK_KINDS`), never the whole transcript: a long thread's is hundreds of megabytes.
 */
export interface ForkRow {
  seq: number
  event: AgentEvent
}

/** The kinds `nativeFork` reads. */
export const FORK_KINDS = ['text', 'init'] as const

/**
 * The provider's own fork of the session at the reply, when it can make one: Claude Code, with the reply written in the
 * provider session the thread has now (no switch, rewind or fresh session since). Otherwise the fork starts from a brief.
 */
export function nativeFork(
  session: AgentSessionInfo,
  rows: readonly ForkRow[],
  replySeq: number,
  prompt: string,
): NativeFork | null {
  if (session.provider !== 'claude-code' || !session.providerSessionId) return null
  const reply = rows.find((row) => row.seq === replySeq)?.event
  const at = reply?.kind === 'text' ? /^claude:([\w-]+):\d+$/.exec(reply.messageId ?? '')?.[1] : undefined
  if (!at) return null
  const current = session.providerSessionId
  const inits = rows.flatMap((row) => (row.event.kind === 'init' ? [{ seq: row.seq, event: row.event }] : []))
  const wroteIn = inits.findLast((row) => row.seq <= replySeq)?.event
  if (wroteIn?.providerSessionId !== current) return null
  if (inits.some((row) => row.seq > replySeq && row.event.providerSessionId !== current)) return null
  return {
    provider: 'claude-code',
    accountId: session.settings.accountId ?? 'default',
    providerSessionId: current,
    at,
    prompt,
  }
}
