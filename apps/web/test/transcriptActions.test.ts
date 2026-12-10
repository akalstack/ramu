import { createElement, type PropsWithChildren } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import type { TranscriptContext, Turn } from '../src/views/agent/types'
import { TranscriptTurn } from '../src/views/agent/components/TranscriptTurn'

vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string) => text,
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
  ThinkingRow: ({ text }: { text: string }) => createElement('div', {}, text),
}))
vi.mock('../src/Changes', () => ({ TurnChanges: () => createElement('aside', {}, 'Changes card') }))
vi.mock('../src/learning/TurnLearning', () => ({ TurnLearning: () => null }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => null }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({ ToolGroup: () => createElement('div', {}, 'Tool work') }))
vi.mock('../src/views/agent/components/TurnSummary', () => ({
  TurnSummary: ({ label, children }: PropsWithChildren<{ label: string }>) =>
    createElement('details', {}, createElement('summary', {}, label), children),
  TurnRunning: ({ label }: { label: string }) => createElement('div', {}, label),
}))
vi.mock('../src/views/agent/components/EventRow', () => ({
  EventRow: ({
    event,
    assistantActions,
    answered,
  }: {
    event: AgentEvent
    assistantActions: boolean
    answered?: boolean
  }) =>
    createElement(
      'div',
      {},
      event.kind === 'text' || event.kind === 'user' ? event.text : null,
      answered ? createElement('mark', {}, 'Answered') : null,
      event.kind === 'text' && assistantActions ? createElement('footer', {}, `Actions: ${event.text}`) : null,
      event.kind === 'user' ? createElement('footer', {}, 'User actions') : null,
    ),
}))

const progress: ChatBlock = { kind: 'event', event: { kind: 'text', text: 'I will check the files.' } }
const answer: ChatBlock = { kind: 'event', event: { kind: 'text', text: 'The files are fixed.' } }
const tools: ChatBlock = {
  kind: 'tools',
  tools: [{ kind: 'tool-use', toolUseId: 'tool', name: 'Bash', summary: 'git status' }],
}
const user: ChatBlock = { kind: 'event', event: { kind: 'user', text: 'Fix the files' } }
const render = ({
  ended = false,
  working = true,
  needsInput = false,
  isLast = true,
  helpersWorking = false,
  stopped = false,
  offline = false,
  clock = {} as Partial<Turn>,
  opening = user,
  latestReport = undefined as ChatBlock | undefined,
  items = [progress, tools, answer],
} = {}) => {
  const turn: Turn = { key: 0, user: opening, items, ended, ...clock }
  const ctx: TranscriptContext = {
    sessionId: 'session',
    cwd: '/project',
    taskId: 'task',
    blocks: [opening, ...turn.items],
    results: new Map(),
    outcomes: new Map(),
    questionStates: new Map(),
    askedQuestions: new Map(),
    interactive: { revisions: new Map(), updates: new Map() },
    goalNotes: new Map(),
    liveText: null,
    live: true,
    working,
    offline,
    needsInput,
    busyAgent: working || needsInput,
    statusGroup: tools,
    stopped,
    helpersWorking,
    latestAssistant: answer,
    latestReport,
    hasSourceSeq: false,
    eventSequences: new Map(),
    onBackground: undefined,
    onOpenAgent: () => {},
    onStopTask: () => {},
    onOpenQuestion: () => {},
    onReviewAccess: () => {},
    onEditMessage: () => {},
  }
  return renderToStaticMarkup(
    createElement(TranscriptTurn, {
      turn,
      isLast,
      ctx,
      dateSeparator: undefined,
      dateNow: Date.now(),
      reviews: undefined,
      completedGoals: undefined,
    }),
  )
}

it('hides agent footers while tools run even after text streaming has stopped, preserving user actions', () => {
  const html = render()
  expect(html).toContain('I will check the files.')
  expect(html).not.toContain('Actions:')
  expect(html).toContain('User actions')
})

it('hides agent footers while the turn waits for user input', () => {
  expect(render({ working: false, needsInput: true })).not.toContain('Actions:')
})

it.each([{ ended: true }, { working: false }, { isLast: false }])(
  'shows only the final answer footer once the turn is complete: %j',
  (state) => {
    const html = render(state)
    expect(html).toContain('Actions: The files are fixed.')
    expect(html).not.toContain('Actions: I will check the files.')
  },
)

const summary = (html: string) => /<summary>(.*?)<\/summary>/.exec(html)?.[1]
const clock = { startedAt: 1_000, endedAt: 31_000 }

it('names the turn by what it came to only once the thread has stopped working', () => {
  expect(summary(render({ ended: true, working: false, clock }))).toBe('Ran a command · 30s')
  // The agent picked the work up again after its result: the line says what the turn is doing, counting on.
  expect(summary(render({ ended: true, working: true, clock }))).toMatch(/^Running a command · \d/)
  // Sub-agents the turn started are still running after the main agent's result.
  expect(summary(render({ ended: true, working: false, helpersWorking: true, clock }))).toMatch(
    /^Running a command · \d/,
  )
  // An earlier turn is done whatever the thread is doing now.
  expect(summary(render({ ended: true, working: true, isLast: false, clock }))).toBe('Ran a command · 30s')
})

it('keeps a running turn open without counting while its host is unreachable', () => {
  const html = render({ working: true, offline: true, clock: { startedAt: 1_000 } })
  expect(html).toContain('Last known · Running a command')
  expect(html).not.toMatch(/Running a command · \d/)
  // Its steps stay in view: the turn did not end, the host is only out of reach.
  expect(html).toContain('I will check the files.')
  expect(summary(html)).toBeUndefined()
})

