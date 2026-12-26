import type { FileContext } from '@ramu/shared/types'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
import type { RamuBridge } from '@ramu/shared/api'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { issueProjectTitle, type ProjectIssue } from '@ramu/shared/issueStart'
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
  {
    context = [],
    works = [],
    issue = null,
    onSent,
  }: {
    context?: FileContext[]
    /** The repositories and folders it works with, there before its agent starts. */
    works?: readonly ChatContextItem[]
    /** The issue it starts from: it names the project, and its text goes to the agent with the first message. */
    issue?: ProjectIssue | null
    onSent?: () => void
  } = {},
): Promise<void> {
  let created: string | null = null
  try {
    const { taskId } = await invoke('chats.start')
    created = taskId
    if (works.length) await invoke('chats.setContext', taskId, [...works])
    if (issue) await invoke('tasks.rename', taskId, issueProjectTitle(issue.row.issue))
    startingThreads.set(taskId, opening)
    const listed = ws.refresh().catch(() => {})
    const files = opening.attachments.map((file) => file.id)
    const text = withHiddenContext(opening.text, issue?.hidden ?? '')
    await invoke('agent.start', taskId, text, opening.settings, files, context, undefined, opening.messageId)
    if (issue) {
      const { id, url, key, tracker } = issue.row.issue
      // Without the link the project still works; only the issue's button would not open it.
      void invoke('issues.attach', taskId, id, { url, key, tracker }).catch(() => {})
    }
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
