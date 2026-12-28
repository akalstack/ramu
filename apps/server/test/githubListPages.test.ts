import { beforeEach, expect, it, vi } from 'vitest'
import type { ListCursor } from '@ramu/shared/listPages'
import {
  listPullRequests,
  listPullRequestsAcross,
  onePullRequest,
  pullRequestPage,
} from '../src/workspace/forge/githubPulls'
import { forgeRemoteOf, githubAvailability, githubGraphql, githubRest } from '../src/workspace/forge/github'
import { githubRepositoryIssues } from '../src/workspace/forge/trackerIssues'

vi.mock('../src/workspace/forge/github', async (load) => ({
  ...(await load<typeof import('../src/workspace/forge/github')>()),
  forgeRemoteOf: vi.fn(),
  githubAvailability: vi.fn(),
  githubGraphql: vi.fn(),
  githubRest: vi.fn(),
}))

interface Row {
  number: number
  at: number
  state: 'OPEN' | 'CLOSED'
}

const BASE = Date.UTC(2026, 10, 1)
const iso = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, 'Z')

/**
 * GitHub's search over `rows` as the adapter asks it: `updated:<=` bounds it to the second, results come newest change
 * first, and `after` continues by offset, as GitHub's search cursors do.
 */
function search(rows: Row[], query: string, after: string | null, first: number) {
  const bound = /updated:<=(\S+)/.exec(query)?.[1]
  const state = query.includes('is:closed') ? 'CLOSED' : 'OPEN'
  const kind = query.includes('is:issue') ? 'issue' : 'pull'
  const matching = rows
    .filter((row) => row.state === state && (!bound || row.at <= Date.parse(bound)))
    .sort((x, y) => y.at - x.at || y.number - x.number)
  const offset = after ? Number(after) : 0
  const page = matching.slice(offset, offset + first)
  return {
    nodes: page.map((row) =>
      kind === 'issue'
        ? {
            number: row.number,
            title: `Issue ${row.number}`,
            url: `https://github.com/o/r/issues/${row.number}`,
            state: row.state,
            updatedAt: iso(row.at),
            repository: { nameWithOwner: 'o/r' },
            assignees: { nodes: [] },
          }
        : {
            number: row.number,
            title: `Pull ${row.number}`,
            url: `https://github.com/o/r/pull/${row.number}`,
            state: row.state,
            isDraft: false,
            baseRefName: 'main',
            headRefName: `b${row.number}`,
            updatedAt: iso(row.at),
            isCrossRepository: false,
            author: { login: 'ana' },
          },
    ),
    pageInfo: { hasNextPage: offset + first < matching.length, endCursor: String(offset + first) },
  }
}

let rows: Row[] = []
const queries: string[] = []

beforeEach(() => {
  queries.length = 0
  vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', protocol: 'https', owner: 'o', repo: 'r' })
  vi.mocked(githubAvailability).mockResolvedValue('ready')
  vi.mocked(githubRest).mockResolvedValue([])
  vi.mocked(githubGraphql).mockImplementation(
    async (_cwd: string, _query: string, variables: Record<string, unknown>) => {
      const review = { nodes: [] }
      if ('open' in variables) {
        queries.push(String(variables.open))
        return {
          viewer: { login: 'ana' },
          open: search(rows, String(variables.open), null, 50),
          ...(variables.withClosed ? { closed: search(rows, String(variables.closed), null, 30) } : {}),
          review,
        }
      }
      if ('rows' in variables) {
        queries.push(String(variables.rows))
        return {
          viewer: { login: 'ana' },
          rows: search(rows, String(variables.rows), (variables.after as string | null) ?? null, 50),
          review,
        }
      }
      queries.push(String(variables.query))
      return {
        viewer: { login: 'ana' },
        search: search(rows, String(variables.query), (variables.after as string | null) ?? null, 50),
      }
    },
  )
})

/** Every number Load more reaches from the first page, in order. */
async function readAll(state: 'open' | 'closed', between?: (page: number) => void) {
  const first = await listPullRequests('/repo', { includeClosed: state === 'closed' })
  const numbers = first.pullRequests.filter((pr) => (pr.state === 'open') === (state === 'open')).map((pr) => pr.number)
  let cursor: ListCursor | null = first.more?.[state] ?? null
  for (let page = 1; cursor; page++) {
    if (page > 50) throw new Error('Load more never ended')
    between?.(page)
    const next = await pullRequestPage('/repo', cursor)
    numbers.push(...next.pullRequests.map((pr) => pr.number))
    cursor = next.cursor
  }
  return numbers
}

