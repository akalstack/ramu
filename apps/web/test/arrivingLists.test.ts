import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestListsPart, RepositoryPullRequests } from '@ramu/shared/types'

const call = vi.fn()
vi.mock('../src/git/hostQuery', async (actual) => ({
  ...(await actual<typeof import('../src/git/hostQuery')>()),
  queryInvokerFor: () => call,
}))
beforeEach(() => vi.stubGlobal('window', { ramu: { hostId: 'local' } }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  call.mockReset()
})

const repo = (repoId: string, titles: string[], reading = false) =>
  ({
    repoId,
    availability: 'ready',
    pullRequests: titles.map((title) => ({ title })),
    ...(reading ? { reading: true } : {}),
  }) as unknown as RepositoryPullRequests

/** Starts a read whose second part waits to be answered. */
async function started() {
  const { queryClient } = await import('../src/dataQueries')
  const { readPullRequestLists } = await import('../src/git/arrivingLists')
  const queryKey = ['lists']
  let end = { resolve: (_part: PullRequestListsPart) => {}, reject: (_error: Error) => {} }
  call.mockImplementation(async (_method, _closed, _force, after) =>
    after === null
      ? { order: ['fast', 'slow'], repositories: [repo('fast', ['New']), repo('slow', [], true)], next: 'r:1' }
      : new Promise((resolve, reject) => (end = { resolve, reject })),
  )
  queryClient.setQueryData(queryKey, [repo('fast', ['Old']), repo('slow', ['Kept'])], { updatedAt: 1 })
  const reading = queryClient.fetchQuery({
    queryKey,
    queryFn: ({ signal }) => readPullRequestLists('studio', { queryKey, signal }, false, true),
    retry: false,
  })
  reading.catch(() => {})
  const shown = () =>
    queryClient
      .getQueryData<RepositoryPullRequests[]>(queryKey)!
      .map((entry) => [entry.pullRequests[0]?.title, entry.reading ?? false])
  await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2))
  return { queryClient, queryKey, reading, shown, end }
}

it('shows each repository as it answers over the kept rows, at the age they had until all are here', async () => {
  const { queryClient, queryKey, reading, shown, end } = await started()
  expect(shown()).toEqual([
    ['New', false],
    ['Kept', true],
  ])
  expect(queryClient.getQueryState(queryKey)).toMatchObject({ dataUpdatedAt: 1, fetchStatus: 'fetching' })
  end.resolve({ order: ['fast', 'slow'], repositories: [repo('slow', ['Now'])], next: null })
  await reading
  expect(shown()).toEqual([
    ['New', false],
    ['Now', false],
  ])
  // Only the first part asks the host to read again; the rest follow that read.
  expect(call.mock.calls.map(([, , force, after]) => [force, after])).toEqual([
    [true, null],
    [false, 'r:1'],
  ])
})

it('keeps what arrived when the rest fails or the read is stopped, no longer said to be on its way', async () => {
  const failed = await started()
  failed.end.reject(new Error('offline'))
  await expect(failed.reading).rejects.toThrow('offline')
  const settled = [
    ['New', false],
    ['Kept', false],
  ]
  expect(failed.shown()).toEqual(settled)
  call.mockClear()
  const stopped = await started()
  await stopped.queryClient.cancelQueries({ queryKey: stopped.queryKey })
  expect(stopped.shown()).toEqual(settled)
})
