// @vitest-environment jsdom
import { createElement, type ReactElement } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { UserMessage } from '../src/views/agent/components/UserMessage'
import { SentMessage } from '../src/views/agent/components/PendingSubmission'
import { QueuedOpening } from '../src/views/agent/components/QueuedOpening'

// The row's modules reach the preload bridge as they load; nothing here is called for what is asserted.
vi.hoisted(() => {
  const bridge: unknown = new Proxy(() => () => {}, {
    get: (_, key) => (key === 'then' ? undefined : bridge),
    apply: () => () => {},
  })
  ;(window as unknown as { ramu: unknown }).ramu = bridge
})

afterEach(cleanup)

const html = (element: ReactElement) => render(element).container.innerHTML

/** The message's own classes, and whether its row of time and actions comes after the bubble. */
function read(html: string) {
  const message = html.match(/<div data-slot="message" data-align="end" class="([^"]*)"/)![1]!.split(' ')
  return { message, below: html.indexOf('data-slot="message-footer"') > html.indexOf('data-slot="bubble"') }
}

it('puts a sent message’s time and actions under its bubble, the same before and after the host has it', () => {
  const sent = read(
    html(
      createElement(UserMessage, { event: { kind: 'user', text: 'Hello', at: 1 }, latest: false, onEdit: () => {} }),
    ),
  )
  const pending = read(html(createElement(SentMessage, { text: 'Hello', attachments: [], at: 1, start: false })))
  const queued = read(html(createElement(QueuedOpening, { message: { id: 'a', text: 'Hello', mode: 'queue' } })))
  for (const row of [sent, pending, queued]) {
    expect(row.below).toBe(true)
    expect(row.message).toContain('data-[align=end]:flex-col')
    expect(row.message).not.toContain('data-[align=end]:flex-row-reverse')
  }
  expect(pending.message).toEqual(sent.message.filter(Boolean))
  expect(queued.message).toEqual(pending.message)
})
