import { composerDraft } from './composerDraft'

/** A sent message without the passages it quotes: what its writer said, which is where a quote can come from. */
export const withoutQuotes = (text: string) =>
  composerDraft(`${text} `)
    .segments.flatMap((part) => (part.kind === 'quote' ? [] : [part.source]))
    .join('')
    .slice(0, -1)

/**
 * Text as read, for comparing a quote with the message it came from: a quote is copied from rendered text, so Markdown
 * marks, line breaks and case in the source must not stop a match.
 */
const plain = (text: string) =>
  text
    .replace(/^>\s?/gm, '')
    .replace(/[*_`~#>[\]()|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/**
 * The newest message a quote came from, among `messages` in conversation order. Its first 80 readable characters are
 * enough to tell, and survive a quote that was trimmed at the end. Null when none holds it.
 */
export function quoteSource<T extends { text: string }>(messages: readonly T[], quote: string): T | null {
  // A quote from a chat app names its writer first, which the message itself does not.
  for (const words of [quote, quote.replace(/^[^\n:]{1,300}: /, '')]) {
    const needle = plain(words).slice(0, 80)
    if (!needle) continue
    for (let index = messages.length - 1; index >= 0; index--)
      if (plain(messages[index]!.text).includes(needle)) return messages[index]!
  }
  return null
}
