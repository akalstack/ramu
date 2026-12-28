import { expect, it } from 'vitest'
import {
  detailsGroups,
  detailsName,
  namesLine,
  showsSummaryBranch,
  startedNeedsYou,
  threadsOf,
} from '../src/chat/threadSummary'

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

it('orders the details by what it does now, what came of it, then where it works and what it runs on', () => {
  const rows = (project: boolean) => detailsGroups(project).flatMap((group): readonly string[] => group.rows)
  expect(rows(true)).toEqual([
    ...['state', 'needs-you', 'goal', 'progress', 'threads', 'agents'],
    ...['changes', 'pulls', 'results', 'routines'],
    ...['folder', 'context', 'instructions'],
    ...['agent', 'host', 'origin', 'sources'],
  ])
  expect(rows(false)).toEqual([
    ...['state', 'goal', 'progress'],
    ...['changes', 'commit', 'pull-request', 'results', 'threads', 'agents'],
    ...['place', 'instructions'],
    ...['agent', 'host', 'origin', 'sources', 'checkpoint'],
  ])
  expect([detailsName(true), detailsName(false)]).toEqual(['Project details', 'Thread details'])
})

it('says many names in one line, with how many more there are', () => {
  expect(namesLine([])).toBe('')
  expect(namesLine(['GitHub', 'Figma'])).toBe('GitHub, Figma')
  expect(namesLine(['GitHub', 'Figma', 'Linear', 'Slack', 'Skills'])).toBe('GitHub, Figma +3')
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
