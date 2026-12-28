// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const URL = 'https://github.com/o/r/pull/7'
/** A host and its service: the head pushed, and the older one its kept list may still name. */
const host = vi.hoisted(() => ({
  pushed: 'a',
  listed: 'a',
  count: 2 as number | null,
  offline: false,
  patches: {} as Record<string, string>,
  others: [] as { path: string; status: 'modified'; additions: number; deletions: number; patch: string }[],
  viewed: new Set<string>(),
  files: null as null | (() => Promise<unknown>),
  calls: [] as unknown[][],
}))
const invoke = vi.hoisted(() => async (method: string, ...args: unknown[]) => {
  host.calls.push([method, ...args])
  if (method === 'forge.pullRequests')
    return {
      availability: 'ready',
      viewer: 'me',
      service: 'github',
      threads: {},
      pullRequests: [
        {
          number: 7,
          title: 'Fix',
          url: 'https://github.com/o/r/pull/7',
          state: 'open',
          draft: false,
          baseBranch: 'main',
          headBranch: 'fix',
          author: 'mona',
          fork: false,
          reviewDecision: null,
          checks: null,
          mergeable: 'clean',
          openThreads: 0,
          requestedReviewers: [],
          group: 'review',
          updatedAt: 1,
          headCommit: host.listed,
        },
      ],
    }
  if (method === 'forge.newCommits') return host.count
  if (method === 'forge.pullRequestFiles') {
    await new Promise((resolve) => setTimeout(resolve, 5))
    if (host.files) return host.files()
    // The host's kept list takes the head the files were read at.
    host.listed = host.pushed
    return {
      more: false,
      head: host.pushed,
      files: [
        { path: 'a.ts', status: 'modified', additions: 1, deletions: 0, patch: host.patches[host.pushed] },
        ...host.others,
      ],
    }
  }
  if (method === 'forge.reviewThreads') return []
  return null
})
const none = vi.hoisted(() => () => null)

vi.mock('../src/ipc', () => ({ invoke, ramu: { invoke }, bridge: {}, copyText: vi.fn() }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => invoke }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', isLocal: true, status: null, invoke }),
  useHostId: () => 'local',
  useHostConnection: () => ({ offline: host.offline, connecting: false, name: 'Studio' }),
}))
vi.mock('../src/workspace/workspace', () => ({
  projectCtx: (id: string) => `project:${id}`,
  useWorkspace: () => ({ tasks: [], projects: [], bindings: {} }),
  useHostRuntime: () => ({ on: () => () => {} }),
  onHostEvent: () => () => {},
}))
vi.mock('../src/workspace/addProject', () => ({ useAddProject: () => ({ busy: false }) }))
vi.mock('../src/workspace/TaskPane', () => ({
  errorText: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}))
vi.mock('../src/models/ModelSets', () => ({ useModelSets: () => ({ initialSettings: () => ({}) }) }))
vi.mock('../src/changes/useViewedFiles', () => ({
  useViewedFiles: () => ({ viewedMarks: host.viewed, markViewed() {} }),
}))
vi.mock('../src/editor/colorize', () => ({ useColorizedLines: () => null }))
vi.mock('../src/editor/FileIcon', () => ({ FileIcon: none }))
vi.mock('../src/lib/useNearViewport', () => ({ useNearViewport: () => [{ current: null }, true] }))
vi.mock('../src/git/PullRequestMarkdown', () => ({
  PullRequestMarkdown: ({ children }: { children: string }) => createElement('p', null, children),
}))
vi.mock('../src/git/PullRequestTimeline', () => ({ PullRequestTimeline: none }))
vi.mock('../src/git/PullRequestStack', () => ({ PullRequestStackStrip: none }))
vi.mock('../src/git/ReviewGuide', () => ({ ReviewGuidePanel: none }))
vi.mock('../src/git/PullRequestConversation', () => ({ PullRequestConversation: none, ReactionMenu: none }))
vi.mock('../src/git/PullRequestReadiness', () => ({ PullRequestReadiness: none }))
vi.mock('../src/git/PullRequestPickers', () => ({ PullRequestPeople: none }))
vi.mock('../src/git/PullRequestMerge', () => ({ MergeBlock: none, useMergeForm: () => ({}) }))
vi.mock('../src/git/PullRequestMergeWait', () => ({
  MergeWaitNotice: none,
  useMergeWait: () => ({ wait: null, holds: false }),
  useChecksRerun: () => ({ rerun: null }),
}))

