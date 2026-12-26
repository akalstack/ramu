import { createTurnClock } from '../src/views/agent/lib/turnClock'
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
vi.mock('../src/views/agent/components/UpdatesRow', () => ({ UpdatesRow: () => null }))
vi.mock('../src/views/agent/components/ThreadNotes', () => ({ ThreadNotes: () => null }))
vi.mock('../src/views/agent/components/StartedThreads', () => ({ ThreadsStartedCard: () => null }))
vi.mock('../src/views/agent/components/NoteRow', () => ({ NoteRow: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({
  ThinkingRow: () => createElement('div', {}, 'Thought'),
}))
vi.mock('../src/Changes', () => ({ TurnChanges: () => createElement('aside', {}, 'Changes card') }))
vi.mock('../src/learning/TurnMemory', () => ({ TurnMemory: () => null }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => 'Helper' }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({
  ToolGroup: ({ tools }: { tools: { summary: string }[] }) =>
    createElement('div', {}, `Tools: ${tools.map((tool) => tool.summary).join(', ')}`),
  ToolGroupSteps: ({ entries }: { entries: AgentEvent[] }) =>
    entries.map((entry) => createElement('p', {}, entry.kind === 'tool-use' ? entry.summary : `Step ${entry.kind}`)),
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
    turnClock: createTurnClock(),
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
    reports: { rows: new Map(), left: new Map(), asked: new Set(), later: new Map() },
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

it('drops every group of calls once tool calls are hidden, keeping what needs the person and errors', () => {
  const error: ChatBlock = { kind: 'event', event: { kind: 'error', message: 'Sign in again' } }
  const command: ChatBlock = {
    kind: 'event',
    event: { kind: 'background-command-end', failed: true } as unknown as AgentEvent,
  }
  expect(conversationBlocks([tools], 'shown')).toEqual([tools])
  expect(conversationBlocks([thinking, progress, tools, command, question, error, answer], 'hidden')).toEqual([
    progress,
    question,
    error,
    answer,
  ])
})

it('folds a finished turn under its summary while tool calls show', () => {
  const html = render({ toolCalls: 'shown' })
  expect(html).toContain('<details>')
  // One run of calls and notes opens straight to its steps, in order.
  expect(html).toContain('Step text</p><p>git status</p><p>pnpm test')
})

it('reads a finished turn as the conversation: earlier notes fold under the summary, the answer and what needed the person stay', () => {
  const html = render()
  expect(html).toContain('<details>')
  expect(html).not.toContain('Tools:')
  expect(html).not.toContain('Thought')
  expect(html).toContain('Worked for 30s')
  expect(html).toContain('I will check the files.')
  expect(html).toContain('question')
  expect(html).toContain('The files are fixed.')
  expect(html.indexOf('Worked for 30s')).toBeLessThan(html.indexOf('I will check the files.'))
  expect(html.indexOf('I will check the files.')).toBeLessThan(html.indexOf('</details>'))
  expect(html.indexOf('</details>')).toBeLessThan(html.indexOf('question'))
  expect(html.indexOf('</details>')).toBeLessThan(html.indexOf('The files are fixed.'))
})

it('hides a failed call with the rest of the work, in a finished and a running turn', () => {
  const results = new Map([
    ['a', result('a')],
    ['b', result('b', true)],
  ])
  expect(render({ results })).not.toContain('Tools:')
  expect(render({ results, ended: false, working: true })).not.toContain('Tools:')
})

it('heads a running turn with its working line, its notes under it and its calls left out', () => {
  const shown = render({ toolCalls: 'shown', ended: false, working: true })
  expect(shown).toContain('Running:')
  const hidden = render({ ended: false, working: true })
  expect(hidden).toContain('Running:')
  expect(hidden).not.toContain('Tools:')
  expect(hidden).toContain('I will check the files.')
  expect(hidden).not.toContain('<details>')
})

it('draws a waiting steer as the last thing in the running turn, below its tools', () => {
  const html = render({ ended: false, working: true, toolCalls: 'hidden', steers: [{ key: 's', node: 'Use b.ts' }] })
  expect(html.indexOf('Use b.ts')).toBeGreaterThan(html.indexOf('The files are fixed.'))
  expect(html.endsWith('Use b.ts</div>')).toBe(true)
})

it('keeps the old device value for threads, hides chats by default and stores each choice under its own key', async () => {
  vi.resetModules()
  const data = new Map<string, string>([['ramu.tool-calls', 'hidden']])
  vi.doMock('../src/deviceStorage', () => ({
    deviceStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
      keys: () => [],
      subscribe: () => () => {},
    },
  }))
  const { readToolCallDisplay, setToolCallDisplay } = await import('../src/chat/toolCallDisplay')
  expect(readToolCallDisplay('threads')).toBe('hidden')
  expect(readToolCallDisplay('chats')).toBe('hidden')
  setToolCallDisplay('chats', 'shown')
  expect(readToolCallDisplay('chats')).toBe('shown')
  expect(readToolCallDisplay('threads')).toBe('hidden')
  expect(data.get('ramu.tool-calls')).toBe('hidden')
  setToolCallDisplay('threads', 'shown')
  expect(readToolCallDisplay('threads')).toBe('shown')
  expect(readToolCallDisplay('chats')).toBe('shown')
  vi.doUnmock('../src/deviceStorage')
})
