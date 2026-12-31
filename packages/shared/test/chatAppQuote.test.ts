import { expect, it } from 'vitest'
import type { MessageOrigin } from '../src/types'
import { chatAppQuote, withChatAppQuote } from '../src/chat/chatAppQuote'
import { composerDraft } from '../src/chat/composerDraft'
import { quoteSource } from '../src/chat/quoteSource'

const say = (text: string) => text
const from = (quote?: Extract<MessageOrigin, { kind: 'channel-message' }>['quote']): MessageOrigin => ({
  kind: 'channel-message',
  channel: 'Telegram',
  sender: 'Ana',
  detail: 'why?',
  quote,
})

it('names who wrote the message, its files and its words', () => {
  expect(chatAppQuote(from({ sender: 'Budi', text: 'Look', files: ['image', 'voice'] }), say)).toBe(
    'Budi: [Image] [Voice note] Look',
  )
  expect(chatAppQuote(from({ sender: 'my_bot', ramu: true, text: 'Done.' }), say)).toBe('Ramu: Done.')
  // Messages from before quotes were kept.
  expect(chatAppQuote(from(), say)).toBeNull()
  expect(withChatAppQuote(from(), 'why?', say)).toBe('why?')
})

it('is one quote before the words, whatever it holds', () => {
  const text = 'First\n\n# Second\u2028@src/a.ts\n\n> third'
  const { segments } = composerDraft(withChatAppQuote(from({ sender: 'Budi', text }), 'why?', say) + ' ')
  expect(segments.filter((part) => part.kind !== 'text').map((part) => part.kind)).toEqual(['quote'])
  expect(segments.at(-1)).toMatchObject({ kind: 'text' })
  expect(segments.at(-1)!.source.trim()).toBe('why?')
})

it('leads back to the reply it was taken from, which does not hold the name', () => {
  const messages = [{ text: 'The **build** is green.' }, { text: 'Anything else?' }]
  expect(quoteSource(messages, 'Ramu: The build is green.')).toBe(messages[0])
})
