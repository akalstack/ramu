import { describe, expect, it } from 'vitest'
import { advanceCursor, firstCursor, startCursor, LIST_DEPTH } from '../src/listPages'
import { createLoadMore } from '../src/loadMore'
import {
  addPullRequestPages,
  cappedPullRequestLists,
  hasMorePullRequests,
  pullRequestPageRequests,
  readMorePullRequests,
  withMorePullRequests,
} from '../src/pullRequestPages'
import type { PullRequestSummary, RepositoryPullRequests } from '../src/types'

const row = (number: number, updatedAt: number) => ({ number, updatedAt })

describe('advanceCursor', () => {
  it('moves the boundary to the oldest row and starts a fresh query there', () => {
    const cursor = firstCursor('open', { rows: [row(3, 30), row(2, 20), row(1, 20)], next: 'x' }, 'updated')
    expect(cursor).toEqual({ state: 'open', before: 20, seen: [2, 1], delivered: 3, token: null })
  })

  it('skips rows delivered at the boundary and rows changed since, and keeps the rest', () => {
    const cursor = { state: 'open' as const, before: 20, seen: [2, 1], delivered: 3, token: null }
    const next = advanceCursor(
      cursor,
      { rows: [row(9, 99), row(2, 20), row(1, 20), row(4, 20), row(5, 10)], next: 'n' },
      'updated',
    )
    expect(next.rows.map((entry) => entry.number)).toEqual([4, 5])
    expect(next.cursor).toEqual({ state: 'open', before: 10, seen: [5], delivered: 5, token: null })
  })

  it('carries on with the host continuation when a page is only rows at the boundary, even all repeats', () => {
    const cursor = { state: 'open' as const, before: 20, seen: [1, 2], delivered: 2, token: null }
    const repeats = advanceCursor(cursor, { rows: [row(1, 20), row(2, 20)], next: 'p2' }, 'updated')
    expect(repeats.rows).toEqual([])
    expect(repeats.cursor).toEqual({ ...cursor, token: 'p2' })
    const more = advanceCursor(repeats.cursor!, { rows: [row(3, 20)], next: 'p3' }, 'updated')
    expect(more.rows.map((entry) => entry.number)).toEqual([3])
    expect(more.cursor).toMatchObject({ before: 20, seen: [1, 2, 3], token: 'p3', delivered: 3 })
  })

  it('ends when the host has nothing after the page', () => {
    expect(advanceCursor(startCursor('closed'), { rows: [row(1, 5)], next: null }, 'updated')).toEqual({
      rows: [row(1, 5)],
      cursor: null,
    })
  })

  it('tells rows apart by key where numbers repeat across repositories', () => {
    const rows = [
      { number: 1, updatedAt: 5, key: 'a#1' },
      { number: 1, updatedAt: 5, key: 'b#1' },
    ]
    const next = advanceCursor(startCursor('open'), { rows, next: 'n' }, 'updated')
    expect(next.rows).toHaveLength(2)
    expect(next.cursor?.seen).toEqual(['a#1', 'b#1'])
  })

  it('in native order keeps the host order and its continuation only', () => {
    const next = advanceCursor(startCursor('open'), { rows: [row(1, 5), row(2, 50), row(1, 5)], next: '2' }, 'native')
    expect(next.rows.map((entry) => entry.number)).toEqual([1, 2])
    expect(next.cursor).toMatchObject({ token: '2', delivered: 2, seen: [] })
  })

  it('stops at the depth Load more reads to', () => {
    const deep = { ...startCursor('open'), delivered: LIST_DEPTH - 1 }
    expect(advanceCursor(deep, { rows: [row(1, 1), row(2, 0)], next: 'n' }, 'updated').cursor).toBeNull()
  })
})

const pr = (number: number, state: PullRequestSummary['state'] = 'open') =>
  ({ number, url: `https://h/r/pull/${number}`, state, updatedAt: number }) as PullRequestSummary

const repo = (repoId: string, numbers: number[], more?: RepositoryPullRequests['more']): RepositoryPullRequests => ({
  projectId: 'p',
  projectName: 'P',
  repoId,
  repoName: repoId,
  availability: 'ready',
  viewer: 'ana',
  pullRequests: numbers.map((number) => pr(number)),
  threads: {},
  local: {},
  ...(more ? { more } : {}),
})

