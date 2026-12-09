import { expect, it } from 'vitest'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import { workSections, sidebarThreads } from '../src/sidebar/projects/threadLists'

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

it('gathers idle chat app conversations under Chat apps, after the other sections', () => {
  const channel = { id: 'c1', name: 'WhatsApp' }
  const tasks = [
    task('idle'),
    task('chat', { projectId: NO_PROJECT, channel }),
    task('asking', { projectId: NO_PROJECT, channel, status: 'needs-input' }),
    // A thread a Can ask sender started in a project is ordinary work.
    task('in-project', { channel, lastActiveAt: 2 }),
  ]
  const result = sections(tasks)
  expect(Object.keys(result)).toEqual(['needs-you', 'idle', 'chat-apps'])
  expect(result['needs-you']).toEqual(['asking'])
  expect(result.idle).toEqual(['in-project', 'idle'])
  expect(result['chat-apps']).toEqual(['chat'])
  expect(Object.keys(sections([task('chat', { projectId: NO_PROJECT, channel })]))).toEqual(['chat-apps'])
})

it('returns reopened threads to active lists and supports old threads without doneAt', () => {
  const result = sidebarThreads([task('reopened', { doneAt: null }), task('legacy')])
  expect(result.active.map((entry) => entry.id)).toEqual(['reopened', 'legacy'])
  expect(result.done).toEqual([])
})

const sections = (tasks: Task[], options: Partial<Parameters<typeof workSections>[1]> = {}): Record<string, string[]> =>
  Object.fromEntries(
    workSections(tasks, { limit: 3, expanded: () => false, folded: () => false, ...options }).sections.map(
      (section) => [section.key, section.rows.map((row) => `${'-'.repeat(row.depth)}${row.thread.id}`)],
    ),
  )

it('lists every project’s open threads by state, pinned first, newest first in each', () => {
  const tasks = [
    task('idle-old', { lastActiveAt: 1 }),
    task('idle-new', { projectId: 'other', lastActiveAt: 9 }),
    task('asks', { status: 'needs-input', projectId: NO_PROJECT }),
    task('runs', { status: 'running' }),
    task('check', { status: 'ready-for-review' }),
    task('kept', { pinnedAt: 3, status: 'running' }),
  ]
  const result = workSections(tasks, { limit: 3, expanded: () => false, folded: () => false })
  expect(result.sections.map((section) => section.key)).toEqual(['pinned', 'needs-you', 'running', 'landing', 'idle'])
  expect(sections(tasks).idle).toEqual(['idle-new', 'idle-old'])
})

it('bounds Idle to its first threads until expanded, keeping the open thread in view', () => {
  const tasks = Array.from({ length: 6 }, (_, i) => task(`t${i}`, { lastActiveAt: 10 - i }))
  const capped = workSections(tasks, { limit: 3, expanded: () => false, folded: () => false, activeId: 't5' })
  expect(capped.sections[0]!.rows.map((row) => row.thread.id)).toEqual(['t0', 't1', 't2', 't5'])
  expect(capped.sections[0]!.hidden).toBe(2)
  expect(sections(tasks, { expanded: () => true }).idle).toHaveLength(6)
})

it('never caps Needs you or Running', () => {
  const tasks = Array.from({ length: 5 }, (_, i) => task(`w${i}`, { status: 'running' }))
  expect(sections(tasks).running).toHaveLength(5)
})

it('nests a thread under the thread that started it in the same state, and folds it away on request', () => {
  const origin = (taskId: string) => ({ groupId: 'g', taskId, title: null })
  const tasks = [
    task('parent', { lastActiveAt: 5 }),
    task('review', { lastActiveAt: 9, startedFrom: origin('parent') }),
    task('asks', { status: 'needs-input', startedFrom: origin('parent') }),
  ]
  expect(sections(tasks)).toEqual({ 'needs-you': ['asks'], idle: ['parent', '-review'] })
  expect(sections(tasks, { folded: (id) => id === 'parent' }).idle).toEqual(['parent'])
})

it('folds quiet routine runs into the newest and keeps runs that still have something to show', () => {
  const run = (id: string, lastActiveAt: number, extra: Partial<Task> = {}) =>
    task(id, { routineId: 'daily', lastActiveAt, ...extra })
  const tasks = [
    run('newest', 50),
    run('quiet', 40),
    run('waiting', 30, { status: 'needs-input' }),
    run('unread', 20),
    run('open', 10),
    task('person', { lastActiveAt: 5 }),
  ]
  const result = workSections(tasks, {
    limit: 10,
    expanded: () => false,
    folded: () => false,
    activeId: 'open',
    unread: new Set(['unread']),
  })
  expect(sections(tasks, { limit: 10, activeId: 'open', unread: new Set(['unread']) })).toEqual({
    'needs-you': ['waiting'],
    idle: ['newest', 'unread', 'open', 'person'],
  })
  expect(result.earlierRuns).toEqual({ newest: 1 })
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
