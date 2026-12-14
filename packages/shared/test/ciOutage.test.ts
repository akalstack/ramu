import { describe, expect, it } from 'vitest'
import { CI_QUEUE_LIMIT, ciOutage, stallOf, type CiJob } from '../src/ciOutage'

const job = (change: Partial<CiJob>): CiJob => ({
  name: 'Check (macos-15)',
  status: 'completed',
  conclusion: 'failure',
  started: true,
  queuedAt: 0,
  ...change,
})

describe('telling a host outage from a failing run', () => {
  it('calls a job no runner took an outage', () => {
    expect(stallOf(job({ started: false }), 1)).toBe('no-runner')
    expect(
      stallOf(job({ message: 'The job was not acquired by Runner of type hosted even after multiple attempts' }), 1),
    ).toBe('no-runner')
    expect(stallOf(job({ message: 'runner_system_failure' }), 1)).toBe('no-runner')
    expect(stallOf(job({ conclusion: 'startup_failure' }), 1)).toBe('system')
  })

  it('calls a job stuck in the host’s queue an outage only past the limit', () => {
    const queued = job({ status: 'queued', conclusion: null, started: false, queuedAt: 0 })
    expect(stallOf(queued, CI_QUEUE_LIMIT)).toBeNull()
    expect(stallOf(queued, CI_QUEUE_LIMIT + 1)).toBe('queued')
  })

  it('treats a job that ran and failed as a real failure, even beside a stalled one', () => {
    expect(stallOf(job({}), 1)).toBeNull()
    expect(ciOutage([job({})], 1)).toBeNull()
    expect(ciOutage([job({}), job({ name: 'Check (ubuntu)', started: false })], 1)).toBeNull()
  })

  it('names the stalled jobs when nothing failed on its own work', () => {
    expect(ciOutage([job({ name: 'Check (ubuntu)', conclusion: 'success' }), job({ started: false })], 1)).toEqual({
      reason: 'no-runner',
      jobs: ['Check (macos-15)'],
    })
    expect(ciOutage([job({ status: 'running', conclusion: null })], 1)).toBeNull()
  })
})
