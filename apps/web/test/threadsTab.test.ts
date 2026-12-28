// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DoneFilter } from '@ramu/shared/donePages'
import type { Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  tasks: [] as unknown[],
  done: [] as unknown[],
  asked: [] as { hosts: readonly string[]; choice: unknown; filter: unknown }[],
}))
const store = {
  projects: [
    { id: 'p1', name: 'api' },
    { id: 'p2', name: 'web' },
  ],
  task: (id: string) => ({
    id,
    paused: false,
    ...(id.startsWith('chat') ? { channel: 'app', projectId: 'no-project' } : {}),
  }),
  tasks: [] as Partial<Task>[],
}
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => store,
  useWorkspaceOf: () => store,
  useWorkspacesOf: (hosts: string[]) => hosts.map(() => store),
  HostScope: ({ children }: { children: unknown }) => children,
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac', invoke: vi.fn() }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: vi.fn() }) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/pauseProject', () => ({ pauseWithUndo: vi.fn() }))
vi.mock('../src/composer/useHostWriteAccess', () => ({ useHostWriteAccess: () => ({ viewOnly: false }) }))
vi.mock('../src/work/useChatWork', () => ({
  useChatWork: () => ({ of: () => state.tasks }),
  useChatNeedsPerson: () => false,
}))
vi.mock('../src/work/doneList', () => ({
  useDoneList: (input: { hosts: string[]; choice: unknown; filterOf: (host: string) => DoneFilter }) => {
    state.asked.push({ hosts: input.hosts, choice: input.choice, filter: input.hosts.map(input.filterOf) })
    const rows = input.hosts.length ? state.done : []
    return { part: { rows, total: rows.length, exact: true, line: null }, missing: [], more() {} }
  },
}))
vi.mock('../src/sidebar/projects/TaskRow', () => ({
  TaskRow: ({ task }: { task: Task }) => createElement('div', { className: 'task-row px-2' }, task.title),
}))
import { StartedTab, ThreadsTab } from '../src/workspace/ThreadsTab'

const placed = (id: string, projectId: string, more: Partial<Task> = {}) => ({
  host: 'mac',
  task: { id, title: `Fix ${id}`, projectId, status: 'idle', createdAt: 1, lastActiveAt: 1, ...more } as Task,
})
let chat = 0
beforeEach(() => {
  Element.prototype.getAnimations = () => []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  chat++
  state.asked = []
  state.done = []
  state.tasks = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) =>
    placed(id, index < 2 ? 'p1' : 'p2', index ? {} : { status: 'running' }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const open = () => render(createElement(ThreadsTab, { taskId: `chat${chat}`, visible: true }))
const rows = () => [...document.querySelectorAll('.task-row')].map((row) => row.textContent)
const search = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })

it('searches threads and opens the done ones that fit, then says so when none do', () => {
  state.done = [placed('old', 'p2', { doneAt: 4 })]
  open()
  // Done stays folded until it is opened or searched.
  expect(rows()).toHaveLength(6)
  search('fix a')
  expect(rows()).toEqual(['Fix a', 'Fix old'])
  expect(state.asked.at(-1)).toMatchObject({ choice: true, filter: [{ list: 'chat', query: 'fix a' }] })
  state.done = []
  search('nothing')
  expect(screen.getByText('No threads match these filters')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(rows()).toHaveLength(6)
})

it('lists what an ordinary thread started, with the same search and nothing to pause', () => {
  store.tasks = ['a', 'b', 'c', 'd', 'e', 'f', 'other'].map((id) => ({
    ...placed(id, 'p1').task,
    ...(id === 'other' ? {} : { startedFrom: { taskId: 'lead', groupId: 'g', title: '' } }),
  }))
  render(createElement(StartedTab, { taskId: 'lead', visible: true }))
  expect(rows()).toHaveLength(6)
  expect(screen.queryByRole('button', { name: 'Pause project' })).toBeNull()
  search('fix b')
  expect(rows()).toEqual(['Fix b'])
})

it('narrows by repository on the host too, and leaves the done ones out under another state', async () => {
  open()
  fireEvent.click(screen.getByRole('button', { name: /^State/ }))
  fireEvent.click(await vi.waitFor(() => screen.getByRole('menuitemradio', { name: 'Working' })))
  expect(rows()).toEqual(['Fix a'])
  expect(state.asked.at(-1)!.hosts).toEqual([])
  expect(screen.queryByRole('button', { name: /^Hosts/ })).toBeNull()
})

it('shares the edges of the other tabs: tools, headings, Pause project and rows', () => {
  const { container } = open()
  const area = container.querySelector('.task-row')!.closest('.px-3')
  expect(area).toBeTruthy()
  expect(screen.getByRole('textbox').closest('.h-11')!.className).toContain('px-5')
  for (const heading of screen.getAllByRole('heading')) expect(heading.className).toContain('px-2')
  expect(screen.getByRole('button', { name: 'Pause project' }).closest('.px-3')).toBe(area)
})
