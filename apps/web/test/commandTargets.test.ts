// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { NO_PROJECT, type Task, type WorkspaceUiState } from '@ramu/shared/types'

vi.mock('../src/ipc', () => ({
  invoke: vi.fn(),
  invokeOn: vi.fn(),
  ramu: { on: () => () => {} },
  bridge: { on: () => () => {} },
}))
import { buildCommands, type ShellControls } from '../src/commands'
import { PLACE_META } from '../src/workspace/panelPlaces'
import type { WorkspaceApi } from '../src/workspace/workspace'

const order: string[] = []
const note = (name: string) => vi.fn((...args: unknown[]) => void order.push([name, ...args.map(String)].join(' ')))
const commands = (ui: Partial<WorkspaceUiState>, task?: Partial<Task>, offersBrowser?: boolean) => {
  const active = ui.activeTaskId
  const ws = {
    ui: { openTaskIds: [], activeTaskId: null, sidebar: 'projects', ...ui },
    taskUi: active ? { [active]: { views: [{ kind: 'explorer', id: 'v' }], activeViewId: 'v' } } : {},
    bindings: {},
    task: () => task,
    tasks: [],
    projects: [],
    dirty: {},
    composing: null,
    showSection: note('section'),
    setSidebar: note('tool'),
    openView: note('open'),
    closeView: note('close'),
    canReopenView: () => false,
  } as unknown as WorkspaceApi
  const shell = { showSearch: note('search'), leavePages: note('leave'), newInSection: vi.fn(), offersBrowser }
  const list = buildCommands(ws, shell as unknown as ShellControls)
  return (id: string) => {
    const command = list.find((entry) => entry.id === id)!
    return { ...command, offered: !command.when || !!command.when() }
  }
}

beforeEach(() => {
  order.length = 0
})

it('brings the thread in front of another page before showing its Files, search or changes', () => {
  const at = commands({ activeTaskId: 't', sidebar: 'pulls' })
  void at('view.explorer').run()
  void at('view.search').run()
  void at('view.scm').run()
  expect(order).toEqual([
    'leave',
    'section projects',
    'tool explorer',
    'leave',
    'section projects',
    'search',
    'leave',
    'section projects',
    'open t [object Object]',
  ])
})

it('never closes or hides a tab of a thread that is behind another page', () => {
  const hidden = commands({ activeTaskId: 't', sidebar: 'pulls' })
  const shown = commands({ activeTaskId: 't' })
  for (const id of ['tab.close', 'tab.close-all', 'tab.next', 'view.right-panel', 'view.chat']) {
    expect(hidden(id).offered, id).toBe(false)
    expect(shown(id).offered, id).toBe(true)
  }
})

it('offers no Files, search or changes with nothing open, and no reopen with nothing closed', () => {
  const at = commands({})
  for (const id of ['view.explorer', 'view.search', 'view.scm']) expect(at(id).offered, id).toBe(false)
  expect(commands({ activeTaskId: 't' })('tab.reopen').offered).toBe(false)
})

it('names what ⌘N starts where the person is', () => {
  expect(commands({ sidebar: 'routines' })('task.new').title).toBe('New routine')
  expect(commands({ sidebar: 'pulls' })('task.new').title).toBe('New thread')
})

it('names the panel places by the keys their commands really have', () => {
  const at = commands({ activeTaskId: 't' })
  for (const [place, { command, keys }] of Object.entries(PLACE_META))
    if (command) expect(at(command).keys, place).toBe(keys)
})

it('opens the browser in what is on screen, and only where the host lets this device use it', () => {
  expect(commands({ activeTaskId: 't' }, undefined, true)('browser.new').offered).toBe(true)
  expect(commands({ activeTaskId: 't' }, undefined, false)('browser.new').offered).toBe(false)
  expect(commands({}, undefined, true)('browser.new').offered).toBe(false)
})

it('offers a new thread in this repository in a thread, and not in a project, which is in none', () => {
  const thread = { id: 't', projectId: 'garden' }
  const project = { id: 't', projectId: NO_PROJECT, channel: { id: 'ramu', name: 'Chat', inApp: true } }
  expect(commands({ activeTaskId: 't' }, thread)('chat.new').offered).toBe(true)
  expect(commands({ activeTaskId: 't' }, project as Partial<Task>)('chat.new').offered).toBe(false)
  expect(commands({})('chat.new').offered).toBe(false)
})