it('keeps a stopped turn stopped while sub-agents wind down, and one that failed never reads as working', () => {
  expect(summary(render({ ended: true, working: false, helpersWorking: true, stopped: true, clock }))).toBe(
    'Stopped after {0}',
  )
  expect(summary(render({ ended: true, working: true, clock: { ...clock, interrupted: true } }))).toBe(
    'Stopped after {0}',
  )
  // No result arrived: the session failed or was stopped under the turn.
  expect(summary(render({ ended: false, working: false, clock }))).toBe('Stopped after {0}')
})

it('reads work the agent picked up by itself, as after a background command, as its own outcome', () => {
  expect(summary(render({ ended: true, working: false, clock }))).toBe('Ran a command · 30s')
  expect(summary(render({ ended: true, working: false, helpersWorking: true, clock }))).toMatch(
    /^Running a command · \d/,
  )
})

it('keeps a changes card where its work ended, before a message steered in after it', () => {
  const steer: ChatBlock = { kind: 'event', event: { kind: 'user', text: 'Also fix the tests', steered: true } }
  const turn: Turn = { key: 0, user, items: [progress, steer, answer], ended: true }
  const html = renderToStaticMarkup(
    createElement(TranscriptTurn, {
      turn,
      isLast: true,
      ctx: {
        sessionId: 'session',
        cwd: '/project',
        taskId: 'task',
        blocks: [user, ...turn.items],
        results: new Map(),
        outcomes: new Map(),
        questionStates: new Map(),
        askedQuestions: new Map(),
        interactive: { revisions: new Map(), updates: new Map() },
        goalNotes: new Map(),
        liveText: null,
        live: true,
        working: false,
        offline: false,
        needsInput: false,
        busyAgent: false,
        statusGroup: undefined,
        stopped: false,
        helpersWorking: false,
        latestAssistant: answer,
        latestReport: undefined,
        hasSourceSeq: false,
        eventSequences: new Map([[steer.kind === 'event' ? steer.event : null!, 10]]),
        onBackground: undefined,
        onOpenAgent: () => {},
        onStopTask: () => {},
        onOpenQuestion: () => {},
        onReviewAccess: () => {},
        onEditMessage: () => {},
      } as TranscriptContext,
      dateSeparator: undefined,
      dateNow: Date.now(),
      reviews: [{ id: 'review', endSeq: 5 }] as never,
      completedGoals: undefined,
    }),
  )
  expect(html.indexOf('Changes card')).toBeGreaterThan(-1)
  expect(html.indexOf('Changes card')).toBeLessThan(html.indexOf('Also fix the tests'))
})

it('counts a running turn at its top, where its outcome line will be, with the steps under it', () => {
  const html = render({ clock: { startedAt: Date.now() - 3000 } })
  expect(html).toMatch(/Running a command · \ds/)
  expect(html.indexOf('Running a command')).toBeLessThan(html.indexOf('I will check the files.'))
  // A turn that has ended folds under what it came to instead.
  const ended = render({ ended: true, working: false, clock: { startedAt: 1, endedAt: 3000 } })
  expect(ended).not.toContain('Running a command')
  expect(summary(ended)).toBe('Ran a command · 3s')
})

it('folds a report the agent replied to, but keeps the newest report and a running turn open', () => {
  const report: ChatBlock = {
    kind: 'event',
    event: {
      kind: 'user',
      text: 'Report',
      from: { kind: 'thread-report', taskId: 't', title: 'Docs', outcome: 'completed' },
    },
  }
  const newer: ChatBlock = { kind: 'event', event: { kind: 'user', text: 'Newer report' } }
  expect(render({ ended: true, opening: report, latestReport: newer })).toContain('Answered')
  expect(render({ ended: true, opening: report, latestReport: report })).not.toContain('Answered')
  expect(render({ opening: report, latestReport: newer })).not.toContain('Answered')
})

it("keeps the turn's answer outside the fold when a report card arrives after it", () => {
  const report = (steered: boolean): ChatBlock => ({
    kind: 'event',
    event: {
      kind: 'user',
      text: 'Polish: needs you',
      ...(steered ? { steered } : {}),
      from: { kind: 'thread-report', taskId: 'polish', title: 'Polish', outcome: 'needs-input' },
    },
  })
  const done: ChatBlock = { kind: 'event', event: { kind: 'result', isError: false, text: '', costUsd: null } }
  const thought: ChatBlock = { kind: 'event', event: { kind: 'thinking', text: 'Checking' } }
  const late = report(false)
  // A report steered in while the turn ran, and one after its result that carried the turn on in a part of its own.
  for (const { items, resumes } of [
    { items: [progress, thought, answer, report(true), done], resumes: [] },
    { items: [progress, thought, answer, done, late], resumes: [late] },
  ]) {
    const html = render({ ended: true, working: false, items, clock: { ...clock, resumes } })
    const fold = /<details>.*?<\/details>/.exec(html)?.[0] ?? ''
    expect(fold).toContain('I will check the files.')
    expect(fold).not.toContain('The files are fixed.')
    expect(html.indexOf('The files are fixed.')).toBeGreaterThan(html.indexOf('</details>'))
    expect(html.indexOf('Polish: needs you')).toBeGreaterThan(html.indexOf('The files are fixed.'))
    expect(html).toContain('Actions: The files are fixed.')
  }
})
