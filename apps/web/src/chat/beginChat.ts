import { flushSync } from 'react-dom'
import type { FileContext } from '@ramu/shared/types'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
import type { RamuBridge } from '@ramu/shared/api'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { issueProjectTitle, type ProjectIssue } from '@ramu/shared/issueStart'
import { openThread } from '../navigation/openThread'
import { startingThreads, type StartingThread } from '../workspace/startingThreads'

interface ChatStart {
  context?: FileContext[]
  /** The repositories and folders it works with, there before its agent starts. */
  works?: readonly ChatContextItem[]
  /** The issue it starts from: it names the project, and its text goes to the agent with the first message. */
  issue?: ProjectIssue | null
  /** What Choose for me started it for; the project says so and offers to go on in one repository instead. */
  chosen?: { id: string; name: string }[]
  onSent?: () => void
  /** The host has made it; its agent starts next. */
  onCreated?: (taskId: string) => void
  /** Whether the person is still where they sent it, asked once it runs: only then does it open. */
  opens?: () => boolean
}

/**
 * Makes a chat with its first message on the host of `invoke` and starts its agent. A chat exists only with its first
 * message: one whose agent did not start is deleted again, so no empty row stays.
 */
export async function startChat(
  refresh: () => Promise<unknown>,
  invoke: RamuBridge['invoke'],
  opening: StartingThread,
  { context = [], works = [], issue = null, chosen, onSent, onCreated }: ChatStart = {},
): Promise<string> {
  let created: string | null = null
  try {
    const { taskId } = await invoke('chats.start')
    created = taskId
    onCreated?.(taskId)
    if (works.length) await invoke('chats.setContext', taskId, [...works])
    // Without the line the project works the same.
    if (chosen) await invoke('chats.chosen', taskId, chosen).catch(() => {})
    if (issue) await invoke('tasks.rename', taskId, issueProjectTitle(issue.row.issue))
    startingThreads.set(taskId, opening)
    const listed = refresh().catch(() => {})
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
    return taskId
  } catch (cause) {
    if (created) {
      startingThreads.delete(created)
      await invoke('tasks.delete', created, false).catch(() => {})
      void refresh().catch(() => {})
    }
    throw cause
  }
}

/** Starts a chat on the host whose store this is, and opens it unless the person has gone elsewhere since. */
export async function beginChat(
  ws: Parameters<typeof openThread>[0] & { refresh(): Promise<unknown> },
  invoke: RamuBridge['invoke'],
  opening: StartingThread,
  start?: ChatStart,
): Promise<string> {
  const taskId = await startChat(() => ws.refresh(), invoke, opening, start)
  // Drawn at once, so the page it was sent from is never seen without its message in between.
  if (start?.opens?.() ?? true) flushSync(() => openThread(ws, taskId))
  return taskId
}
