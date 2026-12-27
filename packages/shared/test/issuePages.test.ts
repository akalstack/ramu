import { expect, it, vi } from 'vitest'
import { issuePageFilter, issuePagesKey, issuePagesOf, type HeldIssues } from '../src/issuePages'
import type { IssueList, TrackedIssue } from '../src/issues'

const issue = (index: number, projectId: string | null = null) =>
  ({
    id: `https://t.test/${index}`,
    url: `https://t.test/${index}`,
    tracker: 'github',
    projectId,
    updatedAt: 10_000 - index,
  }) as TrackedIssue
const issues = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => issue(from + index))
const list = (part: Partial<IssueList>): IssueList => ({
  available: true,
  trackers: [],
  projects: [{ id: 'p1', name: 'api' }],
  issues: [],
  total: 0,
  errors: [],
  ...part,
})
const key = issuePagesKey([['a', { state: 'open' }]])

it('asks a host without cursors for a larger list, as far as it goes', async () => {
  const call = vi.fn(async (_host: string, method: string, ...args: unknown[]) => {
    if (method !== 'issues.list') throw new Error(`Unknown method: ${method}`)
    const { limit } = args[0] as { limit: number }
    return list({ issues: issues(0, limit), more: true })
  })
  const pages = issuePagesOf(call as never, key)
  const held: HeldIssues[] = [{ host: 'a', away: false, list: list({ issues: issues(0, 200), more: true }) }]
  expect(pages.view(held)).toMatchObject({ more: true })
  await pages.more()
  expect(pages.view(held).lists[0]!.list.issues).toHaveLength(400)
  for (let press = 0; press < 3; press++) await pages.more()
  expect(pages.view(held).lists[0]!.list.issues).toHaveLength(1_000)
  expect(pages.view(held).more).toBe(false)
  expect(call.mock.calls.every(([, method]) => method === 'issues.list')).toBe(true)
})

it('shows issues past where a host has read everything only once it reads on', async () => {
  const call = vi.fn(async () => ({ issues: issues(50, 100), next: null }))
  const pages = issuePagesOf(call as never, key)
  // 60 to 79 are known, and the host may hold others between them.
  const first = list({
    issues: [...issues(0, 50), ...issues(60, 80)],
    next: { at: 9_951, id: issue(49).id, cursor: 'c' },
  })
  const held: HeldIssues[] = [{ host: 'a', away: false, list: first }]
  expect(pages.view(held).lists[0]!.list.issues).toHaveLength(50)
  await pages.more()
  expect(pages.view(held).lists[0]!.list.issues.map((entry) => entry.id)).toEqual(
    issues(0, 100).map((entry) => entry.id),
  )
  expect(call).toHaveBeenCalledWith('a', 'issues.page', { state: 'open' }, 'c', 50)
})

it('asks each host with its own ids for a chosen project, and for work in no project under an identity', () => {
  const choice = { state: 'open' as const, tracker: '', project: 'api', inIdentity: null }
  expect(issuePageFilter(list({}), choice)).toEqual({ state: 'open', projects: ['p1'] })
  expect(issuePageFilter(list({}), { ...choice, project: '', inIdentity: () => false })).toEqual({
    state: 'open',
    projects: [],
    unfiled: true,
  })
  // A host that joins an unfiltered list does not start it again.
  expect(
    issuePagesKey([
      ['a', { state: 'open' }],
      ['b', { state: 'open' }],
    ]),
  ).toBe(key)
})
