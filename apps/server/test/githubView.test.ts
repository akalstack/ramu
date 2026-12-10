import { beforeEach, expect, it, vi } from 'vitest'
import { forgeRemoteOf, githubGraphql } from '../src/workspace/forge/github'
import { pullRequestBody, pullRequestTimeline, reviewThreads } from '../src/workspace/forge/githubView'

// Only what the readers call, so the module's adapter registration (which also loads this reader) stays out of it.
vi.mock('../src/workspace/forge/github', () => ({
  ForgeError: class extends Error {},
  forgeRemoteOf: vi.fn(),
  githubAvailability: vi.fn(),
  githubGraphql: vi.fn(),
  githubRest: vi.fn(),
}))

const url = 'https://github.com/o/r/pull/5'
const page = (body: string) => ({
  repository: {
    pullRequest: {
      id: 'PR_1',
      body,
      author: { login: 'ana' },
      reviewRequests: { nodes: [] },
      reviewThreads: {
        pageInfo: { hasNextPage: false, endCursor: null },
        nodes: [
          {
            id: 'T1',
            isResolved: false,
            isOutdated: false,
            path: 'a.ts',
            line: 3,
            viewerCanResolve: true,
            comments: {
              nodes: [
                {
                  id: 'C1',
                  author: { login: 'bo', __typename: 'User' },
                  authorAssociation: 'MEMBER',
                  body: 'Rename',
                  createdAt: '2026-12-01T00:00:00Z',
                },
              ],
            },
          },
        ],
      },
      reviews: { nodes: [] },
      timelineItems: {
        nodes: [{ __typename: 'ReadyForReviewEvent', createdAt: '2026-12-01T00:00:00Z', actor: { login: 'ana' } }],
      },
    },
  },
})

beforeEach(() => {
  vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', protocol: 'https', owner: 'o', repo: 'r' })
  vi.mocked(githubGraphql).mockReset()
})

it("answers a page's threads, description and timeline, asked at once, with one request", async () => {
  vi.mocked(githubGraphql).mockResolvedValue(page('Fixes dates'))
  const [threads, body, timeline] = await Promise.all([
    reviewThreads('/repo', url),
    pullRequestBody('/repo', url),
    pullRequestTimeline('/repo', url),
  ])
  expect(githubGraphql).toHaveBeenCalledTimes(1)
  expect(threads.map((thread) => thread.id)).toEqual(['T1'])
  expect(body).toBe('Fixes dates')
  expect(timeline).toEqual([{ kind: 'ready', actor: 'ana', at: Date.parse('2026-12-01T00:00:00Z') }])
})

it('reads again once the shared request answered, so a read after a write is fresh', async () => {
  vi.mocked(githubGraphql).mockResolvedValueOnce(page('Before')).mockResolvedValueOnce(page('After'))
  expect(await pullRequestBody('/repo', url)).toBe('Before')
  expect(await pullRequestBody('/repo', url)).toBe('After')
  expect(githubGraphql).toHaveBeenCalledTimes(2)
})
