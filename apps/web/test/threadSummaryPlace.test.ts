// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { createElement, Fragment } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import type { SummaryPlace } from '../src/workspace/summaryPane'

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

const { ThreadSummary, SummaryColumn, SummaryPane } = await import('../src/workspace/ThreadSummary')
const { InSummary } = await import('../src/workspace/summarySlot')
const { useSummaryActions, useSummaryOffer, useSummaryOpen, useSummaryPlace } =
  await import('../src/workspace/summaryPane')
const { deviceStorage } = await import('../src/deviceStorage')
const { glideColumn } = await import('../src/workspace/paneMotion')

/** The thread's own summary, driven as its pane does. */
let summary: ReturnType<typeof driver>
const driver = () =>
  renderHook(
    ({ place }: { place: SummaryPlace }) => {
      useSummaryPlace('t', place, true)
      return { ...useSummaryActions('t'), ...useSummaryOpen('t') }
    },
    { initialProps: { place: 'over' } },
  )
const isOpen = () => summary.result.current.open
const setSummary = (open: boolean) => act(() => summary.result.current.setOpen(open))
const setPlace = (place: SummaryPlace) => summary.rerender({ place })
const button = () => screen.getByRole('button', { name: 'Thread details' })
const popover = () => screen.queryByRole('dialog', { name: 'Thread details' })

beforeEach(() => {
  summary = driver()
  // The window's own choices outlive a test.
  for (const place of ['column', 'over'] as const) {
    setPlace(place)
    setSummary(false)
  }
})
afterEach(cleanup)

it('is a column that waits while the panel is open, and never becomes a card by itself', () => {
  setPlace('column')
  setSummary(true)
  setPlace('over')
  expect(isOpen()).toBe(false)
  // Looked at over the messages and closed there, it is still the column the person chose.
  setSummary(true)
  setSummary(false)
  setPlace('column')
  expect(isOpen()).toBe(true)
  setSummary(false)
  setPlace('over')
  setPlace('column')
  expect(isOpen()).toBe(false)
})

it('is kept on this device as the person left it, for every window of it', () => {
  setPlace('column')
  expect(isOpen()).toBe(false)
  setSummary(true)
  expect(deviceStorage.getItem('ramu.summary-column')).toBe('1')
  act(() => deviceStorage.setItem('ramu.summary-column', '0'))
  expect(isOpen()).toBe(false)
  act(() => deviceStorage.setItem('ramu.summary-column', '1'))
  expect(isOpen()).toBe(true)
})

describe('opening once by itself for the first threads of a project', () => {
  const project = { id: 'p', projectId: NO_PROJECT, channel: 'app' }
  const thread = { id: 'x', projectId: 'repo', startedFrom: { groupId: 'g', taskId: 'p', title: 'Warehouse' } }
  const list = (...tasks: object[]) => tasks as unknown as Task[]
  const offer = (tasks: Task[], room: boolean, started: boolean) =>
    renderHook((props: Parameters<typeof useSummaryOffer>) => useSummaryOffer(...props), {
      initialProps: [tasks, room, started],
    })
  beforeEach(() => {
    deviceStorage.removeItem('ramu.summary-offer')
    setPlace('column')
  })

  it('opens when they start, and never again once it was closed', () => {
    const view = offer(list(project), true, false)
    expect(isOpen()).toBe(false)
    view.rerender([list(project, thread), true, true])
    expect(isOpen()).toBe(true)
    setSummary(false)
    view.rerender([list(project, thread, { ...thread, id: 'y' }), true, true])
    offer(list(project, thread), true, true)
    expect(isOpen()).toBe(false)
  })

  it('waits while the column has no place, and never opens over the messages', () => {
    setPlace('over')
    const view = offer(list(project), false, false)
    view.rerender([list(project, thread), false, true])
    expect(isOpen()).toBe(false)
    setPlace('column')
    view.rerender([list(project, thread), true, true])
    expect(isOpen()).toBe(true)
  })

  it('leaves it to someone who has opened or closed it before', () => {
    const view = offer(list(project), true, false)
    setSummary(true)
    setSummary(false)
    view.rerender([list(project, thread), true, true])
    expect(isOpen()).toBe(false)
  })

  it('stays closed for someone whose projects already had threads', () => {
    offer(list(project, thread), true, true)
    expect(isOpen()).toBe(false)
  })
})

