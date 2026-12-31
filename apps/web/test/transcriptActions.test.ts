import { createTurnClock } from '../src/views/agent/lib/turnClock'
import { createElement, type PropsWithChildren } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { placeReports } from '@ramu/shared/chat/reportPlaces'
import type { TranscriptContext, Turn } from '../src/views/agent/types'
import { TranscriptTurn } from '../src/views/agent/components/TranscriptTurn'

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
vi.mock('../src/views/agent/components/ThreadDividerRow', () => ({ ThreadEvents: () => null }))
vi.mock('../src/views/agent/components/LimitMoves', () => ({ EarlierLoginMove: () => null }))
vi.mock('../src/views/agent/components/UpdatesRow', () => ({ UpdatesRow: () => null }))
vi.mock('../src/views/agent/components/ThreadNotes', () => ({ ThreadNotes: () => null }))
vi.mock('../src/views/agent/components/StartedThreads', () => ({ ThreadsStartedCard: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({
  ThinkingRow: ({ text }: { text: string }) => createElement('div', {}, text),
}))
vi.mock('../src/Changes', () => ({ TurnChanges: () => createElement('aside', {}, 'Changes card') }))
vi.mock('../src/learning/TurnMemory', () => ({ TurnMemory: () => null }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => null }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({ ToolGroup: () => createElement('div', {}, 'Tool work') }))
vi.mock('../src/views/agent/components/TurnSummary', () => ({
  TurnSummary: ({ label, children }: PropsWithChildren<{ label: string }>) =>
    createElement('details', {}, createElement('summary', {}, label), children),
  TurnRunning: ({ label }: { label: string }) => createElement('div', {}, label),
}))
vi.mock('../src/views/agent/components/ReplyActions', () => ({
  ReplyActions: ({ event }: { event: { text: string } }) => createElement('footer', {}, `Actions: ${event.text}`),
}))
vi.mock('../src/views/agent/components/EventRow', () => ({
  EventRow: ({ event, assistantActions }: { event: AgentEvent; assistantActions: boolean }) =>
    createElement(
      'div',
      {},
      event.kind === 'text' || event.kind === 'user' ? event.text : null,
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
  starting = false,
  needsInput = false,
  isLast = true,
  helpersWorking = false,
  waitingOn = undefined as TranscriptContext['waitingOn'],
  stopped = false,
  failed = false,
  offline = false,
  turnStartedAt = undefined as number | null | undefined,
  clock = {} as Partial<Turn>,
  opening = user,
  reports = placeReports<ChatBlock>([]),
  items = [progress, tools, answer],
} = {}) => {
  const turn: Turn = { key: 0, user: opening, items, ended, ...clock }
  const ctx: TranscriptContext = {
    turnClock: createTurnClock(),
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
    starting,
    offline,
    needsInput,
    busyAgent: working || needsInput,
    statusGroup: tools,
    stopped,
    failed,
    turnStartedAt,
    helpersWorking,
    waitingOn,
    latestAssistant: answer,
    reports,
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

it('folds a finished turn under Worked for … once the thread has stopped working', () => {
  expect(summary(render({ ended: true, working: false, clock }))).toBe('Worked for 30s')
  // Very short turns report <1s rather than rounding up to 1s.
  expect(summary(render({ ended: true, working: false, clock: { startedAt: 1_000, endedAt: 1_400 } }))).toBe(
    'Worked for &lt;1s',
  )
  // The agent picked the work up again after its result: no old tool reads as running, and the line counts on.
  expect(summary(render({ ended: true, working: true, clock }))).toMatch(/^Working for \d/)
  // Sub-agents or awaited background commands the turn started name what the turn waits on.
  expect(
    summary(
      render({
        ended: true,
        working: false,
        helpersWorking: true,
        waitingOn: [{ name: 'pnpm test', isCommand: true }],
        clock,
      }),
    ),
  ).toMatch(/^Working for \d/)
  // An earlier turn is done whatever the thread is doing now.
  expect(summary(render({ ended: true, working: true, isLast: false, clock }))).toBe('Worked for 30s')
})

it('keeps a running turn open without counting while its host is unreachable', () => {
  const html = render({ working: true, offline: true, clock: { startedAt: 1_000 } })
  expect(html).toContain('Last known · Working')
  expect(html).not.toMatch(/Working for \d/)
  // Its steps stay in view: the turn did not end, the host is only out of reach.
  expect(html).toContain('I will check the files.')
  expect(summary(html)).toBeUndefined()
})

it('distinguishes stopped and failed turns from missing results, and keeps awaited work live without a result', () => {
  // Explicit stop evidence (thread stopped or turn interrupted) stays Stopped even if helpers are winding down.
  expect(summary(render({ ended: true, working: false, helpersWorking: true, stopped: true, clock }))).toBe(
    'Stopped after 30s',
  )
  expect(summary(render({ ended: true, working: true, clock: { ...clock, interrupted: true } }))).toBe(
    'Stopped after 30s',
  )
  expect(summary(render({ ended: false, working: false, stopped: true, clock }))).toBe('Stopped after 30s')
  expect(summary(render({ ended: false, working: false, clock: { ...clock, interrupted: true } }))).toBe(
    'Stopped after 30s',
  )
  // Explicit failure evidence reports Failed after ….
  expect(summary(render({ ended: true, working: false, clock: { ...clock, failed: true } }))).toBe('Failed after 30s')
  expect(summary(render({ ended: false, working: false, failed: true, clock }))).toBe('Failed after 30s')
  // No result arrived while idle and with no stop/failure evidence: neutral Worked for …, never inferred as Stopped.
  expect(summary(render({ ended: false, working: false, clock }))).toBe('Worked for 30s')
  // No result arrived yet while waiting on an awaited background command: keeps counting as Waiting on ….
  expect(
    summary(
      render({
        ended: false,
        working: false,
        helpersWorking: true,
        waitingOn: [{ name: './gradlew assembleRelease', isCommand: true }],
        clock,
      }),
    ),
  ).toMatch(/^Working for \d/)
  // No result arrived yet while the thread is still busy (catching up): stays unfolded and running.
  const busyHtml = render({ ended: false, working: true, clock: { startedAt: 1_000 } })
  expect(summary(busyHtml)).toBeUndefined()
  expect(busyHtml).toContain('Working for ')
})

it('reads work the agent picked up by itself, as after a background command, as Worked for once settled', () => {
  expect(summary(render({ ended: true, working: false, clock }))).toBe('Worked for 30s')
  expect(summary(render({ ended: true, working: false, helpersWorking: true, clock }))).toMatch(/^Working for \d/)
})

it('keeps a changes card where its work ended, before a message steered in after it', () => {
  const steer: ChatBlock = { kind: 'event', event: { kind: 'user', text: 'Also fix the tests', steered: true } }
  const turn: Turn = { key: 0, user, items: [progress, steer, answer], ended: true }
  const html = renderToStaticMarkup(
    createElement(TranscriptTurn, {
      turn,
      isLast: true,
      ctx: {
        turnClock: createTurnClock(),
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
        reports: placeReports<ChatBlock>([]),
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

it('counts a running turn at its top as Working for, then folds into Worked for …', () => {
  const html = render({ clock: { startedAt: Date.now() - 3000 } })
  expect(html).toMatch(/Working for \ds/)
  expect(html.indexOf('Working for')).toBeLessThan(html.indexOf('I will check the files.'))
  // Reloading mid-turn on a cut page keeps counting from the server's turnStartedAt.
  const cutLive = render({ clock: { cut: true }, turnStartedAt: Date.now() - 5000 })
  expect(cutLive).toMatch(/Working for \ds/)
  // A turn that has ended folds under Worked for … instead.
  const ended = render({ ended: true, working: false, clock: { startedAt: 1, endedAt: 3000 } })
  expect(ended).not.toContain('Working for')
  expect(summary(ended)).toBe('Worked for 3s')
})

it('draws nothing for a question its thread’s own row shows', () => {
  const question: ChatBlock = { kind: 'event', event: { kind: 'user', text: 'Which one?' } }
  const asked = { rows: new Map(), left: new Map(), asked: new Set([question]), later: new Map(), older: new Map() }
  expect(render({ ended: true, opening: question })).toContain('Which one?')
  expect(render({ ended: true, opening: question, reports: asked })).not.toContain('Which one?')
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
