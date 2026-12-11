import { describe, expect, it } from 'vitest'
import {
  checkRule,
  checkStatusText,
  describeChecks,
  toggleTarget,
  watchesBranch,
  type CheckRepository,
} from '../src/checkTriggers'
import { forgeProblemText } from '../src/forgeScopes'

const repos: CheckRepository[] = [
  { repo: 'acme/app', host: 'github', defaultBranch: 'main' },
  { repo: 'acme/api', host: 'gitlab', defaultBranch: 'trunk' },
]

describe('the "Check failed" rule in the editors', () => {
  it('starts on every default branch and the person’s pull requests', () => {
    const rule = checkRule()
    expect(rule).toEqual({ kind: 'checks', targets: [], myPullRequests: true })
    expect(repos.every((entry) => watchesBranch(rule, entry.repo, null))).toBe(true)
    expect(describeChecks(rule)).toBe('When a check fails on the default branch or my pull requests')
  })

  it('spells out the other defaults when one is unticked, and goes back to empty when all are ticked again', () => {
    const one = toggleTarget(checkRule(), repos, { repo: 'acme/api', branch: null }, false)
    expect(one.targets).toEqual([{ repo: 'acme/app', branch: null }])
    expect(watchesBranch(one, 'acme/api', null)).toBe(false)
    expect(toggleTarget(one, repos, { repo: 'acme/api', branch: null }, true).targets).toEqual([])
    const named = toggleTarget({ ...one, myPullRequests: false }, repos, { repo: 'acme/app', branch: 'release' }, true)
    expect(named.targets).toEqual([
      { repo: 'acme/app', branch: null },
      { repo: 'acme/app', branch: 'release' },
    ])
    expect(describeChecks(toggleTarget(named, repos, { repo: 'acme/app', branch: null }, false))).toBe(
      'When a check fails on acme/app@release',
    )
  })

  it('says how the last look went, naming a missing permission', () => {
    const watching = [{ repo: 'acme/app', branch: 'main', host: 'github' as const }]
    expect(checkStatusText({ state: 'watching', at: 0, watching }, forgeProblemText)).toEqual({
      text: 'Watching CI on {0}.',
      values: { 0: 'acme/app@main' },
    })
    expect(
      checkStatusText(
        {
          state: 'missing-permission',
          at: 0,
          watching,
          problem: { kind: 'missing-permission', host: 'gitlab', scope: 'read_api', what: 'checks' },
        },
        forgeProblemText,
      ),
    ).toEqual({
      text: 'Your {host} token is missing {scope}',
      values: { host: 'GitLab', scope: 'read_api' },
      then: 'Ramu asks again in an hour or when you save the routine.',
    })
  })
})
