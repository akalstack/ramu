import { createElement, type PropsWithChildren } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import type { ChatBlock, ToolResult } from '@ramu/shared/chat/chatFolding'
import type { ToolCallDisplay } from '@ramu/shared/chat/toolCallDisplay'
import type { TranscriptContext, Turn } from '../src/views/agent/types'
import { TranscriptTurn } from '../src/views/agent/components/TranscriptTurn'
import { conversationBlocks } from '../src/views/agent/lib/conversationBlocks'

vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values: Record<string, string> = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? ''),
  currentLanguage: () => 'en',
  formatLocale: () => 'en-US',
}))
// The live clock's hook listens for the window hiding, which a server render has no document for.
vi.mock('../src/workspace/workspaceLifetime', () => ({
  onWorkspaceVisibility: () => () => {},
  workspaceVisible: () => true,
}))
vi.mock('../src/chat/GoalBar', () => ({ GoalDone: () => null, GoalNote: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({
  ThinkingRow: () => createElement('div', {}, 'Thought'),
}))
vi.mock('../src/Changes', () => ({ TurnChanges: () => createElement('aside', {}, 'Changes card') }))
vi.mock('../src/learning/TurnLearning', () => ({ TurnLearning: () => null }))
vi.mock('../src/learning/TurnMemory', () => ({ TurnMemory: () => null }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => 'Helper' }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({
  ToolGroup: ({ tools }: { tools: { summary: string }[] }) =>
    createElement('div', {}, `Tools: ${tools.map((tool) => tool.summary).join(', ')}`),
}))
vi.mock('../src/views/agent/components/TurnSummary', () => ({
  TurnSummary: ({ label, children }: PropsWithChildren<{ label: string }>) =>
    createElement('details', {}, createElement('summary', {}, label), children),
  TurnRunning: ({ label }: { label: string }) => createElement('div', {}, `Running: ${label}`),
}))
vi.mock('../src/views/agent/components/EventRow', () => ({
  EventRow: ({ event }: { event: AgentEvent }) =>
    createElement('div', {}, event.kind === 'text' || event.kind === 'user' ? event.text : event.kind),
}))

const call = (id: string, summary: string): Extract<AgentEvent, { kind: 'tool-use' }> => ({
  kind: 'tool-use',
  toolUseId: id,
  name: 'Bash',
  summary,
})
const result = (id: string, isError = false): ToolResult => ({
  kind: 'tool-result',
  toolUseId: id,
  isError,
  summary: '',
})

const user: ChatBlock = { kind: 'event', event: { kind: 'user', text: 'Fix the files', at: 1_000 } }
const thinking: ChatBlock = { kind: 'event', event: { kind: 'thinking', text: 'Where are they?' } }
const progress: ChatBlock = { kind: 'event', event: { kind: 'text', text: 'I will check the files.' } }
const tools: ChatBlock = { kind: 'tools', tools: [call('a', 'git status'), call('b', 'pnpm test')] }
const question: ChatBlock = {
  kind: 'event',
  event: { kind: 'question', requestId: 'q', questions: [] } as unknown as AgentEvent,
}
const answer: ChatBlock = { kind: 'event', event: { kind: 'text', text: 'The files are fixed.', at: 31_000 } }
const items = [thinking, progress, tools, question, answer]

const render = ({
  toolCalls = 'hidden' as ToolCallDisplay,
  ended = true,
  working = false,
  results = new Map([
    ['a', result('a')],
    ['b', result('b')],
  ]),
  steers = undefined as { key: string; node: string }[] | undefined,
} = {}) => {
  const turn: Turn = { key: 0, user, items, ended, startedAt: 1_000, endedAt: ended ? 31_000 : undefined }
  const ctx: TranscriptContext = {
    sessionId: 'session',
    cwd: '/project',
    taskId: 'task',
    blocks: [user, ...items],
    results,
    outcomes: new Map([['q', 'answered']]),
    questionStates: new Map(),
    askedQuestions: new Map(),
    interactive: { revisions: new Map(), updates: new Map() },
    goalNotes: new Map(),
    liveText: null,
    live: true,
    working,
    offline: false,
    needsInput: false,
    busyAgent: working,
    statusGroup: working ? tools : undefined,
    toolCalls,
    stopped: false,
    helpersWorking: false,
    latestAssistant: answer,
    latestReport: undefined,
    hasSourceSeq: false,
    eventSequences: new Map(),
    onBackground: undefined,
    onOpenAgent: () => {},
    onStopTask: () => {},
    onOpenQuestion: () => {},
    onReviewAccess: () => {},
  }
  return renderToStaticMarkup(
    createElement(TranscriptTurn, {
      turn,
      isLast: true,
      ctx,
      dateSeparator: undefined,
      dateNow: Date.now(),
      reviews: undefined,
      completedGoals: undefined,
      steers,
    }),
  )
}

it('keeps a group of calls only for the ones that failed once tool calls are hidden', () => {
  const results = new Map([
    ['a', result('a')],
    ['b', result('b', true)],
  ])
  expect(conversationBlocks([tools], results, 'shown')).toEqual([tools])
  expect(conversationBlocks([tools], results, 'hidden')).toEqual([{ kind: 'tools', tools: [call('b', 'pnpm test')] }])
  expect(conversationBlocks([tools], new Map([['a', result('a')]]), 'hidden')).toEqual([])
  expect(conversationBlocks([thinking, progress, question, answer], results, 'hidden')).toEqual([
    progress,
    question,
    answer,
  ])
})

it('folds a finished turn under its summary while tool calls show', () => {
  const html = render({ toolCalls: 'shown' })
  expect(html).toContain('<details>')
  expect(html).toContain('Tools: git status, pnpm test')
})

it('reads a finished turn as the conversation: replies, what needed the person and a summary with nothing to open', () => {
  const html = render()
  expect(html).not.toContain('<details>')
  expect(html).not.toContain('Tools:')
  expect(html).not.toContain('Thought')
  expect(html).toContain('Worked for 30s')
  expect(html).toContain('I will check the files.')
  expect(html).toContain('question')
  expect(html).toContain('The files are fixed.')
  expect(html.indexOf('Worked for 30s')).toBeLessThan(html.indexOf('I will check the files.'))
})

it('keeps a failed call in view, since nothing else shows it', () => {
  const html = render({
    results: new Map([
      ['a', result('a')],
      ['b', result('b', true)],
    ]),
  })
  expect(html).toContain('Tools: pnpm test')
  expect(html).not.toContain('git status')
})

it('leaves a running turn without its working line, for the status line under the transcript to say it', () => {
  const shown = render({ toolCalls: 'shown', ended: false, working: true })
  expect(shown).toContain('Running:')
  const hidden = render({ ended: false, working: true })
  expect(hidden).not.toContain('Running:')
  expect(hidden).not.toContain('Tools:')
  expect(hidden).toContain('I will check the files.')
})

it('draws a waiting steer as the last thing in the running turn, below its tools', () => {
  const html = render({ ended: false, working: true, toolCalls: 'hidden', steers: [{ key: 's', node: 'Use b.ts' }] })
  expect(html.indexOf('Use b.ts')).toBeGreaterThan(html.indexOf('The files are fixed.'))
  expect(html.endsWith('Use b.ts</div>')).toBe(true)
})
