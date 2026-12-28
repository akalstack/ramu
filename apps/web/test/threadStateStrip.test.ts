// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { threadStates, type ThreadState, type ThreadStateFacts } from '@ramu/shared/chat/threadStates'
import type { Task, TaskPullRequest } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  invoke: vi.fn(async (..._args: unknown[]) => ({})),
  openPr: vi.fn(),
  resolve: vi.fn(async () => ({})),
  create: vi.fn(),
  openTask: vi.fn(),
  tasks: [] as unknown[],
}))
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), invokeOn: vi.fn(), ramu: { on: () => () => {} } }))
// A row's menu leads to the whole app through the thread lists; none of it is drawn here.
vi.mock('../src/views/AgentView', () => ({ AgentView: () => null }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'studio', invoke: state.invoke, status: 'connected' }),
}))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    tasks: state.tasks,
    task: (id: string) => (state.tasks as { id: string }[]).find((entry) => entry.id === id),
    openTask: state.openTask,
    changeThread: (_id: string, _patch: unknown, call: () => Promise<unknown>) => call(),
  }),
  useWorkspaceSelect: vi.fn(),
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/git/CreatePullRequestHost', () => ({ openCreatePullRequest: state.create }))
vi.mock('../src/git/openThreadPullRequest', () => ({
  openThreadPullRequest: state.openPr,
  threadPullRequest: () => undefined,
}))
vi.mock('../src/settings/accountNames', () => ({ useAccountLabel: () => () => null }))
vi.mock('../src/models/ModelSets', () => ({ useModelSets: () => ({ catalogs: [] }), modelDisplayName: String }))
vi.mock('../src/chat/LazyBulkModelDialog', () => ({ BulkModelDialog: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/needs-you/reasonSteps', () => ({
  continueGoal: vi.fn(),
  openReview: vi.fn(),
  retryFailed: vi.fn(),
  resolveConflicts: state.resolve,
}))

const { ThreadStateStrip, ThreadStateWatch } = await import('../src/needs-you/ThreadStateStrip')
const { markStatesSeen, useStateSeen } = await import('../src/needs-you/seenStates')
const { composerInset } = await import('../src/views/agent/lib/composerInset')

let taskNumber = 0
const task = (extra: Partial<Task> = {}) =>
  ({ id: `t${taskNumber}`, title: 'T', status: 'idle', createdAt: 1, lastActiveAt: 1, ...extra }) as Task
const pr = (extra: Partial<TaskPullRequest> = {}) =>
  ({
    repoId: 'r',
    number: 7,
    title: 'Fix the total',
    url: 'https://example.com/pull/7',
    state: 'open',
    draft: false,
    stage: 'checks-failing',
    ...extra,
  }) as TaskPullRequest

/** The strip and its watch, as the conversation holds them: the states come from the thread and what was seen. */
function Dock({ facts, visible = true }: { facts: ThreadStateFacts; visible?: boolean }) {
  const states: ThreadState[] = threadStates(facts, useStateSeen('studio', facts.task.id))
  return createElement(
    'div',
    { ref: composerInset, 'data-dock': '' },
    createElement(ThreadStateWatch, { taskId: facts.task.id, states, visible }),
    states.length > 0 && createElement(ThreadStateStrip, { task: facts.task, states, readOnly: false, sessionId: 's' }),
  )
}
const client = new QueryClient()
const tree = (facts: Partial<ThreadStateFacts>, visible = true) =>
  createElement(
    QueryClientProvider,
    { client },
    createElement(Dock, { facts: { task: task(), goal: null, ...facts }, visible }),
  )
const strip = () => document.querySelector<HTMLElement>('[data-thread-states]')
const lines = () => [...document.querySelectorAll('[data-dock] [data-state-line]')]

