// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import type { ToolCallDisplay } from '@ramu/shared/chat/toolCallDisplay'
import type { AgentEvent, AgentSettings } from '@ramu/shared/types'
import type { TranscriptContext, Turn } from '../src/views/agent/types'
import { PendingSettingsChange } from '../src/views/agent/components/PendingSettingsChange'
import { TranscriptTurn } from '../src/views/agent/components/TranscriptTurn'
import { toBlocks } from '../src/views/agent/lib/blocks'
import { createTurnClock } from '../src/views/agent/lib/turnClock'

// What happened to a thread, drawn between its messages: one divider for all of it, and its way back.

const invoke = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke }) }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ catalogs: [] }),
  settingsNames: (settings: AgentSettings) => ({ model: settings.model, effort: settings.effort ?? '' }),
}))
vi.mock('../src/settings/accountNames', () => ({ useAccountLabel: () => () => null }))
vi.mock('../src/chat/AgentControls', () => ({ accessName: (access: string) => access }))
vi.mock('../src/chat/MarkdownText', () => ({
  MarkdownText: ({ children }: { children: ReactNode }) => createElement('div', {}, children),
}))
vi.mock('../src/chat/GoalBar', () => ({ GoalDone: () => null, GoalNote: () => null }))
vi.mock('../src/views/agent/components/LimitMoves', () => ({ EarlierLoginMove: () => null }))
vi.mock('../src/views/agent/components/UpdatesRow', () => ({ UpdatesRow: () => null }))
vi.mock('../src/views/agent/components/ThreadNotes', () => ({ ThreadNotes: () => null }))
vi.mock('../src/views/agent/components/StartedThreads', () => ({ ThreadsStartedCard: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null, THOUGHT_BODY_CLASS: '' }))
vi.mock('../src/Changes', () => ({ TurnChanges: () => null }))
vi.mock('../src/learning/TurnMemory', () => ({ TurnMemory: () => null }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => null }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({ ToolGroup: () => createElement('div', {}, 'Tools') }))
vi.mock('../src/views/agent/components/TurnSummary', () => ({
  TurnSummary: ({ label, children }: { label: string; children: ReactNode | (() => ReactNode) }) =>
    createElement('details', {}, label, typeof children === 'function' ? children() : children),
  TurnRunning: () => null,
}))
vi.mock('../src/views/agent/components/EventRow', () => ({
  EventRow: ({ event }: { event: AgentEvent }) => createElement('p', {}, 'text' in event ? event.text : event.kind),
}))

const medium = {
  provider: 'claude-code',
  model: 'Opus 5.6',
  effort: 'Medium',
  access: 'auto',
} as unknown as AgentSettings
const high = { ...medium, effort: 'High' } as unknown as AgentSettings
const other = { ...high, provider: 'codex', model: 'GPT-5.5' } as unknown as AgentSettings
const change = (
  previous: AgentSettings,
  settings: AgentSettings,
  reason = 'Changed conversation settings',
): AgentEvent => ({
  kind: 'settings',
  settings,
  previous,
  reason,
  handoff: false,
  at: 5_000,
})
const compacted: AgentEvent = {
  kind: 'compaction',
  state: 'completed',
  beforeTokens: 373_000,
  afterTokens: 16_000,
  summary: [{ type: 'text', text: 'We fixed the menu.' }],
  at: 6_000,
}
const say = (text: string, at: number): AgentEvent => ({ kind: 'text', text, at })
const call = (id: string): AgentEvent[] => [
  { kind: 'tool-use', toolUseId: id, name: 'Bash', summary: id, at: 4_000 },
  { kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false, at: 4_000 },
]

let root: Root
let box: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  invoke.mockClear()
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** A transcript `width` wide, where every letter takes `letter` pixels, as jsdom has no layout. */
function sized(width: number, letter = 6) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({ width: text.length * letter }),
  } as unknown as null)
  let update = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(changed: () => void) {
        update = changed
      }
      observe() {}
      disconnect() {}
    },
  )
  /** The text size changes while the line keeps its width. */
  return (next: number) => {
    letter = next
    act(() => update())
  }
}

