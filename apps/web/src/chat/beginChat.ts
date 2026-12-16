import type { FileContext } from '@ramu/shared/types'
import type { RamuBridge } from '@ramu/shared/api'
import { openThread } from '../navigation/openThread'
import { startingThreads, type StartingThread } from '../workspace/startingThreads'

/**
 * Makes a chat with its first message, starts its agent and opens it. A chat exists only with its first message: one
 * whose agent did not start is deleted again, so no empty row stays.
 */
export async function beginChat(
  ws: Parameters<typeof openThread>[0] & { refresh(): Promise<unknown> },
  invoke: RamuBridge['invoke'],
  opening: StartingThread,
  { context = [], onSent }: { context?: FileContext[]; onSent?: () => void } = {},
): Promise<void> {
  let created: string | null = null
  try {
    const { taskId } = await invoke('chats.start')
    created = taskId
    startingThreads.set(taskId, opening)
    const listed = ws.refresh().catch(() => {})
    const files = opening.attachments.map((file) => file.id)
    await invoke('agent.start', taskId, opening.text, opening.settings, files, context, undefined, opening.messageId)
    onSent?.()
    await listed
    openThread(ws, taskId)
  } catch (cause) {
    if (created) {
      startingThreads.delete(created)
      await invoke('tasks.delete', created, false).catch(() => {})
      void ws.refresh().catch(() => {})
    }
    throw cause
  }
}
