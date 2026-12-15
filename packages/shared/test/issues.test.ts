import { describe, expect, it } from 'vitest'
import {
  issueBrief,
  issueSearchTerm,
  issueSearchUnsupported,
  issueStateOf,
  mentionsIssue,
  searchedIssueRows,
  type IssueRow,
} from '../src/issues'
import { splitHiddenContext } from '../src/chat/visibleMessage'
import { WORK_TABS } from '../src/types/ui'

const forge = { url: 'https://github.com/acme/api/issues/12', key: 'acme/api#12', number: 12 }
const tracker = { url: 'https://linear.test/acme/issue/ENG-4', key: 'ENG-4', number: null }

describe('issues', () => {
  it('orders Work’s tabs with Issues between Routines and Pull requests', () => {
    expect([...WORK_TABS]).toEqual(['work', 'routines', 'issues', 'pulls', 'artifacts'])
  })

  it('finds an issue by its address or tracker key as a whole word', () => {
    expect(mentionsIssue('See https://linear.test/acme/issue/ENG-4 please', tracker)).toBe(true)
    expect(mentionsIssue('eng-4: faster builds', tracker)).toBe(true)
    expect(mentionsIssue('feature/ENG-4-cache', tracker)).toBe(true)
    expect(mentionsIssue('ENG-42 something else', tracker)).toBe(false)
    expect(mentionsIssue('', tracker)).toBe(false)
  })

  it('counts a bare forge number only in the same repository', () => {
    expect(mentionsIssue('Fix #12', forge)).toBe(false)
    expect(mentionsIssue('Fix #12', forge, { sameRepository: true })).toBe(true)
    expect(mentionsIssue('Fix #123', forge, { sameRepository: true })).toBe(false)
    expect(mentionsIssue('fix/12-crash', forge, { sameRepository: true })).toBe(true)
    expect(mentionsIssue('issue-12', forge, { sameRepository: true })).toBe(true)
    expect(mentionsIssue('release-2012', forge, { sameRepository: true })).toBe(false)
  })

  it('reads a tracker’s status as open or closed', () => {
    expect(issueStateOf('In Progress')).toBe('open')
    expect(issueStateOf(' Done ')).toBe('closed')
    expect(issueStateOf('Shipped', ['shipped'])).toBe('closed')
  })

  it('briefs a thread with the issue as context the agent reads as data', () => {
    const { typed, hidden } = splitHiddenContext(
      issueBrief({ key: 'ENG-4', title: 'Faster builds', url: tracker.url, status: 'Todo', excerpt: 'Slow.' }),
    )
    expect(typed).toBe('Work on ENG-4: Faster builds')
    expect(hidden).toContain(`Issue: ${tracker.url}`)
    expect(hidden).toContain('Status: Todo')
    expect(hidden).toContain('Slow.')
  })
})

describe('searching issues', () => {
  const row = (key: string, title: string, updatedAt: number): IssueRow => ({
    host: 'mac',
    projectId: null,
    projectName: 'api',
    issue: {
      id: key,
      url: key,
      key,
      title,
      updatedAt,
      status: 'Open',
      excerpt: 'Seen on the login page.',
    } as IssueRow['issue'],
  })

  it('asks the trackers only for enough text, or a number', () => {
    expect(issueSearchTerm('  a ')).toBe('')
    expect(issueSearchTerm('7')).toBe('7')
    expect(issueSearchTerm('  login   crash ')).toBe('login crash')
  })

  it('joins what the trackers found with the loaded rows that match, each once and newest first', () => {
    const loaded = [row('acme/api#1', 'Crash on start', 3), row('acme/api#2', 'Docs', 2)]
    const found = [row('acme/api#1', 'Crash on start', 3), row('acme/api#9', 'Matched in a comment', 4)]
    expect(searchedIssueRows(loaded, found, 'crash').map((entry) => entry.issue.key)).toEqual([
      'acme/api#9',
      'acme/api#1',
    ])
    // A host that cannot search still matches on the key, title and description it loaded.
    expect(searchedIssueRows(loaded, [], 'LOGIN docs').map((entry) => entry.issue.key)).toEqual(['acme/api#2'])
    expect(searchedIssueRows(loaded, [], '#2').map((entry) => entry.issue.key)).toEqual(['acme/api#2'])
  })

  it('tells a host too old to search from one whose search failed', () => {
    expect(issueSearchUnsupported(new Error('Unknown method issues.search'))).toBe(true)
    expect(issueSearchUnsupported(new Error('rate limited'))).toBe(false)
  })
})
