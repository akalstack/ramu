import type { AgentSessionInfo, Project, Task } from './types'

/** Every row is addressed by host and resource ID together. */
export interface HostOverview {
  projects: Project[]
  tasks: Task[]
  agents: AgentSessionInfo[]
  errors: string[]
  /** Null when the host refuses or lacks the reading; a viewer device never has it. */
  resources?: import('./resources').HostResources | null
}

export type HostDestination =
  /**
   * `sessionId` is the session to show (a helper's own, for its request); `requestId` the request to scroll to, or
   * `sourceSeq` the place in the transcript, such as the turn a learning review is about. `section` keeps the thread in
   * that section on its host, as Needs you does for what it lists, rather than whichever that host showed last.
   */
  | {
      kind: 'task'
      taskId: string
      sessionId?: string
      requestId?: string
      sourceSeq?: number
      section?: 'needs-you'
    }
  /**
   * What an alert (a notification, its toast, its row in the inbox) is about, opened the one way every alert opens: its
   * conversation on its own screen, at `requestId` when it asks something.
   */
  | { kind: 'alert'; taskId: string; sessionId?: string; requestId?: string }
  | { kind: 'project'; projectId: string }
  /**
   * The new-thread screen. `topicId` is the chat the thread will belong to: a topic, or the main chat with null (as
   * when it is left out).
   */
  | { kind: 'new'; projectId?: string; topicId?: string | null }
  | { kind: 'needs-you' }
  | { kind: 'ramu' }
  | { kind: 'host' }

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
      return (d.projectId === undefined || id('projectId')) && (d.topicId == null || id('topicId'))
    case 'needs-you':
    case 'ramu':
    case 'host':
      return true
    default:
      return false
  }
}

/** Translate host-owned tasks into the same Needs you model used on mobile. IDs remain scoped without parsing them. */
export function needsYouInput(hosts: { id: string; data?: HostOverview }[]) {
  return {
    chats: hosts.flatMap(({ id, data }) =>
      (data?.tasks ?? []).map((task) => {
        const sessions = data!.agents.filter((agent) => agent.taskId === task.id)
        const priority = (agent: AgentSessionInfo) =>
          agent.state === 'needs-input' || agent.pendingInput
            ? 2
            : agent.state === 'running' || agent.state === 'starting' || agent.waitingUntil
              ? 1
              : 0
        const session = [...sessions].sort((a, b) => priority(b) - priority(a) || b.createdAt - a.createdAt)[0]
        const needsInput = sessions.some((agent) => agent.state === 'needs-input' || agent.pendingInput)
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
          goalState: task.goalState,
          lastActiveAt: task.lastActiveAt,
          sessionId: session?.nativeTask ? (session.parentId ?? null) : (session?.id ?? null),
          doneAt: task.doneAt,
          pullRequest: task.pullRequest ?? null,
          topic: task.topic ?? null,
          projectId: task.projectId,
        }
      }),
    ),
    lowMemory: hosts.flatMap(({ id, data }) => {
      const low = data?.resources?.low
      return low ? [{ computerId: id, low }] : []
    }),
    lowDisk: hosts.flatMap(({ id, data }) => {
      const low = data?.resources?.lowDisk
      return low ? [{ computerId: id, low }] : []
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
