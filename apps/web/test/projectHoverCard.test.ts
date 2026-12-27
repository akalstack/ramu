// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatContextEntry } from '@ramu/shared/chat/chatContext'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  context: [] as unknown[],
  done: 0,
  held: false,
  threads: [] as unknown[],
  calls: [] as string[],
}))
const project = {
  id: 'p',
  projectId: NO_PROJECT,
  title: 'Garden',
  status: 'idle',
  pinnedAt: null,
  createdAt: 1,
  lastActiveAt: 1,
  channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
} as Task
const thread = (id: string, patch: Partial<Task> = {}) =>
  ({ ...project, id, title: id, projectId: 'app', channel: undefined, executionState: 'idle', ...patch }) as Task

vi.mock('../src/components/ui/hover-card', () => ({
  HoverCardContent: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/git/hostQuery', () => ({
  queryInvokerFor: (host: string) => async (method: string) => {
    state.calls.push(`${host} ${method}`)
    if (state.held) await new Promise(() => {})
    return method === 'chats.context' ? state.context : { tasks: [], remaining: state.done }
  },
}))
vi.mock('../src/components/project-icon', () => ({
  ProjectIcon: ({ project: { id } }: { project: { id: string } }) => createElement('i', { 'data-project-icon': id }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac' }) }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({ computers: [{ id: 'mac', name: 'Mac mini', status: 'connected' }] }),
}))
vi.mock('../src/work/useChatWork', () => ({
  useChatWork: () => ({ of: () => state.threads.map((task) => ({ host: 'mac', task })) }),
}))
vi.mock('../src/workspace/useWorkContents', () => ({
  workHosts: () => [{ id: 'mac', online: true, scope: { chat: 'p' } }],
}))

const { queryClient } = await import('../src/dataQueries')
const { ProjectHoverCard } = await import('../src/sidebar/projects/ProjectHoverCard')
const { readCardAhead } = await import('../src/sidebar/projects/hoverCardData')

const folder = (index: number): ChatContextEntry => ({
  kind: 'folder',
  path: `/notes/folder-${index}`,
  name: `folder-${index}`,
})
const repository: ChatContextEntry = { kind: 'repository', id: 'app', name: 'app', path: '/code/app' }
const acts = {
  onAct: vi.fn(),
  onPin: vi.fn(),
  onThreads: vi.fn(),
  onFiles: vi.fn(),
  onContext: vi.fn(),
  onDetails: vi.fn(),
}
const show = (task: Partial<Task> = {}, props: Partial<ComponentProps<typeof ProjectHoverCard>> = {}) =>
  render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(ProjectHoverCard, {
        task: { ...project, ...task },
        offline: false,
        viewOnly: false,
        ...acts,
        ...props,
      }),
    ),
  )
const button = (name: RegExp) => screen.getByRole('button', { name })
const rows = (container: HTMLElement) => container.querySelectorAll('.h-6').length

beforeEach(() => {
  Object.assign(state, { context: [], done: 0, held: false, threads: [], calls: [] })
  Object.values(acts).forEach((act) => act.mockClear())
})
afterEach(() => {
  cleanup()
  queryClient.clear()
})

it('says how every thread stands in one line, which opens the list of them', async () => {
  state.threads = [thread('a', { status: 'running', executionState: 'running' }), thread('b')]
  state.done = 42
  show()
  await waitFor(() => button(/1 working · 44 threads/))
  fireEvent.click(button(/44 threads/))
  expect(acts.onThreads).toHaveBeenCalledOnce()
  expect(acts.onAct).toHaveBeenCalledOnce()
  fireEvent.click(button(/Project details/))
  expect(acts.onDetails).toHaveBeenCalledOnce()
  fireEvent.click(button(/Pin project/))
  expect(acts.onPin).toHaveBeenCalledOnce()
})

it('lists four of its context, each opening its files, then how many more', async () => {
  state.context = [repository, ...[1, 2, 3, 4, 5, 6].map(folder)]
  const { container } = show({ contextItems: 7 })
  await waitFor(() => button(/app/))
  expect(container.querySelector('[data-project-icon="app"]')).toBeTruthy()
  expect(screen.queryByText('/notes/folder-4')).toBeNull()
  fireEvent.click(button(/Folder:\s*\/notes\/folder-3/))
  expect(acts.onFiles).toHaveBeenCalledWith(folder(3))
  fireEvent.click(button(/3 more/))
  expect(acts.onContext).toHaveBeenCalledOnce()
})

it('keeps its height while its context is read, and has it at once when the pointer rested on the row', async () => {
  state.held = true
  const waiting = show({ contextItems: 2 })
  const before = rows(waiting.container)
  cleanup()
  queryClient.clear()
  state.held = false
  state.context = [repository, folder(1)]
  readCardAhead('mac', { ...project, contextItems: 2 }, false)
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  const read = show({ contextItems: 2 })
  expect(button(/app/)).toBeTruthy()
  expect(rows(read.container)).toBe(before)
})

it('opens nothing and reads no context on a device that only reads', async () => {
  show({ contextItems: 2 }, { viewOnly: true, onPin: undefined, onFiles: undefined, onContext: undefined })
  readCardAhead('mac', { ...project, contextItems: 2 }, true)
  await waitFor(() => expect(state.calls).toContain('mac tasks.donePage'))
  expect(state.calls).not.toContain('mac chats.context')
  expect(screen.queryByRole('button', { name: /Pin/ })).toBeNull()
  // Without a thread there is no list to open.
  expect(screen.getByText('No threads yet').closest('button')).toBeNull()
})
