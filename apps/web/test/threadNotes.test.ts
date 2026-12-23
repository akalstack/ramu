// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ThreadNoteEvent } from '@ramu/shared/chat/threadCard'
import type { Task } from '@ramu/shared/types'

const host = vi.hoisted(() => ({
  tasks: new Map<string, unknown>(),
  invoke: vi.fn(),
  openTask: vi.fn(),
}))
vi.mock('../src/ipc', () => ({ ramu: { on: () => () => {} }, invoke: vi.fn(), invokeOn: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: host.invoke }) }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('@/components/project-icon', () => ({ ProjectIcon: () => null, ProjectTile: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    tasks: [...host.tasks.values()],
    projects: [
      { id: 'here', name: 'Ramu' },
      { id: 'other', name: 'Docs site' },
    ],
    ui: { activeTaskId: 'reader' },
    task: (id: string) => host.tasks.get(id),
    openTask: host.openTask,
  }),
}))

const { ThreadNotes } = await import('../src/views/agent/components/ThreadNotes')

const done = (taskId: string): ThreadNoteEvent => ({ kind: 'thread-done', taskId, title: `Thread ${taskId}` })
const thread = (id: string, more: Partial<Task> = {}) =>
  ({
    id,
    title: `Thread ${id}`,
    projectId: 'here',
    status: 'idle',
    executionState: 'idle',
    createdAt: 1,
    doneAt: 2,
    ...more,
  }) as Task
const seed = (...threads: Task[]) => threads.forEach((each) => host.tasks.set(each.id, each))
const draw = (...notes: ThreadNoteEvent[]) => createElement(ThreadNotes, { notes, memoryKey: 'run' })
const group = () => document.querySelector('[data-thread-notes]')!

beforeEach(() => {
  host.tasks.clear()
  seed(thread('reader'))
  host.openTask.mockReset()
  host.invoke.mockReset().mockImplementation(async (_method, id: string) => {
    host.tasks.set(id, thread(id, { doneAt: undefined }))
  })
})
afterEach(cleanup)

it('says what happened before the title, which opens the thread, with Undo beside it', async () => {
  seed(thread('a', { projectId: 'other' }))
  const { rerender } = render(draw(done('a')))
  const row = screen.getByRole('note', { name: 'Marked “Thread a” done.' })
  expect(row.textContent).toMatch(/^Marked done\s*·\s*Thread a/)
  // Another project than the one being read is named; the provider is not what the row is about.
  expect(row.querySelector('[data-thread-project]')?.textContent).toBe('Docs site')
  fireEvent.click(row.querySelector('[data-row-trigger]')!)
  expect(host.openTask).toHaveBeenCalledWith('a')
  fireEvent.click(screen.getByRole('button', { name: 'Undo: Thread a' }))
  await waitFor(() => expect(host.invoke).toHaveBeenCalledWith('tasks.done', 'a', false))
  rerender(draw(done('a')))
  expect(screen.getByRole('note').textContent).toContain('Kept open')
  expect(screen.queryByRole('button', { name: 'Undo: Thread a' })).toBeNull()
})

it('counts more in place as they arrive, and stays open once opened', () => {
  seed(thread('a'), thread('b'), thread('c', { projectId: 'other' }))
  const { rerender } = render(draw(done('a')))
  rerender(draw(done('a'), done('b')))
  const trigger = screen.getByRole('button', { name: /2 threads marked done/ })
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('button', { name: 'Undo all' })).toBeNull()
  fireEvent.click(trigger)
  const drawn = group()
  rerender(draw(done('a'), done('b'), done('c')))
  expect(group()).toBe(drawn)
  expect(screen.getByRole('button', { name: /3 threads marked done/ }).getAttribute('aria-expanded')).toBe('true')
  expect(document.querySelectorAll('[data-thread-note-row]')).toHaveLength(3)
})

it('says on the closed row that a thread in it failed', () => {
  seed(thread('a'), thread('b', { status: 'failed', executionState: 'failed', doneAt: undefined }))
  render(draw(done('a'), { ...done('b'), kind: 'thread-room-started' }))
  expect(group().getAttribute('aria-label')).toBe('1 thread started, 1 marked done, 1 failed')
})

it('undoes one, then all that still can be, and names the one that changed since', async () => {
  seed(thread('a'), thread('b'), thread('c'), thread('d'))
  const notes = ['a', 'b', 'c', 'd'].map(done)
  const { rerender } = render(draw(...notes))
  fireEvent.click(screen.getByRole('button', { name: /4 threads marked done/ }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Undo: Thread a' })))
  seed(thread('b', { status: 'archived' }))
  rerender(draw(...notes))
  host.invoke.mockClear()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Undo all' })))
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Undid 2.'))
  expect(host.invoke.mock.calls.map(([, id]) => id)).toEqual(['c', 'd'])
  expect(screen.getByRole('status').textContent).toBe('Undid 2. Changed since, so left as is: Thread b.')
})
