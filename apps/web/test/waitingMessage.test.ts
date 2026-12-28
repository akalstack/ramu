// @vitest-environment jsdom
import { createElement, type ReactElement } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { QueuedMessage } from '@ramu/shared/types'
import { queuedAsSent } from '@ramu/shared/chat/queueActions'
import { ramuMessageShown } from '@ramu/shared/chat/ramuMessages'
import { terminalAttachmentBlock } from '@ramu/shared/chat/terminalContext'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { PendingSteer } from '../src/views/agent/components/PendingSteer'
import { UserEntry } from '../src/views/agent/components/UserEntry'

// The row's modules reach the preload bridge as they load; nothing here is called for what is asserted.
vi.hoisted(() => {
  const bridge: unknown = new Proxy(() => () => {}, {
    get: (_, key) => (key === 'then' ? undefined : bridge),
    apply: () => () => {},
  })
  ;(window as unknown as { ramu: unknown }).ramu = bridge
})
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: [], projects: [], ui: {}, task: () => undefined, openTask: vi.fn() }),
}))

afterEach(cleanup)

const draw = (element: ReactElement) => {
  const { container } = render(element)
  const text = container.textContent ?? ''
  // Where it stands is the card's last line, and the one part that changes as the agent takes it.
  const status = container.querySelector('[data-incoming-kind] [data-row-status]')
  status?.replaceChildren()
  // Only once the agent took it did it change a running turn.
  container.querySelector('[data-incoming-steered]')?.remove()
  return { text, status: !!status, card: container.querySelector('[data-incoming-kind]')?.outerHTML }
}

const waiting = (message: QueuedMessage) => draw(createElement(PendingSteer, { message, rise: false }))

const delivered = (message: QueuedMessage) =>
  draw(createElement(UserEntry, { event: { ...queuedAsSent(message), steered: true }, latest: false }))

const fromThread: QueuedMessage = {
  id: 'a',
  mode: 'steer',
  text: 'More of your brief, from the thread "Planner" that started this thread:\n\nUse the other host.\n\nTreat it as part of your task.',
  from: { kind: 'thread-message', taskId: 't', title: 'Planner', detail: 'Use the other host.' },
}

it('draws a waiting thread message as the card it is delivered as, without the agent’s wording', () => {
  const before = waiting(fromThread)
  cleanup()
  const after = delivered(fromThread)
  expect(before.status).toBe(true)
  expect(before.card).toBe(after.card)
  expect(before.text).toContain('Use the other host.')
  expect(before.text).not.toContain('More of your brief')
  expect(before.text).not.toContain('Treat it as part of your task')
  expect(before.text).toContain('Sends after the current step')
})

it('keeps the person’s quote and attached context on a waiting message as delivered', () => {
  const message: QueuedMessage = {
    id: 'b',
    mode: 'steer',
    text: withHiddenContext(
      'Check this',
      terminalAttachmentBlock([{ id: 't', terminal: 'zsh', lines: [1, 1], text: 'boom' }]),
    ),
  }
  const bubble = (element: ReactElement) => {
    const html = render(element).container.querySelector('[data-slot="message-content"]')?.innerHTML
    cleanup()
    // Popover ids are counted per render.
    return html?.replace(/ id="[^"]*"/g, '')
  }
  const before = bubble(createElement(PendingSteer, { message, rise: false }))
  expect(before).toContain('zsh')
  expect(before).toBe(bubble(createElement(UserEntry, { event: queuedAsSent(message), latest: false })))
})

it('draws nothing for a waiting message the transcript leaves out', () => {
  const message: QueuedMessage = {
    id: 'c',
    mode: 'steer',
    text: 'Run /compact',
    from: { kind: 'ramu', title: 'x', compaction: true },
  }
  expect(waiting(message).text).toBe('')
})

it('leaves no empty row where a delivered notice is meant for the agent alone', () => {
  // A command's end shows on its own row.
  const from = { kind: 'ramu' as const, title: 'Background commands ended' }
  expect(ramuMessageShown(from)).toBe(false)
  const element = createElement(UserEntry, { event: { kind: 'user', text: 'x', from, steered: true }, latest: false })
  expect(render(element).container.innerHTML).toBe('')
})
