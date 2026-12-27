// @vitest-environment jsdom
import { createTurnClock } from '../src/views/agent/lib/turnClock'
import { act, createElement, Fragment, type ReactNode } from 'react'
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
vi.mock('../src/views/agent/components/ToolGroup', () => ({
  ToolGroup: ({ tools }: { tools: { toolUseId: string }[] }) =>
    row(`#${tools.map((tool) => tool.toolUseId).join(',')}`),
}))
vi.mock('../src/views/agent/components/TurnSummary', () => ({
  TurnSummary: ({ label, children }: { label: string; children: ReactNode | (() => ReactNode) }) =>
    createElement(
      Fragment,
      {},
      row(`[${label}]`),
      typeof children === 'function' && createElement('div', { 'data-line': '' }, children()),
    ),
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
const { hiddenTurnKey, OpenRows } = await import('../src/views/agent/lib/openRows')
const { OpenMemory } = await import('@ramu/shared/chat/openFolds')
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
const sequencesOf = (events: AgentEvent[]) => new Map(events.map((event, index) => [event, index + 1]))
function draw(
  events: AgentEvent[],
  state: AgentSessionState,
  toolCalls: ToolCallDisplay = 'shown',
  place = reader(),
  memory = new OpenMemory(),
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
    eventSequences: sequencesOf(events),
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
          OpenRows.Provider,
          { value: memory },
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
  return [...box.querySelectorAll<HTMLElement>('[data-row]')].filter((element) => !element.closest('[data-line]'))
}
/** The rows the turn's line holds. */
const inLine = () => [...box.querySelectorAll<HTMLElement>('[data-line] [data-row]')]
const words = (rows: HTMLElement[]) =>
  rows.map((element) => {
    const text = element.dataset.row!.replace(/^\[Working.*\]$/, '[Working]')
    return `${element.closest('[data-quiet]') ? '~' : ''}${text}`
  })
const events = (name: string) => NOTES_CASES.find((entry) => entry.name.includes(name))!.events

describe.each(NOTES_CASES)('$name', ({ events, state, shown, hidden, opened }) => {
  it('with tool calls shown', () => expect(words(draw(events, state))).toEqual(shown))
  it('as a chat hides them', () => expect(words(draw(events, state, 'hidden'))).toEqual(hidden))
  if (opened)
    it('with the line that holds them open', () => {
      const memory = new OpenMemory()
      const first = reduceTranscript(null, events).turns[0]!.items[0]!
      memory.set(hiddenTurnKey(first, sequencesOf(events))!, true)
      expect(words(draw(events, state, 'hidden', reader(), memory))).toEqual(opened.beside)
      expect(words(inLine())).toEqual(opened.line)
    })
})

it('folds nothing in the turn the reader scrolled up in, until they are back at the end', () => {
  const place = reader()
  const long = events('long running')
  const before = draw(long.slice(0, 1 + 3 * 5), 'running', 'shown', place)
  expect(words(before).slice(0, 4)).toEqual(['Go', '[Working]', '[4 earlier steps]', '~Note 3'])
  act(() => place.set(true))
  // Another note, then the end of the turn: what is on screen is the same elements.
  const more = draw(long, 'running', 'shown', place)
  expect(words(more).slice(0, 4)).toEqual(words(before).slice(0, 4))
  const ended = draw(events('finished turn'), 'idle', 'shown', place)
  expect(words(ended).slice(0, 4)).toEqual(['Go', '[Worked for 1m 11s]', '[4 earlier steps]', '~Note 3'])
  expect(ended.slice(3, 8)).toEqual(before.slice(3, 8))
  expect(box.querySelector('[data-actions]')).toBeNull()
  act(() => place.set(false))
  expect(words([...box.querySelectorAll<HTMLElement>('[data-row]')])).toEqual(['Go', '[Worked for 1m 11s]', 'Done.'])
})

it('quiets a note in place: the same element, spaced as before', () => {
  const running = events('running turn quiets')
  const [, , note] = draw(running.slice(0, 4), 'running')
  const block = note!.closest<HTMLElement>('[data-block-index]')!
  expect(block.dataset).toMatchObject({ step: '' })
  expect(block.dataset.quiet).toBeUndefined()
  draw(running.slice(0, 5), 'running')
  expect(note!.isConnected).toBe(true)
  expect(block.dataset).toMatchObject({ step: '', quiet: '' })
})

it('says a turn waits for the person where it counted, and moves nothing under it', () => {
  const running = events('running turn quiets')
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
