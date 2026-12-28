// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import type { OwnFolder } from '@ramu/shared/workspace/projectPlace'

const state = vi.hoisted(() => ({
  folder: null as unknown,
  events: [] as string[],
  viewOnly: false,
  repositories: 1,
  computers: [] as object[],
  changed: new Set<() => void>(),
}))
const project = {
  id: 'p',
  projectId: NO_PROJECT,
  title: 'Garden',
  status: 'idle',
  channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
} as Task
const thread = { ...project, id: 't', projectId: 'app', channel: undefined, startedFrom: { taskId: 'p' } } as Task

vi.mock('../src/ipc', () => ({
  bridge: {},
  invoke: vi.fn(),
  ramu: {},
  copyText: async (text: string) => void state.events.push(`copy ${text}`),
}))
vi.mock('../src/git/hostQuery', () => ({
  queryInvokerFor: () => async (method: string) => {
    state.events.push(method)
    return state.folder
  },
}))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => state.viewOnly }))
vi.mock('../src/components/project-icon', () => ({ ProjectIcon: () => null }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    id: 'mac',
    isLocal: true,
    invoke: async (...args: string[]) => {
      state.events.push(args.join(' '))
      return []
    },
  }),
}))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({ computers: state.computers }),
}))
vi.mock('../src/workspace/panelOpen', () => ({
  openFiles: (_: unknown, id: string) => state.events.push(`files ${id}`),
  openContextList: (_: unknown, id: string) => state.events.push(`context ${id}`),
}))
vi.mock('../src/workspace/panelTarget', () => ({
  setSavedPanelTarget: (_: string, id: string, ctx: string) => state.events.push(`folder ${id} ${ctx}`),
}))
vi.mock('../src/workspace/workspace', () => ({
  useHostRuntime: () => ({ on: runtimeOn }),
  useWorkspace: () => ({
    bindings: {},
    task: (id: string) => (id === 'p' ? project : undefined),
    tasks: [project, ...names().map((name) => ({ ...thread, id: `t-${name}`, projectId: name }))],
    projects: names().map((name) => ({ id: name, name, root: `/code/${name}` })),
    openProject: (id: string) => state.events.push(`repository ${id}`),
    openView: (id: string, view: { kind: string }) => state.events.push(`${view.kind} ${id}`),
  }),
}))
const mac = { id: 'mac', name: 'Mac mini', local: true, status: 'connected' }
const names = () => ['app', 'api', 'site', 'docs', 'infra', 'tools', 'ios', 'cli'].slice(0, state.repositories)
const runtimeOn = (_: string, listener: () => void) => {
  state.changed.add(listener)
  return () => void state.changed.delete(listener)
}

const { queryClient } = await import('../src/dataQueries')
const { ProjectFolderRow, HostRow, ProjectContextRows, useFolderNotice } = await import('../src/workspace/ProjectPlace')

const { ContextTab } = await import('../src/workspace/ContextTab')

const Notice = ({ task }: { task: Task }) => useFolderNotice(task) ?? createElement('i', null, 'quiet')
const draw = (...children: Parameters<typeof createElement>[]) =>
  render(
    createElement(QueryClientProvider, { client: queryClient }, ...children.map((child) => createElement(...child))),
  )
const folder = (value: OwnFolder) => (state.folder = value)

beforeEach(() => {
  queryClient.clear()
  state.events = []
  state.viewOnly = false
  state.repositories = 1
  state.computers = [mac]
  folder({ path: '/Users/me/Ramu/Garden', state: 'ready' })
})
afterEach(cleanup)

it('opens the project folder in Files and its repositories from the details', async () => {
  draw([ProjectFolderRow, { task: project }] as never, [ProjectContextRows, { task: project }] as never)
  await waitFor(() => screen.getByTitle('/Users/me/Ramu/Garden'))
  fireEvent.click(screen.getByTitle('/Users/me/Ramu/Garden'))
  fireEvent.click(screen.getByRole('button', { name: /^app/ }))
  expect(state.events.filter((event) => event !== 'tasks.folder')).toEqual([
    'folder p null',
    'files p',
    'repository app',
  ])
})

