// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WorkspaceApi } from '../src/workspace/workspace'

// The window's real store: a thread with a pull request in the repository it works in, and a chat with no project.
const pull = (number: number, repoId = 'r') => ({
  repoId,
  number,
  title: `Change ${number}`,
  url: `https://github.com/acme/web/pull/${number}`,
  state: 'open' as const,
  draft: false,
  stage: 'ready' as const,
})
const thread = (id: string, projectId: string, extra: object) => ({
  id,
  projectId,
  title: id,
  status: 'idle',
  createdAt: 1,
  lastActiveAt: 1,
  ...extra,
})
const answers: Record<string, unknown> = {
  'projects.list': [{ id: 'p1', name: 'web', root: '/code/web', createdAt: 0 }],
  'tasks.list': [
    thread('t1', 'p1', { pullRequest: { ...pull(7), others: [pull(8, 'elsewhere')] } }),
    thread('chat', '', { channel: 'app', pullRequest: pull(9) }),
  ],
  'tasks.bindings': [{ taskId: 't1', repoId: 'r', setupState: 'ready' }],
  'tasks.olderDone': { tasks: [], remaining: 0 },
  'ui.get': { workspace: { openTaskIds: ['t1'], activeTaskId: 't1', sidebar: 'projects' }, tasks: {} },
}
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/settings/hostPreferences', () => ({ useHostPreferences: () => ({ previewTabs: true }) }))
vi.mock('../src/models/modelSetsCache', () => ({ warmModelSets: () => Promise.resolve() }))
const showPullRequest = vi.fn()
vi.mock('../src/git/PullRequestsPage', () => ({ showPullRequest }))

let store: { current: WorkspaceApi }
let open: typeof import('../src/git/openThreadPullRequest')
const tabs = () => (store.current.taskUi['t1']?.views ?? []).filter((view) => view.kind === 'pull-request')

beforeEach(async () => {
  vi.resetModules()
  showPullRequest.mockReset()
  localStorage.clear()
  const invoke = vi.fn((method: string) => Promise.resolve(answers[method] ?? []))
  vi.stubGlobal('ramu', { hostId: 'local', invoke, invokeOn: vi.fn(), on: () => () => {} })
  const { WorkspaceProvider, useWorkspace } = await import('../src/workspace/workspace')
  open = await import('../src/git/openThreadPullRequest')
  let ready = false
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(WorkspaceProvider, {
      children: (loaded) => {
        ready = loaded
        return children
      },
    })
  store = renderHook(() => useWorkspace(), { wrapper }).result
  await waitFor(() => expect(ready).toBe(true))
  act(() => store.current.openTask('t1'))
  await waitFor(() => expect(store.current.bindings['t1']).toHaveLength(1))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens it as a tab of the thread, and a second press goes back to that tab', () => {
  act(() => open.openThreadPullRequest(store.current, 't1', pull(7)))
  const [tab] = tabs()
  expect(tab).toMatchObject({ number: 7, repoId: 'r' })
  expect(store.current.taskUi['t1']!.activeViewId).toBe(tab!.id)
  act(() => store.current.openView('t1', { kind: 'file', repoId: 'r', path: 'a.ts', preview: false }))
  act(() => open.openThreadPullRequestAt(store.current, 't1', pull(7).url))
  expect(tabs()).toHaveLength(1)
  expect(store.current.taskUi['t1']!.activeViewId).toBe(tab!.id)
  expect(store.current.ui).toMatchObject({ activeTaskId: 't1', sidebar: 'projects' })
  expect(showPullRequest).not.toHaveBeenCalled()
})

it('gives each of several pull requests its own tab, and reads a repository no project holds', () => {
  act(() => open.openThreadPullRequest(store.current, 't1', pull(7)))
  act(() => open.openThreadPullRequest(store.current, 't1', pull(10, 'outside:acme/web')))
  expect(tabs()).toHaveLength(2)
})

it('opens the page where the thread cannot read it: another repository, none, or a chat without one', () => {
  act(() => open.openThreadPullRequestAt(store.current, 't1', pull(8).url))
  expect(showPullRequest).toHaveBeenLastCalledWith(expect.anything(), pull(8).url, false)
  act(() => open.openThreadPullRequest(store.current, 't1', { ...pull(7, ''), state: 'merged' }))
  expect(showPullRequest).toHaveBeenLastCalledWith(expect.anything(), pull(7).url, true)
  act(() => open.openThreadPullRequest(store.current, 'chat', pull(9)))
  act(() => open.openThreadPullRequestAt(store.current, 't1', 'https://github.com/acme/web/pull/99'))
  expect(showPullRequest).toHaveBeenCalledTimes(4)
  expect(tabs()).toHaveLength(0)
})

it('takes a clicked link as a tab only for the thread on screen’s own pull request', () => {
  let taken = false
  act(() => void (taken = open.openShownThreadPullRequest(store.current, pull(9).url)))
  expect(taken).toBe(false)
  act(() => store.current.setSidebar('pulls'))
  act(() => void (taken = open.openShownThreadPullRequest(store.current, pull(7).url)))
  expect(taken).toBe(false)
  expect(tabs()).toHaveLength(0)
  act(() => store.current.setSidebar('projects'))
  act(() => void (taken = open.openShownThreadPullRequest(store.current, pull(7).url)))
  expect(taken).toBe(true)
  expect(tabs()).toHaveLength(1)
})
