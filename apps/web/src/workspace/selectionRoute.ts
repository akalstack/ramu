// What "open this on that host" does. The selection is (host, destination): the host whose store is on screen and the
// thread, project or view inside it. Framework-free so the rules can be tested without React.
import type { HostDestination } from '@ramu/shared/hostOverview'
import type { ComputerStatus } from '@ramu/shared/types'
import type { WorkspaceApi } from './workspace'

/**
 * Selection stays in the shell. A host that is away still opens from this device's copy of it (`offlineCopy`), so its
 * threads can be read and answered through the outbox. With no copy it opens only for a new thread, which waits here
 * until it is back. One that refused this device reports an error without changing the active host.
 */
export function routeSelection({
  host,
  active,
  status,
  ready = true,
  offlineCopy = false,
  newThread = false,
}: {
  host: string
  active: string
  status: ComputerStatus | null
  ready?: boolean
  offlineCopy?: boolean
  newThread?: boolean
}): 'here' | 'switch' | 'unavailable' | 'pending' {
  if (!ready) return 'pending'
  if (host === active) return 'here'
  if (status === 'connected') return 'switch'
  return (offlineCopy || newThread) && canOpenOffline(status) ? 'switch' : 'unavailable'
}

/** A host that refused this device is not shown from its copy: what it holds is no longer this device's to read. */
export const canOpenOffline = (status: ComputerStatus | null) =>
  status === 'offline' || status === 'connecting' || status === 'paused'

/**
 * A thread or project may have been created elsewhere (a phone, another window), so a destination the store does not
 * hold yet waits for a re-read. One it already holds opens now and is brought up to date behind the switch.
 */
export const needsRefresh = (destination: HostDestination, store: Pick<WorkspaceApi, 'tasks' | 'projects'> | null) => {
  if (destination.kind === 'task' || destination.kind === 'alert')
    return !store?.tasks.some((task) => task.id === destination.taskId)
  if (destination.kind === 'project') return !store?.projects.some((project) => project.id === destination.projectId)
  return false
}

export type DestinationTarget = Pick<
  WorkspaceApi,
  'tasks' | 'openTask' | 'openView' | 'setSidebar' | 'openProject' | 'newTask'
>

/**
 * Applies a destination to the store that owns it. Returns false when the thread is not on that host. A thread opens
 * in Threads, whichever section was on screen (`openTask` moves there); an alert's also leaves a workspace tool for the
 * thread list, so only the thread's own header shows above it.
 */
export function applyDestination(ws: DestinationTarget, destination: HostDestination): boolean {
  switch (destination.kind) {
    case 'host':
      return true
    case 'task':
    case 'alert': {
      if (!ws.tasks.some((entry) => entry.id === destination.taskId)) return false
      if (destination.kind === 'alert') ws.setSidebar('projects')
      if (destination.kind === 'task' && destination.full) ws.openTask(destination.taskId, 'full')
      else ws.openTask(destination.taskId)
      const sourceSeq = destination.kind === 'task' ? destination.sourceSeq : undefined
      // The conversation's own view, scrolled once to the request or the message; it never puts a thread in front.
      if (destination.sessionId)
        ws.openView(destination.taskId, {
          kind: 'agent',
          sessionId: destination.sessionId,
          ...(destination.requestId ? { focusRequestId: destination.requestId } : {}),
          ...(sourceSeq !== undefined ? { sourceSeq, sourceRequestId: crypto.randomUUID() } : {}),
          ...(destination.kind === 'task' && destination.failure ? { focusFailure: true } : {}),
        })
      if (destination.kind === 'task' && destination.pullRequest)
        ws.openView(destination.taskId, { kind: 'pull-request', ...destination.pullRequest })
      return true
    }
    case 'project':
      ws.openProject(destination.projectId)
      return true
    case 'new':
      ws.newTask(destination.projectId)
      return true
    case 'needs-you':
      ws.setSidebar('needs-you')
      return true
    default:
      // A destination from an older device or link that named Ramu's chat opens the thread list instead.
      ws.setSidebar('projects')
      return true
  }
}
