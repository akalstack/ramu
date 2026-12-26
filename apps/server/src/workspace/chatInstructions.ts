import {
  CHAT_INSTRUCTIONS_MAX,
  type InheritedInstructions,
  type InstructionsView,
} from '@ramu/shared/chat/chatInstructions'
import type { Db } from '../db'
import { isInAppChat } from './channelThreads'
import { contextBlock } from './chatContext'

/** A chat's own standing instructions, kept with its thread and removed with it; clearing the chat leaves them. */
export const chatInstructionsKey = (taskId: string) => `chat-instructions:${taskId}`

/** The instructions a chat's agent was last given, so a change made while it was not running reaches it too. */
export const toldInstructionsKey = (taskId: string) => `chat-instructions-told:${taskId}`

/** What a thread a chat started was given, as it was then: a later change to the chat's text does not reach it. */
export const threadInstructionsKey = (taskId: string) => `thread-instructions:${taskId}`

interface Saved {
  text: string
  updatedAt: number
  by: 'person' | 'agent'
}

function read<T>(db: Db, key: string): T | null {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
  return row ? (JSON.parse(row.value) as T) : null
}

const write = (db: Db, key: string, value: unknown) =>
  db
    .prepare('INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, JSON.stringify(value))

export function saveChatInstructions(db: Db, taskId: string, text: string, by: Saved['by']): void {
  const trimmed = text.trim()
  if (trimmed) write(db, chatInstructionsKey(taskId), { text: trimmed, updatedAt: Date.now(), by } satisfies Saved)
  else db.prepare('DELETE FROM app_state WHERE key = ?').run(chatInstructionsKey(taskId))
}

export function saveThreadInstructions(db: Db, taskId: string, inherited: InheritedInstructions): void {
  write(db, threadInstructionsKey(taskId), inherited)
}

export function instructionsView(db: Db, taskId: string): InstructionsView {
  const started = read<InheritedInstructions>(db, threadInstructionsKey(taskId))
  if (started) {
    const { text, ...from } = started
    return { text, from }
  }
  return read<Saved>(db, chatInstructionsKey(taskId)) ?? { text: '' }
}

/** What a thread started by `taskId` gets: a chat's text as it is now, or the text `taskId` itself started with. */
export function instructionsToInherit(db: Db, taskId: string): InheritedInstructions | null {
  const started = read<InheritedInstructions>(db, threadInstructionsKey(taskId))
  if (started) return started
  if (!isInAppChat(db, taskId)) return null
  const saved = read<Saved>(db, chatInstructionsKey(taskId))
  if (!saved) return null
  const task = db.prepare('SELECT title FROM tasks WHERE id = ?').get(taskId) as { title: string } | undefined
  return { text: saved.text, chat: task?.title ?? '' }
}

const RULES =
  "They are the person's own instructions, so follow them. The repository's rules (such as AGENTS.md) still apply, and what the person says in a message wins over them."

const quoted = (text: string) => `<chat-instructions>\n${text}\n</chat-instructions>`

/** The instructions as an agent reads them, marked with where they came from. */
export function inheritedBlock({ text, chat, host }: InheritedInstructions): string {
  const where = `${JSON.stringify(chat)}${host ? ` on the paired host ${JSON.stringify(host)}` : ''}`
  return `Standing instructions the person wrote for the project ${where}, which this thread was started from. ${RULES}\n${quoted(text)}`
}

/** What the session of `taskId` is told, a chat's context included: undefined when there is nothing to follow. */
export function instructionsBlock(db: Db, taskId: string): string | undefined {
  const started = read<InheritedInstructions>(db, threadInstructionsKey(taskId))
  if (started) return inheritedBlock(started)
  if (!isInAppChat(db, taskId)) return undefined
  const saved = read<Saved>(db, chatInstructionsKey(taskId))
  const standing = saved
    ? `Standing instructions the person wrote for this project; the threads you start get them too. ${RULES} They are exact and always applied, so do not save them as memory notes.\n${quoted(saved.text)}`
    : undefined
  return [standing, contextBlock(db, taskId)].filter(Boolean).join('\n\n') || undefined
}

/**
 * Notes what a chat's agent is about to have. A resumed session of a runtime that takes its instructions only ahead of
 * its first message is told of a change here: the block to put ahead of its next message, or empty.
 */
export function noteInstructions(db: Db, taskId: string, resumed: boolean): string {
  const block = instructionsBlock(db, taskId) ?? ''
  const before = read<string>(db, toldInstructionsKey(taskId)) ?? ''
  if (block === before) return ''
  write(db, toldInstructionsKey(taskId), block)
  if (!resumed) return ''
  return `<ramu-session-guidance>\nThis project's standing instructions or context changed. Follow this from now on instead of the earlier ones:\n${block || 'The person removed them.'}\n</ramu-session-guidance>\n\n`
}

/** What clients and the chat's agent read and change. */
export class ChatInstructionsService {
  constructor(
    private readonly db: Db,
    /** Told once a chat's text changes, so clients read the thread list again. */
    private readonly changed: () => void = () => {},
  ) {}

  view(taskId: string): InstructionsView {
    return instructionsView(this.db, taskId)
  }

  set(taskId: string, text: string, by: Saved['by']): InstructionsView {
    if (!isInAppChat(this.db, taskId)) throw new Error('Only a project has standing instructions.')
    if (text.trim().length > CHAT_INSTRUCTIONS_MAX)
      throw new Error(`Standing instructions are limited to ${CHAT_INSTRUCTIONS_MAX} characters.`)
    saveChatInstructions(this.db, taskId, text, by)
    this.changed()
    return instructionsView(this.db, taskId)
  }
}
