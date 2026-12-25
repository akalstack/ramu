// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { ArchivedThreadsDialog } from '../src/work/ArchivedThreadsDialog'

const state = vi.hoisted(() => ({ archived: [] as string[], calls: [] as unknown[][] }))
vi.mock('../src/ipc', async (original) => ({
  ...(await original<object>()),
  invokerFor: () => async (method: string, refs?: unknown[]) => {
    state.calls.push([method, refs])
    const tasks = state.archived.map((id) => ({ id, title: id, status: 'archived', archivedAt: 1, createdAt: 1 }))
    if (method === 'tasks.archived') return { tasks: tasks.slice(0, 1), remaining: Math.max(0, tasks.length - 1) }
    if (method === 'tasks.archivedRefs') return state.archived.map((id) => ({ id, archivedAt: 1 }))
    if (method !== 'tasks.deleteArchived') return null
    state.archived = ['dirty']
    return { running: false, total: 3, handled: 3, deleted: 2, kept: { uncommitted: 1 }, left: 0 }
  },
}))
vi.mock('../src/hosts', async (original) => ({ ...(await original<object>()), ownHostId: () => 'local' }))
vi.mock('../src/navigation/hostGroups', () => ({
  ramuHosts: () => [{ id: 'local', name: 'This Mac', status: 'connected' }],
}))
vi.mock('../src/work/hostThreads', () => ({ useHostThreads: () => [] }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: vi.fn() }) }))
vi.mock('../src/workspace/workspace', async (original) => ({
  ...(await original<object>()),
  useWorkspace: () => ({}),
}))

afterEach(() => {
  cleanup()
  state.calls = []
})

it('confirms every archived thread with Cancel focused, then says what was kept', async () => {
  state.archived = ['one', 'two', 'dirty']
  render(createElement(ArchivedThreadsDialog, { onClose: () => {} }))
  fireEvent.click(await screen.findByRole('button', { name: 'Delete all' }))
  await screen.findByText('Delete 3 archived projects and threads?')
  const cancel = screen.getByRole('button', { name: 'Cancel' })
  await waitFor(() => expect(document.activeElement).toBe(cancel))
  expect(state.calls.some(([method]) => method === 'tasks.deleteArchived')).toBe(false)
  const confirm = screen.getAllByRole('button', { name: 'Delete all' }).at(-1)!
  fireEvent.click(confirm)
  await screen.findByText('Deleted 2. 1 was kept because it has uncommitted work.')
  expect(state.calls.find(([method]) => method === 'tasks.deleteArchived')?.[1]).toHaveLength(3)
})

it('offers no Delete all when nothing is archived', async () => {
  state.archived = []
  render(createElement(ArchivedThreadsDialog, { onClose: () => {} }))
  await screen.findByText(/Nothing archived/)
  expect(screen.queryByRole('button', { name: 'Delete all' })).toBeNull()
})
