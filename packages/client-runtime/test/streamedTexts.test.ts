import { expect, it } from 'vitest'
import { StreamedTexts } from '../src/streamedTexts'

const payload = (seq: number, text: string, append?: { from: number; text: string; tail: string }) => ({
  sessionId: 's',
  seq,
  event: { kind: 'text', messageId: 'm', text },
  ...(append ? { append } : {}),
})

it('joins each addition to the text its row had, and refuses one whose earlier text differs', () => {
  const texts = new StreamedTexts()
  expect(texts.expand(payload(1, 'abc'))).toEqual(payload(1, 'abc'))
  expect(texts.expand(payload(1, '', { from: 3, text: 'def', tail: 'abc' }))).toEqual(payload(1, 'abcdef'))
  // The same length but other characters before it, or another length: never joined.
  expect(texts.expand(payload(1, '', { from: 6, text: 'g', tail: 'xyz' }))).toBeNull()
  expect(texts.expand(payload(1, '', { from: 4, text: 'g', tail: 'f' }))).toBeNull()
  expect(texts.expand(payload(2, '', { from: 0, text: 'g', tail: '' }))).toBeNull()
  texts.clear()
  expect(texts.expand(payload(1, '', { from: 6, text: 'g', tail: 'def' }))).toBeNull()
})

it('hands every other event on as it came', () => {
  const texts = new StreamedTexts()
  const tool = { sessionId: 's', seq: 3, event: { kind: 'tool-use', toolUseId: 't' } }
  expect(texts.expand(tool)).toBe(tool)
  expect(texts.expand(undefined)).toBeUndefined()
})
