// @vitest-environment jsdom
import { createTurnClock } from '../src/views/agent/lib/turnClock'
import { act, createElement, Fragment, type PropsWithChildren } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSessionState } from '@ramu/shared/types'
import type { ToolCallDisplay } from '@ramu/shared/chat/toolCallDisplay'
import { NOTES_CASES } from '../../../packages/shared/test/fixtures/progressNotes'

// The notes an agent writes between its calls, drawn on the desktop as the phone draws them.

vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values: Record<string, string> = {}) => text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? ''),
  currentLanguage: () => 'en',
  formatLocale: () => 'en-US',
}))
vi.mock('../src/workspace/workspaceLifetime', () => ({
  onWorkspaceVisibility: () => () => {},
  workspaceVisible: () => true,
}))
vi.mock('../src/chat/GoalBar', () => ({ GoalDone: () => null, GoalNote: () => null }))
vi.mock('../src/views/agent/components/ThreadNotes', () => ({ ThreadNotes: () => null }))
vi.mock('../src/views/agent/components/StartedThreads', () => ({ ThreadsStartedCard: () => null }))
vi.mock('../src/Changes', () => ({ TurnChanges: () => null }))
vi.mock('../src/learning/TurnMemory', () => ({ TurnMemory: () => null }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => null }))
const row = (text: string, more = {}) => createElement('i', { 'data-row': text, ...more })
type Entry = AgentEvent & { toolUseId?: string }
vi.mock('../src/views/agent/components/ToolGroup', () => ({
  ToolGroup: ({ entries, tools }: { entries?: Entry[]; tools: Entry[] }) =>
    row(
      `#${(entries ?? tools).map((entry) => (entry.kind === 'text' ? `>${entry.text}` : entry.toolUseId)).join(',')}`,
    ),
  ToolGroupSteps: ({ entries }: { entries: Entry[] }) => row(`steps ${entries.length}`),
}))
vi.mock('../src/views/agent/components/TurnSummary', () => ({
  TurnSummary: ({ label }: PropsWithChildren<{ label: string }>) => row(`[${label}]`),
  TurnRunning: ({ label }: { label: string }) => row(`[${label}]`),
}))
vi.mock('../src/views/agent/components/EarlierSteps', () => ({
  EarlierSteps: ({ steps }: { steps: number }) => row(`[${steps} earlier steps]`),
}))
vi.mock('../src/views/agent/components/EventRow', () => ({
  EventRow: ({ event, assistantActions }: { event: AgentEvent; assistantActions?: boolean }) =>
    event.kind === 'text' || event.kind === 'user'
      ? row(event.text, assistantActions ? { 'data-actions': '' } : {})
      : null,
}))

const { TranscriptTurn } = await import('../src/views/agent/components/TranscriptTurn')
const { reduceTranscript } = await import('../src/views/agent/lib/transcriptModel')
const { ReaderPlace, TranscriptReader } = await import('../src/views/agent/lib/readerPlace')
type Context = import('../src/views/agent/types').TranscriptContext

let root: Root
let box: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
})

