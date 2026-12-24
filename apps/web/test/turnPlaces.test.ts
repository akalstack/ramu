import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { placeReports } from '@ramu/shared/chat/reportPlaces'
import { RESUME_PROMPT } from '@ramu/shared/chat/visibleMessage'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import type { AgentEvent } from '@ramu/shared/types'
import type { TranscriptContext, Turn } from '../src/views/agent/types'
import { TranscriptTurn } from '../src/views/agent/components/TranscriptTurn'

vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string) => text,
  currentLanguage: () => 'en',
  formatLocale: () => 'en-US',
}))
vi.mock('../src/workspace/workspaceLifetime', () => ({
  onWorkspaceVisibility: () => () => {},
  workspaceVisible: () => true,
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/chat/GoalBar', () => ({ GoalDone: () => null, GoalNote: () => null }))
vi.mock('../src/views/agent/components/ThreadNotes', () => ({ ThreadNotes: () => null }))
vi.mock('../src/views/agent/components/StartedThreads', () => ({ ThreadsStartedCard: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/Changes', () => ({ TurnChanges: () => null }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => null }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({ ToolGroup: () => null }))
vi.mock('../src/learning/TurnMemory', () => ({ TurnMemory: () => null }))
vi.mock('../src/learning/LearningReviewActions', () => ({ LearningReviewActions: () => null }))
vi.mock('../src/learning/learningText', () => ({ learningLineText: () => 'Learned', undoKeptText: () => '' }))
const jobs = vi.hoisted(() => ({ current: [] as object[] }))
vi.mock('../src/learning/learningQueries', () => ({ useLearningSnapshot: () => ({ jobs: jobs.current }) }))
vi.mock('../src/views/agent/components/EventRow', () => ({
  EventRow: ({ event }: { event: AgentEvent }) =>
    'text' in event && event.text && !event.text.includes('<ramu-context>') ? createElement('p', {}, event.text) : null,
}))

const block = (event: AgentEvent): ChatBlock => ({ kind: 'event', event })
const learned = (id: string, seq: number) => ({
  id,
  sessionId: 'session',
  projectId: null,
  seq,
  status: 'applied',
  createdAt: seq,
  error: null,
  proposal: null,
  changes: { memories: [{ id: 'm', title: 'Note', action: 'added', updatedAt: 1 }], skills: [] },
})
const render = (events: AgentEvent[], ended = true) => {
  const [user, ...items] = events.map(block)
  const turn: Turn = { key: 0, user: user!, items, ended }
  const ctx = {
    sessionId: 'session',
    cwd: '/project',
    taskId: 'task',
    blocks: [user!, ...items],
    results: new Map(),
    outcomes: new Map(),
    questionStates: new Map(),
    askedQuestions: new Map(),
    interactive: { revisions: new Map(), updates: new Map() },
    goalNotes: new Map(),
    liveText: null,
    live: true,
    working: !ended,
    reports: placeReports<ChatBlock>([]),
    hasSourceSeq: true,
    eventSequences: new Map(events.map((event, at) => [event, at + 1])),
  } as unknown as TranscriptContext
  return renderToStaticMarkup(
    createElement(TranscriptTurn, {
      turn,
      isLast: true,
      ctx,
      dateSeparator: undefined,
      dateNow: Date.now(),
      reviews: undefined,
      completedGoals: undefined,
    }),
  )
}
const result = { kind: 'result', isError: false, text: '', costUsd: null } as unknown as AgentEvent
const steered: AgentEvent[] = [
  { kind: 'user', text: 'First' },
  { kind: 'text', text: 'First answer' },
  result,
  { kind: 'user', text: 'Second', steered: true },
  { kind: 'text', text: 'Second answer' },
]

it('keeps what was learned above a message steered in after it, while that one is worked on and after', () => {
  jobs.current = [learned('a', 3)]
  for (const ended of [false, true]) {
    const html = render(steered, ended)
    expect(html.match(/Learned/g)).toHaveLength(1)
    expect(html.indexOf('Learned')).toBeLessThan(html.indexOf('Second'))
  }
})

it('shows nothing learned in a conversation that was cleared', () => {
  jobs.current = [learned('old', 812), learned('cut', -3)]
  expect(render(steered)).not.toContain('Learned')
})

it('leaves no gap for a message only the agent reads', () => {
  const html = render([
    { kind: 'user', text: RESUME_PROMPT },
    { kind: 'text', text: 'Carrying on' },
  ])
  const wrapper = /<div class="([^"]*)" data-block-index="0"[^>]*><\/div>/.exec(html)
  expect(wrapper?.[1]).toContain('empty:hidden')
})
