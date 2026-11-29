import { expect, it } from 'vitest'
import { withQueueActions } from '../src/chat/queueActions'
import { sideChat, withPendingQuestion } from '../src/chat/sideChat'
import type { Aside, QueuedMessage } from '../src/types'

it('moves a steered or sent message into the conversation at once, and back once its action is dropped', () => {
  const queue: QueuedMessage[] = [
    { id: 'a', text: 'First', mode: 'queue', held: true },
    { id: 'b', text: 'Second', mode: 'queue' },
  ]
  expect(withQueueActions(queue, { a: 'steer', b: 'send' })).toEqual([
    { id: 'a', text: 'First', mode: 'steer' },
    { id: 'b', text: 'Second', mode: 'steer', sending: true },
  ])
  expect(withQueueActions(queue, {})).toBe(queue)
  expect(withQueueActions(queue, { gone: 'send' })).toBe(queue)
})

it('shows a side question as asked until the host has its copy, so it never shows twice', () => {
  const aside = (...texts: string[]): Aside[] => [
    {
      id: 'aside',
      sessionId: 's',
      quote: '',
      quoteFrom: 'assistant',
      createdAt: 1,
      messages: texts.map((text, at) => ({ id: String(at), role: 'user', text, at })),
    },
  ]
  const pending = { text: 'Why?', quote: 'Because', at: 9, after: 1 }
  const shown = withPendingQuestion(sideChat(aside('Why?')), pending)
  expect(shown.waiting).toBe(true)
  expect(shown.messages.map((message) => message.text)).toEqual(['Why?', 'Why?'])
  expect(shown.messages.at(-1)).toMatchObject({ role: 'user', quote: 'Because' })
  expect(withPendingQuestion(sideChat(aside('Why?', 'Why?')), pending).messages).toHaveLength(2)
  expect(withPendingQuestion(sideChat([]), null).messages).toEqual([])
})