beforeEach(() => {
  taskNumber++
  state.tasks = []
  vi.clearAllMocks()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('is one row for the state that matters most, with its action and how many more there are', () => {
  render(tree({ task: task({ pullRequest: pr() }), pausedQueue: { count: 1, stopped: true }, creation: null }))
  expect(lines()).toHaveLength(1)
  expect(strip()!.textContent).toContain('#7 · Checks failed')
  fireEvent.click(screen.getByRole('button', { name: 'Open PR' }))
  expect(state.openPr).toHaveBeenCalledWith(expect.anything(), `t${taskNumber}`, expect.objectContaining({ number: 7 }))
  expect(screen.getByRole('button', { name: 'Show 1 more' }).textContent).toBe('+1')
})

it('offers to resolve conflicts beside the pull request, or opens the thread already on them', async () => {
  const conflicted = (resolving?: TaskPullRequest['resolving']) =>
    tree({ task: task({ pullRequest: pr({ stage: 'conflicts', resolving }) }) })
  const { rerender } = render(conflicted())
  fireEvent.click(screen.getByRole('button', { name: 'Resolve conflicts' }))
  expect(state.resolve).toHaveBeenCalledWith('studio', `t${taskNumber}`, expect.objectContaining({ number: 7 }))
  expect(screen.getByRole('button', { name: 'Open PR' })).toBeTruthy()
  rerender(conflicted({ taskId: 'lists', title: 'Lists' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Resolve conflicts' })).toBeNull())
  expect(strip()!.textContent).toContain('Resolving in Lists')
  await waitFor(() => fireEvent.click(screen.getByRole('button', { name: 'Open' })))
  expect(state.openTask).toHaveBeenCalledWith('lists')
})

it('opens the rest as a list over the conversation, one row each, that Escape closes', async () => {
  render(
    tree({
      task: task({ pullRequest: pr(), waitsOn: { threadId: 'x', title: 'Import' } }),
      pausedQueue: { count: 1, stopped: true },
    }),
  )
  const more = screen.getByRole('button', { name: 'Show 2 more' })
  fireEvent.click(more)
  const list = await screen.findByRole('dialog', { name: 'Thread status' })
  // Outside the message box, so opening it changes no height and moves nothing being read.
  expect(document.querySelector('[data-dock]')!.contains(list)).toBe(false)
  expect(lines()).toHaveLength(1)
  expect(within(list).getAllByText(/Messages paused|Waiting on/)).toHaveLength(2)
  expect(within(list).queryByText(/#7/)).toBeNull()
  fireEvent.click(within(list).getByRole('button', { name: 'Resume messages' }))
  expect(state.invoke).toHaveBeenCalledWith('agent.resumeQueue', 's')
  fireEvent.keyDown(list, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it('closes the list when nothing is left in it, and does not open it again by itself', async () => {
  const facts = { task: task({ pullRequest: pr() }) }
  const paused = { ...facts, pausedQueue: { count: 1, stopped: false } }
  const { rerender } = render(tree(paused))
  fireEvent.click(screen.getByRole('button', { name: 'Show 1 more' }))
  await screen.findByRole('dialog')
  rerender(tree(facts))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  rerender(tree(paused))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('cuts the words short, never the action', () => {
  render(tree({ task: task({ pullRequest: pr({ title: 'x'.repeat(300) }) }) }))
  const words = strip()!.querySelector('.truncate')!
  expect(words.textContent).toContain('x'.repeat(300))
  expect(words.parentElement!.className).toContain('min-w-0')
  expect(screen.getByRole('button', { name: 'Open PR' }).parentElement!.className).toContain('flex-none')
})

it('lets a merged pull request be closed, and a failing one not', () => {
  const { unmount } = render(tree({ task: task({ pullRequest: pr() }) }))
  expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
  unmount()
  render(tree({ task: task({ pullRequest: pr({ state: 'merged', stage: 'merged' }) }) }))
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(strip()).toBeNull()
})

it('keeps a merged pull request until the person moves on from the thread', () => {
  const merged = { task: task({ pullRequest: pr({ state: 'merged', stage: 'merged' }) }) }
  const { rerender } = render(tree(merged, false))
  // Merged while another thread was on screen: nobody saw it.
  rerender(tree(merged, true))
  expect(strip()!.textContent).toContain('Merged')
  rerender(tree(merged, false))
  expect(strip()).toBeNull()
  // Coming back, or opening it again later, does not bring it back.
  rerender(tree(merged, true))
  expect(strip()).toBeNull()
})

it('does not count a finished state as seen while another one stood before it', () => {
  const facts = { task: task({ pullRequest: pr({ state: 'merged', stage: 'merged' }), waitsOn: { threadId: 'x' } }) }
  const { rerender } = render(tree(facts))
  rerender(tree(facts, false))
  expect(screen.getByRole('button', { name: 'Show 1 more' })).toBeTruthy()
})

it('says a change once, politely, in a place that was there before it', () => {
  const { rerender } = render(tree({}))
  const said = screen.getByRole('status')
  expect(said.getAttribute('aria-live')).toBe('polite')
  expect(said.textContent).toBe('')
  rerender(tree({ task: task({ pullRequest: pr() }) }))
  expect(screen.getAllByRole('status')).toEqual([said])
  expect(said.textContent).toBe('#7 · Checks failed')
  // What only counts behind it is not read out.
  rerender(tree({ task: task({ pullRequest: pr() }), pausedQueue: { count: 1, stopped: false } }))
  expect(said.textContent).toBe('#7 · Checks failed')
})

it('reopens a done thread, starts a pull request and opens the thread it waits for', () => {
  const { unmount } = render(tree({ task: task({ doneAt: Date.now() }), queued: 2 }))
  expect(strip()!.textContent).toContain('2 queued messages held')
  fireEvent.click(screen.getByRole('button', { name: 'Reopen' }))
  expect(state.invoke).toHaveBeenCalledWith('tasks.done', `t${taskNumber}`, false)
  unmount()
  state.tasks = [{ id: 'x' }]
  render(tree({ task: task({ waitsOn: { threadId: 'x', title: 'Import' } }) }))
  fireEvent.click(screen.getByRole('button', { name: 'Open thread' }))
  expect(state.openTask).toHaveBeenCalledWith('x')
})

it('remembers what was seen per host and thread', () => {
  const Probe = () => {
    const [here, there] = [useStateSeen('studio', 'a'), useStateSeen('mac', 'a')]
    return createElement('i', { 'data-testid': 'seen' }, `${here('k')}|${there('k')}`)
  }
  markStatesSeen('studio', 'a', ['k'])
  render(createElement(Probe))
  expect(screen.getByTestId('seen').textContent).toBe('true|false')
})
