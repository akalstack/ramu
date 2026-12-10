import { expect, it } from 'vitest'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import { sidebarThreads } from '../src/sidebar/projects/threadLists'

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  title: id,
  projectId: 'project',
  status: 'idle',
  mode: 'current',
  workspaceId: null,
  createdAt: 1,
  lastActiveAt: 1,
  pinnedAt: null,
  ...extra,
})

it('gathers done threads from all projects, pinned threads and projectless threads in completion order', () => {
  const tasks = [
    task('active'),
    task('pinned', { pinnedAt: 10 }),
    task('done-project', { doneAt: 10 }),
    task('done-loose', { projectId: NO_PROJECT, doneAt: 30 }),
    task('done-pinned', { projectId: 'other', pinnedAt: 5, doneAt: 20 }),
    task('archived', { status: 'archived' }),
    task('archived-done', { status: 'archived', doneAt: 40 }),
  ]
  const result = sidebarThreads(tasks)
  expect(result.active.map((entry) => entry.id)).toEqual(['active', 'pinned'])
  expect(result.done.map((entry) => entry.id)).toEqual(['done-loose', 'done-pinned', 'done-project'])
  expect(tasks.map((entry) => entry.id)).toEqual([
    'active',
    'pinned',
    'done-project',
    'done-loose',
    'done-pinned',
    'archived',
    'archived-done',
  ])
})

it('returns reopened threads to active lists and supports old threads without doneAt', () => {
  const result = sidebarThreads([task('reopened', { doneAt: null }), task('legacy')])
  expect(result.active.map((entry) => entry.id)).toEqual(['reopened', 'legacy'])
  expect(result.done).toEqual([])
})

it('keeps a host tree key independent of which host is on screen', async () => {
  const { sidebarTreeKey } = await import('../src/sidebar/projects/threadLists')
  expect(sidebarTreeKey('own', 'own', 'project:p')).toBe('project:p')
  expect(sidebarTreeKey('mini', 'own', 'project:p')).toBe('host:mini:project:p')
})

it('reads a shared section as closed from its own key or any host namespace, and from nothing else', async () => {
  const { sharedSectionKeys } = await import('../src/sidebar/projects/threadLists')
  expect(sharedSectionKeys(['section:pinned', 'host:mini:section:chats'], 'section:done')).toEqual([])
  expect(sharedSectionKeys(['section:done', 'project:p'], 'section:done')).toEqual(['section:done'])
  expect(sharedSectionKeys(['host:mini:section:done', 'host:mini:host'], 'section:done')).toEqual([
    'host:mini:section:done',
  ])
})

it('keeps a thread that is still delivering with the open threads, even when it was marked done', () => {
  const result = sidebarThreads([
    task('delivering', { doneAt: 10, delivery: { position: 1, state: 'landing', step: 'checking' } }),
    task('in-line', { doneAt: 20, delivery: { position: 2, state: 'queued' } }),
    task('landed', { doneAt: 30, delivery: null }),
  ])
  expect(result.active.map((entry) => entry.id)).toEqual(['delivering', 'in-line'])
  expect(result.done.map((entry) => entry.id)).toEqual(['landed'])
})
