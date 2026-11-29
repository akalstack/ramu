import type { Aside, AsideMessage, Attachment } from '../types'

/**
 * A thread's side questions as one chat, the way Claude's /btw works: every aside the host holds is read as one
 * conversation in time order, a quoted passage shown before the question that asked about it, and new questions
 * continue the latest aside.
 */
export function sideChat(asides: readonly Aside[]): {
  messages: (AsideMessage & { quote?: string })[]
  /** The aside new questions continue; null starts the first. */
  continueId: string | null
  /** The last question is still waiting for its answer. */
  waiting: boolean
} {
  const ordered = [...asides].sort((a, b) => a.createdAt - b.createdAt)
  const messages = ordered.flatMap((aside) =>
    aside.messages.map((message, index) => (index === 0 && aside.quote ? { ...message, quote: aside.quote } : message)),
  )
  const latest = ordered.at(-1)
  return {
    messages,
    continueId: latest?.id ?? null,
    waiting: latest?.messages.at(-1)?.role === 'user',
  }
}

/** A question on its way to the host. */
export interface PendingQuestion {
  text: string
  quote?: string
  attachments?: Attachment[]
  at: number
  /** How many questions the side chat had when it was asked. */
  after: number
}

export const questionCount = (messages: readonly AsideMessage[]) =>
  messages.filter((message) => message.role === 'user').length

/** The side chat with a question still on its way shown as asked, until the host's own copy takes its place. */
export function withPendingQuestion(
  chat: ReturnType<typeof sideChat>,
  pending: PendingQuestion | null,
): ReturnType<typeof sideChat> {
  if (!pending || questionCount(chat.messages) > pending.after) return chat
  const { text, quote, attachments, at } = pending
  return {
    ...chat,
    messages: [
      ...chat.messages,
      {
        id: `asking:${at}`,
        role: 'user',
        text,
        at,
        ...(quote ? { quote } : {}),
        ...(attachments?.length ? { attachments } : {}),
      },
    ],
    waiting: true,
  }
}

/** A passage quoted into an ongoing side chat travels inside the question, as a Markdown quote above it. */
export function quotedQuestion(question: string, quote: string): string {
  const passage = quote.trim()
  if (!passage) return question
  return `${passage
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')}\n\n${question}`
}