const reader = () => new ReaderPlace(false)
function draw(
  events: AgentEvent[],
  state: AgentSessionState,
  toolCalls: ToolCallDisplay = 'shown',
  place = reader(),
): HTMLElement[] {
  const model = reduceTranscript(null, events)
  const working = state === 'running'
  const ctx: Context = {
    turnClock: createTurnClock(),
    sessionId: 'session',
    cwd: '/project',
    taskId: 'task',
    blocks: model.blocks,
    results: model.results,
    outcomes: model.outcomes,
    questionStates: new Map(),
    askedQuestions: new Map(),
    interactive: { revisions: new Map(), updates: new Map() },
    goalNotes: new Map(),
    liveText: null,
    live: true,
    working,
    offline: false,
    needsInput: state === 'needs-input',
    busyAgent: working,
    statusGroup: undefined,
    toolCalls,
    stopped: state === 'stopped',
    restored: state === 'restored',
    helpersWorking: false,
    latestAssistant: model.latestAssistant,
    reports: { rows: new Map(), left: new Map(), asked: new Set(), later: new Map() },
    hasSourceSeq: false,
    eventSequences: new Map(events.map((event, index) => [event, index + 1])),
    onBackground: undefined,
    onOpenAgent: () => {},
    onStopTask: () => {},
    onOpenQuestion: () => {},
    onReviewAccess: () => {},
  }
  act(() =>
    root.render(
      createElement(
        TranscriptReader.Provider,
        { value: place },
        createElement(
          Fragment,
          {},
          model.turns.map((turn, index) =>
            createElement(TranscriptTurn, {
              key: turn.key,
              turn,
              isLast: index === model.turns.length - 1,
              dateSeparator: undefined,
              dateNow: 0,
              reviews: undefined,
              completedGoals: undefined,
              ctx,
            }),
          ),
        ),
      ),
    ),
  )
  return [...box.querySelectorAll<HTMLElement>('[data-row]')]
}
const words = (rows: HTMLElement[]) =>
  rows.map((element) => {
    const text = element.dataset.row!.replace(/^\[Working.*\]$/, '[Working]')
    return `${element.closest('[data-quiet]') ? '~' : ''}${text}`
  })
const events = (name: string) => NOTES_CASES.find((entry) => entry.name.includes(name))!.events

describe.each(NOTES_CASES)('$name', ({ events, state, shown, hidden }) => {
  it('with tool calls shown', () => expect(words(draw(events, state))).toEqual(shown))
  it('as a chat hides them', () => expect(words(draw(events, state, 'hidden'))).toEqual(hidden))
})

it('makes nothing a row in the turn the reader scrolled up in, until they are back at the end', () => {
  const place = reader()
  const long = events('long running')
  // Note 3 is newest and still a reply: nothing followed it.
  const before = draw(long.slice(0, 1 + 3 * 2 + 1), 'running', 'shown', place)
  expect(words(before)).toEqual(['Go', '[Working]', '#>Note 1,c1,>Note 2,c2', 'Note 3'])
  act(() => place.set(true))
  // Its call comes, then another note, then the end of the turn: what is on screen is the same elements.
  const more = draw(long.slice(0, 1 + 3 * 3 + 1), 'running', 'shown', place)
  expect(words(more)).toEqual(['Go', '[Working]', '#>Note 1,c1,>Note 2,c2', 'Note 3', '#c3', 'Note 4'])
  expect(more.slice(2, 4)).toEqual(before.slice(2, 4))
  const ended = draw(events('finished turn'), 'idle', 'shown', place)
  expect(words(ended).slice(0, 4)).toEqual(['Go', '[Worked for 1m 11s]', '#>Note 1,c1,>Note 2,c2', 'Note 3'])
  expect(box.querySelector('[data-actions]')).toBeNull()
  act(() => place.set(false))
  expect(words([...box.querySelectorAll<HTMLElement>('[data-row]')])).toEqual(['Go', '[Worked for 1m 11s]', 'Done.'])
})

it('makes a note a row in one step, once a call follows it', () => {
  const running = events('running turn makes')
  expect(words(draw(running.slice(0, 2), 'running'))).toEqual(['Go', '[Working]', 'Note 1'])
  expect(words(draw(running.slice(0, 3), 'running'))).toEqual(['Go', '[Working]', '#>Note 1,c1'])
})

it('says a turn waits for the person where it counted, and moves nothing under it', () => {
  const running = events('running turn makes')
  const before = draw(running, 'running')
  const waiting = draw(running, 'needs-input')
  expect(words(waiting)).toEqual(words(before).map((text) => (text === '[Working]' ? '[Waiting for you]' : text)))
  expect(waiting.slice(2)).toEqual(before.slice(2))
})

it('gives only an answer its action buttons, never the note a turn stopped on', () => {
  draw(events('stopped turn folds'), 'stopped')
  expect(box.querySelector('[data-actions]')).toBeNull()
  draw(events('finished turn'), 'idle')
  expect(box.querySelector<HTMLElement>('[data-actions]')?.dataset.row).toBe('Done.')
})
