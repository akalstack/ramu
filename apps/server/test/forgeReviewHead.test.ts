import { beforeEach, expect, it, vi } from 'vitest'
import {
  STALE_REVIEW,
  forgetPullRequestStatus,
  mergeQueueRemoval,
  newCommits,
  pullRequestConflicts,
  pullRequestFiles,
  submitReview,
} from '../src/workspace/forge'
import { adapterFor } from '../src/workspace/forge/route'
import type { PullRequestInfo } from '@ramu/shared/types'

vi.mock('../src/workspace/forge/route', async (load) => {
  const adapterFor = vi.fn()
  return {
    ...(await load<typeof import('../src/workspace/forge/route')>()),
    adapterFor,
    adapterForLink: adapterFor,
  }
})
vi.mock('../src/workspace/git', async (load) => ({
  ...(await load<typeof import('../src/workspace/git')>()),
  currentBranch: vi.fn(async () => 'fix'),
}))

const URL = 'https://github.com/o/r/pull/7'
const pr = (head: string, extra: Partial<PullRequestInfo> = {}): PullRequestInfo => ({
  number: 7,
  title: 'Fix',
  url: URL,
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'fix',
  headCommit: head,
  reviewDecision: null,
  checks: [],
  ...extra,
})
let head: string
const order: string[] = []
const adapter = {
  pullRequestStatus: vi.fn(async () => {
    order.push('status')
    return { availability: 'ready' as const, pullRequest: pr(head) }
  }),
  pullRequestFiles: vi.fn(async () => {
    order.push('files')
    return { files: [], more: false }
  }),
  submitReview: vi.fn(async () => {}),
  commitsBetween: vi.fn(async () => 2),
}
beforeEach(() => {
  head = 'aaa1111'
  order.length = 0
  forgetPullRequestStatus()
  vi.clearAllMocks()
  vi.mocked(adapterFor).mockResolvedValue(adapter as never)
})

it('names the head the files were read at, read before the files so a push between can only look newer', async () => {
  expect(await pullRequestFiles('/repo', URL)).toEqual({ files: [], more: false, head: 'aaa1111' })
  expect(order).toEqual(['status', 'files'])
})

it('takes the head the files name themselves without asking for the status as well', async () => {
  const files = { files: [], more: false, head: 'ccc3333' }
  const naming = { ...adapter, filesNameHead: true, pullRequestFiles: vi.fn(async () => files) }
  vi.mocked(adapterFor).mockResolvedValue(naming as never)
  expect(await pullRequestFiles('/repo', URL)).toEqual(files)
  expect(adapter.pullRequestStatus).not.toHaveBeenCalled()
  // Files that name none, such as only removed ones, are read again after the head, so it is never newer than them.
  naming.pullRequestFiles.mockResolvedValue({ files: [], more: false } as never)
  expect(await pullRequestFiles('/repo', URL)).toEqual({ files: [], more: false, head: 'aaa1111' })
})

it('refuses a review of a head the pull request has moved past, and passes the head on otherwise', async () => {
  const review = { verdict: 'approve' as const, body: '', comments: [] }
  head = 'bbb2222'
  await expect(submitReview('/repo', URL, { ...review, head: 'aaa1111' })).rejects.toThrow(STALE_REVIEW)
  expect(adapter.submitReview).not.toHaveBeenCalled()
  await submitReview('/repo', URL, { ...review, head: 'bbb2222' })
  expect(adapter.submitReview).toHaveBeenCalledWith('/repo', URL, { ...review, head: 'bbb2222' })
  // An older phone names no head: nothing to compare.
  await submitReview('/repo', URL, review)
  expect(adapter.submitReview).toHaveBeenCalledTimes(2)
})

it('counts new commits where the service can, and says nothing where it cannot', async () => {
  expect(await newCommits('/repo', URL, 'aaa1111', 'aaa1111')).toBe(0)
  expect(await newCommits('/repo', URL, 'aaa1111', 'bbb2222')).toBe(2)
  adapter.commitsBetween.mockRejectedValueOnce(new Error('HTTP 404'))
  expect(await newCommits('/repo', URL, 'aaa1111', 'bbb2222')).toBeNull()
  vi.mocked(adapterFor).mockResolvedValue({ ...adapter, commitsBetween: undefined } as never)
  expect(await newCommits('/repo', URL, 'aaa1111', 'bbb2222')).toBeNull()
})

it('reads conflicts from the status where it says, and asks the service where it does not', async () => {
  const hasConflicts = vi.fn(async () => true)
  vi.mocked(adapterFor).mockResolvedValue({ ...adapter, hasConflicts } as never)
  expect(await pullRequestConflicts('/repo', pr('a', { mergeable: 'clean' }))).toBe(false)
  expect(await pullRequestConflicts('/repo', pr('a', { mergeable: 'conflicts' }))).toBe(true)
  expect(hasConflicts).not.toHaveBeenCalled()
  expect(await pullRequestConflicts('/repo', pr('a'))).toBe(true)
  vi.mocked(adapterFor).mockResolvedValue(adapter as never)
  expect(await pullRequestConflicts('/repo', pr('a'))).toBe(false)
  expect(await mergeQueueRemoval('/repo', URL)).toBeNull()
})
