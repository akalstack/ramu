import { expect, it } from 'vitest'
import { showsSummaryBranch, startedNeedsYou, SUMMARY_GROUPS, threadsOf } from '../src/chat/threadSummary'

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

it('orders the summary by what the thread does now, what came of it, then where it belongs', () => {
  expect(SUMMARY_GROUPS.flatMap((group) => group.rows)).toEqual([
    ...['agent', 'goal', 'progress', 'threads', 'origin', 'agents'],
    ...['changes', 'pull-request', 'commit', 'results'],
    ...['instructions', 'checkpoint', 'sources'],
    ...['folder', 'repositories', 'host'],
  ])
})

it('says when a thread it leads needs the person', () => {
  const led = (id: string, extra: object) => task(id, { startedFrom: { taskId: 'chat' }, createdAt: 1, ...extra })
  const working = led('working', { status: 'running' })
  expect(startedNeedsYou('chat', [task('other', { status: 'needs-input' }), working] as never)).toBe(false)
  expect(startedNeedsYou('chat', [working, led('asks', { status: 'needs-input' })] as never)).toBe(true)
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
