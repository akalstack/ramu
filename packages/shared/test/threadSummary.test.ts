import { expect, it } from 'vitest'
import { showsSummaryBranch, SUMMARY_GROUPS, threadSummary, threadsOf } from '../src/chat/threadSummary'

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
  expect(threadSummary('chat', [task('other')] as never)).toEqual({ needsYou: false, parts: [], threads: [] })
})

it('orders the summary by what the thread does now, what came of it, then where it belongs', () => {
  expect(SUMMARY_GROUPS.flatMap((group) => group.rows)).toEqual([
    ...['agent', 'goal', 'progress', 'agents'],
    ...['changes', 'pull-request', 'commit', 'results'],
    ...['instructions', 'threads', 'origin', 'checkpoint', 'sources'],
    ...['folder', 'repositories', 'host'],
  ])
})

it('lists the threads that need the person first, then those at work, and done ones last', () => {
  const led = (id: string, extra: object) => task(id, { startedFrom: { taskId: 'chat' }, createdAt: 1, ...extra })
  const { threads, parts } = threadSummary('chat', [
    led('done', { doneAt: 5 }),
    led('ended', { executionState: 'idle' }),
    led('working', { status: 'running' }),
    led('asks', { status: 'needs-input' }),
  ] as never)
  expect(threads.map((entry) => (entry.task as { id: string }).id)).toEqual(['asks', 'working', 'ended', 'done'])
  // Finished is not done: only a thread marked done counts there.
  expect(parts.map((part) => part.text)).toEqual(['{0} working', '1 needs you', '{0} finished', '{0} done'])
})

it('names a branch only when it has work on it or says something the title does not', () => {
  const quiet = { changed: false, pullRequest: false, title: 'Fix login' }
  expect(showsSummaryBranch({ ...quiet, branch: null })).toBe(false)
  expect(showsSummaryBranch({ ...quiet, branch: 'main' })).toBe(false)
  expect(showsSummaryBranch({ ...quiet, branch: 'ramu/fix-login' })).toBe(false)
  expect(showsSummaryBranch({ ...quiet, branch: 'release/1.4' })).toBe(true)
  expect(showsSummaryBranch({ ...quiet, branch: 'main', changed: true })).toBe(true)
  expect(showsSummaryBranch({ ...quiet, branch: 'main', pullRequest: true })).toBe(true)
})
