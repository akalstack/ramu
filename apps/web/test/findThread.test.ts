import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { deletedOpenThreads, deletedThreadText, deletingHere, findThread } from '../src/navigation/findThread'
import { withPlaced } from '../src/workspace/workspaceModel'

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
    archivedBy: { kind: 'ramu' },
  }
  const store = { task: () => undefined, showTask: vi.fn() }
  expect(await findThread(store, vi.fn(async () => [archived]) as never, 'archived')).toBe(true)
  expect(store.showTask).toHaveBeenCalledWith(archived)
})

it('says a thread that is gone was deleted', () => {
  expect(deletedThreadText()).toBe('This thread was deleted.')
})

it('finds the threads open in tabs that the host deleted, keeping archived ones and other tabs open', () => {
  const held = [task('open'), task('deleted'), task('archived'), task('closed-deleted')]
  const listed = new Set(['open', 'archived'])
  expect(deletedOpenThreads(['open', 'deleted', 'archived', 'project:p'], held, listed)).toEqual([task('deleted')])
})

it('closes the tab of a thread this window deleted without saying so', () => {
  deletingHere('mine')
  expect(deletedOpenThreads(['mine'], [task('mine')], new Set())).toEqual([])
})

it('closes the tab of an archived thread that cleanup removed without a notice', () => {
  const archived = { ...task('old'), status: 'archived' } as Task
  expect(deletedOpenThreads(['old'], [archived], new Set())).toEqual([])
})

it('keeps a thread just started through a list read that began before it, and lets a later one take it away', () => {
  const [started, other, gone] = [task('started'), task('other'), task('gone')]
  const early = [other]
  expect(withPlaced([started, other, gone], early, new Set(['started']))).toEqual([started, other])
  expect(withPlaced([started, other], early, new Set())).toBe(early)
  // One the list has is taken from the list.
  const listed = [task('started'), other]
  expect(withPlaced([started, other], listed, new Set(['started']))).toBe(listed)
})
