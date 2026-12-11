import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  archivedByText,
  archivedRows,
  heldThreads,
  moreArchived,
  nextArchivedCursor,
  withArchivedPage,
} from '../src/runtime/archivedThreads.ts'
import { missingThread, shouldLookUpThread } from '../src/runtime/conversationOpen.ts'
import { paneThreads } from '../src/runtime/splitLayout.ts'

const task = (id, over = {}) => ({
  id,
  title: id,
  status: 'idle',
  createdAt: 1,
  lastActiveAt: 1,
  pinnedAt: null,
  ...over,
})
const archived = (id, archivedAt, over = {}) => task(id, { status: 'archived', archivedAt, ...over })

test('the phone holds no archived thread from the list but the ones it keeps open', () => {
  const tasks = [task('open'), archived('gone', 10), archived('on-screen', 20)]
  assert.deepEqual(
    heldThreads(tasks, []).map((entry) => entry.id),
    ['open'],
  )
  // Archived by an agent while it is open on the phone (or opened from a link): it stays, so it never reads as not found.
  assert.deepEqual(
    heldThreads(tasks, ['on-screen']).map((entry) => entry.id),
    ['open', 'on-screen'],
  )
})

test('an archived thread held because it is open is not listed beside an open thread', () => {
  const chats = [
    { ...task('a'), id: 'h:a', lastActiveAt: 2 },
    { ...archived('b', 5), id: 'h:b', lastActiveAt: 3 },
  ]
  assert.deepEqual(
    paneThreads(chats, 'h:a', 10).recent.map((entry) => entry.id),
    ['h:a'],
  )
})

test('archived threads from every host read as one list, newest archived first, a page at a time', () => {
  let pages = {}
  pages = withArchivedPage(pages, 'h1', { tasks: [archived('a', 30), archived('b', 10)], remaining: 1 }, true)
  pages = withArchivedPage(pages, 'h2', { tasks: [archived('c', 20)], remaining: 0 }, true)
  assert.deepEqual(
    archivedRows(pages).map((row) => row.key),
    ['h1:a', 'h2:c', 'h1:b'],
  )
  assert.equal(moreArchived(pages), true)
  // The next page starts after the oldest read on that host; a host with none left is not asked.
  assert.deepEqual(nextArchivedCursor(pages.h1), { archivedAt: 10, id: 'b' })
  assert.equal(nextArchivedCursor(pages.h2), null)
  pages = withArchivedPage(pages, 'h1', { tasks: [archived('b', 10), archived('d', 5)], remaining: 0 }, false)
  assert.deepEqual(
    archivedRows(pages).map((row) => row.key),
    ['h1:a', 'h2:c', 'h1:b', 'h1:d'],
  )
  assert.equal(moreArchived(pages), false)
  // A refresh replaces what was read.
  pages = withArchivedPage(pages, 'h1', { tasks: [archived('a', 30)], remaining: 0 }, true)
  assert.deepEqual(
    archivedRows(pages).map((row) => row.key),
    ['h1:a', 'h2:c'],
  )
})

test('rows unarchived or deleted a moment ago leave the list until their Undo brings them back', () => {
  const pages = withArchivedPage({}, 'h', { tasks: [archived('a', 2), archived('b', 1)], remaining: 0 }, true)
  assert.deepEqual(
    archivedRows(pages, new Set(['h:a'])).map((row) => row.key),
    ['h:b'],
  )
})

test('who archived a thread is named, by its current title when the phone holds the archiving thread', () => {
  const say = (text, values = {}) => text.replace('{0}', String(values[0]))
  const titles = { t1: 'Renamed helper' }
  const titleOf = (id) => titles[id]
  assert.equal(
    archivedByText({ kind: 'thread', taskId: 't1', title: 'Helper' }, titleOf, say),
    'Archived by Renamed helper',
  )
  assert.equal(archivedByText({ kind: 'thread', taskId: 't2', title: 'Gone' }, titleOf, say), 'Archived by Gone')
  assert.equal(archivedByText({ kind: 'person' }, titleOf, say), 'Archived by you')
  assert.equal(archivedByText({ kind: 'ramu' }, titleOf, say), 'Archived by Ramu')
  assert.equal(archivedByText(null, titleOf, say), 'Archived')
})

test('a thread the phone does not hold is read from its host before anything says it is gone', () => {
  // Asked only once the host answers and its list was read.
  assert.equal(shouldLookUpThread('online', 'read'), true)
  assert.equal(shouldLookUpThread('online', undefined), false)
  assert.equal(shouldLookUpThread('offline', 'read'), false)
  // While it is being read (an archived thread, opened after an agent archived it) the screen is loading.
  assert.equal(missingThread('online', 'read', null), 'loading')
  assert.equal(missingThread('online', 'read', 'reading'), 'loading')
  // Only a host that has no such thread makes it deleted.
  assert.equal(missingThread('online', 'read', 'deleted'), 'deleted')
  // An away host says so rather than calling the thread deleted.
  assert.equal(missingThread('offline', 'read', 'deleted'), 'offline')
})
