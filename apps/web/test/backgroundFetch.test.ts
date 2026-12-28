// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { withGitBusy } from '../src/git/gitBusy'

const state = vi.hoisted(() => ({
  ws: {} as Record<string, unknown>,
  autoPull: true,
  calls: [] as unknown[][],
}))
const invoke = vi.hoisted(() => async (...call: unknown[]) => {
  state.calls.push(call)
  return true
})
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac', invoke }) }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => state.ws }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: { autoPull: state.autoPull } }),
}))
import { BackgroundFetch } from '../src/git/BackgroundFetch'

const bindings = [
  { repoId: 'folder', folderOnly: true, setupState: 'ready' },
  { repoId: 'web', setupState: 'ready' },
  { repoId: 'api', setupState: 'ready' },
]
const workspace = (more: Record<string, unknown> = {}) => ({
  ui: { activeTaskId: 't' },
  taskUi: { t: { views: [{ id: 'v', kind: 'agent' }], activeViewId: 'v' } },
  bindings: { t: bindings },
  binding: (_: string, repoId: string) => bindings.find((entry) => entry.repoId === repoId),
  dirty: {},
  ...more,
})
const show = (paused = false) => createElement(BackgroundFetch, { paused })
const minute = () => act(() => vi.advanceTimersByTimeAsync(60_000))
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  state.ws = workspace()
  state.autoPull = true
  state.calls = []
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('fetches on opening, then each minute pulls too, and says that Git changed', async () => {
  const updated = vi.fn()
  window.addEventListener('ramu:git-updated', updated)
  const { container } = render(show())
  await settle()
  await minute()
  window.removeEventListener('ramu:git-updated', updated)
  expect(state.calls).toEqual([
    ['git.refreshRemote', 't', 'web', false],
    ['git.refreshRemote', 't', 'web', true],
  ])
  expect(updated).toHaveBeenCalledTimes(2)
  expect(container.innerHTML).toBe('')
})

it('follows the repository of the open tab', async () => {
  state.ws = workspace({ taskUi: { t: { views: [{ id: 'v', kind: 'file', repoId: 'api' }], activeViewId: 'v' } } })
  render(show())
  await settle()
  expect(state.calls).toEqual([['git.refreshRemote', 't', 'api', false]])
})

it('pulls nothing over unsaved files or with the setting off', async () => {
  const view = render(show())
  await settle()
  state.ws = workspace({ dirty: { file: true } })
  view.rerender(show())
  await minute()
  state.ws = workspace()
  state.autoPull = false
  view.rerender(show())
  await minute()
  expect(state.calls.map((call) => call[3])).toEqual([false, false, false])
})

it('leaves the repository alone while the person’s own Git work runs', async () => {
  render(show())
  await settle()
  let finish = () => {}
  const work = withGitBusy('t', 'web', () => new Promise<void>((resolve) => (finish = resolve)))
  await minute()
  expect(state.calls).toHaveLength(1)
  finish()
  await act(() => work)
  await minute()
  expect(state.calls).toHaveLength(2)
})

it('waits on a page that belongs to no thread, in a window without focus and for a checkout being set up', async () => {
  const view = render(show(true))
  await minute()
  vi.mocked(document.hasFocus).mockReturnValue(false)
  view.rerender(show())
  await minute()
  vi.mocked(document.hasFocus).mockReturnValue(true)
  state.ws = workspace({ binding: () => ({ repoId: 'web', setupState: 'pending' }) })
  view.rerender(show())
  await minute()
  expect(state.calls).toEqual([])
})
