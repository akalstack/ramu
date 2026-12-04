import type { ReuseCandidate } from '@ramu/shared/threadReuse'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import type { Workspace } from '../workspace/workspace'
import { isReadOnlyThread } from '../agent/readOnlyThreads'

/**
 * What the shared reuse rule (`chooseThread`) needs to know about an existing thread, read from the host: its state,
 * provider, access, context size and prompt cache. Every caller deciding between that thread and a new one reads it
 * here, so they all see a thread the same way.
 */
export function threadCandidate(
  db: Db,
  workspace: Pick<Workspace, 'getTask'>,
  agents: Pick<AgentService, 'list' | 'context'>,
  taskId: string,
  subject: string | null,
): ReuseCandidate {
  const gone = (state: ReuseCandidate['state']): ReuseCandidate => ({
    taskId,
    state,
    provider: 'claude-code',
    readOnly: false,
    subject: null,
    contextPercent: null,
    lastActivityAt: 0,
    cacheUntil: null,
    unsavedWork: false,
  })
  let task
  try {
    task = workspace.getTask(taskId)
  } catch {
    return gone('missing')
  }
  if (task.status === 'archived') return gone('archived')
  const session = agents.list(taskId).findLast((entry) => !entry.parentId)
  if (!session) return gone('missing')
  const context = agents.context(session.id)
  const state: ReuseCandidate['state'] =
    session.state === 'running' || session.state === 'starting'
      ? 'running'
      : session.state === 'needs-input'
        ? 'needs-input'
        : session.state === 'failed'
          ? 'failed'
          : task.doneAt
            ? 'done'
            : 'resting'
  return {
    taskId,
    state,
    provider: session.settings.provider,
    readOnly: isReadOnlyThread(db, taskId),
    subject,
    contextPercent: context?.percent ?? null,
    lastActivityAt: context?.lastRequestAt ?? context?.at ?? session.createdAt,
    cacheUntil: context?.lastRequestAt && context.cacheTtlMs ? context.lastRequestAt + context.cacheTtlMs : null,
    // A resting checkout's Git state is not read here; work left unfinished ends its turn waiting on the person.
    unsavedWork: false,
  }
}
