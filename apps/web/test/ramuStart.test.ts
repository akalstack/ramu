import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { RamuTopic, Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  tasks: [] as Partial<Task>[],
  needsYou: 0,
  waiting: [] as { computerId: string; taskId: string; topic?: { id: string; title: string } }[],
  topics: [] as { id: string; taskId: string; title: string; threadIds: string[]; instructions?: string }[],
  brief: false,
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\d+)\}/g, (_, index: string) => String(values?.[index] ?? '')),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ tasks: state.tasks, showSection: vi.fn() }) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac' }) }))
vi.mock('../src/needs-you/useNeedsYouItems', () => ({
  useNeedsYouItems: () => ({
    count: state.needsYou,
    model: { waiting: state.waiting, failed: [], pullRequests: [] },
  }),
}))
// The brief reads its host on its own; the start's own layout is what these tests check.
vi.mock('../src/ramu/MorningBriefCard', () => ({
  MorningBriefCard: () => null,
  useCombinedBrief: (hosts: string[]) => (state.brief && hosts.length ? {} : null),
}))
vi.mock('../src/ramu/topics', () => ({ useRamuTopics: () => ({ data: state.topics }) }))
const { ChatFacts, RamuStart } = await import('../src/ramu/RamuStart')

const render = (taskId: string) => renderToStaticMarkup(createElement(RamuStart, { taskId, onPrompt: () => {} }))
/** A topic's facts, as its header shows them. */
const facts = (topicId: string) =>
  renderToStaticMarkup(
    createElement(ChatFacts, { topic: state.topics.find((topic) => topic.id === topicId) as unknown as RamuTopic }),
  )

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

it('leaves the counts to the morning brief’s own line while the brief shows', () => {
  state.needsYou = 2
  state.tasks = [{ id: 'a', status: 'running' }] as Partial<Task>[]
  state.topics = []
  state.brief = true
  const html = render('chat')
  state.brief = false
  expect(html).not.toContain('need you')
  expect(html).not.toContain('working')
  expect(html).toContain('What needs me right now?')
})

it('opens a topic on its own instructions and prompts, its facts left to its header', () => {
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
  expect(html).not.toContain('working')
  expect(html).toContain('Where does Billing stand?')
  // Only the topic's own thread counts, and the host-wide Needs you count is Everything's, not the topic's.
  const header = facts('t')
  expect(header).toContain('1 working')
  expect(header).not.toContain('need you')
})

it('counts a topic’s threads that need you as Needs you and the topic list do', () => {
  state.needsYou = 3
  state.tasks = [{ id: 'a', status: 'idle' }] as Partial<Task>[]
  state.topics = [{ id: 't', taskId: 'topic-chat', title: 'Billing', threadIds: ['a'] }]
  // A goal blocked on the person counts, though the thread itself is idle; another host's thread does not.
  state.waiting = [
    { computerId: 'mac', taskId: 'a', topic: { id: 't', title: 'Billing' } },
    { computerId: 'studio', taskId: 'b', topic: { id: 't', title: 'Billing' } },
  ]
  expect(facts('t')).toContain('1 need you')
  state.waiting = []
})