it('reaches every open pull request past the first 50, once each, across a run of equal timestamps', async () => {
  // 130 pull requests; 70 of them (more than a page) share one second, straddling the first page's end.
  rows = Array.from({ length: 130 }, (_, index) => ({
    number: index + 1,
    at: index >= 30 && index < 100 ? BASE + 30_000 : BASE + index * 1_000,
    state: 'OPEN' as const,
  }))
  const numbers = await readAll('open')
  expect(numbers).toHaveLength(130)
  expect(new Set(numbers).size).toBe(130)
  // A page that moved the boundary starts a fresh search at it, to the second.
  expect(queries.some((query) => query.includes('updated:<=2026-11-01T00:00:30+00:00'))).toBe(true)
})

it('neither repeats nor skips when a listed pull request changes between pages', async () => {
  rows = Array.from({ length: 120 }, (_, index) => ({
    number: index + 1,
    at: BASE + index * 1_000,
    state: 'OPEN' as const,
  }))
  const numbers = await readAll('open', (page) => {
    // The newest of the first page is updated again: it moves to the top, which the first page already shows.
    if (page === 1) rows = rows.map((row) => (row.number === 120 ? { ...row, at: BASE + 1_000_000 } : row))
  })
  expect(numbers).toHaveLength(120)
  expect(new Set(numbers).size).toBe(120)
})

it('pages the merged and closed list on its own cursor', async () => {
  rows = [
    ...Array.from({ length: 10 }, (_, index) => ({
      number: index + 1,
      at: BASE + index * 1_000,
      state: 'OPEN' as const,
    })),
    ...Array.from({ length: 75 }, (_, index) => ({
      number: 100 + index,
      at: BASE + index * 500,
      state: 'CLOSED' as const,
    })),
  ]
  const first = await listPullRequests('/repo', { includeClosed: true })
  expect(first.more?.open).toBeUndefined()
  expect(first.more?.closed).toMatchObject({ state: 'closed', delivered: 30 })
  const numbers = await readAll('closed')
  expect(numbers).toHaveLength(75)
  expect(new Set(numbers).size).toBe(75)
})

it('gives no cursor when the first page holds the whole list', async () => {
  rows = Array.from({ length: 12 }, (_, index) => ({ number: index + 1, at: BASE + index, state: 'OPEN' as const }))
  const first = await listPullRequests('/repo', { includeClosed: false })
  expect(first.pullRequests).toHaveLength(12)
  expect(first.more).toBeUndefined()
})

it("reads a repository's issues past the first page for Work → Issues", async () => {
  rows = Array.from({ length: 80 }, (_, index) => ({
    number: index + 1,
    at: index < 60 && index >= 40 ? BASE : BASE + index * 1_000,
    state: 'OPEN' as const,
  }))
  const seen: number[] = []
  let read = await githubRepositoryIssues('/repo')
  for (let page = 0; read; page++) {
    if (page > 10) throw new Error('Never ended')
    seen.push(...read.issues.map((issue) => issue.number))
    read = read.cursor ? await githubRepositoryIssues('/repo', read.cursor) : null
  }
  expect(seen).toHaveLength(80)
  expect(new Set(seen).size).toBe(80)
})

it('batches multiple GitHub repositories into one cross-repository GraphQL search with boundary cursors', async () => {
  vi.mocked(githubGraphql).mockResolvedValueOnce({
    viewer: { login: 'ana' },
    open: {
      nodes: [
        {
          number: 11,
          title: 'Repo A PR',
          url: 'https://github.com/o/a/pull/11',
          state: 'OPEN',
          isDraft: false,
          baseRefName: 'main',
          headRefName: 'feat-a',
          updatedAt: iso(BASE + 2_000),
          isCrossRepository: false,
          author: { login: 'ana' },
          repository: { nameWithOwner: 'o/a' },
        },
        {
          number: 22,
          title: 'Repo B PR',
          url: 'https://github.com/o/b/pull/22',
          state: 'OPEN',
          isDraft: false,
          baseRefName: 'main',
          headRefName: 'feat-b',
          updatedAt: iso(BASE + 1_000),
          isCrossRepository: false,
          author: { login: 'bob' },
          repository: { nameWithOwner: 'o/b' },
        },
      ],
      pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
    },
    review: { nodes: [{ url: 'https://github.com/o/b/pull/22' }] },
  })
  const batched = await listPullRequestsAcross('/repo', ['o/a', 'o/b'], { includeClosed: false })
  expect(githubGraphql).toHaveBeenCalledTimes(1)
  expect(batched.get('o/a')?.pullRequests.map((pr) => pr.number)).toEqual([11])
  expect(batched.get('o/b')?.pullRequests.map((pr) => ({ n: pr.number, g: pr.group }))).toEqual([
    { n: 22, g: 'review' },
  ])
  expect(batched.get('o/a')?.more?.open).toMatchObject({ state: 'open', before: BASE + 1_000 })
  expect(batched.get('o/b')?.more?.open).toMatchObject({ state: 'open', before: BASE + 1_000, seen: [22] })
})

