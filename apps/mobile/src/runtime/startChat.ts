import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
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
    model: ModelChoice
  },
): Promise<string> {
  const { taskId } = await store().invoke(host, 'chats.start')
  try {
    if (message.works?.length) await store().invoke(host, 'chats.setContext', taskId, [...message.works])
    await store().refresh(host, true)
    const id = store().resolveChat(host, taskId)
    const { provider, model, effort, settings } = message.model
    await store().setModel(id, provider, model, effort, settings)
    await store().send(id, message.text, 'send', message.attachments, message.context, message.model)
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
