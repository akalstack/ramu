// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { createElement, Fragment } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/ProjectResults', () => ({}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'h', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => {
    const tasks = ['t', 'u'].map((id) => ({ id, title: id, status: 'idle' }))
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
// A project's threads have their own tests (threadSummaryCard.test.ts).
vi.mock('../src/workspace/DetailsState', () => ({ DetailsState: () => null }))
vi.mock('../src/workspace/SummaryThreads', () => ({ SummaryThreadRows: () => null, ThreadTotals: () => null }))

const { ThreadSummary, SummaryPane } = await import('../src/workspace/ThreadSummary')
const { InSummary } = await import('../src/workspace/summarySlot')
const { useCoverChat, useSummaryActions, useSummaryOpen } = await import('../src/workspace/summaryPane')

/** The thread's own summary, driven as its pane does. */
let summary: ReturnType<typeof driver>
const driver = () =>
  renderHook(
    ({ covered }) => {
      useCoverChat('t', covered, true)
      return { ...useSummaryActions('t'), ...useSummaryOpen('t') }
    },
    { initialProps: { covered: false } },
  )
const place = () => ({ card: summary.result.current.card, popover: summary.result.current.popover })
const setSummaryPane = (open: boolean) => act(() => summary.result.current.setOpen(open))
const setChatCovered = (covered: boolean) => summary.rerender({ covered })
const button = () => screen.getByRole('button', { name: 'Thread details' })
const popover = () => screen.queryByRole('dialog', { name: 'Thread details' })

beforeEach(() => {
  summary = driver()
  setSummaryPane(false)
})
afterEach(cleanup)

it('is a card over the conversation, and a popover only while the panel covers that', () => {
  setSummaryPane(true)
  expect(place()).toEqual({ card: true, popover: false })
  // The card waits under the panel and is back with the conversation; it is not put over the panel by itself.
  setChatCovered(true)
  expect(place()).toEqual({ card: true, popover: false })
  setSummaryPane(true)
  expect(place()).toEqual({ card: true, popover: true })
  setSummaryPane(false)
  setChatCovered(false)
  expect(place()).toEqual({ card: true, popover: false })
  setSummaryPane(false)
  expect(place()).toEqual({ card: false, popover: false })
})

const task = () =>
  createElement(
    'section',
    { className: 'task-pane' },
    createElement(ThreadSummary, { taskId: 't' }),
    createElement(SummaryPane, { taskId: 't' }),
    createElement('button', null, 'Message'),
  )

it('stays while the person works elsewhere, and closes with Escape in it or on its button', async () => {
  setSummaryPane(true)
  render(task())
  const elsewhere = screen.getByText('Message')
  await act(async () => {
    fireEvent.pointerDown(elsewhere)
    fireEvent.mouseDown(elsewhere)
    fireEvent.click(elsewhere)
    fireEvent.keyDown(elsewhere, { key: 'Escape' })
  })
  expect(place().card).toBe(true)
  await act(async () => void fireEvent.keyDown(document.querySelector('.summary-pane > div')!, { key: 'Escape' }))
  expect(place().card).toBe(false)
  expect(document.activeElement).toBe(button())
  setSummaryPane(true)
  await act(async () => void fireEvent.keyDown(button(), { key: 'Escape' }))
  expect(place().card).toBe(false)
})

it('opens over a panel that covers the chat, stays through a press elsewhere, and closes from its button or with Escape', async () => {
  setChatCovered(true)
  render(createElement(Fragment, null, createElement(ThreadSummary, { taskId: 't' }), createElement('p', null, 'Text')))
  const press = async (element: Element) =>
    act(async () => {
      fireEvent.pointerDown(element, { pointerType: 'mouse' })
      fireEvent.mouseDown(element)
      fireEvent.pointerUp(element, { pointerType: 'mouse' })
      fireEvent.mouseUp(element)
      fireEvent.click(element)
    })
  expect(popover()).toBeNull()
  await press(button())
  expect(popover()).not.toBeNull()
  expect(button().getAttribute('aria-expanded')).toBe('true')
  await press(button())
  expect(place().popover).toBe(false)
  await press(button())
  await act(async () => void fireEvent.keyDown(popover()!, { key: 'Escape' }))
  expect(place().popover).toBe(false)
  await press(button())
  await press(screen.getByText('Text'))
  expect(place().popover).toBe(true)
})

it('stays while the person uses a dialog one of its rows opened', async () => {
  setChatCovered(true)
  render(
    createElement(
      Fragment,
      null,
      createElement(ThreadSummary, { taskId: 't' }),
      createPortal(
        createElement('div', { 'data-base-ui-portal': '' }, createElement('input', { 'aria-label': 'In dialog' })),
        document.body,
      ),
    ),
  )
  setSummaryPane(true)
  const field = screen.getByLabelText('In dialog')
  await act(async () => {
    fireEvent.pointerDown(field, { pointerType: 'mouse' })
    fireEvent.mouseDown(field)
    fireEvent.click(field)
    fireEvent.keyDown(field, { key: 'Escape' })
  })
  expect(place().popover).toBe(true)
})

it('closes the popover with the thread it was opened on', async () => {
  setChatCovered(true)
  const view = render(createElement(ThreadSummary, { taskId: 't' }))
  setSummaryPane(true)
  view.rerender(createElement(ThreadSummary, { taskId: 'u' }))
  expect(place().popover).toBe(false)
})

it('keeps the chat’s rows when the card returns while the popover still leaves', async () => {
  const card = createElement(SummaryPane, { key: 'card', taskId: 't' })
  const goal = createElement(InSummary, {
    key: 'goal',
    taskId: 't',
    slot: 'goal',
    shown: true,
    children: 'Labels print',
  })
  const leaving = createElement(SummaryPane, { key: 'leaving', taskId: 't' })
  const view = render(createElement(Fragment, null, leaving, goal))
  view.rerender(createElement(Fragment, null, leaving, card, goal))
  await act(async () => view.rerender(createElement(Fragment, null, card, goal)))
  expect(document.querySelector('.summary-pane')!.textContent).toContain('Labels print')
})
