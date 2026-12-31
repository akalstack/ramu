import { hostCpuCause } from './resources'
import type { AgentSessionInfo, Project, Task, TaskPullRequest } from './types'

/** Every row is addressed by host and resource ID together. */
export interface HostOverview {
  projects: Project[]
  tasks: Task[]
  agents: AgentSessionInfo[]
  errors: string[]
  /** Null when the host refuses or lacks the reading; a viewer device never has it. */
  resources?: import('./resources').HostResources | null
}

/** What `tasks.overview` answers: the lists, or their key alone when they still read as the caller's do. */
export interface HostLists {
  key: string
  lists?: Pick<HostOverview, 'projects' | 'tasks' | 'agents'>
}

/** Whether a session counts in an overview: a thread's own, or a helper at work or waiting. */
export const inOverview = (session: AgentSessionInfo) => !session.parentId || priority(session) > 0

export type HostDestination =
  /**
   * `sessionId` is the session to show (a helper's own, for its request); `requestId` the request to scroll to, or
   * `sourceSeq` the place in the transcript, such as the turn a learning review is about. A thread always opens in
   * Threads.
   */
  | {
      kind: 'task'
      taskId: string
      sessionId?: string
      requestId?: string
      sourceSeq?: number
      /** Opened for a failed thread: shows the error it stopped on. */
      failure?: boolean
      /** Opened for its pull request, which shows beside the conversation. */
      pullRequest?: Pick<TaskPullRequest, 'repoId' | 'url' | 'number' | 'title'>
      /** Gives a thread a chat started the whole window instead of the side of its chat. */
      full?: boolean
    }
  /**
   * What an alert (a notification, its toast, its row in the inbox) is about, opened the one way every alert opens: its
   * conversation on its own screen, at `requestId` when it asks something.
   */
  | { kind: 'alert'; taskId: string; sessionId?: string; requestId?: string }
  | { kind: 'project'; projectId: string }
  | { kind: 'new'; projectId?: string }
  | { kind: 'needs-you' }
  | { kind: 'ramu' }
  | { kind: 'host' }

function isPullRequestPlace(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const pr = value as Record<string, unknown>
  return ['repoId', 'url', 'title'].every((key) => typeof pr[key] === 'string') && Number.isInteger(pr.number)
}

export function isHostDestination(value: unknown): value is HostDestination {
  if (!value || typeof value !== 'object') return false
  const d = value as Record<string, unknown>
  const id = (key: string) => typeof d[key] === 'string' && (d[key] as string).length > 0
  switch (d.kind) {
    case 'task':
      return (
        id('taskId') &&
        (d.sessionId === undefined || id('sessionId')) &&
        (d.requestId === undefined || (id('requestId') && id('sessionId'))) &&
        (d.sourceSeq === undefined ||
          (typeof d.sourceSeq === 'number' && Number.isInteger(d.sourceSeq) && d.sourceSeq >= 0 && id('sessionId'))) &&
        (d.failure === undefined || (typeof d.failure === 'boolean' && id('sessionId'))) &&
        (d.pullRequest === undefined || isPullRequestPlace(d.pullRequest)) &&
        (d.full === undefined || typeof d.full === 'boolean') &&
        // Older devices may still name `section: 'needs-you'`; it is accepted and ignored.
        (d.section === undefined || d.section === 'needs-you')
      )
    case 'alert':
      return (
        id('taskId') &&
        (d.sessionId === undefined || id('sessionId')) &&
        (d.requestId === undefined || (id('requestId') && id('sessionId')))
      )
    case 'project':
      return id('projectId')
    case 'new':
      return d.projectId === undefined || id('projectId')
    case 'needs-you':
    case 'ramu':
    case 'host':
      return true
    default:
      return false
  }
}

const priority = (agent: AgentSessionInfo) =>
  agent.state === 'needs-input' || agent.pendingInput
    ? 2
    : agent.state === 'running' || agent.state === 'starting' || agent.waitingUntil
      ? 1
      : 0

