import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { deletedThreadText, findThread } from '../src/navigation/findThread'

const task = (id: string) => ({ id, title: id }) as Task

it('opens a thread the window holds without asking the host', async () => {
  const invoke = vi.fn()
  const store = { task: (id: string) => (id === 'held' ? task('held') : undefined), showTask: vi.fn() }
  expect(await findThread(store, invoke as never, 'held')).toBe(true)
  expect(invoke).not.toHaveBeenCalled()
})

it('reads an older finished thread from the host and lists it, so its link opens', async () => {
  const invoke = vi.fn(async () => [task('old')])
  const store = { task: () => undefined, showTask: vi.fn() }
  expect(await findThread(store, invoke as never, 'old')).toBe(true)
  // Only that thread is asked for, not the newest finished ones again.
  expect(invoke).toHaveBeenCalledWith('tasks.list', { recentDone: 0, keep: ['old'] })
  expect(store.showTask).toHaveBeenCalledWith(task('old'))
})

it('says a thread is gone only when the host does not have it either', async () => {
  const store = { task: () => undefined, showTask: vi.fn() }
  expect(await findThread(store, vi.fn(async () => []) as never, 'deleted')).toBe(false)
  expect(store.showTask).not.toHaveBeenCalled()
})

it('opens a thread an agent archived even when the window does not hold it, never saying it is gone', async () => {
  const archived = {
    ...task('archived'),
    status: 'archived',
    archivedBy: { kind: 'thread', taskId: 'lead', title: 'Lead' },
  }
  const store = { task: () => undefined, showTask: vi.fn() }
  expect(await findThread(store, vi.fn(async () => [archived]) as never, 'archived')).toBe(true)
  expect(store.showTask).toHaveBeenCalledWith(archived)
})

it('says a thread that is gone was deleted', () => {
  expect(deletedThreadText()).toBe('This thread was deleted.')
})
