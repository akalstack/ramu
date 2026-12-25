import type { ArtifactInfo } from '../artifacts'
import type { Attachment, Routine, Task, TaskPullRequest } from '../types'

/** A file the person added to a message. */
export interface AddedFile extends Attachment {
  /** The chat or thread the message was sent in. */
  taskId: string
  at: number
}

/** What the transcripts of some threads say about files (`agent.files`). */
export interface ThreadFiles {
  /** Newest first, each file once. */
  added: AddedFile[]
  /** Their conversations and the thread each belongs to, which tells whose an artifact is. */
  sessions: Record<string, string>
}

/** The most threads one `agent.files` read takes. */
export const FILES_THREADS = 300

export interface WorkPullRequest<T> {
  pullRequest: TaskPullRequest
  /** The thread it came from. */
  thread: T
}

/** The pull requests of a chat's threads, or of one thread: each once, the open ones first, in the threads' order. */
export function workPullRequests<T>(
  threads: readonly T[],
  taskOf: (thread: T) => Pick<Task, 'pullRequest'>,
): WorkPullRequest<T>[] {
  const seen = new Set<string>()
  const all = threads.flatMap((thread) => {
    const own = taskOf(thread).pullRequest
    return own ? [own, ...(own.others ?? [])].map((pullRequest) => ({ pullRequest, thread })) : []
  })
  const once = all.filter(({ pullRequest }) => !seen.has(pullRequest.url) && !!seen.add(pullRequest.url))
  return [
    ...once.filter(({ pullRequest }) => pullRequest.state === 'open'),
    ...once.filter(({ pullRequest }) => pullRequest.state !== 'open'),
  ]
}

/** The artifacts made in those conversations, latest first. */
export const workArtifacts = (artifacts: Iterable<ArtifactInfo>, sessions: Readonly<Record<string, string>>) =>
  [...artifacts].filter((entry) => entry.sessionId in sessions).sort((a, b) => b.changedAt - a.changedAt)

/** The routines made in, or running in, those threads; the ones that will still run first. */
export function workRoutines(routines: readonly Routine[], taskIds: ReadonlySet<string>): Routine[] {
  const its = routines.filter(
    ({ sourceTaskId, targetTaskId }) =>
      (!!sourceTaskId && taskIds.has(sourceTaskId)) || (!!targetTaskId && taskIds.has(targetTaskId)),
  )
  return [...its.filter((entry) => entry.state === 'active'), ...its.filter((entry) => entry.state !== 'active')]
}
