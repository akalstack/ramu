import { createTurnClock } from '../src/views/agent/lib/turnClock'
import { placeReports } from '@ramu/shared/chat/reportPlaces'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
// How much work one streamed update to a long open thread costs, before and after the transcript reads only what
// changed. Run on its own to see the numbers:
//   pnpm --filter @ramu/web exec vitest run test/transcriptPerformance.test.ts --silent=false
// "Before" reruns what the chat view did on every update: sort every stored row, read the whole thread again for each
// lookup, and draw every turn on the page again. The counts are checked; times are printed, as they depend on the machine.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import type { TranscriptContext, Turn } from '../src/views/agent/types'
import { mountFake } from './fakeDom'

const counts = vi.hoisted(() => ({ turns: 0, rows: 0 }))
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
// Each drawing of a turn reads its elapsed time once; each block draws one row.
vi.mock('../src/views/agent/hooks/useElapsed', () => ({
  useElapsed: () => {
    counts.turns++
    return null
  },
}))
const row = () => {
  counts.rows++
  return null
}
vi.mock('../src/views/agent/components/ThreadDividerRow', () => ({ ThreadEvents: () => null }))
vi.mock('../src/views/agent/components/LimitMoves', () => ({ EarlierLoginMove: () => null }))
vi.mock('../src/views/agent/components/ReplyActions', () => ({ ReplyActions: () => null }))
vi.mock('../src/views/agent/components/EventRow', () => ({ EventRow: row }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({ ToolGroup: row }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/views/agent/components/AgentGroup', () => ({ AgentGroup: () => null }))
vi.mock('../src/views/agent/components/AgentTaskRow', () => ({ AgentTaskRow: () => null }))
vi.mock('../src/views/agent/components/TurnSummary', () => ({
  TurnSummary: ({ children }: { children: unknown }) => children,
  TurnRunning: () => null,
}))
vi.mock('../src/chat/GoalBar', () => ({ GoalDone: () => null, GoalNote: () => null }))
vi.mock('../src/views/agent/components/UpdatesRow', () => ({ UpdatesRow: () => null }))
vi.mock('../src/views/agent/components/ThreadNotes', () => ({ ThreadNotes: () => null }))
vi.mock('../src/views/agent/components/StartedThreads', () => ({ ThreadsStartedCard: () => null }))
vi.mock('../src/Changes', () => ({ TurnChanges: () => null }))
vi.mock('../src/learning/TurnMemory', () => ({ TurnMemory: () => null }))

const { TranscriptTurn } = await import('../src/views/agent/components/TranscriptTurn')
const { reduceTranscript } = await import('../src/views/agent/lib/transcriptModel')
const { createRowList } = await import('../src/views/agent/lib/streamRefresh')
const { matchedApprovalsOf, toBlocks } = await import('../src/views/agent/lib/blocks')
const { toTurns } = await import('../src/views/agent/lib/turns')
const derive = await import('../src/views/agent/lib/derive')
const { interactiveRevisions, interactiveUpdates } = await import('@ramu/shared/interactiveRevisions')
const { goalChanges } = await import('@ramu/shared/chat/goalHistory')
const { helperGroups } = await import('@ramu/shared/chat/helperPresentation')
const { latestTasks } = await import('@ramu/shared/chat/agentTasks')
const { providerWaitState } = await import('@ramu/shared/chat/providerWait')
const { isCompacting } = await import('@ramu/shared/chat/compaction')
const { turnRowKey } = await import('../src/views/agent/lib/transcriptRows')

type Model = ReturnType<typeof reduceTranscript>
const PAGE = 20

/** A thread of `count` turns, each a message, a thought, eight commands and their output, and an answer. */
function thread(count: number): AgentEvent[] {
  const out: AgentEvent[] = []
  let at = 1_700_000_000_000
  for (let turn = 0; turn < count; turn++) {
    out.push({ kind: 'user', text: `Please do step ${turn}`, at: (at += 1000) })
    out.push({ kind: 'thinking', text: 'Thinking about it '.repeat(20), at: (at += 1000) })
    out.push({ kind: 'text', text: `Looking at the code for ${turn}.`, at: (at += 1000) })
    for (let call = 0; call < 8; call++) {
      const toolUseId = `t${turn}c${call}`
      out.push({
        kind: 'tool-use',
        toolUseId,
        name: 'Bash',
        summary: `ls ${call}`,
        input: `ls ${call}`,
        at: (at += 500),
      })
      out.push({ kind: 'tool-result', toolUseId, isError: false, summary: 'ok', at: (at += 500) })
    }
    out.push({ kind: 'text', text: `Done with ${turn}.`, at: (at += 1000) })
    out.push({ kind: 'usage', readings: [], at })
    if (turn < count - 1) {
      out.push({ kind: 'result', isError: false, text: 'Done', costUsd: 0.01, at: (at += 100) })
      out.push({ kind: 'state', state: 'idle', at: (at += 10) })
    }
  }
  return out
}

/** Every lookup the chat view read from the whole thread on each update before, as it read them. */
function everyLookup(events: AgentEvent[], sequences: Map<AgentEvent, number>) {
  const blocks = toBlocks(events)
  const turns = toTurns(blocks, events)
  const lookups = {
    blocks,
    turns,
    results: derive.toolResultsOf(events),
    outcomes: derive.outcomesOf(events),
    resolutions: derive.resolutionsOf(events),
    toolApprovals: matchedApprovalsOf(events),
    questionStates: derive.questionStatesOf(events),
    askedQuestions: derive.askedQuestionsOf(events),
    interactive: { revisions: interactiveRevisions(events), updates: interactiveUpdates(events) },
    goalNotes: goalChanges(events),
    latestAssistant: blocks.findLast((b) => b.kind === 'event' && b.event.kind === 'text'),
    reports: placeReports<ChatBlock>([]),
  }
  events.filter((e) => e.kind === 'question' || e.kind === 'elicitation' || e.kind === 'secret-request')
  helperGroups(events)
  latestTasks(events)
  events.findLast((e) => e.kind === 'goal')
  providerWaitState(events)
  events.findLast((e) => e.kind === 'settings-waiting')
  isCompacting(events)
  derive.completedGoalsByTurn(events, turns)
  derive.turnDatesOf(turns)
  events.findLast((e) => e.kind === 'result')
  // The requests held back, read once in an effect and again to filter.
  new Set(events.map((e) => ('requestId' in e ? e.requestId : null)))
  events.filter(() => true)
  turns.map((turn) => turnRowKey(turn, sequences))
  return lookups
}

/** The chat view's actions, which stay the same functions from one update to the next. */
const handlers = {
  onOpenAgent() {},
  onStopTask() {},
  onOpenQuestion() {},
  onReviewAccess() {},
}

// The one clock of a conversation: a new one for each update would read as a change to every turn.
const CLOCK = createTurnClock()

const contextOf = (
  lookups: Omit<Model, 'events'> | ReturnType<typeof everyLookup>,
  sequences: Map<AgentEvent, number>,
  liveText: AgentEvent,
): TranscriptContext => ({
  turnClock: CLOCK,
  sessionId: 's',
  cwd: '/p',
  taskId: 't',
  blocks: lookups.blocks,
  results: lookups.results,
  outcomes: lookups.outcomes,
  resolutions: lookups.resolutions,
  toolApprovals: lookups.toolApprovals,
  questionStates: lookups.questionStates,
  askedQuestions: lookups.askedQuestions,
  interactive: lookups.interactive,
  goalNotes: lookups.goalNotes,
  liveText,
  live: true,
  working: true,
  offline: false,
  needsInput: false,
  busyAgent: true,
  statusGroup: undefined,
  stopped: false,
  helpersWorking: false,
  latestAssistant: lookups.latestAssistant,
  reports: lookups.reports,
  hasSourceSeq: false,
  eventSequences: sequences,
  onBackground: undefined,
  ...handlers,
})

/** The last page of turns, as the transcript draws it. */
const page = (turns: Turn[], ctx: TranscriptContext) =>
  createElement(
    'div',
    null,
    turns.slice(-PAGE).map((turn, index, shown) =>
      createElement(TranscriptTurn, {
        key: turn.key,
        turn,
        isLast: index === shown.length - 1,
        dateSeparator: undefined,
        dateNow: 0,
        reviews: undefined,
        completedGoals: undefined,
        ctx,
      }),
    ),
  )

/** The thread as the store holds it while the reply streams: its newest text row written again on each update. */
function streaming(base: AgentEvent[]) {
  const stored = new Map(base.map((event, index) => [index + 1, { event }]))
  const replySeq = base.length - 1
  let step = 0
  return {
    stored,
    next() {
      step++
      const reply: AgentEvent = { kind: 'text', text: `Done with it ${'word '.repeat(step)}`, at: 1 }
      stored.set(replySeq, { event: reply })
      return replySeq
    },
  }
}

/** Milliseconds per call, after one call to warm up. */
const time = (run: () => void, times: number) => {
  run()
  const start = performance.now()
  for (let index = 0; index < times; index++) run()
  return (performance.now() - start) / times
}

let reads = 0
/** The thread, counting how many of its events are read; reads over its length is how many passes were made. */
const counted = (events: AgentEvent[]) =>
  new Proxy(events, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++
      return Reflect.get(target, key, receiver)
    },
  })

const report: Record<string, { before: number; after: number }> = {}
afterAll(() => {
  console.table(
    Object.fromEntries(
      Object.entries(report).map(([name, { before, after }]) => [
        name,
        { before: Number(before.toFixed(3)), after: Number(after.toFixed(3)) },
      ]),
    ),
  )
})

const base = thread(100)

it('reads a streamed update to a 2,000-event thread once, not once per lookup', () => {
  expect(base.length).toBeGreaterThan(2000)
  const before = streaming(base)
  const sortAll = () => {
    const rows = [...before.stored].sort(([a], [b]) => a - b)
    return {
      events: rows.map(([, item]) => item.event),
      sequences: new Map(rows.map(([seq, item]) => [item.event, seq])),
    }
  }
  const after = streaming(base)
  const list = createRowList()
  let model = reduceTranscript(null, list.read(after.stored).events)

  report['store refresh, ms'] = {
    before: time(() => {
      before.next()
      sortAll()
    }, 40),
    after: time(() => {
      list.set(after.next())
      list.read(after.stored)
    }, 40),
  }
  report['transcript work per update, ms'] = {
    before: time(() => {
      before.next()
      const { events, sequences } = sortAll()
      everyLookup(events, sequences)
    }, 40),
    after: time(() => {
      list.set(after.next())
      model = reduceTranscript(model, list.read(after.stored).events)
    }, 40),
  }

  before.next()
  const shown = sortAll()
  reads = 0
  everyLookup(counted(shown.events), shown.sequences)
  const passesBefore = reads / base.length
  list.set(after.next())
  const next = list.read(after.stored).events
  reads = 0
  model = reduceTranscript(model, counted(next))
  const passesAfter = reads / base.length
  report['passes over the thread per update'] = { before: passesBefore, after: passesAfter }
  expect(passesBefore).toBeGreaterThan(20)
  expect(passesAfter).toBeLessThan(2)
})

it('draws again only the turn a streamed update changed', () => {
  const dom = mountFake()
  // Before: every lookup read again, so every turn on the page is new and drawn again.
  const before = streaming(base)
  const drawBefore = () => {
    const replySeq = before.next()
    const rows = [...before.stored].sort(([a], [b]) => a - b)
    const events = rows.map(([, item]) => item.event)
    const sequences = new Map(rows.map(([seq, item]) => [item.event, seq]))
    const lookups = everyLookup(events, sequences)
    dom.render(page(lookups.turns, contextOf(lookups, sequences, before.stored.get(replySeq)!.event)))
  }
  drawBefore()
  counts.turns = counts.rows = 0
  drawBefore()
  const turnsBefore = counts.turns
  const rowsBefore = counts.rows
  const msBefore = time(drawBefore, 20)

  const after = streaming(base)
  const list = createRowList()
  let model = reduceTranscript(null, list.read(after.stored).events)
  const drawAfter = () => {
    const replySeq = after.next()
    list.set(replySeq)
    const { events, sequences } = list.read(after.stored)
    model = reduceTranscript(model, events)
    dom.render(page(model.turns, contextOf(model, sequences, after.stored.get(replySeq)!.event)))
  }
  drawAfter()
  counts.turns = counts.rows = 0
  drawAfter()
  const turnsAfter = counts.turns
  const rowsAfter = counts.rows
  const msAfter = time(drawAfter, 20)
  dom.unmount()

  report['turns drawn per update'] = { before: turnsBefore, after: turnsAfter }
  report['rows drawn per update'] = { before: rowsBefore, after: rowsAfter }
  report['work and drawing per update, ms'] = { before: msBefore, after: msAfter }
  expect(turnsBefore).toBe(PAGE)
  expect(turnsAfter).toBe(1)
  expect(rowsAfter).toBeLessThan(rowsBefore / 5)
})

it('opens a 2,000-event thread on its last page', () => {
  const sequences = new Map(base.map((event, index) => [event, index + 1]))
  const liveText = base.at(-2)!
  report['open: read the thread and draw its last page, ms'] = {
    before: time(() => {
      const lookups = everyLookup(base, sequences)
      renderToStaticMarkup(page(lookups.turns, contextOf(lookups, sequences, liveText)))
    }, 10),
    after: time(() => {
      const opened = reduceTranscript(null, base)
      renderToStaticMarkup(page(opened.turns, contextOf(opened, sequences, liveText)))
    }, 10),
  }
  // Only the last page is drawn, however long the thread.
  counts.turns = 0
  const opened = reduceTranscript(null, base)
  renderToStaticMarkup(page(opened.turns, contextOf(opened, sequences, liveText)))
  expect(counts.turns).toBe(PAGE)
})