const waitingOnReview = (repo: string) => ({
  number: 1,
  title: `PR in ${repo}`,
  url: `https://github.com/${repo}/pull/1`,
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  headRefName: 'feature',
  updatedAt: iso(BASE),
  isCrossRepository: false,
  reviewDecision: 'REVIEW_REQUIRED',
  mergeStateStatus: 'BLOCKED',
  author: { login: 'ana' },
  repository: { nameWithOwner: repo },
})
const page = (...repos: string[]) => ({
  viewer: { login: 'ana' },
  open: { nodes: repos.map(waitingOnReview), pageInfo: { hasNextPage: false } },
  review: { nodes: [] },
})

it('shows the rows before the branch rules, and a later list does not wait for the rules again', async () => {
  vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', protocol: 'https', owner: 'rules', repo: 'one' })
  vi.mocked(githubGraphql).mockResolvedValue(page('rules/one') as never)
  let answerRules = (_rules: unknown) => {}
  vi.mocked(githubRest).mockReset()
  vi.mocked(githubRest).mockReturnValue(new Promise((resolve) => (answerRules = resolve)) as never)
  const rows = vi.fn()
  const listing = listPullRequests('/repo', { includeClosed: false, onRows: rows })
  await vi.waitFor(() => expect(rows).toHaveBeenCalledTimes(1))
  expect(rows.mock.calls[0]![0].pullRequests.map((pr: { number: number }) => pr.number)).toEqual([1])
  await vi.waitFor(() => expect(githubRest).toHaveBeenCalledTimes(1))
  answerRules([])
  await listing
  // Past the few minutes rules are kept: read again behind a list that is already here.
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60_000)
  vi.mocked(githubRest).mockReturnValue(new Promise(() => {}) as never)
  expect((await listPullRequests('/repo', { includeClosed: false })).pullRequests).toHaveLength(1)
  expect(githubRest).toHaveBeenCalledTimes(2)
  now.mockRestore()
})

it('reads the rules of every repository in a batch together', async () => {
  vi.mocked(githubGraphql).mockResolvedValue(page('batch/a', 'batch/b', 'batch/c') as never)
  vi.mocked(githubRest).mockReset()
  const answers: ((rules: unknown) => void)[] = []
  vi.mocked(githubRest).mockImplementation((() => new Promise((resolve) => answers.push(resolve))) as never)
  const listing = listPullRequestsAcross('/repo', ['batch/a', 'batch/b', 'batch/c'], { includeClosed: false })
  await vi.waitFor(() => expect(answers).toHaveLength(3))
  for (const answer of answers) answer([])
  expect([...(await listing).keys()]).toEqual(['batch/a', 'batch/b', 'batch/c'])
})

it('reads one pull request by its link, and tells none with that number from a repository it cannot see', async () => {
  const url = 'https://github.com/o/r/pull/7'
  const row = search([{ number: 7, at: BASE, state: 'CLOSED' }], 'is:pr is:closed', null, 1).nodes[0]
  const answer = vi.mocked(githubGraphql)
  answer.mockResolvedValueOnce({ viewer: { login: 'ana' }, repository: { pullRequest: row } })
  const found = await onePullRequest('/repo', url)
  expect(found).toMatchObject({ availability: 'ready', viewer: 'ana', pullRequests: [{ number: 7, state: 'closed' }] })
  answer.mockRejectedValueOnce(new Error('Could not resolve to a PullRequest with the number of 7.'))
  expect(await onePullRequest('/repo', url)).toMatchObject({ availability: 'ready', pullRequests: [] })
  answer.mockRejectedValueOnce(new Error("Could not resolve to a Repository with the name 'o/r'."))
  await expect(onePullRequest('/repo', url)).rejects.toThrow('Repository')
  answer.mockRejectedValueOnce(new Error('gh: HTTP 502'))
  await expect(onePullRequest('/repo', url)).rejects.toThrow('502')
  vi.mocked(githubAvailability).mockResolvedValueOnce('signed-out')
  expect(await onePullRequest('/repo', url)).toMatchObject({ availability: 'signed-out', pullRequests: [] })
})
