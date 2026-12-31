// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const URL_HERE = 'https://github.com/o/r/pull/7'
const row = (state = 'open', url = URL_HERE) => ({ url, number: 7, title: 'Change', state })
const list = (...pullRequests: object[]) => ({ availability: 'ready', viewer: 'me', pullRequests })
const later = () => {
  let resolve!: (value: unknown) => void
  let reject!: (error: unknown) => void
  const promise = new Promise((yes, no) => ([resolve, reject] = [yes, no]))
  return { promise, resolve, reject }
}

const answers: Record<string, () => Promise<unknown>> = {}
vi.mock('../src/git/hostQuery', () => ({
  queryInvokerFor: () => (method: string) => answers[method]!(),
}))

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
  vi.stubGlobal('ramu', { hostId: 'local', invoke: vi.fn(), on: () => () => {} })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The page's read, on what this device kept from an earlier look when `kept` is given. */
const open = async (kept?: object) => {
  const { queryClient, ipcQueryKeyOn } = await import('../src/dataQueries')
  const { usePullRequestRead } = await import('../src/git/usePullRequestRead')
  const key = ipcQueryKeyOn('local', 'forge.pullRequests', 't', 'r', false)
  if (kept) queryClient.setQueryData(key, kept, { updatedAt: 1 })
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)
  const { result } = renderHook(() => usePullRequestRead('local', 't', 'r', URL_HERE), { wrapper })
  return {
    result,
    kind: () => result.current.opening.kind,
    again: () => queryClient.invalidateQueries({ queryKey: key }),
  }
}

it('is loading, never not found, while an old kept list lacks it and the new read is slow', async () => {
  const slow = later()
  const alone = later()
  answers['forge.pullRequests'] = () => slow.promise as Promise<unknown>
  answers['forge.pullRequestByUrl'] = () => alone.promise as Promise<unknown>
  const page = await open(list(row('open', 'https://github.com/o/r/pull/1')))
  expect(page.kind()).toBe('loading')
  // Its own answer shows it at once: the list is still being read, and may never reach back to it.
  await act(async () => alone.resolve(list(row('merged'))))
  await waitFor(() => expect(page.kind()).toBe('shown'))
  await act(async () => slow.resolve(list()))
  expect(page.kind()).toBe('shown')
})

it('stays shown when it was merged between two reads, and when reading it again fails', async () => {
  answers['forge.pullRequests'] = async () => list(row())
  const alone = later()
  answers['forge.pullRequestByUrl'] = () => alone.promise as Promise<unknown>
  const page = await open()
  await waitFor(() => expect(page.kind()).toBe('shown'))
  answers['forge.pullRequests'] = async () => list()
  await act(async () => void (await page.again()))
  expect(page.kind()).toBe('shown')
  await act(async () => alone.reject(new Error('HTTP 502')))
  await waitFor(() =>
    expect(page.result.current.opening).toMatchObject({ kind: 'shown', failure: { message: 'HTTP 502' } }),
  )
  answers['forge.pullRequestByUrl'] = async () => list(row('merged'))
  await act(async () => void (await page.result.current.reread(true)))
  await waitFor(() =>
    expect(page.result.current.opening).toMatchObject({ kind: 'shown', failure: null, pr: { state: 'merged' } }),
  )
})

it('is not found once the service has none, and says a failure as one', async () => {
  answers['forge.pullRequests'] = async () => list()
  answers['forge.pullRequestByUrl'] = async () => list()
  const page = await open()
  await waitFor(() => expect(page.kind()).toBe('missing'))
  answers['forge.pullRequestByUrl'] = async () => {
    throw new Error('HTTP 404: not found with this account')
  }
  await act(async () => void (await page.result.current.reread(true)))
  await waitFor(() => expect(page.kind()).toBe('failed'))
})

it('goes on loading while a dropped connection is tried again', async () => {
  let tries = 0
  answers['forge.pullRequests'] = async () => list()
  answers['forge.pullRequestByUrl'] = async () => {
    if (++tries === 1) throw Object.assign(new Error('Connection lost'), { code: 'ECONNRESET' })
    return list(row())
  }
  const page = await open()
  await waitFor(() => expect(tries).toBe(1))
  expect(page.kind()).toBe('loading')
  await waitFor(() => expect(page.kind()).toBe('shown'), { timeout: 3_000 })
})

it('gives the lists around it what it just read, and never an answer older than theirs', async () => {
  const { queryClient, ipcQueryKeyOn } = await import('../src/dataQueries')
  const overview = ipcQueryKeyOn('local', 'forge.allPullRequests', false)
  const listed = [{ repoId: 'r', viewer: 'me', availability: 'ready', pullRequests: [row()], local: {} }]
  const now = { ...row(), requestedReviewers: ['noah'] }
  const asked = () =>
    queryClient.getQueryData<{ pullRequests: (typeof now)[] }[]>(overview)?.[0]?.pullRequests[0]?.requestedReviewers
  answers['forge.pullRequests'] = async () => list(now)
  queryClient.setQueryData(overview, listed, { updatedAt: 5 })
  const page = await open()
  await waitFor(() => expect(asked()).toEqual(['noah']))
  // One row is newer; the list is as old as it was, so its own next read is not put off.
  expect(queryClient.getQueryState(overview)?.dataUpdatedAt).toBe(5)
  queryClient.setQueryData(overview, listed, { updatedAt: Date.now() + 60_000 })
  answers['forge.pullRequests'] = async () => list({ ...now, requestedReviewers: ['noah', 'ana'] })
  await act(async () => void (await page.again()))
  expect(asked()).toBeUndefined()
})
