import { describe, expect, it } from 'vitest'
import { issueBrief, issueStateOf, mentionsIssue } from '../src/issues'
import { splitHiddenContext } from '../src/chat/visibleMessage'
import { readRamuExtension, type ConnectorManifest } from '../src/connectors'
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

  it('lets a connector data source list issues only from objects rows', () => {
    const source = {
      id: 'tracker',
      label: 'Tracker',
      credential: 'token',
      request: { url: 'https://tracker.test/issues' },
      issues: { key: 'key', title: 'title', url: 'url' },
    }
    const credentials = [{ id: 'token', label: 'Token', env: 'TOKEN', kind: 'token' }]
    const read = (rows: unknown) =>
      readRamuExtension(
        {
          name: 'tracker',
          extensions: { 'dev.getramu': { credentials, dataSources: [{ ...source, rows }] } },
        } as ConnectorManifest,
        'plugin.json',
      ).problems
    expect(read({ shape: 'objects' })).toEqual([])
    expect(read({ shape: 'series', dates: 'd', values: 'v' })).toEqual([
      expect.objectContaining({ message: expect.stringContaining('objects shape') }),
    ])
  })
})
