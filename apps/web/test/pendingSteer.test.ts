import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PendingSteer } from '../src/views/agent/components/PendingSteer'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/views/agent/components/UserEntry', () => ({
  UserEntry: ({ actions }: { actions: ReactNode }) => actions,
}))
vi.mock('../src/views/agent/components/MessageActions', () => ({
  MessageActions: ({ children }: { children: ReactNode }) => children,
}))

const draw = (message: object, actions = true, editing = false) =>
  renderToStaticMarkup(
    createElement(PendingSteer, {
      message: { id: 'a', text: 'Use the other host', mode: 'steer', ...message },
      rise: false,
      editing,
      ...(actions ? { onSendNow() {}, onEdit() {}, onRelease() {}, onQueue() {}, onCancel() {} } : {}),
    }),
  )

it('offers to send a waiting steer now, beside moving it to the queue and cancelling it', () => {
  const html = draw({})
  expect(html).toContain('Send now</button>')
  expect(html).toContain('aria-label="Move to the queue"')
  expect(html).toContain('aria-label="Cancel message"')
})

it('offers Send all now beside Send now only where it is given, and not while the message is on its way', () => {
  const all = (message: object) =>
    renderToStaticMarkup(
      createElement(PendingSteer, {
        message: { id: 'a', text: 'Use the other host', mode: 'steer', ...message },
        rise: false,
        onSendNow() {},
        onSendAll() {},
      }),
    )
  expect(all({})).toContain('Send all now</button>')
  expect(all({ sending: true })).not.toContain('Send all')
  expect(draw({})).not.toContain('Send all')
})

it('offers no send while the steer is on its way, held for an edit or only being watched', () => {
  for (const html of [draw({ sending: true }), draw({ held: true }), draw({}, false)])
    expect(html).not.toContain('Send now')
})

it('offers Edit on the person’s own waiting steer only, as on a queued message', () => {
  expect(draw({})).toContain('aria-label="Edit message"')
  const other = { from: { kind: 'thread-message', taskId: 't', title: 'Planner', detail: 'Hi' } }
  for (const html of [draw({ sending: true }), draw(other), draw({}, false), draw({ held: true }, true, true)])
    expect(html).not.toContain('Edit message')
})

it('says a steer is open here, and gives one held elsewhere a way back', () => {
  const here = draw({}, true, true)
  expect(here).toContain('Open in the message box')
  expect(here).toContain('Held while editing')
  expect(here).not.toContain('<button')
  const elsewhere = draw({ held: true })
  expect(elsewhere).toContain('Held while editing')
  expect(elsewhere).toContain('aria-label="Release message"')
  expect(elsewhere).toContain('aria-label="Edit message"')
  expect(draw({})).not.toContain('Release message')
})
