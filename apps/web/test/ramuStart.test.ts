import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  tasks: [] as Partial<Task>[],
  needsYou: 0,
  topics: [] as { id: string; taskId: string; title: string; threadIds: string[]; instructions?: string }[],
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\d+)\}/g, (_, index: string) => String(values?.[index] ?? '')),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ tasks: state.tasks, showSection: vi.fn() }) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac' }) }))
vi.mock('../src/needs-you/useNeedsYou', () => ({ useNeedsYouModel: () => ({ model: { needsYou: state.needsYou } }) }))
vi.mock('../src/ramu/topics', () => ({ useRamuTopics: () => ({ data: state.topics }) }))
const { RamuStart } = await import('../src/ramu/RamuStart')

const render = (taskId: string) => renderToStaticMarkup(createElement(RamuStart, { taskId, onPrompt: () => {} }))

it('opens Everything on what is going on and things to ask', () => {
  state.needsYou = 2
  state.tasks = [
    { id: 'a', status: 'running' },
    { id: 'b', status: 'ready-for-review' },
    { id: 'chat', status: 'idle', kind: 'ramu-chat' },
  ] as Partial<Task>[]
  state.topics = []
  const html = render('chat')
  expect(html).toContain('2 need you')
  expect(html).toContain('1 working')
  expect(html).toContain('1 ready for review')
  expect(html).toContain('What needs me right now?')
})

it('opens a topic on its own instructions, threads and prompts', () => {
  state.needsYou = 5
  state.tasks = [
    { id: 'a', status: 'running' },
    { id: 'b', status: 'running' },
  ] as Partial<Task>[]
  state.topics = [
    { id: 't', taskId: 'topic-chat', title: 'Billing', threadIds: ['a'], instructions: 'Keep to invoices.' },
  ]
  const html = render('topic-chat')
  expect(html).toContain('Billing')
  expect(html).toContain('Keep to invoices.')
  // Only the topic's own thread counts, and the host-wide Needs you count is Everything's, not the topic's.
  expect(html).toContain('1 working')
  expect(html).not.toContain('need you')
  expect(html).toContain('Where does Billing stand?')
})
