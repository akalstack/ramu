import { beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestCandidates } from '@ramu/shared/types'
import { openPullRequest, pullRequestCandidates, setUpPullRequest, updatePullRequest } from '../src/workspace/forge'
import { adapterFor } from '../src/workspace/forge/route'

vi.mock('../src/workspace/forge/route', () => {
  const adapterFor = vi.fn()
  return { adapterFor, adapterForLink: adapterFor, adapterForOrigin: vi.fn() }
})

const empty: PullRequestCandidates = {
  reviewers: [],
  assignees: null,
  labels: null,
  milestones: null,
  current: { reviewers: [], assignees: [], labels: [], milestone: null },
}
const adapter = {
  pullRequestCandidates: vi.fn(async () => empty),
  createPullRequest: vi.fn(async () => ({ url: 'https://x/pull/1', number: 1 })),
  requestReviews: vi.fn(async () => {}),
  updatePullRequest: vi.fn(async () => {}),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(adapterFor).mockResolvedValue(adapter as never)
})

it('asks the service once a minute per pull request, again when forced or after a change, and keeps no failure', async () => {
  await pullRequestCandidates('/a', 'https://x/pull/1')
  await pullRequestCandidates('/a', 'https://x/pull/1')
  expect(adapter.pullRequestCandidates).toHaveBeenCalledTimes(1)
  await pullRequestCandidates('/a', null)
  await pullRequestCandidates('/a', 'https://x/pull/1', true)
  expect(adapter.pullRequestCandidates).toHaveBeenCalledTimes(3)
  await updatePullRequest('/a', 'https://x/pull/1', { labels: { add: ['bug'], remove: [] } })
  await pullRequestCandidates('/a', 'https://x/pull/1')
  expect(adapter.pullRequestCandidates).toHaveBeenCalledTimes(4)
  adapter.pullRequestCandidates.mockRejectedValueOnce(new Error('offline'))
  await expect(pullRequestCandidates('/b', null)).rejects.toThrow('offline')
  await expect(pullRequestCandidates('/b', null)).resolves.toBe(empty)
})

it('opens the pull request first, then asks its reviewers and sets the rest, saying what was refused', async () => {
  adapter.updatePullRequest.mockRejectedValueOnce(new Error('Bitbucket has no labels.'))
  const input = {
    title: 'Search',
    body: '',
    base: 'main',
    draft: false,
    reviewers: ['ana'],
    labels: ['bug'],
    milestone: '3',
  }
  const opened = await openPullRequest('/a', input)
  const setupError = await setUpPullRequest('/a', opened.url, input)
  expect(adapter.createPullRequest).toHaveBeenCalledWith('/a', {
    title: 'Search',
    body: '',
    base: 'main',
    draft: false,
  })
  expect(adapter.requestReviews).toHaveBeenCalledWith('/a', 'https://x/pull/1', ['ana'])
  expect(adapter.updatePullRequest).toHaveBeenCalledWith('/a', 'https://x/pull/1', {
    labels: { add: ['bug'], remove: [] },
    milestone: '3',
  })
  expect(setupError).toBe('Bitbucket has no labels.')
  await setUpPullRequest('/a', opened.url, { title: 'Plain', body: '', base: 'main', draft: false })
  expect(adapter.requestReviews).toHaveBeenCalledTimes(1)
})
