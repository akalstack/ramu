import type { Db } from '../db'

/**
 * The channel a thread came from, so Work → Threads lists it under that channel: a **Can ask** sender's read-only
 * thread, or a conversation's own thread. Kept on the host with the thread and removed with it.
 */
export const channelThreadKey = (taskId: string) => `channel-thread:${taskId}`

/** The conversation whose own long-lived thread this is: an owner's direct messages, a group, a Slack thread or forum topic. */
export const conversationThreadKey = (taskId: string) => `channel-conversation-thread:${taskId}`

/**
 * The owner's direct messages with a linked app: the one conversation that exists as long as the app is linked, so
 * its thread is kept and `/clear` starts it over. A group, Slack thread or forum topic can go away without Ramu
 * hearing of it, so its thread is an ordinary one the person can finish, archive or delete.
 */
export const keptThreadKey = (taskId: string) => `channel-kept-thread:${taskId}`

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

/** Makes `taskId` the conversation's own thread, listed under its channel; `kept` for the owner's direct messages. */
export function markConversationThread(
  db: Db,
  taskId: string,
  channel: { id: string; name: string },
  place: ConversationPlace,
  kept: boolean,
): void {
  markChannelThread(db, taskId, channel)
  put(db, conversationThreadKey(taskId), place)
  put(db, placeKey(place), taskId)
  if (kept) keepThread(db, taskId)
}

/** Keeps the owner's direct-message thread, also one made before threads were kept. */
export function keepThread(db: Db, taskId: string): void {
  if (!db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(keptThreadKey(taskId)))
    put(db, keptThreadKey(taskId), true)
}

/** The conversation's own thread, when it has one that still exists. */
export function conversationThread(db: Db, place: ConversationPlace): string | null {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(placeKey(place)) as
    { value: string } | undefined
  const taskId = row ? (JSON.parse(row.value) as string) : null
  if (!taskId) return null
  return db.prepare('SELECT 1 FROM tasks WHERE id = ?').get(taskId) ? taskId : null
}

/**
 * Once a chat app is unlinked, its conversations' threads are ordinary threads: they stay listed under the app's name,
 * but nothing keeps them, cleanup may tidy them and the person can archive or delete them.
 */
export function releaseConversationThreads(db: Db, channelId: string): void {
  const rows = db.prepare("SELECT key, value FROM app_state WHERE key LIKE 'channel-conversation-thread:%'").all() as {
    key: string
    value: string
  }[]
  const remove = db.prepare('DELETE FROM app_state WHERE key = ?')
  for (const row of rows) {
    const place = JSON.parse(row.value) as ConversationPlace
    if (place.channelId !== channelId) continue
    remove.run(row.key)
    remove.run(placeKey(place))
    remove.run(keptThreadKey(row.key.slice('channel-conversation-thread:'.length)))
  }
}

/** Whether the thread is a chat app conversation's own thread, which keeps track of the threads it starts. */
export function isConversationThread(db: Db, taskId: string): boolean {
  return !!db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(conversationThreadKey(taskId))
}
