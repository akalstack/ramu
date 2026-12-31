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
vi.mock('../src/Changes', () => ({ TurnChanges: () => createElement('p', {}, 'Edited files') }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => null }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({ ToolGroup: () => null }))
vi.mock('../src/ipc', () => ({ invokerFor: () => async () => {}, invokeUncachedOn: async () => ({}) }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: () => [], queryClient: {} }))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: () => {} }))
vi.mock('../src/learning/LearningReviewActions', () => ({ LearningReviewActions: () => null }))
vi.mock('@tanstack/react-query', async (original) => ({ ...(await original<object>()), useQuery: () => ({}) }))
const jobs = vi.hoisted(() => ({ current: [] as object[] }))
vi.mock('../src/learning/learningQueries', () => ({ useLearningSnapshot: () => ({ jobs: jobs.current }) }))
vi.mock('../src/views/agent/components/ReplyActions', () => ({
  ReplyActions: () => createElement('footer', {}, 'Actions'),
}))
vi.mock('../src/views/agent/components/EventRow', () => ({
  EventRow: ({ event, follows }: { event: AgentEvent; follows?: boolean }) =>
    'text' in event && event.text && !event.text.includes('<ramu-context>')
      ? createElement('p', follows ? { 'data-follows': '' } : {}, event.text)
      : null,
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
const render = (events: AgentEvent[], ended = true, reviews?: object[], statusFollows = false) => {
  const [user, ...items] = events.map(block)
  const turn: Turn = { key: 0, user: user!, items, ended }
  const ctx = {
    sessionId: 'session',
    cwd: '/project',
    taskId: 'task',
    blocks: [user!, ...items],
    results: new Map(
      events.flatMap((event) => (event.kind === 'tool-result' ? [[event.toolUseId, event] as const] : [])),
    ),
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
      statusFollows,
      ctx,
      dateSeparator: undefined,
      dateNow: Date.now(),
      reviews: reviews as never,
      completedGoals: undefined,
    }),
  )
}
const rows = (html: string) => html.match(/data-turn-memory/g)?.length ?? 0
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
    expect(rows(html)).toBe(1)
    expect(html.indexOf('Learned')).toBeLessThan(html.indexOf('Second'))
  }
})

it('leaves its foot to the status line only while it runs with that line right under it', () => {
  jobs.current = []
  const open = (ended: boolean, statusFollows: boolean) =>
    render(steered, ended, undefined, statusFollows).includes('data-open-end=""')
  expect(open(false, true)).toBe(true)
  expect(open(false, false)).toBe(false)
  expect(open(true, true)).toBe(false)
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

const saving = [
  { kind: 'user', text: 'First' },
  { kind: 'tool-use', toolUseId: 'a', name: 'mcp__ramu__memory_save', summary: '', input: '{"title":"Use pnpm"}' },
  {
    kind: 'tool-result',
    toolUseId: 'a',
    isError: false,
    summary: '{"action":"added","memory":{"id":"n","title":"Use pnpm"}}',
  },
  { kind: 'text', text: 'Answer' },
  result,
] as unknown as AgentEvent[]

it('ends a turn in one memory row, a skill fixed part-way through included, above its changes', () => {
  const fix = {
    ...learned('fix', 2),
    inUse: true,
    changes: { memories: [], skills: [{ id: 'k', name: 'Release', before: 1, after: 2 }] },
  }
  jobs.current = [fix, learned('review', 5)]
  const html = render(saving, true, [{ id: 'r', endSeq: 5 }])
  expect(rows(html)).toBe(1)
  expect(html).toContain('Saved 1 note · Learned {0}')
  expect(html.indexOf('Answer')).toBeLessThan(html.indexOf('data-turn-memory'))
  expect(html.indexOf('data-turn-memory')).toBeLessThan(html.indexOf('Edited files'))
  expect(html.indexOf('Edited files')).toBeLessThan(html.indexOf('Actions'))
})

it('waits for the turn to end before it says what the turn saved', () => {
  jobs.current = [learned('review', 5)]
  expect(rows(render(saving, false))).toBe(0)
})

it('joins messages from one sender only when nothing stands between them', () => {
  const from = { kind: 'thread-message', taskId: 'p', title: 'Plan', detail: '' } as const
  const told = (text: string, more: object = {}) => ({ kind: 'user', text, from, steered: true, ...more }) as AgentEvent
  const html = render([
    { kind: 'user', text: 'Start' },
    { kind: 'text', text: 'Working on it' },
    told('One'),
    told('Two'),
    told('Three', { from: { ...from, taskId: 'q' } }),
    { kind: 'text', text: 'Noted' },
    told('Four', { from: { ...from, taskId: 'q' } }),
  ])
  expect([...html.matchAll(/data-follows="">([^<]*)/g)].map((match) => match[1])).toEqual(['Two'])
})
