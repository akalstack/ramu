import { isUploading, uploadStep } from '@ramu/shared/outbox'
import { messageIds } from '@ramu/shared/chat/messageIds'
import type { AgentEvent, Attachment, FileContext, QueuedMessage } from '@ramu/shared/types'

/** What a send carries to the host, kept so a failed one can go out again unchanged. */
export interface SubmissionPayload {
  outgoing: string
  mode: 'queue' | 'steer'
  context: FileContext[]
  /** Review comments that go out with it, by review. */
  reviews: { reviewId: string; ids: string[] }[]
}

/**
 * A message shown in the transcript the moment it is sent, before the host has it. It stays until the host echoes its
 * id on a message or a queue entry, so it never blinks out between the send returning and the echo arriving. One that
 * failed stays, marked, so its text is never lost.
 */
export interface PendingSubmission {
  id: string
  text: string
  attachments: Attachment[]
  /** When it was sent, so it carries the day separator its turn will have. */
  sentAt: number
  state: 'sending' | 'sent' | 'failed'
  error?: string
  /** The message id it goes out under, once an edit gave it its own; otherwise its id. */
  key?: string
  /** How many of its files had yet to reach the host when it was sent, to say which one is on its way. */
  uploads?: number
  /** Its thread, whose row counts it. */
  taskId?: string
  payload: SubmissionPayload
}

/**
 * What a message being sent waits for: its own files, or an earlier message that waits for its. Null once nothing
 * holds it, when it is on its way to the agent.
 */
export function sendWaitsFor(
  item: PendingSubmission,
  all: readonly PendingSubmission[],
): { at: number; total: number } | 'earlier' | null {
  if (item.state !== 'sending') return null
  const step = uploadStep(item.attachments, item.uploads)
  if (step) return step
  const before = all.slice(0, Math.max(0, all.indexOf(item)))
  return before.some((other) => other.state === 'sending' && other.attachments.some(isUploading)) ? 'earlier' : null
}

/** The id a send's message goes to the host under. */
export const sentId = (item: Pick<PendingSubmission, 'id' | 'key'>) => item.key ?? item.id

/**
 * The sends the host has echoed, each with the message that stands for it (null for a queue entry), found by the id it
 * was sent under. A send that failed here but reached the host anyway (a timeout) is replaced by its echo too, so it is
 * never retried twice.
 */
export function submissionEchoes(
  pending: readonly PendingSubmission[],
  events: readonly AgentEvent[],
  queue: readonly QueuedMessage[],
): Map<string, AgentEvent | null> {
  const echoes = new Map<string, AgentEvent | null>()
  if (!pending.length) return echoes
  const named = new Map<string, AgentEvent>()
  for (const event of events) for (const id of messageIds(event) ?? []) named.set(id, event)
  for (const item of pending) {
    const id = sentId(item)
    const echo = named.get(id) ?? (queue.some((message) => message.id === id) ? null : undefined)
    if (echo !== undefined) echoes.set(item.id, echo)
  }
  return echoes
}

/**
 * Where the sends not yet echoed are drawn. While the agent works a steer ends the conversation and a queued one waits
 * in the queue tray, as the host's copy will; idle, it is the next turn and shows in the transcript. One that failed
 * stays in the transcript with Retry, wherever it was headed.
 */
export function placeSubmissions(
  shown: readonly PendingSubmission[],
  busy: boolean,
): { tray: PendingSubmission[]; steers: PendingSubmission[]; transcript: PendingSubmission[] } {
  const waiting = busy ? shown.filter((item) => item.state !== 'failed') : []
  return {
    tray: waiting.filter((item) => item.payload.mode === 'queue'),
    steers: waiting.filter((item) => item.payload.mode === 'steer'),
    transcript: shown.filter((item) => !waiting.includes(item)),
  }
}
