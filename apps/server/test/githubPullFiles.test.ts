import { beforeEach, expect, it, vi } from 'vitest'
import {
  comment,
  pullRequestFiles,
  setFileViewed,
  submitReview,
  withdrawReview,
} from '../src/workspace/forge/githubPulls'
import { forgeRemoteOf, githubGraphql, githubRest } from '../src/workspace/forge/github'

vi.mock('../src/workspace/forge/github', async (load) => ({
  ...(await load<typeof import('../src/workspace/forge/github')>()),
  forgeRemoteOf: vi.fn(),
  githubRest: vi.fn(),
  githubGraphql: vi.fn(),
}))

beforeEach(() => {
  vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', protocol: 'https', owner: 'o', repo: 'r' })
})

it("lists a pull request's files with their patches, cutting a huge one and naming renames", async () => {
  vi.mocked(githubRest).mockResolvedValue([
    { filename: 'src/a.ts', status: 'modified', additions: 2, deletions: 1, patch: '@@ -1 +1,2 @@\n-a\n+b\n+c' },
    { filename: 'src/b.ts', previous_filename: 'src/old.ts', status: 'renamed', additions: 0, deletions: 0 },
    { filename: 'big.json', status: 'added', additions: 9000, deletions: 0, patch: `+${'x'.repeat(50_000)}` },
    { filename: 'odd', status: 'something-new', additions: 1, deletions: 0, patch: '+1' },
  ])
  const { files, more } = await pullRequestFiles('/repo', 'https://github.com/o/r/pull/7')
  expect(githubRest).toHaveBeenCalledWith('/repo', 'GET', '/repos/o/r/pulls/7/files?per_page=100')
  expect(more).toBe(false)
  expect(files[0]).toEqual({
    path: 'src/a.ts',
    status: 'modified',
    additions: 2,
    deletions: 1,
    patch: '@@ -1 +1,2 @@\n-a\n+b\n+c',
  })
  expect(files[1]).toMatchObject({ path: 'src/b.ts', previousPath: 'src/old.ts', status: 'renamed', patch: null })
  expect(files[2]).toMatchObject({ truncated: true })
  expect(files[2]!.patch).toHaveLength(40_000)
  expect(files[3]!.status).toBe('changed')
})

it('names the head the files were made for, asking for the files and the viewed ticks together', async () => {
  const sha = 'a'.repeat(40)
  const file = (filename: string, ref: string, status = 'modified') => ({
    filename,
    status,
    additions: 1,
    deletions: 0,
    contents_url: `https://api.github.com/repos/o/r/contents/${filename}?ref=${ref}`,
  })
  let answerFiles = (_files: unknown) => {}
  vi.mocked(githubRest).mockReturnValue(new Promise((resolve) => (answerFiles = resolve)) as never)
  vi.mocked(githubGraphql).mockClear()
  const reading = pullRequestFiles('/repo', 'https://github.com/o/r/pull/7')
  await vi.waitFor(() => expect(githubGraphql).toHaveBeenCalled())
  answerFiles([file('a.ts', sha), file('gone.ts', 'b'.repeat(40), 'removed')])
  expect((await reading).head).toBe(sha)
  vi.mocked(githubRest).mockResolvedValue([file('a.ts', sha), file('b.ts', 'b'.repeat(40))])
  expect((await pullRequestFiles('/repo', 'https://github.com/o/r/pull/7')).head).toBeUndefined()
})

it('says when there are more files than one page', async () => {
  vi.mocked(githubRest).mockResolvedValue(
    Array.from({ length: 100 }, (_, i) => ({ filename: `f${i}`, status: 'added', additions: 1, deletions: 0 })),
  )
  expect((await pullRequestFiles('/repo', 'https://github.com/o/r/pull/7')).more).toBe(true)
})

it('sends a comment on a block of lines with where the block starts, and a single line without it', async () => {
  vi.mocked(githubGraphql).mockResolvedValue({
    repository: { pullRequest: { number: 7, headRefOid: 'abc' } },
  } as never)
  vi.mocked(githubRest).mockResolvedValue(null)
  await submitReview('/repo', 'https://github.com/o/r/pull/7', {
    verdict: 'comment',
    body: '',
    comments: [
      { id: '1', path: 'a.ts', line: 12, startLine: 9, body: 'block' },
      { id: '2', path: 'a.ts', line: 20, body: 'one' },
    ],
  })
  const payload = vi.mocked(githubRest).mock.calls.at(-1)![3] as { comments: Record<string, unknown>[] }
  expect(payload.comments[0]).toMatchObject({ line: 12, start_line: 9, start_side: 'RIGHT', side: 'RIGHT' })
  expect(payload.comments[1]).not.toHaveProperty('start_line')
})

