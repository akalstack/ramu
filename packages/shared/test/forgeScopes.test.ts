import { describe, expect, it } from 'vitest'
import {
  FORGE_FEATURE_TEXT,
  FORGE_SCOPES,
  featuresOf,
  forgeProblemText,
  forgeTokenPage,
  missingScopes,
  problemOf,
  scopeFor,
} from '../src/forgeScopes'
import { peopleFromRecent, pickProblem } from '../src/pullRequestPickers'
import type { ForgeProblem, PullRequestCandidates } from '../src/types'

describe('the scopes each service’s token needs', () => {
  it('lists every scope Ramu uses, the ones it cannot work without marked', () => {
    const scopes = (host: keyof typeof FORGE_SCOPES) => FORGE_SCOPES[host].map((entry) => entry.scope)
    expect(scopes('github')).toEqual(['repo', 'read:org', 'workflow'])
    expect(scopes('gitlab')).toEqual(['api'])
    expect(scopes('bitbucket')).toEqual([
      'read:user:bitbucket',
      'read:repository:bitbucket',
      'write:repository:bitbucket',
      'read:pullrequest:bitbucket',
      'write:pullrequest:bitbucket',
      'read:workspace:bitbucket',
      'read:pipeline:bitbucket',
      'write:pipeline:bitbucket',
      'read:issue:bitbucket',
    ])
    expect(scopes('azure')).toEqual([
      'Code (Read & write)',
      'Build (Read & execute)',
      'Project and Team (Read)',
      'Identity (Read)',
      'Work Items (Read)',
    ])
    expect(FORGE_SCOPES.bitbucket.filter((entry) => entry.required).map((entry) => entry.scope)).toEqual([
      'read:user:bitbucket',
      'read:repository:bitbucket',
      'read:pullrequest:bitbucket',
    ])
  })

  it('names the scope each list needs, and says what each scope is for', () => {
    expect(scopeFor('bitbucket', 'people')).toBe('read:workspace:bitbucket')
    expect(scopeFor('bitbucket', 'checks')).toBe('read:pipeline:bitbucket')
    expect(scopeFor('azure', 'people')).toBe('Project and Team (Read)')
    expect(scopeFor('gitlab', 'labels')).toBe('api')
    expect(scopeFor('github', 'teams')).toBe('read:org')
    expect(featuresOf('bitbucket', 'read:workspace:bitbucket')).toEqual(['people'])
    // Every feature a scope names has words to show.
    for (const entries of Object.values(FORGE_SCOPES))
      for (const entry of entries)
        for (const feature of entry.features) expect(FORGE_FEATURE_TEXT[feature]).toBeTruthy()
  })

  it('reports the scopes a token lacks, never all of them for a token that did not say', () => {
    expect(missingScopes('github', ['repo', 'gist'])).toEqual(['read:org', 'workflow'])
    expect(missingScopes('github', ['repo', 'admin:org', 'workflow'])).toEqual([])
    expect(missingScopes('gitlab', ['read_api'])).toEqual(['api'])
    expect(missingScopes('github', [])).toEqual([])
    expect(missingScopes('bitbucket', ['write:pullrequest:bitbucket', 'read:user:bitbucket'])).not.toContain(
      'read:pullrequest:bitbucket',
    )
  })

  it('links to where a new token is made', () => {
    expect(forgeTokenPage('bitbucket')).toContain('id.atlassian.com')
    expect(forgeTokenPage('gitlab', 'gitlab.example.com')).toContain('https://gitlab.example.com/')
    expect(forgeTokenPage('azure', 'acme')).toBe('https://dev.azure.com/acme/_usersSettings/tokens')
    expect(forgeTokenPage('azure')).toBeNull()
  })
})

const refused: ForgeProblem = {
  kind: 'missing-permission',
  host: 'bitbucket',
  scope: 'read:workspace:bitbucket',
  what: 'people',
  place: 'acme',
}
const failed: ForgeProblem = { kind: 'unavailable', host: 'bitbucket', what: 'default-reviewers' }

it('words a refused list by its workspace, and any other refusal by its scope', () => {
  expect(forgeProblemText(refused)).toEqual({
    title: 'Can’t list everyone in {place}: your {host} token is missing {scope}',
    values: { host: 'Bitbucket', scope: 'read:workspace:bitbucket', place: 'acme' },
  })
  expect(forgeProblemText({ ...refused, what: 'checks', scope: 'read:pipeline:bitbucket' }).title).toBe(
    'Your {host} token is missing {scope}',
  )
  expect(forgeProblemText(failed).title).toBe('Couldn’t load')
})

it('shows each picker the problem with its own lists, a missing permission before a failure', () => {
  const candidates: PullRequestCandidates = {
    reviewers: [],
    assignees: null,
    labels: null,
    milestones: null,
    current: { reviewers: [], assignees: [], labels: [], milestone: null },
    problems: [failed, refused],
    peopleFrom: 'recent-pull-requests',
  }
  expect(pickProblem('reviewers', candidates)).toBe(refused)
  expect(pickProblem('labels', candidates)).toBeNull()
  expect(peopleFromRecent('assignees', candidates)).toBe(true)
  expect(peopleFromRecent('labels', candidates)).toBe(false)
  expect(problemOf([failed, refused], 'default-reviewers')).toBe(failed)
  expect(problemOf(undefined, 'checks')).toBeNull()
})
