import { describe, expect, it } from 'vitest'
import { issueProgress, issuesByTracker, mergedIssueRows, type IssueList, type TrackedIssue } from '@ramu/shared/issues'
import { workTabsShown } from '@ramu/shared/types'

const issue = (url: string, updatedAt: number, projectId: string | null = null): TrackedIssue => ({
  id: url,
  tracker: 'github',
  key: url.split('/').at(-1)!,
  title: 'Issue',
  url,
  state: 'open',
  status: 'Open',
  assignedToMe: false,
  projectId,
  repoId: null,
  number: null,
  updatedAt,
  excerpt: '',
  threads: [],
  pullRequests: [],
})

const list = (issues: TrackedIssue[], projects: IssueList['projects'] = []): IssueList => ({
  available: true,
  trackers: [{ id: 'github', kind: 'github', name: 'GitHub' }],
  projects,
  issues,
  total: issues.length,
  errors: [],
})

describe('Work → Issues', () => {
  it('shows the Issues tab only once a tracker is connected, in the plan’s order', () => {
    expect(workTabsShown(false, 'work')).toEqual(['work', 'routines', 'pulls', 'artifacts'])
    expect(workTabsShown(true, 'work')).toEqual(['work', 'routines', 'issues', 'pulls', 'artifacts'])
    // Open on Issues as its last tracker goes: the tab stays until the person leaves it.
    expect(workTabsShown(false, 'issues')).toContain('issues')
  })

  it('lists each issue once across hosts, from the host with a project for it, newest first', () => {
    const rows = mergedIssueRows([
      { host: 'laptop', list: list([issue('https://x.test/1', 10), issue('https://x.test/2', 30)]) },
      {
        host: 'server',
        list: list([issue('https://x.test/1', 10, 'api'), issue('https://x.test/3', 20)], [{ id: 'api', name: 'api' }]),
      },
    ])
    expect(rows.map((row) => [row.issue.url, row.host, row.projectName])).toEqual([
      ['https://x.test/2', 'laptop', null],
      ['https://x.test/3', 'server', null],
      ['https://x.test/1', 'server', 'api'],
    ])
  })

  it('groups rows by tracker in the order each first appears', () => {
    const row = (tracker: string, url: string) => ({ issue: { ...issue(url, 0), tracker } })
    const groups = issuesByTracker([row('jira', 'a'), row('github', 'b'), row('jira', 'c')])
    expect(groups.map((group) => [group.tracker, group.rows.map((entry) => entry.issue.url)])).toEqual([
      ['jira', ['a', 'c']],
      ['github', ['b']],
    ])
  })

  it('reads how far along an issue is from its state and the tracker’s word', () => {
    expect(issueProgress({ state: 'open', status: 'In Progress' })).toBe('started')
    expect(issueProgress({ state: 'open', status: 'In review' })).toBe('started')
    expect(issueProgress({ state: 'open', status: 'Todo' })).toBe('todo')
    expect(issueProgress({ state: 'open', status: 'Backlog' })).toBe('todo')
    expect(issueProgress({ state: 'closed', status: 'In Progress' })).toBe('done')
  })
})
