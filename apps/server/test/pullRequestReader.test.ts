import { beforeEach, expect, it, vi } from 'vitest'
import type { ForgeCheck, PullRequestInfo } from '@ramu/shared/types'
import { PullRequestReader } from '../src/background/pullRequestReader'
import * as forge from '../src/workspace/forge'
import type { PullRequestTarget } from '../src/workspace/forge/adapter'

vi.mock('../src/workspace/forge', () => ({ pullRequestMarks: vi.fn(), pullRequestStatus: vi.fn() }))

const target = (n: number, cwd = '/a'): PullRequestTarget => ({ cwd, url: `https://github.com/acme/site/pull/${n}` })
let time: number, marks: Record<string, string | undefined>, checks: boolean, state: ForgeCheck['state']
let reader: PullRequestReader
const reads = () => vi.mocked(forge.pullRequestStatus).mock.calls.length
const round = async (targets: PullRequestTarget[]) => {
  await reader.look(targets)
  return Promise.all(targets.map(({ cwd, url }) => reader.status(cwd, url)))
}

beforeEach(() => {
  vi.resetAllMocks()
  time = 1_000_000
  marks = {}
  checks = true
  state = 'success'
  reader = new PullRequestReader(() => time)
  vi.mocked(forge.pullRequestMarks).mockImplementation(
    async (targets) =>
      new Map(targets.flatMap((one) => (marks[one.url] ? [[one, { mark: marks[one.url]!, checks }] as const] : []))),
  )
  vi.mocked(forge.pullRequestStatus).mockImplementation(async (_cwd, url) => ({
    availability: 'ready',
    pullRequest: { url, state: 'open', checks: [{ name: 'CI', state, url: null }] } as unknown as PullRequestInfo,
  }))
})

it('asks once for every caller that comes up together, and once for a pull request two of them follow', async () => {
  const [one, two] = [target(1), target(2)]
  await Promise.all([reader.look([one, two]), reader.look([{ ...one }])])
  expect(forge.pullRequestMarks).toHaveBeenCalledTimes(1)
  expect(vi.mocked(forge.pullRequestMarks).mock.calls[0]![0]).toHaveLength(2)
})

it('reads in full only what changed, and all of it now and then', async () => {
  const both = [target(1), target(2)]
  marks = { [both[0]!.url]: 'a', [both[1]!.url]: 'b' }
  const [first] = await round(both)
  expect(reads()).toBe(2)
  time += 30_000
  expect((await round(both))[0]).toBe(first)
  expect(reads()).toBe(2)
  marks[both[1]!.url] = 'b2'
  time += 30_000
  await round(both)
  expect(vi.mocked(forge.pullRequestStatus).mock.calls.at(-1)![1]).toBe(both[1]!.url)
  expect(reads()).toBe(3)
  for (let minute = 0; minute < 11; minute += 1) {
    time += 60_000
    await round(both)
  }
  expect(reads()).toBe(5)
})

it('reads one it could not ask about by itself, every time, and leaves the others alone', async () => {
  const both = [target(1), target(2)]
  marks = { [both[1]!.url]: 'b' }
  await round(both)
  time += 30_000
  await round(both)
  expect(vi.mocked(forge.pullRequestStatus).mock.calls.map((call) => call[1])).toEqual([
    both[0]!.url,
    both[1]!.url,
    both[0]!.url,
  ])
  vi.mocked(forge.pullRequestMarks).mockRejectedValue(new Error('refused'))
  time += 30_000
  await round(both)
  expect(reads()).toBe(5)
})

it('keeps reading running checks where the mark does not cover them, and finished ones less often', async () => {
  const one = [target(1)]
  marks = { [one[0]!.url]: 'a' }
  checks = false
  state = 'pending'
  await round(one)
  time += 30_000
  state = 'success'
  expect((await round(one))[0]!.pullRequest!.checks[0]!.state).toBe('success')
  expect(reads()).toBe(2)
  time += 60_000
  await round(one)
  expect(reads()).toBe(2)
  time += 2 * 60_000
  await round(one)
  expect(reads()).toBe(3)
})

it('does not keep a read that came back with parts missing, nor mix checkouts', async () => {
  const both = [target(1), target(1, '/b')]
  marks = { [both[0]!.url]: 'a' }
  vi.mocked(forge.pullRequestStatus).mockImplementationOnce(async () => ({
    availability: 'ready',
    pullRequest: { state: 'open', checks: [], problems: [{ what: 'checks' }] } as unknown as PullRequestInfo,
  }))
  await round(both)
  expect(reads()).toBe(2)
  time += 30_000
  await round(both)
  expect(reads()).toBe(3)
})
