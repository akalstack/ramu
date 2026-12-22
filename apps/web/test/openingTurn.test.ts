import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/AgentControls', () => ({ AgentControls: () => null }))
vi.mock('../src/chat/ChatMotion', () => ({ ChatStatus: () => null }))
vi.mock('../src/composer/Composer', () => ({ Composer: () => null }))
vi.mock('../src/composer/ComposerStack', () => ({ ComposerStack: () => null }))
vi.mock('../src/views/agent/components/TranscriptTurn', () => ({ TurnDate: () => null }))
// The rows the transcript draws once the agent runs: stand-ins that say which one drew the message.
vi.mock('../src/views/agent/components/PendingSubmission', () => ({
  SentMessage: ({ text }: { text: string }) => createElement('div', { 'data-bubble': '' }, text),
}))
vi.mock('../src/views/agent/components/UserEntry', () => ({
  UserEntry: ({ event }: { event: { from: { title: string }; text: string } }) =>
    createElement('div', { 'data-incoming': event.from.title }, event.text),
}))

const { OpeningTurn } = await import('../src/views/agent/components/StartingThread')

it('draws the first message of a thread an agent is starting as that thread’s, and the person’s as their bubble', () => {
  const opening = { text: 'Show the ETA', attachments: [], sentAt: 1, now: 1 }
  const from = { kind: 'thread-message', title: 'Orders', detail: 'Show the ETA' } as const
  const html = renderToStaticMarkup(createElement(OpeningTurn, { ...opening, from }))
  expect(html).toContain('data-incoming="Orders"')
  expect(html).not.toContain('data-bubble')
  expect(renderToStaticMarkup(createElement(OpeningTurn, opening))).toContain('data-bubble')
})
