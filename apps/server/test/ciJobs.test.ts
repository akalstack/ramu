import { describe, expect, it } from 'vitest'
import { ciOutage } from '@ramu/shared/ciOutage'
import { githubCiJob } from '../src/workspace/forge/github'
import { gitlabCiJob } from '../src/workspace/forge/gitlab'

describe('CI jobs as each host reports them', () => {
  it('reads a GitHub job no runner took as an outage, and one that ran and failed as a failure', () => {
    const notAcquired = githubCiJob(
      {
        id: 1,
        name: 'Check (macos-15)',
        status: 'completed',
        conclusion: 'failure',
        runner_id: null,
        steps: [],
        created_at: '2026-12-11T10:00:00Z',
      },
      'The job was not acquired by Runner of type hosted even after multiple attempts',
    )
    expect(notAcquired).toMatchObject({ status: 'completed', conclusion: 'failure', started: false })
    expect(ciOutage([notAcquired], Date.now())).toEqual({ reason: 'no-runner', jobs: ['Check (macos-15)'] })
    const failed = githubCiJob({
      id: 2,
      name: 'Check (ubuntu)',
      status: 'completed',
      conclusion: 'failure',
      runner_id: 7,
    })
    expect(failed.started).toBe(true)
    expect(ciOutage([failed], Date.now())).toBeNull()
    expect(githubCiJob({ id: 3, status: 'queued' })).toMatchObject({ name: '3', status: 'queued', conclusion: null })
  })

  it('reads GitLab’s runner failures and pending jobs', () => {
    const lost = gitlabCiJob({ id: 1, name: 'test', status: 'failed', failure_reason: 'runner_system_failure' })
    expect(lost).toMatchObject({ status: 'completed', conclusion: 'failure', started: false })
    expect(ciOutage([lost], Date.now())).toMatchObject({ reason: 'no-runner' })
    const real = gitlabCiJob({ id: 2, name: 'test', status: 'failed', started_at: '2026-12-11T10:00:00Z' })
    expect(ciOutage([real], Date.now())).toBeNull()
    expect(gitlabCiJob({ id: 3, name: 'build', status: 'pending' })).toMatchObject({ status: 'queued', started: false })
    expect(gitlabCiJob({ id: 4, name: 'deploy', status: 'canceled', started_at: 'x' })).toMatchObject({
      conclusion: 'cancelled',
    })
  })
})
