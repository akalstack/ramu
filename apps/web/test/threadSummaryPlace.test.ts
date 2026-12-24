// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { createElement, Fragment } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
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

const { ThreadSummary, SummaryPane } = await import('../src/workspace/ThreadSummary')
const { InSummary, useInSummary } = await import('../src/workspace/summarySlot')
const { setNarrowForSummary, setSummaryPane, useSummaryCard, useSummaryPopover, useSummaryStepsAside } =
  await import('../src/workspace/summaryPane')

const place = () => renderHook(() => ({ card: useSummaryCard(), popover: useSummaryPopover() })).result.current
const button = () => screen.getByRole('button', { name: 'Thread summary' })
const popover = () => screen.queryByRole('dialog', { name: 'Thread summary' })

beforeEach(() => {
  setSummaryPane(false)
  setNarrowForSummary(false)
})
afterEach(cleanup)

it('stands beside the conversation where the chat has room, and is a popover where it does not', () => {
  setSummaryPane(true)
  expect(place()).toEqual({ card: true, popover: false })
  setSummaryPane(false)
  setNarrowForSummary(true)
  setSummaryPane(true)
  expect(place()).toEqual({ card: false, popover: true })
})

it('never turns the card into a popover by itself when the chat gets narrow, and has it back with the room', () => {
  setSummaryPane(true)
  setNarrowForSummary(true)
  expect(place()).toEqual({ card: true, popover: false })
  setSummaryPane(true)
  setNarrowForSummary(false)
  expect(place()).toEqual({ card: true, popover: false })
})

it('opens and closes from its button in a narrow chat, and closes with Escape or a press elsewhere', async () => {
  setNarrowForSummary(true)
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
  expect(place().popover).toBe(false)
})

it('stays while the person uses a dialog one of its rows opened', async () => {
  setNarrowForSummary(true)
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
  await act(async () => setSummaryPane(true))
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
  setNarrowForSummary(true)
  const view = render(createElement(ThreadSummary, { taskId: 't' }))
  await act(async () => setSummaryPane(true))
  view.rerender(createElement(ThreadSummary, { taskId: 'u' }))
  expect(place().popover).toBe(false)
})

it('steps aside in the render the panel opens in, and can be opened again beside it', () => {
  setSummaryPane(true)
  const seen: boolean[] = []
  const hook = renderHook(
    ({ open }) => {
      const aside = useSummaryStepsAside(open, true)
      seen.push(useSummaryCard() && !aside)
    },
    { initialProps: { open: false } },
  )
  const before = seen.length
  hook.rerender({ open: true })
  expect(seen.slice(before)).not.toContain(true)
  expect(place().card).toBe(false)
  act(() => setSummaryPane(true))
  expect(seen.at(-1)).toBe(true)
  // Closing the panel again leaves it.
  hook.rerender({ open: false })
  expect(seen.at(-1)).toBe(true)
})

it('leaves the summary when a panel opens in a thread that is not on screen', () => {
  setSummaryPane(true)
  const hook = renderHook(({ open }) => useSummaryStepsAside(open, false), { initialProps: { open: false } })
  hook.rerender({ open: true })
  expect(place().card).toBe(true)
})

it('keeps the chat’s rows when the card returns while the popover still leaves', async () => {
  const card = createElement(SummaryPane, { key: 'card', taskId: 't' })
  const goal = createElement(InSummary, { key: 'goal', slot: 'goal', shown: true, children: 'Labels print' })
  const leaving = createElement(SummaryPane, { key: 'leaving', taskId: 't' })
  const view = render(createElement(Fragment, null, leaving, goal))
  view.rerender(createElement(Fragment, null, leaving, card, goal))
  await act(async () => view.rerender(createElement(Fragment, null, card, goal)))
  expect(document.querySelector('.summary-pane')!.textContent).toContain('Labels print')
})

it('leaves the message box its chips under the popover, so nothing moves while it is open', async () => {
  const Chip = () => createElement('i', null, useInSummary('agents', true) ? 'in summary' : 'in chat')
  setNarrowForSummary(true)
  render(createElement(Fragment, null, createElement(ThreadSummary, { taskId: 't' }), createElement(Chip)))
  await act(async () => setSummaryPane(true))
  expect(screen.getByText('in chat')).toBeTruthy()
})
