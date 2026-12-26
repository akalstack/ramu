import { describe, expect, it } from 'vitest'
import {
  boundedIssueDetail,
  ISSUE_COMMENTS,
  issueProgress,
  issueProjectWord,
  issuesByOwner,
  issueStatusWord,
  mergedIssueRows,
  type IssueDetail,
  type IssueList,
  type TrackedIssue,
} from '@ramu/shared/issues'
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

  it('groups rows assigned to the person first, then their repositories, then elsewhere, leaving out an empty group', () => {
    const row = (url: string, assignedToMe: boolean, projectId: string | null = null) => ({
      issue: { ...issue(url, 0), assignedToMe },
      projectId,
    })
    const groups = issuesByOwner([row('a', false), row('b', true), row('c', false), row('d', false, 'api')])
    expect(groups.map((group) => [group.group, group.rows.map((entry) => entry.issue.url)])).toEqual([
      ['yours', ['b']],
      ['repositories', ['d']],
      ['elsewhere', ['a', 'c']],
    ])
    expect(issuesByOwner([row('a', false)]).map((group) => group.group)).toEqual(['elsewhere'])
  })

  it('says an issue’s status and repository only where they add to its mark and key', () => {
    expect(issueStatusWord({ state: 'open', status: 'Open' })).toBe('')
    expect(issueStatusWord({ state: 'open', status: 'In Progress' })).toBe('In Progress')
    expect(issueProjectWord('akalstack/ramu#28', 'ramu')).toBe('')
    expect(issueProjectWord('acme/api#1', 'Backend')).toBe('Backend')
    expect(issueProjectWord('ENG-4', 'web')).toBe('web')
    expect(issueProjectWord('ENG-4', null)).toBe('')
  })

  it('holds the latest comments of an issue, oldest first, and says when there is more on the tracker', () => {
    const comments = Array.from({ length: ISSUE_COMMENTS + 5 }, (_, at) => ({
      id: String(at),
      author: null,
      body: 'x',
      at,
      url: null,
    })).reverse()
    const detail: IssueDetail = {
      body: 'Short',
      author: null,
      createdAt: 0,
      assignees: [],
      labels: [],
      milestone: null,
      priority: null,
      comments: comments.slice(0, 2),
      more: false,
    }
    expect(boundedIssueDetail(detail)).toMatchObject({ body: 'Short', more: false })
    const bounded = boundedIssueDetail({ ...detail, comments })
    expect(bounded.comments).toHaveLength(ISSUE_COMMENTS)
    expect([bounded.comments[0]!.at, bounded.comments.at(-1)!.at, bounded.more]).toEqual([5, ISSUE_COMMENTS + 4, true])
  })

  it('reads how far along an issue is from its state and the tracker’s word', () => {
    expect(issueProgress({ state: 'open', status: 'In Progress' })).toBe('started')
    expect(issueProgress({ state: 'open', status: 'In review' })).toBe('started')
    expect(issueProgress({ state: 'open', status: 'Todo' })).toBe('todo')
    expect(issueProgress({ state: 'open', status: 'Backlog' })).toBe('todo')
    expect(issueProgress({ state: 'closed', status: 'In Progress' })).toBe('done')
  })
})
