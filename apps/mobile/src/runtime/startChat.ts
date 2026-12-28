import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { issueProjectTitle, type ProjectIssue } from '@ramu/shared/issueStart'
import type { FileContext } from '@ramu/shared/types'
import type { ModelChoice } from '../components/Composer'
import type { useStore } from './store'

type Store = Pick<ReturnType<typeof useStore>, 'invoke' | 'refresh' | 'resolveChat' | 'setModel' | 'send'>

/**
 * Makes a chat on `host` with its first message and returns the chat's id. The message waits in the outbox like any
 * other, so a lost connection from here on keeps it. A chat exists only with its first message: one that never got it
 * is deleted again.
 */
export async function startChat(
  store: () => Store,
  host: string,
  message: {
    text: string
    attachments?: string[]
    context?: FileContext[]
    /** The repositories and folders the chat works with, there before its agent starts. */
    works?: readonly ChatContextItem[]
    /** The issue it starts from: it names the project, and its text goes to the agent with the first message. */
    issue?: ProjectIssue | null
    /** What Choose for me started it for; the project says so and offers to go on in one repository instead. */
    chosen?: { id: string; name: string }[]
    model: ModelChoice
  },
): Promise<string> {
  const { taskId } = await store().invoke(host, 'chats.start')
  try {
    if (message.works?.length) await store().invoke(host, 'chats.setContext', taskId, [...message.works])
    // Without the line the project works the same.
    if (message.chosen)
      await store()
        .invoke(host, 'chats.chosen', taskId, message.chosen)
        .catch(() => {})
    if (message.issue) await store().invoke(host, 'tasks.rename', taskId, issueProjectTitle(message.issue.row.issue))
    await store().refresh(host, true)
    const id = store().resolveChat(host, taskId)
    const { provider, model, effort, settings } = message.model
    await store().setModel(id, provider, model, effort, settings)
    const text = withHiddenContext(message.text, message.issue?.hidden ?? '')
    await store().send(id, text, 'send', message.attachments, message.context, message.model)
    if (message.issue) {
      const { id: issue, url, key, tracker } = message.issue.row.issue
      // Without the link the project still works; only the issue's button would not open it.
      void store()
        .invoke(host, 'issues.attach', taskId, issue, { url, key, tracker })
        .catch(() => {})
    }
    return id
  } catch (error) {
    await store()
      .invoke(host, 'tasks.delete', taskId, false)
      .catch(() => {})
    void store()
      .refresh(host, true)
      .catch(() => {})
    throw error
  }
}