function chatsOf(id: string, { tasks, agents }: HostOverview) {
  const byTask = new Map<string, AgentSessionInfo[]>()
  for (const agent of agents) {
    const sessions = byTask.get(agent.taskId)
    if (sessions) sessions.push(agent)
    else byTask.set(agent.taskId, [agent])
  }
  return tasks.map((task) => {
    const sessions = byTask.get(task.id) ?? []
    let session: AgentSessionInfo | undefined
    for (const agent of sessions)
      if (!session || (priority(agent) - priority(session) || agent.createdAt - session.createdAt) > 0) session = agent
    const needsInput = sessions.some((agent) => priority(agent) === 2)
    const running = sessions.some(
      (agent) => agent.state === 'running' || agent.state === 'starting' || agent.waitingUntil,
    )
    return {
      id: JSON.stringify([id, task.id]),
      computerId: id,
      taskId: task.id,
      status:
        task.status === 'archived'
          ? task.status
          : needsInput
            ? ('needs-input' as const)
            : running
              ? ('running' as const)
              : task.status,
      inputSummary: task.inputSummary,
      failure: task.failure ?? null,
      goalState: task.goalState,
      lastActiveAt: task.lastActiveAt,
      sessionId: session?.nativeTask ? (session.parentId ?? null) : (session?.id ?? null),
      doneAt: task.doneAt,
      pullRequest: task.pullRequest ?? null,
      projectId: task.projectId,
    }
  })
}

/** A window asks again on every render, and a host's threads and agents are the same lists until they are read again. */
const known = new WeakMap<Task[], { id: string; agents: AgentSessionInfo[]; chats: ReturnType<typeof chatsOf> }>()
function chatsOnce(id: string, data: HostOverview) {
  const kept = known.get(data.tasks)
  if (kept?.id === id && kept.agents === data.agents) return kept.chats
  const chats = chatsOf(id, data)
  known.set(data.tasks, { id, agents: data.agents, chats })
  return chats
}

/** Translate host-owned tasks into the same Needs you model used on mobile. IDs remain scoped without parsing them. */
export function needsYouInput(hosts: { id: string; data?: HostOverview }[]) {
  return {
    chats: hosts.flatMap(({ id, data }) => (data ? chatsOnce(id, data) : [])),
    lowMemory: hosts.flatMap(({ id, data }) => {
      const low = data?.resources?.low
      return low ? [{ computerId: id, low }] : []
    }),
    lowDisk: hosts.flatMap(({ id, data }) => {
      const low = data?.resources?.lowDisk
      return low ? [{ computerId: id, low }] : []
    }),
    accountEnded: hosts.flatMap(({ id, data }) => {
      const at = data?.resources?.accountEndedAt
      return at ? [{ computerId: id, at, byCopy: data?.resources?.accountEndedByCopy }] : []
    }),
    signIns: hosts.flatMap(({ id, data }) =>
      (data?.resources?.signIns ?? []).map((signIn) => ({ computerId: id, signIn })),
    ),
    pairAsks: hosts.flatMap(({ id, data }) =>
      (data?.resources?.pairAsks ?? []).map((ask) => ({ computerId: id, ask })),
    ),
    overloaded: hosts.flatMap(({ id, data }) => {
      const overload = hostCpuCause(data?.resources)
      if (!overload) return []
      const title = data?.tasks.find((task) => task.id === overload.thread?.taskId)?.title ?? ''
      return [{ computerId: id, overload, title }]
    }),
  }
}

/** Narrow set of thread commands available from a host group in the sidebar. */
export type HostTaskMethod = 'tasks.rename' | 'tasks.pin' | 'tasks.done' | 'tasks.archive' | 'tasks.delete'
export function isHostTaskCommand(method: unknown, args: unknown): method is HostTaskMethod {
  if (!Array.isArray(args) || args.length !== 2 || typeof args[0] !== 'string' || !args[0]) return false
  if (method === 'tasks.rename') return typeof args[1] === 'string' && !!args[1].trim()
  return (
    ['tasks.pin', 'tasks.done', 'tasks.archive', 'tasks.delete'].includes(method as string) &&
    typeof args[1] === 'boolean'
  )
}
