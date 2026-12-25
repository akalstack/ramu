// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HostOverview } from '@ramu/shared/hostOverview'
import type { Task } from '@ramu/shared/types'

const host = vi.hoisted(() => ({ read: async (): Promise<unknown> => ({}) }))
vi.mock('../src/ipc', () => ({ ramu: { on: () => () => {}, invoke: () => host.read() } }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({ computers: [{ id: 'local', status: 'connected' }] }),
}))
vi.mock('../src/workspace/workspaceLifetime', () => ({
  onWorkspaceVisibility: () => () => {},
  workspaceVisible: () => true,
}))

import { queryClient } from '../src/dataQueries'
import { shareOverview, useHostOverviews, withoutFigures } from '../src/workspace/hostOverview'

const task = (id: string, snapshotAt: number, title = id) => ({ id, title, snapshotAt, lastActiveAt: 1 }) as Task
const overview = (at: number, title?: string, low = false): HostOverview => ({
  tasks: [task('a', at, title), task('b', at)],
  projects: [],
  agents: [],
  errors: [],
  // What the host has free is a little different at every read.
  resources: {
    memory: { totalBytes: 100, availableBytes: at } as never,
    low: low ? ({ freeBytes: 1 } as never) : null,
  },
})

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
})
afterEach(() => {
  queryClient.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('is drawn again only when the host says something new', async () => {
  let reads = 0
  let title = 'a'
  host.read = async () => overview(++reads, title)
  const drawn: (string | undefined)[] = []
  const Reader = () => {
    drawn.push(useHostOverviews(['local'])[0]?.data?.tasks[0]?.title)
    return null
  }
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Reader))))
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(drawn.at(-1)).toBe('a')
  const before = drawn.length
  // Four more reads, each stamped later and otherwise the same, and each growing old in between.
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  expect(reads).toBe(5)
  expect(drawn).toHaveLength(before)
  title = 'Renamed'
  await act(() => vi.advanceTimersByTimeAsync(15_100))
  expect(drawn.at(-1)).toBe('Renamed')
  await act(async () => root.unmount())
})

it('still tells its readers the host is low on memory, without the figures behind it', () => {
  const calm = withoutFigures(overview(1))
  expect(shareOverview(calm, withoutFigures(overview(2)))).toBe(calm)
  const low = shareOverview(calm, withoutFigures(overview(3, undefined, true)))
  expect(low.resources?.low).toEqual({ freeBytes: 1 })
})

it('keeps the threads that did not change when another one did', () => {
  const held = overview(1)
  const next = shareOverview(held, overview(2, 'Renamed'))
  expect(next.tasks[0]?.title).toBe('Renamed')
  expect(next.tasks[1]).toBe(held.tasks[1])
  expect(next.projects).toBe(held.projects)
  expect(shareOverview(held, overview(1))).toBe(held)
  expect(shareOverview(held, { ...overview(3), errors: ['refused'] }).errors).toEqual(['refused'])
})
