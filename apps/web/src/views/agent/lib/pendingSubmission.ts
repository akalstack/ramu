import { messageIds, recordsMessageIds } from '@ramu/shared/chat/messageIds'
import type { AgentEvent, Attachment, FileContext, QueuedMessage } from '@ramu/shared/types'
import { visibleText } from './messages'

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
  /** Transcript length and queue ids when it was sent: echoes are looked for only after these. */
  afterEvent: number
  queuedIds: string[]
  /** When it was sent, so it carries the day separator its turn will have. */
  sentAt: number
  state: 'sending' | 'sent' | 'failed'
  error?: string
  /** The message id it goes out under, once an edit gave it its own; otherwise its id. */
  key?: string
  payload: SubmissionPayload
}

/** The id a send's message goes to the host under. */
export const sentId = (item: Pick<PendingSubmission, 'id' | 'key'>) => item.key ?? item.id

/**
 * The sends the host has echoed, each with the message that stands for it (null for a queue entry), found by the id it
 * was sent under. A send that failed here but reached the host anyway (a timeout) is replaced by its echo too, so it is
 * never retried twice.
 *
 * An older host names its messages itself, so there only the words can tell: each of its echoes stands for one send, so
 * two identical messages sent in a row each wait for their own copy, and an echo that predates a send never matches it.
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
  const older = !recordsMessageIds(events)
  const usedEvents = new Set<number>()
  const usedQueue = new Set<string>()
  const echoByWords = (item: PendingSubmission): AgentEvent | null | undefined => {
    // Compared as shown: the host's copy reads without trailing space, so a send that ended in one is still the same.
    const sent = visibleText(item.text)
    const matches = (text: string, attachments: Attachment[] = []) =>
      visibleText(text) === sent &&
      attachments.length === item.attachments.length &&
      attachments.every((file, index) => file.id === item.attachments[index]?.id)
    for (let index = item.afterEvent; index < events.length; index++) {
      const event = events[index]!
      if (usedEvents.has(index) || event.kind !== 'user' || event.agentId || !matches(event.text, event.attachments))
        continue
      usedEvents.add(index)
      return event
    }
    const queued = queue.find(
      (message) =>
        !usedQueue.has(message.id) &&
        !item.queuedIds.includes(message.id) &&
        matches(message.text, message.attachments),
    )
    if (!queued) return undefined
    usedQueue.add(queued.id)
    return null
  }
  for (const item of pending) {
    const id = sentId(item)
    const echo =
      named.get(id) ?? (queue.some((message) => message.id === id) ? null : older ? echoByWords(item) : undefined)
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
