import type { RamuTopic, Task } from '@ramu/shared/types'

/** A topic a chat-app conversation talks to; Ramu's list keeps these under Channels, apart from the person's own topics. */
export function isChannelTopic(topic: Pick<RamuTopic, 'channels'>): boolean {
  return topic.channels.length > 0
}

/**
 * Whether a topic has news the person hasn't seen. A channel topic's own answers were already delivered in the chat
 * app, so only its failures and its threads' results count there; any other topic counts its own chat too.
 */
export function topicUnread(
  topic: Pick<RamuTopic, 'taskId' | 'threadIds' | 'channels'>,
  unread: ReadonlySet<string>,
  task: (taskId: string) => Pick<Task, 'status'> | undefined,
): boolean {
  if (topic.threadIds.some((taskId) => unread.has(taskId))) return true
  if (!unread.has(topic.taskId)) return false
  return !isChannelTopic(topic) || task(topic.taskId)?.status === 'failed'
}
