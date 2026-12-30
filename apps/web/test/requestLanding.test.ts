// @vitest-environment jsdom
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'

const consume = vi.hoisted(() => vi.fn())
vi.mock('../src/workspace/workspace', () => ({
  useWorkspaceActions: () => ({ consumeSourceNavigation: consume }),
}))
vi.mock('../src/workspace/panelMotion', () => ({ scrollMotion: () => 'auto' }))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))

const { useTurnPaging } = await import('../src/views/agent/hooks/useTurnPaging')
const { reduceTranscript } = await import('../src/views/agent/lib/transcriptModel')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
type View = Parameters<typeof useTurnPaging>[0]['view']
type Reach = Parameters<typeof useTurnPaging>[0]['reach']

const openQuestion = vi.fn()
const reached = vi.fn()
const start: AgentEvent[] = [{ kind: 'user', text: 'Go', at: 1 }]
const approval = {
  kind: 'permission-request',
  requestId: 'r1',
  title: 'Allow command?',
  toolName: 'Bash',
  detail: '',
  at: 2,
} as AgentEvent
const question = {
  kind: 'question',
  requestId: 'q1',
  message: 'Which?',
  questions: [{ id: 'a', question: 'Which?', options: [] }],
  at: 2,
} as unknown as AgentEvent
const error = { kind: 'error', message: 'Out of credit', at: 3 } as AgentEvent

function Thread({ events, view }: { events: AgentEvent[]; view: View }) {
  const model = reduceTranscript(null, events)
  const scroller = useRef<HTMLDivElement>(null)
  const reach: Reach = ({ find, reveal }) => {
    const node = find()
    reached(node?.dataset.blockIndex)
    if (node) reveal(node)
    return () => {}
  }
  useTurnPaging({
    view,
    visible: true,
    taskId: 't',
    events,
    eventSequences: new Map(events.map((event, index) => [event, index + 1])),
    onOpenQuestion: openQuestion,
    blocks: model.blocks,
    turns: model.turns,
    scroller,
    stick: useRef(true),
    reach,
    earlierLeft: false,
    readEarlier: async () => {},
    readHistory: async () => {},
    openQuotedWork: async () => {},
    hostName: 'Studio',
  })
  return createElement(
    'div',
    { className: 'agent-view' },
    createElement(
      'div',
      { ref: scroller, id: 'list' },
      model.blocks.map((_, index) =>
        createElement('div', { key: index, 'data-block-index': index }, createElement('button', null, 'Allow once')),
      ),
    ),
    createElement('textarea', { 'data-composer-input': '' }),
  )
}

let host: HTMLElement, root: Root
const draw = (events: AgentEvent[], over: Partial<View>) =>
  act(() =>
    root.render(createElement(Thread, { events, view: { id: 'v', kind: 'agent', sessionId: 's', ...over } as View })),
  )
beforeEach(() => {
  vi.clearAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('lands on an approval with the keyboard in the message box, never on a button that allows it', () => {
  draw([...start, approval], { focusRequestId: 'r1' })
  expect(reached).toHaveBeenCalledOnce()
  expect(document.activeElement).toBe(host.querySelector('textarea'))
})

it('lands on a question by opening its card, once it arrives', () => {
  draw(start, { focusRequestId: 'q1' })
  expect(reached).not.toHaveBeenCalled()
  draw([...start, question], { focusRequestId: 'q1' })
  expect(openQuestion).toHaveBeenCalledWith('q1')
})

it('leaves a reader who scrolled away while the request was still on its way', () => {
  draw(start, { focusRequestId: 'q1' })
  host.querySelector('#list')!.dispatchEvent(new Event('wheel'))
  expect(consume).toHaveBeenCalledOnce()
  draw([...start, question], { focusRequestId: 'q1' })
  expect(reached).not.toHaveBeenCalled()
  expect(openQuestion).not.toHaveBeenCalled()
})

it('lands on the error a failed thread stopped on, and at its end when it said none', () => {
  draw([...start, error], { focusFailure: true })
  expect(reached).toHaveBeenCalledOnce()
  expect(reached.mock.calls[0]![0]).toBeDefined()
  act(() => root.unmount())
  root = createRoot(host)
  reached.mockClear()
  draw(start, { focusFailure: true })
  expect(reached).not.toHaveBeenCalled()
  expect(consume).toHaveBeenCalled()
})
