import { beforeEach, describe, expect, it, vi } from 'vitest'
import { githubGraphql } from '../src/workspace/forge/github'
import { replyBatch } from '../src/workspace/forge/githubPulls'

// githubPulls and github import each other, so the GitHub API is replaced whole with what the reply path uses.
vi.mock('../src/workspace/forge/github', () => ({
  ForgeError: class extends Error {},
  githubAvailability: vi.fn(),
  githubRest: vi.fn(),
  githubGraphql: vi.fn(),
  forgeRemoteOf: vi.fn(async () => ({ origin: 'github.com', owner: 'o', repo: 'r' })),
}))

const URL = 'https://github.com/o/r/pull/7'

describe('GitHub sends several replies as one review', () => {
  const calls: string[] = []
  beforeEach(() => {
    calls.length = 0
    vi.mocked(githubGraphql).mockReset()
    vi.mocked(githubGraphql).mockImplementation(
      async (_cwd: string, query: string, variables?: Record<string, unknown>) => {
        const name =
          /(addPullRequestReviewThreadReply|addPullRequestReview|submitPullRequestReview|deletePullRequestReview|addComment|repository)/.exec(
            query,
          )![1]!
        calls.push(
          name === 'addPullRequestReviewThreadReply'
            ? `${name}:${String(variables?.id)}:${String(variables?.review ?? '')}`
            : name,
        )
        if (name === 'repository')
          return {
            repository: {
              pullRequest: {
                id: 'PR_1',
                author: { login: 'ana' },
                reviewRequests: { nodes: [] },
                reviewThreads: { nodes: [] },
                reviews: { nodes: [] },
              },
            },
          } as never
        if (name === 'addPullRequestReview')
          return { addPullRequestReview: { pullRequestReview: { id: 'REV' } } } as never
        if (name === 'addPullRequestReviewThreadReply')
          return { addPullRequestReviewThreadReply: { comment: { id: `R-${String(variables?.id)}` } } } as never
        return {} as never
      },
    )
  })

  it('puts inline replies in one pending review and submits it once', async () => {
    const ids = await replyBatch('/repo', URL, [
      { threadId: 'T1', body: 'a' },
      { threadId: 'T2', body: 'b' },
    ])
    expect(ids).toEqual(['R-T1', 'R-T2'])
    expect(calls).toEqual([
      'repository',
      'addPullRequestReview',
      'addPullRequestReviewThreadReply:T1:REV',
      'addPullRequestReviewThreadReply:T2:REV',
      'submitPullRequestReview',
    ])
  })

  it('deletes the pending review when a reply fails, so nothing half-sent stays', async () => {
    const original = vi.mocked(githubGraphql).getMockImplementation()!
    vi.mocked(githubGraphql).mockImplementation(async (cwd, query, variables) => {
      if (query.includes('addPullRequestReviewThreadReply') && variables?.id === 'T2') throw new Error('HTTP 502')
      return original(cwd, query, variables)
    })
    await expect(
      replyBatch('/repo', URL, [
        { threadId: 'T1', body: 'a' },
        { threadId: 'T2', body: 'b' },
      ]),
    ).rejects.toThrow('HTTP 502')
    expect(calls.at(-1)).toBe('deletePullRequestReview')
    expect(calls).not.toContain('submitPullRequestReview')
  })
})
