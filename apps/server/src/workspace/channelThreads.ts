import type { Db } from '../db'

/**
 * The channel a thread came from, so Work → Threads lists it under that channel: a **Can ask** sender's read-only
 * thread, or a conversation's own thread. Kept on the host with the thread and removed with it.
 */
export const channelThreadKey = (taskId: string) => `channel-thread:${taskId}`

/** The conversation whose own long-lived thread this is: an owner's direct messages, a group, a Slack thread or forum topic. */
export const conversationThreadKey = (taskId: string) => `channel-conversation-thread:${taskId}`

/** Where a conversation in a chat app is: its channel, the app's conversation id, and the Slack thread or forum topic. */
export interface ConversationPlace {
  channelId: string
  conversationId: string
  /** The Slack thread or Telegram forum topic; empty for the conversation itself. */
  thread: string
}

/** Finds a conversation's thread by its place; kept beside the thread so both go together. */
const placeKey = (place: ConversationPlace) =>
  `channel-conversation:${place.channelId}:${place.conversationId}:${place.thread}`

const put = (db: Db, key: string, value: unknown) =>
  db
    .prepare('INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, JSON.stringify(value))

export function markChannelThread(db: Db, taskId: string, channel: { id: string; name: string }): void {
  put(db, channelThreadKey(taskId), channel)
}

/** Makes `taskId` the conversation's own thread, listed under its channel. */
export function markConversationThread(
  db: Db,
  taskId: string,
  channel: { id: string; name: string },
  place: ConversationPlace,
): void {
  markChannelThread(db, taskId, channel)
  put(db, conversationThreadKey(taskId), place)
  put(db, placeKey(place), taskId)
}

/** The conversation's own thread, when it has one that still exists. */
export function conversationThread(db: Db, place: ConversationPlace): string | null {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(placeKey(place)) as
    | { value: string }
    | undefined
  const taskId = row ? (JSON.parse(row.value) as string) : null
  if (!taskId) return null
  return db.prepare('SELECT 1 FROM tasks WHERE id = ?').get(taskId) ? taskId : null
}

/** Whether the thread is a chat app conversation's own thread, which keeps track of the threads it starts. */
export function isConversationThread(db: Db, taskId: string): boolean {
  return !!db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(conversationThreadKey(taskId))
}