import { viewedKey } from '@ramu/shared/review/viewed'
import { ipcQueryKeyOn, queryClient } from '../src/dataQueries'
import { changeKept } from '../src/lib/folds'
import * as view from '../src/git/PullRequestView'

const OLD = '@@ -1,2 +1,3 @@\n const a = 1\n+const b = 2\n const d = 4'
beforeEach(() => {
  Object.assign(host, {
    pushed: 'a',
    listed: 'a',
    count: 2,
    offline: false,
    files: null,
    calls: [],
    others: [],
    viewed: new Set(),
  })
  host.patches = { a: OLD, b: '@@ -1,2 +1,4 @@\n+// new\n const a = 1\n+const b = 2\n const d = 4' }
})
afterEach(() => {
  cleanup()
  queryClient.clear()
  // Unsent comments outlive the view.
  changeKept(`pull-request-pending:local:${URL}`, [], () => [])
  changeKept(`pull-request-comment:local:${URL}:a.ts`, null, () => null)
})

const View = Object.values(view).find((each) => typeof each === 'function') as typeof view.PullRequestView
const tree = () =>
  createElement(
    QueryClientProvider,
    { client: queryClient },
    createElement(View, {
      taskId: 't',
      view: { kind: 'pull-request', id: 'pr', repoId: 'r', url: URL, title: 'Fix' },
    } as never),
  )
