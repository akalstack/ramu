import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PendingSteer } from '../src/views/agent/components/PendingSteer'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/views/agent/components/PendingSubmission', () => ({
  SentMessage: ({ aside }: { aside: ReactNode }) => aside,
}))
vi.mock('../src/views/agent/components/MessageActions', () => ({
  MessageActions: ({ children }: { children: ReactNode }) => children,
}))

const draw = (message: object, actions = true) =>
  renderToStaticMarkup(
    createElement(PendingSteer, {
      message: { id: 'a', text: 'Use the other host', mode: 'steer', ...message },
      rise: false,
      ...(actions ? { onSendNow: () => {}, onQueue: () => {}, onCancel: () => {} } : {}),
    }),
  )

it('offers to send a waiting steer now, beside moving it to the queue and cancelling it', () => {
  const html = draw({})
  expect(html).toContain('Send now</button>')
  expect(html).toContain('aria-label="Move to the queue"')
  expect(html).toContain('aria-label="Cancel message"')
})

it('offers no send while the steer is on its way, held for an edit or only being watched', () => {
  for (const html of [draw({ sending: true }), draw({ held: true }), draw({}, false)])
    expect(html).not.toContain('Send now')
})
