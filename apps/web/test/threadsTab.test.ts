// @vitest-environment jsdom
import { createElement, Fragment } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DoneFilter } from '@ramu/shared/donePages'
import type { Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  tasks: [] as unknown[],
  done: [] as unknown[],
  more: 0,
  line: null as unknown,
  asked: [] as { hosts: readonly string[]; choice: unknown; filter: unknown }[],
  panels: new Set<string>(),
  computers: null as { computers: unknown[] } | null,
}))
const store = {
  projects: [
    { id: 'p1', name: 'api' },
    { id: 'p2', name: 'web' },
  ],
  task: (id: string) => ({
    id,
    paused: false,
    ...(id.startsWith('chat') && { channel: 'app', projectId: 'no-project' }),
    ...(id.startsWith('old') && { doneAt: 1 }),
  }),
  tasks: [] as Partial<Task>[],
  unread: new Set<string>(),
  taskUi: { a: { views: [{ id: 'v', kind: 'terminal' }], activeViewId: 'v' } },
  workspaceOf: (id: string) => id,
  workspaceVisible: (id: string) => state.panels.has(id),
  openBeside: (chatId: string, thread: { host: string; taskId: string }) => setBesideThread('mac', chatId, thread),
}
vi.mock('../src/components/project-icon', () => ({
  ProjectIcon: ({ project }: { project: { id: string } }) => createElement('i', { 'data-project-icon': project.id }),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => store,
  useWorkspaceOf: () => store,
  useWorkspacesOf: (hosts: string[]) => hosts.map(() => store),
  HostScope: ({ children }: { children: unknown }) => children,
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac', invoke: vi.fn() }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: vi.fn() }) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => state.computers }))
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
    const total = rows.length + (state.line ? 1 : 0)
    return { part: { rows, total, exact: true, line: state.line }, missing: [], more: () => void state.more++ }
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
import { StartedTab, ThreadsTab } from '../src/workspace/ThreadsTab'
import { paneHost, paneKey, setBesideThread, setSwitchSlot } from '../src/workspace/besideThreads'
import { nextGoesTo } from '../src/workspace/threadFolds'
import { PaneHome } from '../src/workspace/PaneSlots'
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
  Element.prototype.scrollIntoView = () => {}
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
  state.computers = null
  chat++
  state.asked = []
  state.more = 0
  state.line = null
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
/** Every thread's pane has its own place in the window, as `App` gives it, to go back to when another takes over. */
const homes = () =>
  ['a', 'b', 'c', 'd', 'e', 'f', 'old1', 'old2'].map((id) =>
    createElement(PaneHome, { key: id, pane: paneKey('mac', id), away: true, children: null }),
  )
const tab = () =>
  createElement(
    Fragment,
    null,
    createElement('div', { hidden: true }, homes()),
    createElement(ThreadsTab, { taskId: `chat${chat}`, visible: true }),
  )
const open = () => render(tab())
const rows = () => [...document.querySelectorAll('.task-row')].map((row) => row.textContent)
const search = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })

const head = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) })
const isFolded = (name: string) => head(name).getAttribute('aria-expanded') === 'false'

it('folds any group behind its heading, keeps that for the project, and shows every match of a search', () => {
  state.done = [placed('old', 'p2', { doneAt: 4 })]
  const view = open()
  expect(['Working', 'Idle', 'Done'].map(isFolded)).toEqual([false, false, true])
  const list = document.getElementById(head('Idle').getAttribute('aria-controls')!)!
  expect(list.contains(document.querySelector('.task-row'))).toBe(true)
  fireEvent.click(head('Idle'))
  expect(rows()).toEqual(['Fix a'])
  expect(head('Idle').textContent).toBe('Idle5')
  // It stays folded while its threads change, and one that moves to another group follows that one.
  state.tasks = [...state.tasks.slice(0, 5), placed('f', 'p2', { status: 'running' }), placed('g', 'p2')]
  view.rerender(tab())
  expect(rows()).toEqual(['Fix a', 'Fix f'])
  search('fix')
  expect(rows()).toHaveLength(8)
  expect(screen.queryByRole('button', { name: /^Idle/ })).toBeNull()
  search('')
  expect(isFolded('Idle')).toBe(true)
  // Drawn again from what the device kept; another project has its own.
  cleanup()
  open()
  expect(['Working', 'Idle', 'Done'].map(isFolded)).toEqual([false, true, true])
  cleanup()
  chat++
  open()
  expect(isFolded('Idle')).toBe(false)
})

