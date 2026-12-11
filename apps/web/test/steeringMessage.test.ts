import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { QueuedMessage } from '@ramu/shared/types'
import { SteeringMessage } from '../src/views/agent/components/SteeringMessage'
import { SentMessage } from '../src/views/agent/components/PendingSubmission'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string> = {}) => text.replace(/\{(\d+)\}/g, (_, key) => values[key] ?? ''),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: async () => undefined }) }))
vi.mock('../src/chat/ChatReferences', () => ({
  ReferenceText: ({ text }: { text: string }) => createElement('p', null, text),
}))
vi.mock('../src/views/agent/lib/messages', () => ({ visibleText: (text: string) => text, unsentReason: () => '' }))
vi.mock('../src/chat/ChatMotion', () => ({ useSentRise: () => ({ current: null }) }))
vi.mock('../src/views/agent/components/UserMessage', () => ({
  USER_MARKDOWN_CLASS: 'user-markdown',
  UserBubble: ({ children }: { children: unknown }) => createElement('div', { className: 'bubble' }, children as never),
}))
vi.mock('../src/ipc', () => ({ bridge: {}, copyText: vi.fn() }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ children, ...props }: Record<string, unknown>) =>
    createElement('button', { 'aria-label': props['aria-label'] }, children as never),
}))
vi.mock('../src/composer/Attachments', () => ({ Attachments: () => null }))
vi.mock('../src/views/agent/components/AnsweredNote', () => ({ AnsweredNote: () => null }))
vi.mock('../src/views/agent/components/MessageTime', () => ({ MessageTime: () => null }))
vi.mock('../src/views/agent/components/CopyButton', () => ({ CopyButton: () => null }))

const steer = (patch: Partial<QueuedMessage> = {}) =>
  renderToStaticMarkup(
    createElement(SteeringMessage, {
      sessionId: 's',
      message: { id: 'q1', text: 'Use the **other** file', mode: 'steer', ...patch },
      readOnly: false,
      editing: false,
      act: async () => undefined,
      onEdit() {},
      onSendNow() {},
    }),
  )
const sent = renderToStaticMarkup(
  createElement(SentMessage, { text: 'Use the **other** file', attachments: [], at: 1, start: false }),
)
// Everything up to the end of the message's words: the row, its width and the bubble.
const bubble = (html: string) => html.slice(0, html.indexOf('Use the **other** file') + 'Use the **other** file'.length)
const footer = (html: string) => /data-slot="message-footer" class="([^"]*)"/.exec(html)?.[1]?.split(' ') ?? []
const beside = '<div class="mb-0.5 flex-none"><div data-slot="message-footer"'

it('draws a steer as the sent message it becomes, so the bubble stays put when the turn takes it', () => {
  for (const html of [steer(), steer({ sending: true }), steer({ held: true })]) {
    expect(bubble(html)).toBe(bubble(sent))
    expect(html).toContain('Use the **other** file')
  }
})

it('says where a steer stands under its bubble, where the sent copy has its time and copy beside it', () => {
  for (const html of [steer(), steer({ sending: true }), steer({ held: true })]) {
    expect(footer(html)).toEqual(expect.arrayContaining(['h-6', 'mt-0.5', 'opacity-100']))
    expect(html).not.toContain(beside)
  }
  expect(sent).toContain(beside)
  expect(steer()).toContain('Sends after the current step')
  expect(steer({ sending: true })).toContain('Sending…')
  expect(steer({ sending: true })).not.toContain('Remove steering message')
})

it('shows several steers waiting as one with their count, and names the step only in the tooltip', () => {
  const html = renderToStaticMarkup(
    createElement(SteeringMessage, {
      sessionId: 's',
      message: { id: 'q1', text: 'One\n\nTwo', mode: 'steer' },
      parts: [
        { id: 'q1', text: 'One', mode: 'steer' },
        { id: 'q2', text: 'Two', mode: 'steer' },
      ],
      readOnly: false,
      editing: false,
      act: async () => undefined,
      onEdit() {},
      onSendNow() {},
      step: { label: 'Running', detail: "python3 - <<'EOF'" },
    }),
  )
  expect(html).toContain('2 messages · send after the current step')
  expect(html).toContain('title="Waiting for python3')
  expect(html).not.toContain('>Waiting for python3')
  expect(html).toContain('Remove these messages')
})
