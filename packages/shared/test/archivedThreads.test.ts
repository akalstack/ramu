import { describe, expect, it } from 'vitest'
import { archivedByName, archivedCursor, archivedThreadsPage } from '../src/archivedThreads'

const archived = (id: string, archivedAt: number | null, title = id) => ({
  id,
  title,
  status: 'archived',
  archivedAt,
  createdAt: 1,
})
const tasks = [
  { id: 'open', title: 'open', status: 'idle', archivedAt: null, createdAt: 1 },
  archived('a1', 10),
  archived('a2', 30, 'Fix the sidebar'),
  archived('a3', 20),
  archived('a4', 20),
  // Archived before who and when was recorded: it goes by when it was made.
  archived('old', null),
]

describe('archived threads a page at a time', () => {
  it('reads only archived threads, newest first, and pages by cursor without skipping or repeating', () => {
    const first = archivedThreadsPage(tasks, null, 2)
    expect(first.page.map((task) => task.id)).toEqual(['a2', 'a3'])
    expect(first.remaining).toBe(3)
    const second = archivedThreadsPage(tasks, archivedCursor(first.page), 2)
    expect(second.page.map((task) => task.id)).toEqual(['a4', 'a1'])
    const third = archivedThreadsPage(tasks, archivedCursor([...first.page, ...second.page]), 2)
    expect(third).toEqual({ page: [expect.objectContaining({ id: 'old' })], remaining: 0 })
  })

  it('keeps only titles holding the query, ignoring case', () => {
    expect(archivedThreadsPage(tasks, null, 25, ' SIDEBAR ').page.map((task) => task.id)).toEqual(['a2'])
  })

  it('names who archived it by the archiving thread’s current title, or the one it had then', () => {
    const by = { kind: 'thread', taskId: 't', title: 'Then' } as const
    expect(archivedByName(by, () => 'Now')).toEqual({ kind: 'thread', taskId: 't', title: 'Now' })
    expect(archivedByName(by, () => undefined)).toMatchObject({ title: 'Then' })
    expect(archivedByName({ kind: 'person' }, () => undefined)).toEqual({ kind: 'person' })
    expect(archivedByName(null, () => undefined)).toEqual({ kind: 'unknown' })
  })
})
