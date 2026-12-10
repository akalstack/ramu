import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { GitStateChange, RepositoryBinding } from '@ramu/shared/types'

const host = vi.hoisted(() => {
  const listeners = new Set<(change: unknown) => void>()
  return {
    listeners,
    calls: [] as string[],
    on: (channel: string, listener: (change: unknown) => void) => {
      if (channel !== 'git:state') return () => {}
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    invoke: async (method: string) => {
      host.calls.push(method)
      return method === 'git.status' ? { entries: [] } : []
    },
  }
})
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: host.invoke }) }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: host.on }) }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => host.invoke }))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))

const { useReviewBranches } = await import('../src/changes/useReviewBranches')
const { useRepositoryData } = await import('../src/sidebar/scm/useRepositoryData')

const announce = (change: GitStateChange) => act(() => host.listeners.forEach((listener) => listener(change)))
/** Lets queued promises and React's updates run. */
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(10)))

// Just enough of a document for React DOM to mount a component that draws nothing.
const fakeDocument = { nodeType: 9, addEventListener() {}, removeEventListener() {} }
const container = {
  nodeType: 1,
  nodeName: 'DIV',
  tagName: 'DIV',
  ownerDocument: fakeDocument,
  addEventListener() {},
  removeEventListener() {},
}
let root: Root | null = null
function mount(render: () => void) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const Probe = () => {
    render()
    return null
  }
  act(() => {
    root = createRoot(container as unknown as Element)
    root.render(createElement(QueryClientProvider, { client: queries }, createElement(Probe)))
  })
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: fakeDocument, HTMLIFrameElement: class {} }))
  host.calls = []
  host.listeners.clear()
})
afterEach(() => {
  act(() => root?.unmount())
  root = null
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('reads review branches when a checkout’s branches change, without polling', async () => {
  mount(() => useReviewBranches('review', 'review', true))
  await settle()
  expect(host.calls).toEqual(['reviews.branches'])
  await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)))
  expect(host.calls).toEqual(['reviews.branches'])
  announce({ cwd: '/repo', revision: 1, parts: ['status', 'lineStats'] })
  await settle()
  expect(host.calls).toEqual(['reviews.branches'])
  announce({ cwd: '/repo', revision: 2, parts: ['branches'] })
  await settle()
  expect(host.calls).toEqual(['reviews.branches', 'reviews.branches'])
})

it('reads again only the parts of Source Control the host says changed, and rebuilds on an explicit refresh', async () => {
  const binding = { repoId: 'repo', cwd: '/repo' } as RepositoryBinding
  let data: ReturnType<typeof useRepositoryData> | undefined
  mount(() => {
    data = useRepositoryData('task', binding, () => {})
  })
  await settle()
  expect(host.calls.sort()).toEqual(['git.branches', 'git.history', 'git.stashes', 'git.status'])

  host.calls = []
  announce({ cwd: '/elsewhere', revision: 1, parts: ['status'] })
  announce({ cwd: '/repo', revision: 1, parts: ['status', 'lineStats'] })
  await settle()
  expect(host.calls).toEqual(['git.status'])

  host.calls = []
  await act(async () => {
    const refreshed = data!.refresh()
    await vi.advanceTimersByTimeAsync(10)
    await refreshed
  })
  expect(host.calls[0]).toBe('git.refreshState')
  expect(host.calls.slice(1).sort()).toEqual(['git.branches', 'git.history', 'git.stashes', 'git.status'])
})
