// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { createElement, createRef, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/ProjectResults', () => ({}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'h', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => {
    const tasks = [{ id: 't', title: 't', status: 'idle' }]
    return { tasks, task: (id: string) => tasks.find((task) => task.id === id), projectOf: () => null, bindings: {} }
  },
}))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/git/PullRequestsPage', () => ({ showPullRequest: vi.fn() }))
vi.mock('../src/git/CommitPushButton', () => ({ CommitPushButton: () => null }))
vi.mock('../src/git/useGitChangeCount', () => ({
  useGitChanges: () => ({ count: 0, added: 0, removed: 0, branch: null, statuses: [] }),
  useGitChangeCount: () => 0,
}))
vi.mock('../src/git/usePullRequestSupport', () => ({ useFailedChecks: () => 0 }))
vi.mock('../src/workspace/useSourceCalls', () => ({ useSourceGroups: () => [] }))
vi.mock('../src/workspace/DetailsState', () => ({ DetailsState: () => null }))
// A project's threads have their own tests (threadSummaryCard.test.ts).
vi.mock('../src/workspace/SummaryThreads', () => ({ SummaryThreadRows: () => null, ThreadTotals: () => null }))

const { ThreadSummary, SummaryPane } = await import('../src/workspace/ThreadSummary')
const { useSummaryActions, useSummaryOpen } = await import('../src/workspace/summaryPane')
const { FindBar } = await import('../src/chat/FindBar')
const { findInset } = await import('../src/views/agent/lib/findInset')

const TITLE_BAR = 40
/** The size of what is drawn, which jsdom does not lay out: a bar 8px under the title bar, below any row over the chat. */
const layout = { bar: 36, rowOver: 0 }
const observers = new Set<() => void>()
const relayout = (next: Partial<typeof layout>) =>
  act(async () => {
    Object.assign(layout, next)
    observers.forEach((measure) => measure())
  })

const isBar = (element: Element) => element.classList.contains('chat-find-bar')
beforeEach(() => {
  Object.assign(layout, { bar: 36, rowOver: 0 })
  observers.clear()
  // jsdom has none; the card's scroll area asks for them.
  Element.prototype.getAnimations = () => []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly measure: () => void) {}
      observe() {
        observers.add(this.measure)
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.measure)
      }
    },
  )
  const define = (name: string, get: (this: HTMLElement) => unknown) =>
    vi.spyOn(HTMLElement.prototype, name as 'offsetTop', 'get').mockImplementation(get as () => number)
  define('offsetHeight', function () {
    return isBar(this) ? layout.bar : 0
  })
  define('offsetTop', function () {
    return isBar(this) ? TITLE_BAR + 8 : this.classList.contains('agent-main') ? layout.rowOver : 0
  })
  define('offsetParent', function () {
    return this.parentElement?.closest('.agent-main, .main-chat') ?? null
  })
  setSummaryPane = renderHook(() => useSummaryActions('t')).result.current.setOpen
  act(() => setSummaryPane(false))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

let setSummaryPane: (open: boolean) => void
let find: (chat: 'a' | 'b', open: boolean) => void
let show: (chat: 'a' | 'b') => void

/** Two conversations kept in one chat, as TaskPane keeps them, with the summary over whichever is shown. */
function Chat() {
  const [finding, setFinding] = useState({ a: false, b: false })
  const [shown, setShown] = useState<'a' | 'b'>('a')
  const { open } = useSummaryOpen('t')
  find = (chat, open) => setFinding((all) => ({ ...all, [chat]: open }))
  show = setShown
  return createElement(
    'section',
    { className: 'task-pane' },
    createElement(ThreadSummary, { taskId: 't' }),
    createElement(
      'div',
      { className: 'main-chat' },
      open && createElement(SummaryPane, { taskId: 't' }),
      (['a', 'b'] as const).map((chat) =>
        createElement(
          'div',
          { key: chat, className: 'agent-main' },
          finding[chat] &&
            createElement(FindBar, {
              ref: shown === chat ? findInset : undefined,
              label: `Find in ${chat}`,
              field: createRef<HTMLInputElement>(),
              query: '',
              count: 0,
              current: 0,
              onQuery: () => {},
              onStep: () => {},
              onClose: () => find(chat, false),
            }),
        ),
      ),
    ),
  )
}

const card = () => document.querySelector<HTMLElement>('.summary-pane')
/** Where the card's room starts, from the chat's top: the length its own class reads, as the browser resolves it. */
const cardTop = () => {
  expect(card()!.className).toContain('top-[var(--chat-find-foot,var(--pane-bar-h,0px))]')
  const foot = document.querySelector<HTMLElement>('.main-chat')!.style.getPropertyValue('--chat-find-foot')
  return foot ? parseInt(foot) : TITLE_BAR
}
const barBottom = () => layout.rowOver + TITLE_BAR + 8 + layout.bar

it.each(['the find bar', 'the summary'])('puts the card under the find bar when %s opens first', async (first) => {
  render(createElement(Chat))
  const open = [() => find('a', true), () => setSummaryPane(true)]
  for (const step of first === 'the summary' ? open.reverse() : open) await act(async () => step())
  expect(screen.getByRole('search')).toBeTruthy()
  expect(cardTop()).toBe(barBottom())
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Close find' })))
  expect(card()).not.toBeNull()
  expect(cardTop()).toBe(TITLE_BAR)
})

it('follows a bar that grows, or that a row over the conversation pushes down', async () => {
  render(createElement(Chat))
  await act(async () => (setSummaryPane(true), find('a', true)))
  await relayout({ bar: 48 })
  expect(cardTop()).toBe(barBottom())
  await relayout({ rowOver: 30 })
  expect(cardTop()).toBe(barBottom())
})

it('makes room only for the conversation on screen', async () => {
  render(createElement(Chat))
  await act(async () => (setSummaryPane(true), find('a', true)))
  await act(async () => show('b'))
  expect(cardTop()).toBe(TITLE_BAR)
  await act(async () => find('b', true))
  expect(cardTop()).toBe(barBottom())
  await act(async () => show('a'))
  expect(cardTop()).toBe(barBottom())
})

it('leaves the keyboard in the find bar when the summary is opened and closed', async () => {
  render(createElement(Chat))
  await act(async () => find('a', true))
  const field = screen.getByLabelText('Find in a')
  field.focus()
  const button = screen.getByRole('button', { name: 'Thread details' })
  for (const open of [true, false]) {
    // Not prevented, the press would take the focus.
    expect(fireEvent.mouseDown(button)).toBe(false)
    await act(async () => void fireEvent.click(button))
    expect(!!card()).toBe(open)
    expect(document.activeElement).toBe(field)
  }
  field.blur()
  expect(fireEvent.mouseDown(button)).toBe(true)
})