it('keeps the count of a folded group that needs the person amber', () => {
  state.tasks = [placed('a', 'p1', { status: 'needs-input' })]
  open()
  fireEvent.click(head('Needs you'))
  expect(rows()).toEqual([])
  expect(head('Needs you').querySelector('.text-need')!.textContent).toBe('1')
})

it('steps over folded threads by keyboard and by the arrows, and says where the open one is', () => {
  const headers = ['a', 'b'].map(header)
  open()
  resize(BOTH)
  fireEvent.click(screen.getByRole('button', { name: 'Fix b' }))
  fireEvent.click(head('Idle'))
  expect(head('Idle').getAttribute('aria-current')).toBe('true')
  expect(head('Working').getAttribute('aria-current')).toBeNull()
  // Only the one that works is left beside the open one.
  expect(switcher()).toBe('2 of 22 of 2')
  step('Previous thread')
  expect(shownThread()).toBe(paneHost(paneKey('mac', 'a')))
  expect(switcher()).toBe('1 of 1')
  const row = screen.getByRole('button', { name: 'Fix a' })
  row.focus()
  fireEvent.keyDown(row, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(head('Idle'))
  headers.forEach((element) => element.remove())
})

it('opens a folded group only for a thread Next goes to', () => {
  state.tasks = [placed('a', 'p1', { status: 'needs-input' }), placed('b', 'p1', { status: 'needs-input' })]
  open()
  resize(BOTH)
  fireEvent.click(head('Needs you'))
  act(() => setBesideThread('mac', `chat${chat}`, { host: 'mac', taskId: 'a' }))
  expect(isFolded('Needs you')).toBe(true)
  nextGoesTo('mac:b')
  act(() => setBesideThread('mac', `chat${chat}`, { host: 'mac', taskId: 'b' }))
  expect(isFolded('Needs you')).toBe(false)
})

it('searches threads and opens the done ones that fit, then says so when none do', () => {
  state.done = [placed('old', 'p2', { doneAt: 4 })]
  open()
  // Done stays folded until it is opened or searched.
  expect(rows()).toHaveLength(6)
  search('fix api')
  expect(rows()).toEqual(['Fix a', 'Fix b', 'Fix old'])
  expect(state.asked.at(-1)).toMatchObject({ choice: true, filter: [{ list: 'chat', query: 'fix api' }] })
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

it('offers the hosts to filter by under the names the rows use', async () => {
  state.computers = {
    computers: [
      { id: 'mac', name: 'This host', ownName: 'studio.local', local: true },
      { id: 'box', name: 'build-box.example.internal' },
    ],
  }
  state.tasks = [...state.tasks, { ...placed('g', 'p1'), host: 'box' }]
  render(tab())
  fireEvent.click(screen.getByRole('button', { name: /^Hosts/ }))
  const names = await vi.waitFor(() => screen.getAllByRole('menuitemradio').map((item) => item.textContent))
  expect(names).toEqual(['All hosts', 'studio', 'build-box'])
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

it('folds a group from its whole heading without filling it, the focus ring around its words alone', () => {
  open()
  const button = screen.getByRole('button', { name: /^Working/ })
  expect(button.className).toMatch(/(^|\s)flex-1(\s|$)/)
  expect(button.className).toContain('hover:bg-transparent')
  expect(button.className).not.toMatch(/hover:bg-fill-hover|focus-visible:ring-3/)
  const words = button.firstElementChild!
  expect(words.textContent).toBe('Working1')
  expect(words.className).toContain('group-focus-visible/fold:ring-2')
  expect(words.querySelector('svg')).toBeTruthy()
  const drawn = words.className
  // A search opens every group, and its headings keep the same box without the button.
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Fix a' } })
  const heading = screen.getByRole('heading', { name: /^Working/ })
  expect(heading.querySelector('[aria-expanded]')).toBeNull()
  expect(heading.firstElementChild!.className).toBe(drawn)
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

/** The open thread's header, which the app mounts with its pane. */
function header(taskId: string) {
  const element = document.body.appendChild(document.createElement('div'))
  act(() => setSwitchSlot({ host: 'mac', taskId }, element))
  return element
}
const switcher = () => document.querySelector('[data-item-switcher]')?.textContent
const shownThread = () => slot().firstChild
const step = (name: 'Next thread' | 'Previous thread') => fireEvent.click(screen.getByRole('button', { name }))

it('steps through the open threads in the list’s order, steady while they change state', () => {
  const headers = ['a', 'b', 'c', 'f'].map(header)
  const view = open()
  fireEvent.click(screen.getByRole('button', { name: 'Fix a' }))
  expect(switcher()).toBe('1 of 61 of 6')
  expect(screen.getByRole('button', { name: 'Previous thread' }).getAttribute('aria-disabled')).toBe('true')
  const next = screen.getByRole('button', { name: 'Next thread' })
  next.focus()
  step('Next thread')
  expect(shownThread()).toBe(paneHost(paneKey('mac', 'b')))
  // The keyboard stays on the arrow, never in a message box with a draft in it.
  expect(document.activeElement).toBe(headers[1]!.querySelector('[data-step="next"]'))
  // The next one starts working and leads the list; it is still the next one here.
  state.tasks = [placed('c', 'p2', { status: 'running' }), ...state.tasks.filter((_, at) => at !== 2)]
  view.rerender(tab())
  expect(rows()[0]).toBe('Fix c')
  step('Next thread')
  expect(shownThread()).toBe(paneHost(paneKey('mac', 'c')))
  expect(switcher()).toBe('3 of 63 of 6')
  step('Previous thread')
  expect(shownThread()).toBe(paneHost(paneKey('mac', 'b')))
  headers.forEach((element) => element.remove())
})

it('picks another thread from the list, a done one by a search on the host, and goes on through the done ones', async () => {
  state.done = [placed('old1', 'p1', { doneAt: 2 }), placed('old2', 'p1', { doneAt: 1 })]
  const headers = ['a', 'old1', 'old2'].map(header)
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Fix a' }))
  fireEvent.click(screen.getByRole('button', { name: 'Switch thread, 1 of 6' }))
  const list = await vi.waitFor(() => screen.getByRole('listbox'))
  const options = () => [...list.querySelectorAll('[cmdk-item]')].map((row) => row.textContent)
  expect(options()).toHaveLength(7)
  expect(options().at(-1)).toBe('Done2')
  fireEvent.change(screen.getAllByRole('combobox').at(-1)!, { target: { value: 'old1' } })
  expect(state.asked.at(-1)).toMatchObject({ choice: true, filter: [{ query: 'old1' }] })
  fireEvent.click(await vi.waitFor(() => screen.getByRole('option', { name: /^Fix old1/ })))
  expect(shownThread()).toBe(paneHost(paneKey('mac', 'old1')))
  expect(switcher()).toBe('1 of 21 of 2')
  step('Next thread')
  expect(shownThread()).toBe(paneHost(paneKey('mac', 'old2')))
  headers.forEach((element) => element.remove())
})

it('reads more done threads before the last one read is reached', () => {
  state.done = [placed('old1', 'p1', { doneAt: 1 })]
  state.line = { state: 'ready', count: 1 }
  const element = header('old1')
  setBesideThread('mac', `chat${chat}`, { host: 'mac', taskId: 'old1' })
  open()
  expect(state.more).toBe(1)
  expect(switcher()).toBe('1 of 21 of 2')
  expect(screen.getByRole('button', { name: 'Next thread' }).getAttribute('aria-disabled')).toBeNull()
  element.remove()
})

it('has no arrows for one open thread, and nothing at all when it is the only one', () => {
  state.tasks = [placed('a', 'p1')]
  state.done = [placed('old1', 'p1', { doneAt: 1 })]
  const element = header('a')
  const view = open()
  fireEvent.click(screen.getByRole('button', { name: 'Fix a' }))
  expect(screen.queryByRole('button', { name: 'Next thread' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Switch thread, 1 of 1' })).toBeTruthy()
  state.done = []
  view.rerender(createElement(ThreadsTab, { taskId: `chat${chat}`, visible: false }))
  expect(element.childElementCount).toBe(0)
  element.remove()
})

it('lets go of a pane’s element once the pane closes, and not while it is only drawn again', async () => {
  const pane = paneKey('mac', 'z')
  const home = (key: string) => createElement(PaneHome, { key, pane, away: false, children: null })
  const { rerender, unmount } = render(home('first'))
  const element = paneHost(pane)
  rerender(home('second'))
  await new Promise((resolve) => setTimeout(resolve))
  expect(paneHost(pane)).toBe(element)
  unmount()
  await new Promise((resolve) => setTimeout(resolve))
  expect(paneHost(pane)).not.toBe(element)
})