/** One finished turn with these events after the person's message. */
function draw(events: AgentEvent[], toolCalls: ToolCallDisplay = 'shown') {
  const blocks = toBlocks([{ kind: 'user', text: 'Go', at: 1_000 }, ...events]) as ChatBlock[]
  const [user, ...items] = blocks as [ChatBlock, ...ChatBlock[]]
  const turn: Turn = { key: 0, user, items, ended: true, startedAt: 1_000, endedAt: 31_000 }
  const ctx = {
    turnClock: createTurnClock(),
    sessionId: 'session',
    cwd: '/project',
    taskId: 'task',
    blocks,
    results: new Map(events.flatMap((event) => (event.kind === 'tool-result' ? [[event.toolUseId, event]] : []))),
    outcomes: new Map(),
    questionStates: new Map(),
    askedQuestions: new Map(),
    interactive: { revisions: new Map(), updates: new Map() },
    goalNotes: new Map(),
    liveText: null,
    live: true,
    working: false,
    toolCalls,
    reports: { rows: new Map(), left: new Map(), asked: new Set(), later: new Map() },
    eventSequences: new Map(),
  } as unknown as TranscriptContext
  act(() =>
    root.render(
      createElement(TranscriptTurn, {
        turn,
        isLast: true,
        ctx,
        dateSeparator: undefined,
        dateNow: 31_000,
        reviews: undefined,
        completedGoals: undefined,
        steers: undefined,
      }),
    ),
  )
}
const dividers = () => [...box.querySelectorAll('[role=separator]')].map((line) => line.getAttribute('aria-label'))
const folded = () => box.querySelector('details')?.textContent ?? ''
const undo = () => box.querySelector<HTMLButtonElement>('button[aria-label^="Change back"]')

it('draws all that happened between two messages as one separator that says it', () => {
  draw([say('Done.', 4_000), change(medium, high), compacted])
  expect(dividers()).toEqual(['Opus 5.6 · Medium → High · Compacted 373K → 16K'])
})

it('goes back from the newest change by its name, and offers nothing on an older one', () => {
  draw([
    change(medium, high),
    { kind: 'error', message: 'Overloaded', at: 5_500 },
    change(high, other),
    say('Done.', 7_000),
  ])
  expect(dividers()).toEqual(['Opus 5.6 · Medium → High', 'Opus 5.6 → GPT-5.5'])
  expect(box.querySelectorAll('button[aria-label^="Change back"]')).toHaveLength(1)
  expect(undo()!.getAttribute('aria-label')).toBe('Change back to Opus 5.6')
  act(() => undo()!.click())
  expect(invoke).toHaveBeenCalledWith('agent.configure', 'session', { accountId: 'default', ...high })
})

it('reads two changes as one once the note between them is folded away', () => {
  draw([change(medium, high), say('Now on High.', 5_500), change(high, other), say('Done.', 7_000)])
  expect(dividers()).toEqual(['Opus 5.6 → GPT-5.5 · Medium → High'])
})

it('opens the reason and the summary from its own words, and has no button with nothing to read', () => {
  draw([say('Done.', 4_000), change(high, other, 'Claude 5-hour limit reached'), compacted])
  const words = box.querySelector<HTMLButtonElement>('[data-thread-divider] button[aria-expanded]')!
  expect(words.textContent).toContain('limit reached')
  expect(words.hasAttribute('title')).toBe(false)
  expect(box.textContent).not.toContain('We fixed the menu.')
  act(() => words.click())
  expect(box.textContent).toContain('Claude 5-hour limit reached')
  expect(box.textContent).toContain('We fixed the menu.')
  // The way it went is there too, not only where it ended.
  expect(box.textContent).toContain('Opus 5.6 → GPT-5.5')
  draw([say('Done.', 4_000), change(medium, high)])
  expect(box.querySelector('[data-thread-divider] button[aria-expanded]')).toBeNull()
})

