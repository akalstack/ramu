// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement, useContext } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** The store of the host each pane is on; a pane is on `beta` where its element says so. */
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), invokeOn: vi.fn(), ramu: { on: () => () => {} } }))
vi.mock('../src/workspace/HostProvider', async () => {
  const { createContext: make, useContext: read } = await import('react')
  const Host = make('alpha')
  return { Host, useHost: () => ({ id: read(Host), invoke: vi.fn() }), useHostId: () => read(Host) }
})
const openTask = vi.hoisted(() => vi.fn())
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => {
    const origin = { groupId: 'g', taskId: 'project', title: 'Warehouse' }
    const tasks = [
      { id: 'project', title: 'Warehouse', status: 'idle' },
      { id: 'one', title: 'One', status: 'idle', startedFrom: origin },
      { id: 'two', title: 'Two', status: 'idle', startedFrom: origin },
    ]
    return {
      tasks,
      task: (id: string) => tasks.find((task) => task.id === id),
      projectOf: () => null,
      bindings: {},
      openTask,
    }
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
// How a thread stands and its menu have their own tests there too.
vi.mock('../src/workspace/DetailsState', () => ({ DetailsState: () => null }))
vi.mock('../src/workspace/SummaryThreads', () => ({ SummaryThreadRows: () => null, ThreadTotals: () => null }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: vi.fn() }) }))

const { Host } = (await import('../src/workspace/HostProvider')) as unknown as { Host: React.Context<string> }
const { ThreadSummary, SummaryPane } = await import('../src/workspace/ThreadSummary')
const { InSummary } = await import('../src/workspace/summarySlot')
const { BesideChat, useSummaryOpen, useSummaryPlace } = await import('../src/workspace/summaryPane')
const { ThreadOriginRow } = await import('../src/views/agent/components/StartedThreads')
const { deviceStorage } = await import('../src/deviceStorage')

beforeEach(() => {
  Element.prototype.getAnimations = () => []
  deviceStorage.removeItem('ramu.beside-summary')
})
afterEach(() => {
  // The window's own choice outlives a test, so each one leaves it closed.
  const button = document.querySelector<HTMLElement>('[data-pane=main] [aria-expanded=true]')
  if (button) fireEvent.click(button)
  cleanup()
})

/** One conversation's pane: its button, its card where that has a place, and what its chat draws into it. */
function Pane({ taskId, narrow = false }: { taskId: string; narrow?: boolean }) {
  const { open } = useSummaryOpen(taskId)
  const side = !!useContext(BesideChat)
  useSummaryPlace(taskId, narrow ? 'none' : 'over', true)
  return createElement(
    'section',
    { 'data-pane': side ? 'side' : 'main' },
    createElement(ThreadSummary, { taskId }),
    open && !narrow && createElement(SummaryPane, { taskId }),
    createElement(InSummary, { taskId, slot: 'goal', shown: true, children: `Goal of ${taskId}` }),
    createElement(InSummary, {
      taskId,
      slot: 'origin',
      shown: true,
      children: createElement(ThreadOriginRow, { taskId }),
    }),
  )
}

type Side = { taskId: string; host?: string; narrow?: boolean } | null
const both = (side: Side, chat = 'project') =>
  createElement(
    'div',
    null,
    createElement(Pane, { taskId: chat }),
    side &&
      createElement(
        Host.Provider,
        { value: side.host ?? 'alpha' },
        createElement(
          BesideChat.Provider,
          { value: { host: 'alpha', taskId: chat } },
          createElement(Pane, { taskId: side.taskId, narrow: side.narrow }),
        ),
      ),
  )
const pane = (name: 'main' | 'side') => document.querySelector<HTMLElement>(`[data-pane=${name}]`)!
const card = (name: 'main' | 'side') => pane(name).querySelector<HTMLElement>('.summary-pane')
const button = (name: 'main' | 'side') => within(pane(name)).getByRole('button', { name: 'Thread details' })
const press = (name: 'main' | 'side') => act(async () => void fireEvent.click(button(name)))

it.each([
  ['main', 'side'],
  ['side', 'main'],
] as const)('shows each conversation its own rows when the %s card opens first', async (first, second) => {
  render(both({ taskId: 'one' }))
  await press(first)
  expect(card(second)).toBeNull()
  await press(second)
  expect(card('main')!.textContent).toContain('Goal of project')
  expect(card('main')!.textContent).not.toContain('Goal of one')
  expect(card('side')!.textContent).toContain('Goal of one')
  expect(card('side')!.textContent).not.toContain('Goal of project')
  await press(first)
  expect(card(first)).toBeNull()
  expect(card(second)!.textContent).toContain(second === 'main' ? 'Goal of project' : 'Goal of one')
})

it('tells apart threads of two hosts with one id', async () => {
  render(both({ taskId: 'one', host: 'beta' }, 'one'))
  await press('main')
  await press('side')
  expect(card('main')!.textContent!.split('Goal of one')).toHaveLength(2)
  expect(card('side')!.textContent!.split('Goal of one')).toHaveLength(2)
})

it('keeps the project’s card when the thread beside it goes', async () => {
  const view = render(both({ taskId: 'one' }))
  await press('main')
  await press('side')
  await act(async () => view.rerender(both(null)))
  expect(card('main')!.textContent).toContain('Goal of project')
})

it('is closed beside a project at first, then as the person left it for every thread', async () => {
  const view = render(both({ taskId: 'one' }))
  await press('main')
  expect(card('side')).toBeNull()
  await press('side')
  await act(async () => view.rerender(both({ taskId: 'two' })))
  expect(card('side')!.textContent).toContain('Goal of two')
  await press('side')
  await act(async () => view.rerender(both({ taskId: 'one' })))
  expect(card('side')).toBeNull()
  expect(card('main')).not.toBeNull()
})

it('is a popover on its own thread where the card has no room, and goes with that thread', async () => {
  const view = render(both({ taskId: 'one', narrow: true }))
  await press('side')
  const popover = screen.getByRole('dialog', { name: 'Thread details' })
  expect(popover.textContent).toContain('Goal of one')
  expect(button('main').getAttribute('aria-expanded')).toBe('false')
  await act(async () => view.rerender(both({ taskId: 'two', narrow: true })))
  expect(button('side').getAttribute('aria-expanded')).toBe('false')
})

it('closes only the card Escape is pressed in, and gives its own button the keyboard', async () => {
  render(both({ taskId: 'one' }))
  await press('main')
  await press('side')
  await act(async () => void fireEvent.keyDown(card('side')!.firstElementChild!, { key: 'Escape' }))
  expect(card('side')).toBeNull()
  expect(card('main')).not.toBeNull()
  expect(document.activeElement).toBe(button('side'))
})

it('names the project a thread came from, except beside that project', async () => {
  const view = render(both({ taskId: 'one' }))
  await press('side')
  expect(card('side')!.textContent).not.toContain('Started from')
  await act(async () => view.rerender(both({ taskId: 'one' }, 'two')))
  expect(card('side')!.textContent).toContain('Started from Warehouse')
})