describe('pull request pages', () => {
  const cursor = { state: 'open' as const, before: 5, seen: [], delivered: 50, token: null }

  it('asks only for repositories whose list continues, and merges their pages after the first', async () => {
    const base = [repo('a', [9, 8], { open: cursor }), repo('b', [7])]
    expect(pullRequestPageRequests(base, 'open')).toEqual([{ repoId: 'a', cursor }])
    const asked: unknown[] = []
    const more = await readMorePullRequests(base, null, 'open', async (requests) => {
      asked.push(requests)
      return [{ repoId: 'a', pullRequests: [pr(8), pr(4)], threads: {}, local: {}, cursor: null }]
    })
    const merged = withMorePullRequests(base, more, 'open')
    expect(merged[0]!.pullRequests.map((entry) => entry.number)).toEqual([9, 8, 4])
    expect(merged[0]!.more).toEqual({})
    expect(hasMorePullRequests(merged, 'open')).toBe(false)
    // One that changed between two added pages is listed once.
    const again = addPullRequestPages(more, [
      { repoId: 'a', pullRequests: [pr(4), pr(3)], threads: {}, local: {}, cursor: null },
    ])
    expect(withMorePullRequests(base, again, 'open')[0]!.pullRequests.map((entry) => entry.number)).toEqual([
      9, 8, 4, 3,
    ])
    // Nothing more to read keeps what was added.
    expect(await readMorePullRequests(base, more, 'open', async () => [])).toBe(more)
    expect(asked).toHaveLength(1)
  })

  it('keeps the rows and cursor of a repository whose page failed, and throws when every one failed', async () => {
    const page = { repoId: 'a', pullRequests: [pr(4)], threads: {}, local: {}, cursor }
    const kept = addPullRequestPages({ a: page }, [{ ...page, pullRequests: [], error: 'HTTP 502' }])
    expect(kept.a).toMatchObject({ pullRequests: [pr(4)], cursor, error: 'HTTP 502' })
    await expect(
      readMorePullRequests([repo('a', [9], { open: cursor })], null, 'open', async () => [
        { ...page, pullRequests: [], error: 'The token lacks the repo scope.' },
      ]),
    ).rejects.toThrow('The token lacks the repo scope.')
  })

  it('names lists the host cannot page', () => {
    expect(cappedPullRequestLists([{ ...repo('a', []), capped: { closed: 30 } }], 'closed')).toEqual([
      { repoName: 'a', count: 30 },
    ])
  })
})

describe('createLoadMore', () => {
  it('adds pages and reads the same number again after a new first page', async () => {
    const reads: string[] = []
    const pager = createLoadMore<string, string[]>(async (base, extra) => {
      reads.push(base)
      return [...(extra ?? []), `${base}${(extra?.length ?? 0) + 1}`]
    })
    await pager.more('a')
    await pager.more('a')
    expect(pager.getState()).toMatchObject({ extra: ['a1', 'a2'], pages: 2, loading: false })
    await pager.rebase('a')
    expect(reads).toEqual(['a', 'a'])
    await pager.rebase('b')
    expect(pager.getState()).toMatchObject({ extra: ['b1', 'b2'], pages: 2 })
  })

  it('keeps what was shown when reading again fails, and names a failed Load more', async () => {
    let fail = false
    const pager = createLoadMore<string, number>(async (_base, extra) => {
      if (fail) throw new Error('offline')
      return (extra ?? 0) + 1
    })
    await pager.more('a')
    fail = true
    await pager.rebase('b')
    expect(pager.getState()).toMatchObject({ extra: 1, pages: 1, loading: false })
    await pager.more('b')
    expect(pager.getState()).toMatchObject({ extra: 1, error: 'offline', loading: false })
  })

  it('drops a page that lands after the list was reset', async () => {
    let release = () => {}
    const pager = createLoadMore<string, number>(
      () =>
        new Promise((resolve) => {
          release = () => resolve(1)
        }),
    )
    const running = pager.more('a')
    pager.reset()
    release()
    await running
    expect(pager.getState()).toEqual({ extra: null, pages: 0, loading: false, error: null })
  })
})
