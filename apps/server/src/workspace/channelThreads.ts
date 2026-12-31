import { randomUUID } from 'node:crypto'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import type { ThreadChatApp } from '@ramu/shared/mcp'
import type { TaskChannel } from '@ramu/shared/types'
import type { Db } from '../db'
import { isReadOnlyThread } from '../agent/readOnlyThreads'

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

const placeId = (place: ConversationPlace) => `${place.channelId}:${place.conversationId}:${place.thread}`

/** Finds a conversation's thread by its place; kept beside the thread so both go together. */
const placeKey = (place: ConversationPlace) => `channel-conversation:${placeId(place)}`

/** One **Can ask** sender in one conversation, whose requests there share a read-only thread. */
export interface AskerPlace extends ConversationPlace {
  senderId: string
}

/** The **Can ask** sender and conversation whose lasting read-only thread this is. */
export const askerThreadKey = (taskId: string) => `channel-asker-thread:${taskId}`

const askerKey = (place: AskerPlace) => `channel-asker:${JSON.stringify([placeId(place), place.senderId])}`

const put = (db: Db, key: string, value: unknown) =>
  db
    .prepare('INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, JSON.stringify(value))

export function markChannelThread(db: Db, taskId: string, channel: Omit<TaskChannel, 'kept'>): void {
  put(db, channelThreadKey(taskId), channel)
}

/** Makes `taskId` the conversation's own thread, listed under its channel; `kept` for the owner's direct messages. */
export function markConversationThread(
  db: Db,
  taskId: string,
  channel: Omit<TaskChannel, 'kept'>,
  place: ConversationPlace,
  kept: boolean,
): void {
  markChannelThread(db, taskId, channel)
  put(db, conversationThreadKey(taskId), place)
  put(db, placeKey(place), taskId)
  if (kept) keepThread(db, taskId)
}

/**
 * Makes `taskId` the read-only thread of one sender in one conversation. It is never the conversation's own thread,
 * which has the owner's access: lists only show it beside that one.
 */
export function markAskerThread(
  db: Db,
  taskId: string,
  channel: Omit<TaskChannel, 'kept' | 'beside'>,
  place: AskerPlace,
): void {
  put(db, channelThreadKey(taskId), { ...channel, asksIn: placeId(place) })
  put(db, askerThreadKey(taskId), place)
  put(db, askerKey(place), taskId)
}

/** Whose lasting read-only thread this is and where they write, from the host's own record. */
export function askerPlaceOf(db: Db, taskId: string): AskerPlace | null {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(askerThreadKey(taskId)) as
    { value: string } | undefined
  return row ? (JSON.parse(row.value) as AskerPlace) : null
}

/** The sender's thread in that conversation, when it still exists. */
export function askerThread(db: Db, place: AskerPlace): string | null {
  return existingThread(db, askerKey(place))
}

/** Whether the thread is a **Can ask** sender's lasting one. */
export function isAskerThread(db: Db, taskId: string): boolean {
  return !!db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(askerThreadKey(taskId))
}

/** Makes `taskId` one of the person's chats in the app. A chat already marked keeps its place. */
export function markInAppChat(db: Db, taskId: string, name: string): void {
  if (isInAppChat(db, taskId)) return
  markConversationThread(
    db,
    taskId,
    { id: IN_APP_CHAT_ID, name, inApp: true },
    { channelId: IN_APP_CHAT_ID, conversationId: randomUUID(), thread: '' },
    false,
  )
}

/** The linked chat app a conversation's thread belongs to, by name; null for a chat in the app or any other thread. */
export function conversationApp(db: Db, taskId: string): string | null {
  if (!isConversationThread(db, taskId) || isInAppChat(db, taskId)) return null
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(channelThreadKey(taskId)) as
    { value: string } | undefined
  return row ? (JSON.parse(row.value) as TaskChannel).name : null
}

/** Where the linked chat app's conversation of this thread is; null for a chat in the app or any other thread. */
export function conversationPlace(db: Db, taskId: string): ConversationPlace | null {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(conversationThreadKey(taskId)) as
    { value: string } | undefined
  const place = row ? (JSON.parse(row.value) as ConversationPlace) : null
  return place?.channelId === IN_APP_CHAT_ID ? null : place
}

/** Keeps the owner's direct-message thread, also one made before threads were kept. */
export function keepThread(db: Db, taskId: string): void {
  if (!db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(keptThreadKey(taskId)))
    put(db, keptThreadKey(taskId), true)
}

/** The conversation's own thread, when it has one that still exists. */
export function conversationThread(db: Db, place: ConversationPlace): string | null {
  return existingThread(db, placeKey(place))
}

function existingThread(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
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
  const askers = db.prepare("SELECT key, value FROM app_state WHERE key LIKE 'channel-asker-thread:%'").all() as {
    key: string
    value: string
  }[]
  for (const row of askers) {
    const place = JSON.parse(row.value) as AskerPlace
    if (place.channelId !== channelId) continue
    remove.run(row.key)
    remove.run(askerKey(place))
  }
}

/**
 * The chat app a thread answers, from the host's own record, and whether it answers the app's owner: a conversation's own
 * thread takes only the owner's messages, and a Can ask sender's requests run in a read-only thread of their own, which
 * names that sender.
 */
export function threadChatApp(db: Db, taskId: string): ThreadChatApp | null {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(channelThreadKey(taskId)) as
    { value: string } | undefined
  if (!row) return null
  const channel = JSON.parse(row.value) as { id?: unknown }
  if (typeof channel.id !== 'string') return null
  if (!isReadOnlyThread(db, taskId)) return { id: channel.id, owner: true }
  const place = askerPlaceOf(db, taskId)
  return { id: channel.id, owner: false, ...(place?.channelId === channel.id ? { sender: place.senderId } : {}) }
}

/** Whether the thread answers someone who may only ask, so it reaches no more than `agent/askerLimit.ts` allows. */
export function answersAsker(db: Db, taskId: string): boolean {
  return threadChatApp(db, taskId)?.owner === false
}

/** Whether the thread is a chat app conversation's own thread, which keeps track of the threads it starts. */
export function isConversationThread(db: Db, taskId: string): boolean {
  return !!db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(conversationThreadKey(taskId))
}

/** Whether the thread is one of the person's chats inside the app (Chat in Ramu). */
export function isInAppChat(db: Db, taskId: string): boolean {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(conversationThreadKey(taskId)) as
    { value: string } | undefined
  return !!row && (JSON.parse(row.value) as ConversationPlace).channelId === IN_APP_CHAT_ID
}

/** Every chat app conversation's own thread that is not archived, with where its conversation is. */
export function openConversationThreads(db: Db): { taskId: string; place: ConversationPlace }[] {
  const rows = db
    .prepare(
      `SELECT t.id, a.value FROM app_state a JOIN tasks t ON t.id = substr(a.key, length('channel-conversation-thread:') + 1)
       WHERE a.key LIKE 'channel-conversation-thread:%' AND json_extract(a.value, '$.channelId') != ?
         AND t.status != 'archived'`,
    )
    .all(IN_APP_CHAT_ID) as { id: string; value: string }[]
  return rows.map((row) => ({ taskId: row.id, place: JSON.parse(row.value) as ConversationPlace }))
}

/** The person's chats inside the app that are not archived, most recently active first. */
export function openInAppChats(db: Db): string[] {
  const rows = db
    .prepare(
      `SELECT t.id FROM app_state a JOIN tasks t ON t.id = substr(a.key, length('channel-conversation-thread:') + 1)
       WHERE a.key LIKE 'channel-conversation-thread:%' AND json_extract(a.value, '$.channelId') = ?
         AND t.status != 'archived'
       ORDER BY t.created_at DESC`,
    )
    .all(IN_APP_CHAT_ID) as { id: string }[]
  return rows.map((row) => row.id)
}