it('reads the repository the link names through the checkout, and refuses a link on another server', async () => {
  vi.mocked(githubRest).mockResolvedValue([])
  await pullRequestFiles('/repo', 'https://github.com/upstream/site/pull/3')
  expect(githubRest).toHaveBeenCalledWith('/repo', 'GET', '/repos/upstream/site/pulls/3/files?per_page=100')
  await expect(pullRequestFiles('/repo', 'https://ghe.example.com/o/r/pull/7')).rejects.toThrow('not on github.com')
})

it('withdraws every verdict of the account in one request', async () => {
  vi.mocked(githubGraphql).mockReset()
  vi.mocked(githubGraphql)
    .mockResolvedValueOnce({
      repository: {
        pullRequest: {
          reviews: {
            nodes: [
              { id: 'R1', state: 'APPROVED', viewerDidAuthor: true },
              { id: 'R2', state: 'COMMENTED', viewerDidAuthor: true },
              { id: 'R3', state: 'CHANGES_REQUESTED', viewerDidAuthor: true },
              { id: 'R4', state: 'APPROVED', viewerDidAuthor: false },
            ],
          },
        },
      },
    })
    .mockResolvedValueOnce({})
  await withdrawReview('/repo', 'https://github.com/o/r/pull/7')
  expect(githubGraphql).toHaveBeenCalledTimes(2)
  const [, mutation, variables] = vi.mocked(githubGraphql).mock.calls[1]!
  expect(mutation.match(/dismissPullRequestReview/g)).toHaveLength(2)
  expect(variables).toEqual({ id0: 'R1', id1: 'R3', message: 'Withdrawn by the reviewer.' })
})

it('posts a review and a conversation comment in one request each, with no read of the pull request first', async () => {
  vi.mocked(githubGraphql).mockReset()
  vi.mocked(githubRest).mockReset()
  vi.mocked(githubRest).mockResolvedValue({ node_id: 'IC_9' })
  await submitReview('/repo', 'https://github.com/o/r/pull/7', { verdict: 'approve', body: 'Looks good', comments: [] })
  expect(await comment('/repo', 'https://github.com/o/r/pull/7', 'Thanks')).toBe('IC_9')
  expect(githubGraphql).not.toHaveBeenCalled()
  expect(vi.mocked(githubRest).mock.calls.map((call) => call.slice(1, 3))).toEqual([
    ['POST', '/repos/o/r/pulls/7/reviews'],
    ['POST', '/repos/o/r/issues/7/comments'],
  ])
})

it('reads the account’s viewed ticks with the files, a file changed since it was marked reading as not viewed', async () => {
  vi.mocked(githubRest).mockResolvedValue([
    { filename: 'a.ts', status: 'modified', additions: 1, deletions: 0, patch: '+a' },
    { filename: 'b.ts', status: 'modified', additions: 1, deletions: 0, patch: '+b' },
    { filename: 'c.ts', status: 'modified', additions: 1, deletions: 0, patch: '+c' },
  ])
  vi.mocked(githubGraphql).mockResolvedValue({
    repository: {
      pullRequest: {
        files: {
          nodes: [
            { path: 'a.ts', viewerViewedState: 'VIEWED' },
            { path: 'b.ts', viewerViewedState: 'DISMISSED' },
            { path: 'c.ts', viewerViewedState: 'UNVIEWED' },
          ],
        },
      },
    },
  } as never)
  const { files } = await pullRequestFiles('/repo', 'https://github.com/o/r/pull/7')
  expect(files.map((file) => [file.path, file.viewed])).toEqual([
    ['a.ts', true],
    ['b.ts', false],
    ['c.ts', false],
  ])
  // A failed read of the ticks leaves them to Ramu, and the files still arrive.
  vi.mocked(githubGraphql).mockRejectedValue(new Error('HTTP 502'))
  const fallback = await pullRequestFiles('/repo', 'https://github.com/o/r/pull/7')
  expect(fallback.files.every((file) => file.viewed === undefined)).toBe(true)
})

it('marks and unmarks a file viewed on GitHub with its own mutations', async () => {
  const sent: { query: string; variables: Record<string, unknown> }[] = []
  vi.mocked(githubGraphql).mockImplementation(async (_cwd, query, variables) => {
    sent.push({ query, variables })
    return (query.startsWith('query') ? { repository: { pullRequest: { id: 'PR_7' } } } : {}) as never
  })
  await setFileViewed('/repo', 'https://github.com/o/r/pull/7', 'src/a.ts', true)
  await setFileViewed('/repo', 'https://github.com/o/r/pull/7', 'src/a.ts', false)
  const mutations = sent.filter((entry) => entry.query.startsWith('mutation'))
  expect(mutations[0]!.query).toContain('markFileAsViewed(')
  expect(mutations[1]!.query).toContain('unmarkFileAsViewed(')
  expect(mutations[0]!.variables).toEqual({ id: 'PR_7', path: 'src/a.ts' })
})
