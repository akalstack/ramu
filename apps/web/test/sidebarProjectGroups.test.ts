import { createElement, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NO_PROJECT, type Project, type Task } from '@ramu/shared/types'
import { mountFake } from './fakeDom'

const state = vi.hoisted(() => ({
  computers: [] as { id: string; name: string; status: string }[],
  sources: [] as unknown[],
  heads: [] as { name: string; detail?: string; shown: boolean; onToggle: () => void; onNewThread?: () => void }[],
  stored: new Map<string, string>(),
  select: vi.fn(),
}))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => state.stored.get(key) ?? null,
    setItem: (key: string, value: string) => void state.stored.set(key, value),
    removeItem: (key: string) => void state.stored.delete(key),
    keys: () => [],
    subscribe: () => () => {},
  },
}))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: state.computers }) }))
vi.mock('../src/work/hostThreads', () => ({ useHostThreads: () => state.sources }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: state.select }) }))
vi.mock('../src/workspace/workspace', () => ({
  HostScope: ({ children }: { children: ReactNode }) => children,
  useWorkspace: () => ({ ui: { activeTaskId: null }, composing: null }),
}))
vi.mock('../src/workspace/identities', () => ({ useHostsIdentities: () => [] }))
vi.mock('../src/workspace/TaskPane', () => ({}))
vi.mock('../src/lib/errors', () => ({ errorText: String, isOlderServiceError: () => false }))
vi.mock('../src/ipc', () => ({ invokerFor: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/composer/WaitingThreads', () => ({ PendingThreadsSection: () => null, SendingThreadRow: () => null }))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({
  ThreadSelectionScope: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/navigation/SidebarChats', () => ({
  SidebarChats: () => null,
  useChatThreadsFolded: () => [false, () => {}],
  useInAppChatHosts: () => () => false,
}))
vi.mock('../src/Menu', () => ({ Menu: () => null }))
vi.mock('../src/sidebar/projects/TaskRow', () => ({
  TaskRow: ({ task }: { task: Task }) => createElement('i', null, `[${task.title}]`),
}))
vi.mock('../src/navigation/ProjectFolderHead', () => ({
  ProjectFolderHead: (props: (typeof state.heads)[number]) => {
    state.heads.push(props)
    return createElement('b', null, props.name)
  },
}))

const { SidebarThreads } = await import('../src/navigation/SidebarThreads')

const repository = 'github.com/acme/garden'
const project = (id: string, name: string, own: Partial<Project> = {}): Project => ({
  id,
  name,
  root: `/work/${id}`,
  createdAt: 0,
  ...own,
})
const thread = (id: string, projectId: string, lastActiveAt: number, own: Partial<Task> = {}): Task => ({
  id,
  title: id,
  projectId,
  mode: 'current',
  workspaceId: null,
  status: 'idle',
  createdAt: lastActiveAt,
  lastActiveAt,
  pinnedAt: null,
  ...own,
})
const source = (host: string, projects: Project[], tasks: Task[]) => ({
  host,
  projects,
  tasks,
  active: tasks,
  done: [],
  store: null,
})
let dom: ReturnType<typeof mountFake> | null = null
const draw = () => {
  dom?.unmount()
  state.heads = []
  dom = mountFake()
  dom.render(createElement(SidebarThreads, { onNewThread() {} } as ComponentProps<typeof SidebarThreads>))
  return dom.text()
}
afterEach(() => {
  dom?.unmount()
  dom = null
})
const heads = () => state.heads.map(({ name, detail }) => (detail ? `${name} · ${detail}` : name))

beforeEach(() => {
  state.stored.clear()
  state.select.mockClear()
  state.computers = [
    { id: 'local', name: 'Desk', status: 'connected' },
    { id: 'attic', name: 'Attic', status: 'connected' },
  ]
  state.sources = [
    source('local', [project('p1', 'garden', { repository })], [thread('here', 'p1', 5)]),
    source(
      'attic',
      [project('p9', 'garden', { repository })],
      [thread('there', 'p9', 9), thread('over', 'p9', 1, { doneAt: 2 })],
    ),
  ]
})

it('lists a repository on two hosts as one group, one done fold, that starts threads on this computer', () => {
  const html = draw()
  expect(heads()).toEqual(['garden'])
  expect(html).toMatch(/\[there\].*\[here\].*1 done/)
  state.heads[0]!.onNewThread!()
  expect(state.select).toHaveBeenCalledWith('local', { kind: 'new', projectId: 'p1' })
})

it('keeps the group, its place and its fold while a host is offline', () => {
  draw()
  state.heads[0]!.onToggle()
  state.computers[1]!.status = 'offline'
  const html = draw()
  expect(heads()).toEqual(['garden'])
  expect(state.heads[0]!.shown).toBe(false)
  expect(html).not.toContain('[there]')
})

it('starts on the host with the latest thread when this computer lacks the project', () => {
  state.sources = state.sources.slice(1)
  draw()
  state.heads[0]!.onNewThread!()
  expect(state.select).toHaveBeenCalledWith('attic', { kind: 'new', projectId: 'p9' })
})

it('keeps projects that only share a name apart, each saying which it is', () => {
  state.sources = [
    source('local', [project('p1', 'garden', { repository })], [thread('here', 'p1', 5)]),
    // An older host does not say its repository.
    source('attic', [project('p9', 'garden')], [thread('there', 'p9', 9)]),
  ]
  draw()
  expect(heads()).toEqual(['garden · Attic', 'garden · Desk'])
})

it('lists threads outside any project once, with nothing to start in', () => {
  state.sources = [
    source('local', [], [thread('here', NO_PROJECT, 5)]),
    source('attic', [], [thread('there', NO_PROJECT, 9)]),
  ]
  draw()
  expect(heads()).toEqual(['No project'])
  expect(state.heads[0]!.onNewThread).toBeUndefined()
})
