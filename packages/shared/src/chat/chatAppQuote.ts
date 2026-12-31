import type { ChatAppFile, MessageOrigin } from '../types/agent'

type Say = (text: string, values?: Record<string, string>) => string

const FILE_WORDS: Record<ChatAppFile, string> = {
  image: 'Image',
  file: 'File',
  audio: 'Audio',
  voice: 'Voice note',
  video: 'Video',
  sticker: 'Sticker',
}

/**
 * The message a chat app message answers, in the words its quote chip shows: who wrote it, its files and its text. It is
 * someone else's text, so a chip or plain text draws it, never Markdown.
 */
export function chatAppQuote(from: MessageOrigin | undefined, say: Say): string | null {
  if (from?.kind !== 'channel-message' || !from.quote) return null
  const { sender, ramu, text, files = [] } = from.quote
  const said = [...files.map((kind) => `[${say(FILE_WORDS[kind] ?? 'File')}]`), text].filter(Boolean).join(' ')
  if (!said) return null
  return `${ramu ? 'Ramu' : sender.replace(/\s+/g, ' ')}: ${said}`.replace(/\r\n?|[\u2028\u2029]/g, '\n')
}

/** What the owner wrote in a chat app after the message it answers, which their bubble draws as any quote of theirs. */
export function withChatAppQuote(from: MessageOrigin | undefined, words: string, say: Say): string {
  const quote = chatAppQuote(from, say)
  return quote === null ? words : `${quote.replace(/^/gm, '> ')}\n\n${words}`
}