const show = async () => {
  const shown = render(tree())
  fireEvent.click(await screen.findByRole('tab', { name: /Files changed/ }))
  await screen.findByText('const b = 2')
  return shown
}
/** The list's next look, a minute later, after a push. */
const push = async (head: string, listed = head) => {
  Object.assign(host, { pushed: head, listed })
  await act(() =>
    queryClient.refetchQueries({ queryKey: ipcQueryKeyOn('local', 'forge.pullRequests', 't', 'r', false) }),
  )
}
const reads = () => host.calls.filter(([method]) => method === 'forge.pullRequestFiles').length
const comment = async (line: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Comment on line ${line}` }), { detail: 0 })
  fireEvent.change(await screen.findByRole('textbox', { name: /comment/i }), { target: { value: 'Why two?' } })
}

it('offers commits pushed while the diff is open with their count, and Load shows them and clears the offer', async () => {
  await show()
  expect(screen.queryByRole('button', { name: 'Load' })).toBeNull()
  await push('b')
  await screen.findByText('2 new commits')
  expect(screen.queryByText('// new')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Load' }))
  await screen.findByText('// new')
  expect(screen.queryByRole('button', { name: 'Load' })).toBeNull()
})

it('offers nothing when the kept list is older than the files just read', async () => {
  Object.assign(host, { pushed: 'b', listed: 'a' })
  await show()
  expect(screen.queryByRole('button', { name: 'Load' })).toBeNull()
})

it('explains itself without a count after a force push', async () => {
  host.count = null
  await show()
  await push('b')
  await screen.findByText('Changed since you opened it')
})

it('keeps the diff when loading fails, says why and tries again; two presses load once', async () => {
  await show()
  await push('b')
  host.files = () => Promise.reject(new Error('HTTP 502'))
  fireEvent.click(await screen.findByRole('button', { name: 'Load' }))
  await screen.findByText('Could not load them: HTTP 502')
  expect(screen.getByText('const b = 2')).toBeTruthy()
  host.files = null
  const before = reads()
  const again = screen.getByRole('button', { name: 'Try again' })
  fireEvent.click(again)
  fireEvent.click(again)
  await screen.findByText('// new')
  expect(reads()).toBe(before + 1)
  expect(screen.queryByText(/Could not load them/)).toBeNull()
})

it('says the host is away, and does not offer what cannot work', async () => {
  const { rerender } = await show()
  await push('b')
  await screen.findByText('2 new commits')
  host.offline = true
  rerender(tree())
  await screen.findByText('Offline · you can load them once Studio is back')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Load' }).disabled).toBe(true)
})

it('moves pending comments and an open draft with their lines', async () => {
  await show()
  await comment('2')
  fireEvent.click(screen.getByRole('button', { name: /^Add to review/ }))
  await comment('3')
  await push('b')
  fireEvent.click(await screen.findByRole('button', { name: 'Load' }))
  await screen.findByText('// new')
  await waitFor(() => expect(screen.getAllByText('Line 3').length).toBeGreaterThan(0))
  expect(screen.getByDisplayValue('Why two?')).toBeTruthy()
  expect(screen.getAllByText('Line 4').length).toBeGreaterThan(0)
})

it('moves comments kept while another pull request was open, once the newer diff is read', async () => {
  const { unmount } = await show()
  await comment('2')
  fireEvent.click(screen.getByRole('button', { name: /^Add to review/ }))
  await waitFor(() => expect(screen.getAllByText('Line 2').length).toBeGreaterThan(0))
  unmount()
  queryClient.clear()
  Object.assign(host, { pushed: 'b', listed: 'b' })
  await show()
  await waitFor(() => expect(screen.getAllByText('Line 3').length).toBeGreaterThan(0))
  expect(screen.queryByText('Line 2')).toBeNull()
})

it('keeps a comment and a draft whose lines changed, and says so', async () => {
  host.patches.b = '@@ -1,2 +1,3 @@\n const a = 1\n+const b = 22\n const d = 4'
  await show()
  await comment('2')
  fireEvent.click(screen.getByRole('button', { name: /^Add to review/ }))
  await comment('2')
  await push('b')
  fireEvent.click(await screen.findByRole('button', { name: 'Load' }))
  await screen.findByText('const b = 22')
  await screen.findByText('The lines of 1 comment changed. It goes in your review’s summary.')
  await screen.findByText('The lines you were commenting on changed. Your text is kept: choose the lines again.')
  fireEvent.click(screen.getByRole('button', { name: 'Comment on line 3' }), { detail: 0 })
  expect(await screen.findByDisplayValue('Why two?')).toBeTruthy()
})

it('leaves the reader where they were: same place, same folds, and ticks only on files that did not change', async () => {
  const file = (path: string) => ({
    path,
    status: 'modified' as const,
    additions: 1,
    deletions: 0,
    patch: `@@ -1,1 +1,2 @@\n const x = 1\n+// in ${path}`,
  })
  host.others = [file('b.ts'), file('c.ts')]
  host.viewed = new Set([viewedKey({ ...file('a.ts'), patch: OLD }), viewedKey(file('b.ts'))])
  const { container } = await show()
  const section = (path: string) => container.querySelector<HTMLElement>(`[data-review-path="${path}"]`)!
  const ticked = (path: string) => section(path).querySelector('[role="checkbox"]')!.getAttribute('aria-checked')
  const fold = (path: string) => section(path).querySelector<HTMLElement>('[aria-expanded]')!
  expect(['a.ts', 'b.ts', 'c.ts'].map(ticked)).toEqual(['true', 'true', 'false'])
  fireEvent.click(fold('c.ts'))
  expect(fold('c.ts').getAttribute('aria-expanded')).toBe('false')
  const sections = ['a.ts', 'b.ts', 'c.ts'].map(section)
  const above: HTMLElement[] = []
  for (let node = sections[0]!.parentElement; node; node = node.parentElement) above.push(node)
  for (const node of above) node.scrollTop = 120
  const moved = vi.fn()
  const original = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = moved
  try {
    await push('b')
    fireEvent.click(await screen.findByRole('button', { name: 'Load' }))
    await screen.findByText('// new')
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  } finally {
    Element.prototype.scrollIntoView = original
  }
  // The same elements still on the page, in scrollers nothing moved.
  expect(sections.every((each, index) => each === section(['a.ts', 'b.ts', 'c.ts'][index]!))).toBe(true)
  expect(above.every((node) => node.isConnected && node.scrollTop === 120)).toBe(true)
  expect(moved).not.toHaveBeenCalled()
  expect(['a.ts', 'b.ts', 'c.ts'].map(ticked)).toEqual(['false', 'true', 'false'])
  expect(['a.ts', 'b.ts', 'c.ts'].map((path) => fold(path).getAttribute('aria-expanded'))).toEqual([
    'true',
    'true',
    'false',
  ])
})
