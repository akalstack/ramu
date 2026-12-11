import { describe, expect, it } from 'vitest'
import {
  CI_QUEUE_LIMIT,
  OUTAGE_RETRIES,
  ciOutage,
  outageBackoff,
  outageStep,
  stallOf,
  type CiJob,
} from '../src/ciOutage'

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

describe('retrying a run the host never ran', () => {
  it('retries with growing waits, then gives up for now', () => {
    const outage = { reason: 'no-runner' as const, jobs: ['a'] }
    expect(outageStep(null, 0)).toEqual({ kind: 'none' })
    expect(outageStep(outage, 0)).toEqual({ kind: 'retry', wait: 60_000, attempt: 1 })
    expect(outageStep(outage, 1)).toEqual({ kind: 'retry', wait: 120_000, attempt: 2 })
    expect(outageStep(outage, OUTAGE_RETRIES)).toEqual({ kind: 'give-up' })
    expect(outageBackoff(20)).toBe(10 * 60_000)
  })
})
