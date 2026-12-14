import { expect, it } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { archivedThreadsPage } from '@ramu/shared/archivedThreads'
import {
  archivedByText,
  archivedRowKey,
  archivedRows,
  moreArchived,
  nextArchivedCursor,
  withArchivedPage,
  type HostArchive,
} from '../src/work/archivedThreads'
import { searchableChats } from '../src/chat/chatSearch'
import { sidebarThreads } from '../src/sidebar/projects/threadLists'
import { chatThreadList } from '@ramu/shared/chat/threadFold'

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
const archived = (id: string, archivedAt: number, extra: Partial<Task> = {}) =>
  task(id, { status: 'archived', archivedAt, ...extra })

it('keeps archived threads out of the sidebar, chat threads and title search unless asked', () => {
  const tasks = [
    task('open'),
    task('done', { doneAt: 5 }),
    archived('gone', 9),
    archived('gone-done', 9, { doneAt: 3 }),
  ]
  const sidebar = sidebarThreads(tasks)
  expect([...sidebar.active, ...sidebar.done].map((entry) => entry.id)).toEqual(['open', 'done'])
  const nested = chatThreadList(tasks, {
    filtering: false,
    selected: null,
    doneOpen: true,
    moreLive: true,
    moreDone: true,
  })
  expect([...nested.live, ...nested.done].map((entry) => entry.id)).not.toContain('gone')
  expect(searchableChats(tasks).map((entry) => entry.id)).toEqual(['open', 'done'])
  expect(searchableChats(tasks, true).map((entry) => entry.id)).toEqual(['open', 'done', 'gone', 'gone-done'])
})

it('pages every host’s archived threads newest first and merges them into one list', () => {
  const mini = [archived('a', 50), archived('b', 40), archived('c', 30), task('live')]
  const studio = [archived('x', 45), archived('y', 20)]
  const first = archivedThreadsPage(mini, null, 2)
  let archives: Record<string, HostArchive> = {
    mini: withArchivedPage(undefined, { tasks: first.page, remaining: first.remaining }),
    studio: withArchivedPage(undefined, { tasks: studio, remaining: 0 }),
  }
  expect(archivedRows(archives).map((row) => `${row.host}:${row.task.id}`)).toEqual([
    'mini:a',
    'studio:x',
    'mini:b',
    'studio:y',
  ])
  expect(moreArchived(archives)).toBe(true)
  // The next page starts after the last one held, so nothing repeats or is skipped.
  const second = archivedThreadsPage(mini, nextArchivedCursor(archives.mini), 2)
  expect(second.page.map((entry) => entry.id)).toEqual(['c'])
  archives = { ...archives, mini: withArchivedPage(archives.mini, { tasks: second.page, remaining: second.remaining }) }
  expect(archives.mini!.tasks.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
  expect(moreArchived(archives)).toBe(false)
  expect(nextArchivedCursor(undefined)).toBeNull()
})

it('takes a row off the page at once when it is unarchived or deleted, and drops threads no longer archived', () => {
  const archives = { mini: { tasks: [archived('a', 2), archived('b', 1), task('back')], remaining: 0 } }
  expect(archivedRows(archives, new Set([archivedRowKey('mini', 'a')])).map((row) => row.task.id)).toEqual(['b'])
})

it('says who archived a thread: the thread by its current title, you, Ramu, or only that it is archived', () => {
  const titles = (id: string) => (id === 'lead' ? 'Lead renamed' : undefined)
  expect(archivedByText({ kind: 'thread', taskId: 'lead', title: 'Lead' }, titles)).toBe('Archived by Lead renamed')
  expect(archivedByText({ kind: 'thread', taskId: 'deleted', title: 'Old lead' }, titles)).toBe('Archived by Old lead')
  expect(archivedByText({ kind: 'person' }, titles)).toBe('Archived by you')
  expect(archivedByText({ kind: 'ramu' }, titles)).toBe('Archived by Ramu')
  expect(archivedByText(null, titles)).toBe('Archived')
})
