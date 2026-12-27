import { expect, it, vi } from 'vitest'
import { pullRequestOpening, readOnePullRequest, type OneRead } from '../src/pullRequestOpening'
import { throughDrops } from '../src/throughDrops'
import { readErrorKey } from '../src/pullRequestAccess'
import type { PullRequestList, PullRequestSummary } from '../src/types'

const URL_HERE = 'https://github.com/o/r/pull/7'
const pr = (url = URL_HERE) => ({ url, number: 7, title: 'Change', state: 'open' }) as PullRequestSummary
const list = (...pullRequests: PullRequestSummary[]): PullRequestList => ({
  availability: 'ready',
  viewer: 'me',
  pullRequests,
})
const read = (over: Partial<OneRead> = {}): OneRead => ({
  data: undefined,
  fresh: false,
  reading: false,
  error: null,
  ...over,
})

it('says there is none only once a new, finished answer from the service says so', () => {
  expect(pullRequestOpening(undefined, read()).kind).toBe('loading')
  expect(pullRequestOpening(undefined, read({ reading: true })).kind).toBe('loading')
  // Kept from before, or asked again now: neither is an answer yet.
  expect(pullRequestOpening(undefined, read({ data: list() })).kind).toBe('loading')
  expect(pullRequestOpening(undefined, read({ data: list(), fresh: true, reading: true })).kind).toBe('loading')
  expect(pullRequestOpening(undefined, read({ data: list(), fresh: true })).kind).toBe('missing')
  // It was shown, and is gone from the service.
  expect(pullRequestOpening(pr(), read({ data: list(), fresh: true })).kind).toBe('missing')
})

it('keeps a pull request already known while it is read again and when that fails', () => {
  expect(pullRequestOpening(pr(), read({ reading: true }))).toMatchObject({ kind: 'shown', failure: null })
  const failure = new Error('HTTP 502')
  expect(pullRequestOpening(pr(), read({ error: failure }))).toMatchObject({ kind: 'shown', failure })
})

it('tells a failure and a missing sign-in from a pull request that does not exist', () => {
  const failure = new Error('HTTP 404: not found with this account')
  expect(pullRequestOpening(undefined, read({ error: failure }))).toEqual({ kind: 'failed', failure })
  const signedOut: PullRequestList = { availability: 'signed-out', viewer: null, pullRequests: [] }
  expect(pullRequestOpening(undefined, read({ data: signedOut, fresh: true }))).toEqual({
    kind: 'unavailable',
    availability: 'signed-out',
  })
  expect(readErrorKey(failure)).toContain('cannot see this repository')
  expect(readErrorKey(new Error('Connection lost before the host answered.'))).toContain('Can’t reach the host')
  expect(readErrorKey(new Error('GitHub: HTTP 502'))).toContain('is having trouble')
})

it('reads again by itself when the connection drops, and takes any other failure as the answer', async () => {
  const wait = vi.fn(async () => {})
  const lost = Object.assign(new Error('Connection lost'), { code: 'ECONNRESET' })
  const drops = vi.fn().mockRejectedValueOnce(lost).mockRejectedValueOnce(lost).mockResolvedValue('here')
  expect(await throughDrops(drops, { wait })).toBe('here')
  expect(wait).toHaveBeenCalledTimes(2)

  const refused = vi.fn().mockRejectedValue(new Error('HTTP 403'))
  await expect(throughDrops(refused, { wait })).rejects.toThrow('403')
  expect(refused).toHaveBeenCalledTimes(1)

  const gone = vi.fn().mockRejectedValue(lost)
  await expect(throughDrops(gone, { wait })).rejects.toThrow('lost')
  expect(gone).toHaveBeenCalledTimes(5)
  // The page was left: nothing goes on asking.
  const left = vi.fn().mockRejectedValue(lost)
  await expect(throughDrops(left, { wait, live: () => false })).rejects.toThrow('lost')
  expect(left).toHaveBeenCalledTimes(1)
})

it('reads the whole list on a host from before one could be read alone', async () => {
  const whole = async () => list(pr('https://github.com/o/r/pull/1'), pr())
  const old = async () => {
    throw new Error('Unknown method forge.pullRequestByUrl')
  }
  expect((await readOnePullRequest(URL_HERE, old, whole)).pullRequests).toEqual([pr()])
  const failing = async () => {
    throw new Error('HTTP 502')
  }
  await expect(readOnePullRequest(URL_HERE, failing, whole)).rejects.toThrow('502')
})
