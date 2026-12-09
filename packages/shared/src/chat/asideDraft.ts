import type { AsideMessage } from '../types'

const quoted = (text: string) =>
  text
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')

/** One side question with its answer, as the aside's Add to message puts them in the thread's message. */
export const asideExchange = (question: string, answer: string): string =>
  [question.trim(), answer.trim()].filter(Boolean).join('\n\n')

/** A message being written with `text` quoted at its end, leaving an empty line to write under it. */
export function withQuote(current: string, text: string): string {
  const block = quoted(text)
  return current.trim() ? `${current.replace(/\s+$/, '')}\n\n${block}\n\n` : `${block}\n\n`
}

/**
 * A side chat as the opening of a new thread's message: each passage it asked about, each question, and each answer
 * quoted under its question, ending on an empty line for what the person wants done with it. Answers that failed are
 * left out.
 */
export function asideDraft(messages: readonly (AsideMessage & { quote?: string })[]): string {
  const parts: string[] = []
  for (const message of messages) {
    if (message.error || !message.text.trim()) continue
    if (message.quote?.trim()) parts.push(quoted(message.quote))
    parts.push(message.role === 'user' ? message.text.trim() : quoted(message.text))
  }
  return parts.length ? `${parts.join('\n\n')}\n\n` : ''
}
