import { expect, it } from 'vitest'
import {
  glimpsedFile,
  oneLine,
  queueHeader,
  queuedRowText,
  queuedText,
  sendAllChoice,
  sendAllIds,
  withQueueActions,
} from '../src/chat/queueActions'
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

it('offers Send all for two or more messages that can go now, in order', () => {
  const message = (id: string, more: Partial<QueuedMessage> = {}): QueuedMessage => ({
    id,
    text: id,
    mode: 'queue',
    ...more,
  })
  expect(sendAllIds([message('a'), message('b', { mode: 'steer' }), message('c')])).toEqual(['a', 'b', 'c'])
  expect(sendAllIds([message('a')])).toEqual([])
  const busy = [
    message('edited', { held: true }),
    message('leaving', { sending: true }),
    message('elsewhere', { waits: { reason: 'branch', branch: 'fix' } }),
  ]
  expect(sendAllIds([message('a'), ...busy])).toEqual([])
  expect(sendAllIds([message('a'), ...busy, message('b')])).toEqual(['a', 'b'])
})

it('names what sending everything does now: steer, send, or stop the turn first', () => {
  const at = (running: boolean, paused: boolean, steers?: boolean) => {
    const { kind, label, hint, more } = sendAllChoice({ running, paused, steers })
    return [label, kind, more?.label, /^Stop the turn/.test(hint)]
  }
  expect(at(true, false, true)).toEqual(['Steer all', 'steer', 'Send all now', false])
  expect(at(true, false, false)).toEqual(['Send all now', 'send', undefined, true])
  // An older host does not say, and knows only the one call.
  expect(at(true, false)).toEqual(['Send all now', 'send', undefined, false])
  for (const steers of [true, false, undefined])
    expect(at(false, false, steers)).toEqual(['Send all', 'send', undefined, false])
  expect(at(true, true, true)).toEqual(['Send all', 'send', undefined, false])
  expect(at(true, true, false)).toEqual(['Send all', 'send', undefined, true])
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
  // Another thread's words, never the framing its agent reads, on hosts that sent no words too.
  expect(text({ from: { kind: 'thread-message', title: 'Planner', detail: 'Use the other host' } })).toBe(
    'Planner: Use the other host',
  )
  expect(text({ from: { kind: 'thread-message', title: 'Planner' } })).toBe('Planner')
  expect(text({})).toBe('For the agent')
})

it('puts a waiting message on one line and shows a picture before other files', () => {
  expect(oneLine('  First line\n\n\tsecond   line \n')).toBe('First line second line')
  const text = { mimeType: 'text/plain' },
    picture = { mimeType: 'image/png' }
  expect(glimpsedFile([text, picture])).toBe(picture)
  expect(glimpsedFile([text])).toBe(text)
  expect(glimpsedFile([])).toBeUndefined()
})

it('says for all waiting messages when they go, or that they are paused', () => {
  expect(queueHeader({ running: true, paused: false })).toMatchObject({ label: 'Send when done' })
  expect(queueHeader({ running: false, paused: false })).toEqual({ label: 'Send when done' })
  expect(queueHeader({ running: false, paused: true }).label).toBe('Paused')
  expect(queueHeader({ running: false, paused: true, stopped: true }).hint).toMatch(/^You stopped this thread/)
})

it('names who sent a waiting message apart from its words, unless they already do', () => {
  const row = (detail: string) =>
    queuedRowText(
      { id: 'a', text: 'Framed', mode: 'queue', from: { kind: 'thread-message', title: 'Docs site', detail } },
      (text) => text,
    )
  expect(row('The build is ready')).toEqual({ sender: 'Docs site', text: 'The build is ready' })
  expect(row('The docs site is ready')).toEqual({ text: 'The docs site is ready' })
  expect(queuedRowText({ id: 'a', text: 'Mine', mode: 'queue' }, (text) => text)).toEqual({ text: 'Mine' })
})