it.each(['shown', 'hidden'] as const)(
  'keeps a model change in view and folds a compaction with the work around it, tool calls %s',
  (toolCalls) => {
    draw([...call('a'), change(high, other), ...call('b'), compacted, ...call('c'), say('Done.', 30_000)], toolCalls)
    expect(folded()).toContain('Compacted')
    expect(folded()).not.toContain('GPT-5.5')
    expect(dividers()).toContain('Opus 5.6 → GPT-5.5')
    expect(box.querySelectorAll('details')).toHaveLength(1)
  },
)

it('says when a change that waits applies, and lets the person cancel it', () => {
  const onCancel = vi.fn()
  act(() => root.render(createElement(PendingSettingsChange, { next: high, previous: medium, onCancel })))
  expect(dividers()).toEqual(['Opus 5.6 · Medium → High · Applies when you send'])
  act(() => box.querySelector('button')!.click())
  expect(onCancel).toHaveBeenCalledOnce()
})

const words = () => box.querySelector<HTMLElement>('[data-thread-divider] [aria-expanded]')
const LONG = 'openrouter/qwen/qwen3-coder-480b-a35b-instruct-2507:free'
const lines = () => [...box.querySelectorAll('[data-thread-divider] p')].map((line) => line.textContent)

it('says only the most important in a narrow panel, and opens all of it, one per line', () => {
  sized(320)
  const settings = { ...other, access: 'full' } as AgentSettings
  draw([say('Done.', 4_000), change(high, settings), { ...compacted, summary: [] } as AgentEvent])
  expect(words()!.textContent).toBe('Opus 5.6 → GPT-5.5 · +2')
  // A screen reader hears all of it.
  expect(dividers()).toEqual(['Opus 5.6 → GPT-5.5 · auto → full · Compacted 373K → 16K'])
  act(() => words()!.click())
  expect(lines()).toEqual(['Opus 5.6 → GPT-5.5', 'auto → full', 'Compacted 373K → 16K', '373,000 → 16,000 tokens'])
})

it('shows less of it with large text, at the same width', () => {
  const textSize = sized(400)
  draw([say('Done.', 4_000), change(high, { ...other, access: 'full' } as AgentSettings)])
  expect(words()).toBeNull()
  textSize(10)
  expect(words()!.textContent).toBe('Opus 5.6 → GPT-5.5 · +1')
})

it('cuts a long model id in its middle, the earlier one first, and opens it whole', () => {
  sized(320)
  const long = { ...high, provider: 'opencode', model: LONG } as AgentSettings
  draw([say('Done.', 4_000), change(high, long)])
  expect(words()!.querySelector('[aria-hidden]')).not.toBeNull()
  const [before, now] = [...words()!.querySelectorAll('span[aria-label]')].map((name) => name.parentElement!)
  expect(before!.className).toContain('shrink-[1000]')
  // Its end is a piece of its own, which never shrinks.
  expect(now!.querySelector('.flex-none:not(img)')!.textContent).toBe('ct-2507:free')
  act(() => words()!.click())
  expect(lines()).toEqual([`Opus 5.6 → ${LONG}`])
})

it('keeps the end of a long branch, and the whole folder where it opens', () => {
  sized(320)
  const folder = '/Users/someone/Projects/copies/feat-a-very-long-branch-name-for-the-summary-threads'
  const branch = 'feat/a-very-long-branch-name-for-the-summary-threads'
  draw([say('Done.', 4_000), { ...change(high, high), movedTo: folder, movedBranch: branch } as AgentEvent])
  expect(words()!.textContent).toBe(`Moved to ${branch}`)
  act(() => words()!.click())
  expect(lines()).toEqual([`Moved to ${branch}`, folder])
})
