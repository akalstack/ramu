import { beforeEach, expect, it, vi } from 'vitest'
import { pullRequestCandidates, searchPeople, updatePullRequest } from '../src/workspace/forge/githubPulls'
import { forgeRemoteOf, githubGraphql, githubRest } from '../src/workspace/forge/github'

vi.mock('../src/workspace/forge/github', async (load) => ({
  ...(await load<typeof import('../src/workspace/forge/github')>()),
  forgeRemoteOf: vi.fn(),
  githubGraphql: vi.fn(),
  githubRest: vi.fn(),
}))

const URL = 'https://github.com/o/r/pull/7'
const repository = {
  assignableUsers: {
    nodes: [
      { login: 'ana', name: 'Ana Lima', avatarUrl: 'https://x/a.png' },
      { login: 'bo', name: null },
      { login: 'me' },
    ],
  },
  labels: {
    nodes: [
      { name: 'bug', color: 'd73a4a', description: 'Broken' },
      { name: 'ui', color: 'aaaaaa' },
    ],
  },
  milestones: {
    nodes: [
      { number: 3, title: 'v1.2', dueOn: '2026-12-31T00:00:00Z' },
      { number: 4, title: 'Later' },
    ],
  },
}

beforeEach(() => {
  vi.mocked(githubGraphql).mockReset()
  vi.mocked(githubRest).mockReset()
  vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', protocol: 'https', owner: 'o', repo: 'r' })
})

it('puts GitHub’s suggested reviewers first, never the author, with labels, open milestones and what is chosen', async () => {
  vi.mocked(githubGraphql).mockResolvedValue({
    repository: {
      ...repository,
      pullRequest: {
        author: { login: 'me' },
        suggestedReviewers: [{ reviewer: { login: 'bo', name: 'Bo' } }],
        reviewRequests: { nodes: [{ requestedReviewer: { login: 'ana' } }, { requestedReviewer: {} }] },
        assignees: { nodes: [{ login: 'me' }] },
        labels: { nodes: [{ name: 'bug' }] },
        milestone: { number: 3 },
      },
    },
  })
  const found = await pullRequestCandidates('/repo', URL)
  expect(vi.mocked(githubGraphql).mock.calls[0]![2]).toEqual({ owner: 'o', repo: 'r', number: 7, open: true })
  expect(found.reviewers.map((person) => [person.login, !!person.suggested])).toEqual([
    ['bo', true],
    ['ana', false],
  ])
  expect(found.assignees?.map((person) => person.login)).toEqual(['ana', 'bo', 'me'])
  expect(found.labels?.[0]).toEqual({ name: 'bug', color: 'd73a4a', description: 'Broken' })
  expect(found.milestones).toEqual([
    { id: '3', title: 'v1.2', dueOn: Date.parse('2026-12-31T00:00:00Z') },
    { id: '4', title: 'Later' },
  ])
  // A team asked to review is left to its own list.
  expect(found.current).toEqual({ reviewers: ['ana'], assignees: ['me'], labels: ['bug'], milestone: '3' })
})

it('reads the repository alone for a pull request not opened yet', async () => {
  vi.mocked(githubGraphql).mockResolvedValue({ repository })
  const found = await pullRequestCandidates('/repo', null)
  expect(vi.mocked(githubGraphql).mock.calls[0]![2]).toEqual({ owner: 'o', repo: 'r', number: 0, open: false })
  expect(found.current).toEqual({ reviewers: [], assignees: [], labels: [], milestone: null })
  expect(found.reviewers).toHaveLength(3)
})

it('searches everyone who can be assigned by what was typed, past the first page, never the author', async () => {
  vi.mocked(githubGraphql).mockResolvedValue({
    repository: {
      assignableUsers: { nodes: [{ login: 'zed', name: 'Zed Ng', avatarUrl: 'https://x/z.png' }, { login: 'me' }] },
      pullRequest: { author: { login: 'me' } },
    },
  })
  expect(await searchPeople('/repo', URL, 'ze')).toEqual([
    { login: 'zed', name: 'Zed Ng', avatarUrl: 'https://x/z.png' },
  ])
  expect(vi.mocked(githubGraphql).mock.calls[0]![2]).toEqual({
    owner: 'o',
    repo: 'r',
    number: 7,
    open: true,
    query: 'ze',
  })
})

it('sets and clears a milestone on the pull request’s issue', async () => {
  vi.mocked(githubGraphql).mockResolvedValue({
    repository: { pullRequest: { id: 'PR_7', number: 7, headRefOid: 'abc' } },
  })
  await updatePullRequest('/repo', URL, { milestone: '3' })
  expect(githubRest).toHaveBeenLastCalledWith('/repo', 'PATCH', '/repos/o/r/issues/7', { milestone: 3 })
  await updatePullRequest('/repo', URL, { milestone: null })
  expect(githubRest).toHaveBeenLastCalledWith('/repo', 'PATCH', '/repos/o/r/issues/7', { milestone: null })
  await expect(updatePullRequest('/repo', URL, { milestone: 'x' })).rejects.toThrow('not a GitHub milestone')
})
