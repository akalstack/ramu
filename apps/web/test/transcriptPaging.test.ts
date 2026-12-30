import { createElement, useRef } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { mountFake } from './fakeDom'

const state = vi.hoisted(() => ({ list: {} as Record<string, unknown> }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspaceActions: () => ({ consumeSourceNavigation() {} }) }))
vi.mock('../src/workspace/panelMotion', () => ({ scrollMotion: () => 'auto' }))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
// The virtualized list itself needs a real page; what the transcript asks of it is what is checked here.
vi.mock('@legendapp/list/react', () => ({
  LegendList: (props: Record<string, unknown>) => {
    state.list = props
    return null
  },
}))
vi.mock('../src/views/agent/components/ScrollToLatestButton', () => ({
  TRANSCRIPT_END_SPACE_CLASS: '',
  ScrollToLatestButton: () => null,
}))

const { useTurnPaging } = await import('../src/views/agent/hooks/useTurnPaging')
const { TranscriptList } = await import('../src/views/agent/components/TranscriptList')
const { reduceTranscript } = await import('../src/views/agent/lib/transcriptModel')
const { TURN_PAGE } = await import('../src/views/agent/constants')

type Paging = ReturnType<typeof useTurnPaging>
type View = Parameters<typeof useTurnPaging>[0]['view']

/** A finished thread of `count` turns, each a message and its answer. */
function thread(count: number): AgentEvent[] {
  return Array.from({ length: count }, (_, index): AgentEvent[] => [
    { kind: 'user', text: `Question ${index}`, at: index * 10 },
    { kind: 'text', text: `Answer ${index}`, at: index * 10 + 1 },
    { kind: 'result', isError: false, text: 'Done', costUsd: null, at: index * 10 + 2 },
  ]).flat()
}

function Paged({ events, view, out }: { events: AgentEvent[]; view: View; out: { current?: Paging } }) {
  const model = reduceTranscript(null, events)
  const sequences = new Map(events.map((event, index) => [event, index + 1]))
  // Nothing is drawn in this page, so a message asked for is never found among the rows already there.
  const scroller = useRef({ querySelector: () => null } as unknown as HTMLDivElement)
  const stick = useRef(true)
  out.current = useTurnPaging({
    view,
    visible: true,
    taskId: 't',
    events,
    eventSequences: sequences,
    onOpenQuestion() {},
    blocks: model.blocks,
    turns: model.turns,
    scroller,
    stick,
    reach: () => () => {},
    earlierLeft: false,
    readEarlier: async () => {},
    readHistory: async () => {},
    openQuotedWork: async () => {},
    hostName: 'Studio',
  })
  return null
}

const view: View = { id: 'v', kind: 'agent', sessionId: 's' }
afterEach(() => vi.unstubAllGlobals())

it('opens a long thread on its last page and adds a page above each time earlier turns are asked for', () => {
  const events = thread(50)
  const paging: { current?: Paging } = {}
  const dom = mountFake()
  dom.render(createElement(Paged, { events, view, out: paging }))
  expect(paging.current!.pageTurns).toHaveLength(TURN_PAGE)
  expect(paging.current!.hiddenTurns).toBe(50 - TURN_PAGE)
  expect(paging.current!.pageTurns.at(-1)!.user).toEqual({ kind: 'event', event: events.at(-3) })
  dom.update(() => paging.current!.showEarlierTurns())
  expect(paging.current!.pageTurns).toHaveLength(2 * TURN_PAGE)
  dom.update(() => paging.current!.showEarlierTurns())
  expect(paging.current!.hiddenTurns).toBe(0)
  expect(paging.current!.pageTurns).toHaveLength(50)
  dom.unmount()
})

it('still opens a message in a turn above the page, drawing every turn to reach it', () => {
  const events = thread(50)
  const paging: { current?: Paging } = {}
  const dom = mountFake()
  // The second turn's answer, linked from elsewhere by its sequence on the host.
  dom.render(createElement(Paged, { events, view: { ...view, sourceSeq: 5 }, out: paging }))
  expect(paging.current!.hiddenTurns).toBe(0)
  expect(paging.current!.pageTurns).toHaveLength(50)
  dom.unmount()
})

it('adds earlier turns as the reader scrolls up to the first row, never on its own at the end', () => {
  const rows = [{ key: 'turn:1', render: () => null }]
  const onEarlier = vi.fn()
  const list = (initial?: { stick: boolean; anchor?: { key: string; offset: number } }) =>
    createElement(TranscriptList, {
      rows,
      header: null,
      initial,
      everything: false,
      pinned: null,
      working: false,
      onEarlier,
    })
  const reachStart = () => (state.list.onStartReached as () => void)()
  const land = () => (state.list.onReady as () => void)()

  // Opened at its end: the first row in view on a short page does not pull in more.
  const atEnd = mountFake()
  atEnd.render(list(undefined))
  atEnd.update(land)
  reachStart()
  expect(onEarlier).not.toHaveBeenCalled()
  atEnd.unmount()

  // Reopened where the reader left it, above the end: reaching the top adds the turns before it once it has landed.
  const away = mountFake()
  away.render(list({ stick: false, anchor: { key: 'turn:1', offset: 0 } }))
  reachStart()
  expect(onEarlier).not.toHaveBeenCalled()
  away.update(land)
  reachStart()
  expect(onEarlier).toHaveBeenCalledTimes(1)
  away.unmount()
})