it.each(['over', 'none'] as const)('goes along as a column when it was opened with its place %s', (place) => {
  setPlace(place)
  setSummary(true)
  setPlace('column')
  expect(isOpen()).toBe(true)
  setPlace('over')
  expect(isOpen()).toBe(false)
})

it('waits under a panel that covers the conversation, where the button opens a popover', () => {
  setSummary(true)
  setPlace('none')
  expect(isOpen()).toBe(false)
  setSummary(true)
  setSummary(false)
  setPlace('over')
  expect(isOpen()).toBe(true)
})

it('draws the same rows in the column, only while its thread is on screen, and says when there are none', async () => {
  setPlace('column')
  setSummary(true)
  const column = (shown: boolean) =>
    createElement(
      Fragment,
      null,
      createElement(ThreadSummary, { taskId: 't' }),
      createElement(SummaryColumn, { taskId: 't', shown }),
    )
  const view = render(column(false))
  const aside = () => screen.getByRole('complementary', { name: 'Thread details' })
  expect(aside().childElementCount).toBe(0)
  view.rerender(column(true))
  expect(aside().querySelectorAll('[data-summary-row]').length).toBeGreaterThan(5)
  expect(aside().textContent).toContain('Nothing to show yet')
  expect(button().getAttribute('aria-pressed')).toBe('true')
  expect(button().hasAttribute('aria-haspopup')).toBe(false)
  await act(async () => void fireEvent.keyDown(aside().firstElementChild!, { key: 'Escape' }))
  expect(isOpen()).toBe(false)
  expect(document.activeElement).toBe(button())
})

it('leaves the conversation beside the column in its place as the sidebar moves', () => {
  document.body.innerHTML = `<section class="task-pane" data-panel-visible>
    <div data-summary-column="true"><div class="main-chat"><i class="transcript-frame"></i></div></div>
    <div><div class="main-chat"><i class="composer-dock"></i></div></div></section>`
  vi.stubGlobal('DOMMatrixReadOnly', class {})
  const moved: string[] = []
  Element.prototype.animate = function (this: Element) {
    moved.push(this.className)
    return { cancel: () => {}, addEventListener: () => {} } as unknown as Animation
  }
  glideColumn(-300)
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  expect(moved).toEqual(['composer-dock'])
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
  setSummary(true)
  render(task())
  const elsewhere = screen.getByText('Message')
  await act(async () => {
    fireEvent.pointerDown(elsewhere)
    fireEvent.mouseDown(elsewhere)
    fireEvent.click(elsewhere)
    fireEvent.keyDown(elsewhere, { key: 'Escape' })
  })
  expect(isOpen()).toBe(true)
  await act(async () => void fireEvent.keyDown(document.querySelector('.summary-pane > div')!, { key: 'Escape' }))
  expect(isOpen()).toBe(false)
  expect(document.activeElement).toBe(button())
  setSummary(true)
  await act(async () => void fireEvent.keyDown(button(), { key: 'Escape' }))
  expect(isOpen()).toBe(false)
})

it('opens over a panel that covers the chat, stays through a press elsewhere, and closes from its button or with Escape', async () => {
  setPlace('none')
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
  expect(isOpen()).toBe(false)
  await press(button())
  await act(async () => void fireEvent.keyDown(popover()!, { key: 'Escape' }))
  expect(isOpen()).toBe(false)
  await press(button())
  await press(screen.getByText('Text'))
  expect(isOpen()).toBe(true)
})

it('stays while the person uses a dialog one of its rows opened', async () => {
  setPlace('none')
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
  setSummary(true)
  const field = screen.getByLabelText('In dialog')
  await act(async () => {
    fireEvent.pointerDown(field, { pointerType: 'mouse' })
    fireEvent.mouseDown(field)
    fireEvent.click(field)
    fireEvent.keyDown(field, { key: 'Escape' })
  })
  expect(isOpen()).toBe(true)
})

it('closes the popover with the thread it was opened on', async () => {
  setPlace('none')
  const view = render(createElement(ThreadSummary, { taskId: 't' }))
  setSummary(true)
  view.rerender(createElement(ThreadSummary, { taskId: 'u' }))
  expect(isOpen()).toBe(false)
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
