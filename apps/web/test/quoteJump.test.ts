import { act, createElement, useRef, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { mountFake } from './fakeDom'

const state = vi.hoisted(() => ({ errors: [] as string[], revealed: [] as string[] }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspaceActions: () => ({ consumeSourceNavigation() {} }) }))
vi.mock('../src/workspace/panelMotion', () => ({ scrollMotion: () => 'auto' }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: (message: string) => state.errors.push(message) }))
vi.mock('../src/chat/unfold', () => ({ unfoldAround() {} }))
vi.mock('../src/lib/quoteRange', () => ({ quoteRange: () => null }))
vi.mock('../src/lib/revealFound', () => ({
  revealFound: (node: { id: string }) => state.revealed.push(node.id),
  revealQuote() {},
}))

const { useTurnPaging } = await import('../src/views/agent/hooks/useTurnPaging')
const { reduceTranscript } = await import('../src/views/agent/lib/transcriptModel')

type Paging = ReturnType<typeof useTurnPaging>

const thread = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index): AgentEvent[] => [
    { kind: 'user', text: `Question ${from + index}`, at: (from + index) * 10 },
    { kind: 'text', text: `Answer number ${from + index}.`, at: (from + index) * 10 + 1 },
    { kind: 'result', isError: false, text: 'Done', costUsd: null, at: (from + index) * 10 + 2 },
  ]).flat()

/** A thread holding `held` until it is read, which brings in all of `all`. */
function Paged({
  held,
  all,
  fail,
  out,
}: {
  held: AgentEvent[]
  all: AgentEvent[]
  fail?: boolean
  out: { current?: Paging }
}) {
  const [events, setEvents] = useState(held)
  const model = reduceTranscript(null, events)
  // While turns are left off the page, the blocks asked for are not in it.
  const scroller = useRef({
    querySelector: (selector: string) => (out.current?.hiddenTurns ? null : { id: selector }),
    querySelectorAll: () => [],
    contains: () => false,
  } as unknown as HTMLDivElement)
  out.current = useTurnPaging({
    view: { id: 'v', kind: 'agent', sessionId: 's' },
    visible: true,
    taskId: 't',
    events,
    eventSequences: new Map(events.map((event) => [event, all.indexOf(event) + 1])),
    onOpenQuestion() {},
    blocks: model.blocks,
    turns: model.turns,
    scroller,
    stick: useRef(true),
    reach: ({ find, reveal, missing }) => {
      const found = find()
      if (found) reveal(found)
      else missing?.()
      return () => {}
    },
    earlierLeft: false,
    readEarlier: async () => {},
    readHistory: async () => {
      if (fail) throw new Error('offline')
      setEvents(all)
    },
    openQuotedWork: async () => {},
    hostName: 'Studio',
  })
  return null
}

async function ask(quote: string, props: { held: AgentEvent[]; all: AgentEvent[]; fail?: boolean }) {
  state.errors.length = 0
  state.revealed.length = 0
  const paging: { current?: Paging } = {}
  const dom = mountFake()
  dom.render(createElement(Paged, { ...props, out: paging }))
  dom.update(() => paging.current!.showQuote(quote))
  // What is read lands on a later tick.
  await act(() => new Promise((resolve) => setTimeout(resolve)))
  const result = { hidden: paging.current!.hiddenTurns, jumping: paging.current!.jumping }
  dom.unmount()
  return result
}

const all = thread(0, 50)
/** Only the end of it, as a long thread first shows. */
const tail = all.slice(-30 * 3)

afterEach(() => vi.unstubAllGlobals())

it('draws the turn a quote came from when it is above the page', async () => {
  expect(await ask('Answer number 1.', { held: all, all })).toEqual({ hidden: 0, jumping: false })
  expect(state.revealed).toHaveLength(1)
  expect(state.errors).toEqual([])
})

it('reads the history first when the message is older than what is held', async () => {
  expect(await ask('Answer number 1.', { held: tail, all })).toEqual({ hidden: 0, jumping: false })
  expect(state.revealed).toHaveLength(1)
  expect(state.errors).toEqual([])
})

it('says a message is gone only once the whole thread was read', async () => {
  await ask('Never said', { held: tail, all })
  expect(state.errors).toEqual(['That message is no longer in this conversation. It may have been cleared or edited.'])
})

it('says the host cannot be read, rather than that the message is gone', async () => {
  await ask('Answer number 1.', { held: tail, all, fail: true })
  expect(state.errors).toEqual(['Studio can’t be read right now, so that message could not be loaded.'])
})