it('names the host only with several of them, or while it can’t be reached', () => {
  const named = (...computers: object[]) => {
    cleanup()
    state.computers = computers
    draw([HostRow] as never)
    return !!screen.queryByText('Mac mini')
  }
  expect(named(mac)).toBe(false)
  expect(named(mac, { id: 'pi', name: 'Pi', status: 'connected' })).toBe(true)
  expect(named({ ...mac, status: 'offline' })).toBe(true)
})

it.each([2, 3, 4])('shows three of %i repositories at most, and the way to a tab of them all past that', (count) => {
  state.repositories = count
  draw([ProjectContextRows, { task: project }] as never)
  const shown = names().filter((name) => screen.queryByRole('button', { name: new RegExp(`^${name}`) }))
  expect(shown).toHaveLength(Math.min(count, 3))
  const all = screen.queryByRole('button', { name: /^View all/ })
  expect(all?.textContent).toBe(count > 3 ? 'View all4' : undefined)
  if (all) fireEvent.click(all)
  expect(state.events).toEqual(count > 3 ? ['context p'] : [])
})

it('lists the Context once: what was added, then what threads used, which can be added', async () => {
  state.repositories = 3
  const context = {
    items: [
      { kind: 'folder' as const, path: '/notes/plans', ctx: 'folder:p:1' },
      { kind: 'repository' as const, id: 'api' },
    ],
    removed: ['site'],
  }
  const held = { ...project, context, contextItems: 2 }
  draw([ProjectContextRows, { task: held }] as never)
  expect(
    screen.getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent),
  ).toEqual(['plans', 'api', 'appUsed by threads', 'Add app to Context', 'Edit context'])
  fireEvent.click(screen.getByRole('button', { name: 'plans' }))
  expect(state.events).toEqual(['folder p folder:p:1', 'files p'])
  state.events = []
  fireEvent.click(screen.getByRole('button', { name: 'Add app to Context' }))
  await waitFor(() => expect(state.events).toContain('chats.setContext p [object Object]'))
  // A viewer reads it, and an older host that does not say what the Context holds has nothing to add.
  cleanup()
  state.viewOnly = true
  draw([ProjectContextRows, { task: held }] as never)
  expect(screen.queryByRole('button', { name: /Context$|context$|^plans/ })).toBeNull()
  cleanup()
  state.viewOnly = false
  draw([ProjectContextRows, { task: project }] as never)
  expect(screen.queryByRole('button', { name: /to Context$/ })).toBeNull()
  expect(screen.getByText('site')).toBeTruthy()
})

it('lists all of it in its tab, with a search once there are several', () => {
  state.repositories = 8
  draw([ContextTab, { taskId: 'p' }] as never)
  const rows = () => names().filter((name) => screen.queryByText(name))
  expect(rows()).toHaveLength(8)
  const search = screen.getByRole('textbox', { name: 'Search context' })
  fireEvent.change(search, { target: { value: 'code/ap' } })
  expect(rows()).toEqual(['app', 'api'])
  fireEvent.click(screen.getByText('api'))
  expect(state.events).toEqual(['repository api'])
  fireEvent.change(search, { target: { value: 'nothing' } })
  expect(screen.getByText('No matches')).toBeTruthy()
})

it('gives a device that only reads the folder’s place, with nothing to press', async () => {
  state.viewOnly = true
  draw([ProjectFolderRow, { task: project }] as never)
  await waitFor(() => screen.getByTitle('/Users/me/Ramu/Garden'))
  expect(screen.queryAllByRole('button')).toEqual([])
})

it('says a missing folder or drive in the conversation until it is back, and asks nothing for a thread', async () => {
  folder({ path: '/Volumes/Work/Garden', state: 'away' })
  draw([Notice, { task: project }] as never)
  await waitFor(() => screen.getByText(/drive with the project folder is not connected.*\/Volumes\/Work\/Garden/))
  folder({ path: '/Volumes/Work/Garden', state: 'missing' })
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  await waitFor(() => screen.getByText(/not where it was/))
  folder({ path: '/Volumes/Work/Garden', state: 'ready' })
  await act(async () => state.changed.forEach((listener) => listener()))
  await waitFor(() => screen.getByText('quiet'))
  cleanup()
  state.events = []
  draw([Notice, { task: thread }] as never)
  expect(screen.getByText('quiet')).toBeTruthy()
  expect(state.events).toEqual([])
})
