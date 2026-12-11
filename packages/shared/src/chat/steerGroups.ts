import type { Attachment, MessageOrigin, QueuedMessage } from '../types/agent'
import { parseAnswerMessage } from './questions'

/** Steers waiting together from one sender, as the one message the turn will take: `parts` are the queue's own. */
export interface SteerGroup {
  message: QueuedMessage
  parts: QueuedMessage[]
}

const sender = (from: MessageOrigin | undefined): string => {
  if (!from) return 'person'
  if (from.kind === 'channel-message') return `channel:${from.channel}:${from.sender}`
  if (from.kind === 'ramu') return 'ramu'
  return `${from.kind}:${from.host ?? ''}:${from.taskId ?? from.title}`
}

/**
 * A steer that stays its own item: one being edited or sent, a review, and answers to questions, which the host also
 * sends as their own message.
 */
const alone = (message: QueuedMessage) =>
  !!message.held || !!message.sending || !!message.reviewId || parseAnswerMessage(message.text) !== null

/**
 * The steers to show: several in a row from the same sender are one item, as the host sends them as one message. Its
 * text is the host's own joining of them, so the sent message that takes its place reads the same.
 */
export function steerGroups(steering: readonly QueuedMessage[]): SteerGroup[] {
  const groups: SteerGroup[] = []
  for (const message of steering) {
    const last = groups.at(-1)
    if (last && !alone(message) && !alone(last.parts[0]!) && sender(last.parts[0]!.from) === sender(message.from))
      last.parts.push(message)
    else groups.push({ message, parts: [message] })
  }
  return groups.map(({ parts }) => {
    if (parts.length === 1) return { message: parts[0]!, parts }
    const attachments: Attachment[] = []
    for (const file of parts.flatMap((part) => part.attachments ?? []))
      if (!attachments.some((entry) => entry.id === file.id)) attachments.push(file)
    const { attachments: _own, ...first } = parts[0]!
    return {
      message: {
        ...first,
        text: parts
          .map((part) => part.text)
          .filter((text) => text.trim())
          .join('\n\n'),
        ...(attachments.length ? { attachments } : {}),
      },
      parts,
    }
  })
}
