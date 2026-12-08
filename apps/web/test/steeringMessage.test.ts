import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { QueuedMessage } from '@ramu/shared/types'
import { SteeringMessage } from '../src/views/agent/components/SteeringMessage'
import { SentMessage } from '../src/views/agent/components/PendingSubmission'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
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
const bubble = (html: string) => html.slice(0, html.indexOf('data-slot="message-footer"'))
const footer = (html: string) => /data-slot="message-footer" class="([^"]*)"/.exec(html)?.[1]?.split(' ') ?? []

it('draws a steer as the sent message it becomes, so the bubble stays put when the turn takes it', () => {
  for (const html of [steer(), steer({ sending: true }), steer({ held: true })]) {
    expect(bubble(html)).toBe(bubble(sent))
    expect(html).toContain('Use the **other** file')
  }
})

it('keeps the line under a steer at the height of the time and copy row that replaces it', () => {
  for (const html of [steer(), steer({ sending: true }), steer({ held: true })]) {
    expect(footer(html)).toEqual(expect.arrayContaining(['h-6', 'mt-0.5', 'opacity-100']))
    expect(footer(sent)).toEqual(expect.arrayContaining(['h-6', 'mt-0.5']))
  }
  expect(steer()).toContain('Steering · sends after the current tool call')
  expect(steer({ sending: true })).toContain('Sending…')
  expect(steer({ sending: true })).not.toContain('Remove steering message')
})
