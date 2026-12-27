// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DoneFilter } from '@ramu/shared/donePages'
import type { Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  tasks: [] as unknown[],
  done: [] as unknown[],
  asked: [] as { hosts: readonly string[]; choice: unknown; filter: unknown }[],
  panels: new Set<string>(),
}))
const store = {
  projects: [
    { id: 'p1', name: 'api' },
    { id: 'p2', name: 'web' },
  ],
  task: (id: string) => ({ id, paused: false }),
  taskUi: { a: { views: [{ id: 'v', kind: 'terminal' }], activeViewId: 'v' } },
  workspaceOf: (id: string) => id,
  workspaceVisible: (id: string) => state.panels.has(id),
  openBeside: (chatId: string, thread: { host: string; taskId: string }) => setBesideThread('mac', chatId, thread),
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
  TaskRow: ({ task, chat }: { task: Task; chat: { selected: boolean; open: () => void } }) =>
    createElement(
      'button',
      { className: 'task-row px-2', 'aria-current': chat.selected || undefined, onClick: chat.open },
      task.title,
    ),
}))
import { ThreadsTab } from '../src/workspace/ThreadsTab'
import { paneHost, paneKey, setBesideThread } from '../src/workspace/besideThreads'
import { besideThreadList, listRange } from '../src/workspace/paneSizes'

const placed = (id: string, projectId: string, more: Partial<Task> = {}) => ({
  host: 'mac',
  task: { id, title: `Fix ${id}`, projectId, status: 'idle', createdAt: 1, lastActiveAt: 1, ...more } as Task,
})
let chat = 0
/** How wide the panel is, told to everything that measures itself. */
let width = 0
const measuring = new Set<() => void>()
const resize = (next: number) => {
  width = next
  act(() => measuring.forEach((measure) => measure()))
}
beforeEach(() => {
  Element.prototype.getAnimations = () => []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly measure: () => void) {}
      observe() {
        measuring.add(this.measure)
      }
      unobserve() {}
      disconnect() {
        measuring.delete(this.measure)
      }
    },
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  width = 0
  state.panels.clear()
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
  vi.restoreAllMocks()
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

const place = () => document.querySelector('[data-list-place]')!.getAttribute('data-list-place')
const slot = () => document.querySelector('[data-beside]')!
const BOTH = listRange('beside').min + besideThreadList(null)

it('keeps the list beside the open thread, marked, and swaps the thread without building either again', () => {
  open()
  resize(BOTH)
  expect(place()).toBe('list')
  const row = screen.getByRole('button', { name: 'Fix a' })
  fireEvent.click(row)
  expect(place()).toBe('both')
  expect(rows()).toHaveLength(6)
  expect(row.getAttribute('aria-current')).toBe('true')
  const stands = slot()
  expect(stands.firstChild).toBe(paneHost(paneKey('mac', 'a')))
  fireEvent.click(screen.getByRole('button', { name: 'Fix b' }))
  expect(slot()).toBe(stands)
  expect([...stands.childNodes]).toEqual([paneHost(paneKey('mac', 'b'))])
  expect(row.isConnected).toBe(true)
  expect(document.querySelectorAll('[aria-current]')).toHaveLength(1)
})

it('gives the thread the panel where both do not fit, and keeps the list as it was for the way back', () => {
  open()
  resize(BOTH)
  search('fix')
  fireEvent.click(screen.getByRole('button', { name: 'Fix a' }))
  const stands = slot()
  const list = screen.getByRole('group', { name: 'Threads' })
  resize(BOTH - 1)
  expect(place()).toBe('detail')
  expect(slot()).toBe(stands)
  expect(list.closest('.hidden')).toBeTruthy()
  act(() => setBesideThread('mac', `chat${chat}`, null))
  expect(place()).toBe('list')
  expect(screen.getByRole('group', { name: 'Threads' })).toBe(list)
  expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('fix')
})

it('puts the list away before the thread’s own panel would lose its room', () => {
  state.panels.add('a')
  open()
  resize(BOTH + 100)
  fireEvent.click(screen.getByRole('button', { name: 'Fix a' }))
  expect(place()).toBe('detail')
  resize(listRange('beside').min + besideThreadList('compact') + 24)
  expect(place()).toBe('both')
  expect(document.querySelector<HTMLElement>('[data-list-place] > section')!.style.width).toContain(
    `100% - ${besideThreadList('compact')}px`,
  )
})
