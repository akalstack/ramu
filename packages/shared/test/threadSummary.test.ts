import { expect, it } from 'vitest'
import { threadSummary, threadsOf } from '../src/chat/threadSummary'

const task = (id: string, extra: object = {}) => ({ id, status: 'idle' as const, ...extra })

it('counts the threads a chat started or follows, and theirs, leaving out archived and unrelated ones', () => {
  const tasks = [
    task('grandchild', { startedFrom: { taskId: 'started' } }),
    task('started', { startedFrom: { taskId: 'chat' } }),
    task('followed', { reportsTo: 'chat' }),
    task('gone', { reportsTo: 'chat', status: 'archived' }),
    task('other'),
  ]
  expect(
    threadsOf('chat', tasks)
      .map((entry) => entry.id)
      .sort(),
  ).toEqual(['followed', 'grandchild', 'started'])
})

it('says nothing when a thread leads none', () => {
  expect(threadSummary('chat', [task('other')] as never)).toEqual({ needsYou: false, parts: [], total: 0 })
})
