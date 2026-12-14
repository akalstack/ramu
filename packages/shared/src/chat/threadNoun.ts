import type { Task } from '../types/workspace'
import { isConversation } from './conversations'

/**
 * What the person calls it: a chat (Chat in Ramu or a chat app's conversation) or a thread of work. Every label,
 * confirmation and toast about one item picks its words by this, so a chat never reads as a thread.
 */
export type ThreadNoun = 'chat' | 'thread'

export const threadNoun = (task: Pick<Task, 'projectId' | 'channel'>): ThreadNoun =>
  isConversation(task) ? 'chat' : 'thread'

/**
 * The chat or the thread wording, each written out whole so it is translated as a sentence (and the locale check sees
 * both): `byNoun(noun, t('Rename the chat'), t('Rename the thread'))`.
 */
export const byNoun = <T>(noun: ThreadNoun, chat: T, thread: T): T => (noun === 'chat' ? chat : thread)
