import type { AgentSettings } from '@ramu/shared/types'
import { invoke } from '../../ipc'
import { t } from '../../i18n'
import { isWorktreeCtx, type useWorkspace } from '../../workspace/workspace'
import type { RamuBridge } from '@ramu/shared/api'
import { beginThread } from '../../workspace/beginThread'

/**
 * Starts a chat in the same checkout as `taskId` and opens it at once. The chat is its own record of what was decided
 * and why; the host starts its agent, and a start that fails shows in the chat with Try again.
 */
export async function startCheckoutChat(
  ws: ReturnType<typeof useWorkspace>,
  taskId: string,
  title: string,
  prompt: string,
  settings: AgentSettings,
  /** The host of `ws` (`useHost().invoke`); the window's own host by default. */
  hostInvoke: RamuBridge['invoke'] = invoke,
): Promise<void> {
  const project = ws.projectOf(taskId)
  if (!project) throw new Error(t('This checkout is not part of a repository in Ramu.'))
  const context = ws.workspaceOf(taskId)
  const isolated = isWorktreeCtx(context) ? context.slice('worktree:'.length) : undefined
  await beginThread(
    ws,
    hostInvoke,
    { projectId: project.id, title, mode: isolated ? 'worktree' : 'current', workspaceId: isolated },
    prompt,
    { settings },
  )
}
