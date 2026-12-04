import { expect, it } from 'vitest'
import { queuedText, withQueueActions } from '../src/chat/queueActions'
import { channelOriginTitle } from '../src/chat/channelOrigin'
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

it('names a waiting update as its card will, without the wording the agent reads', () => {
  const say = (text: string, values: Record<string, string> = {}) => text.replace('{0}', values['0'] ?? '')
  const text = (message: Partial<QueuedMessage>) => queuedText({ id: 'a', text: 'For the agent', ...message }, say)
  expect(text({ text: '[Sub-agent "Map" finished]\nMapped it.' })).toBe('Map: Mapped it.')
  expect(text({ from: { kind: 'ramu', title: 'Checks on {0}', values: { '0': 'main' } } })).toBe('Checks on main')
  expect(
    text({
      joins: true,
      from: { kind: 'thread-report', taskId: 't', title: 'Docs', outcome: 'completed', detail: 'Ok' },
    }),
  ).toBe('Docs: Ok')
  // A chat app's message shows what its sender wrote, not the framing the agent reads.
  expect(
    text({ from: { kind: 'channel-message', channel: 'Telegram', sender: 'Budi', detail: 'fix the login' } }),
  ).toBe('Budi: fix the login')
  expect(text({})).toBe('For the agent')
})

it('names who wrote a message from a chat app, and the group it was written in', () => {
  const say = (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\d)\}/g, (_, index: string) => values[index] ?? '')
  const from = { kind: 'channel-message' as const, channel: 'Telegram', sender: 'Budi', detail: 'hi' }
  expect(channelOriginTitle(from, say)).toBe('Budi on Telegram')
  expect(channelOriginTitle({ ...from, conversation: 'Team' }, say)).toBe('Budi in Team on Telegram')
})
