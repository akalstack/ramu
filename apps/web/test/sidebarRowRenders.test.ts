import { createElement, memo, useSyncExternalStore, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { NO_PROJECT, type AgentSettings, type Task } from '@ramu/shared/types'
import { mountFake } from './fakeDom'

// The host's store as the rows read it: `useRowSelect` follows it as the real hook follows the published store.
const state = vi.hoisted(() => ({
  store: null as null | Record<string, unknown>,
  listeners: new Set<() => void>(),
  renders: new Map<string, number>(),
  card: {} as { projectName?: string },
}))
const publish = (store: Record<string, unknown>) => {
  state.store = store
  for (const listener of state.listeners) listener()
}
const subscribe = (listener: () => void) => {
  state.listeners.add(listener)
  return () => void state.listeners.delete(listener)
}
vi.mock('../src/sidebar/projects/ProjectHoverCard', () => ({ ProjectHoverCard: () => null }))
vi.mock('../src/workspace/workspace', () => ({
  useRowSelect: (select: (store: unknown) => unknown) => useSyncExternalStore(subscribe, () => select(state.store)),
  useRowStoreReader: () => () => state.store,
}))
// Each drawing of a row asks once for its waiting messages, which counts how often each row is drawn.
vi.mock('../src/composer/outbox', () => ({
  useWaitingMessages: (taskId: string) => {
    state.renders.set(taskId, (state.renders.get(taskId) ?? 0) + 1)
    return null
  },
}))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text, formatCount: String }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', status: 'connected', isLocal: true, invoke: vi.fn() }),
}))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ activeHost: 'local', select() {} }) }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: false, canWrite: () => true }),
}))
vi.mock('../src/models/LoginPicker', () => ({ LoginPicker: () => null }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ initialSettings: {} }),
  useInitialSettingsReader: () => () => ({}),
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({ useBulkActionsContext: () => null }))
vi.mock('../src/sidebar/projects/threadSelection', () => ({
  threadSelection: { toggle() {}, range() {}, clear() {} },
  useThreadSelection: () => new Set<string>(),
}))
vi.mock('../src/Menu', () => ({ useContextMenu: () => ({ onContextMenu() {}, onKeyDown() {}, menu: null }) }))
vi.mock('@/components/ui/hover-card', () => ({
  HoverCard: ({ children }: { children: ReactNode }) => children,
  HoverCardTrigger: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/sidebar/projects/ThreadHoverCard', () => ({
  ThreadHoverCard: (props: { projectName?: string }) => {
    state.card = props
    return null
  },
}))
vi.mock('../src/sidebar/projects/TaskStateIcon', () => ({
  useStateIconIsPullRequest: () => false,
  TaskEnd: ({ children }: { children: ReactNode | ((time: ReactNode) => ReactNode) }) =>
    typeof children === 'function' ? children(null) : children,
}))
vi.mock('../src/sidebar/projects/AgentStack', () => ({ AgentStack: () => null }))
vi.mock('../src/sidebar/projects/rowRequest', () => ({
  rowRequest: () => null,
  rowRequestText: () => '',
}))
vi.mock('@/components/desktop-button', () => ({ Button: () => null }))
vi.mock('../src/FadeText', () => ({ FadeText: ({ text }: { text: string }) => text }))

const { TaskRow } = await import('../src/sidebar/projects/TaskRow')
const { keepNewerTasks } = await import('../src/workspace/workspaceModel')
const Row = memo(TaskRow)

const thread = (index: number, snapshotAt: number): Task => ({
  id: `t${index}`,
  title: `Thread ${index}`,
  projectId: 'p',
  mode: 'current',
  workspaceId: null,
  status: 'idle',
  createdAt: 1,
  lastActiveAt: 1,
  pinnedAt: null,
  snapshotAt,
})
const storeOf = (tasks: Task[], unread: string[] = []) => ({
  tasks,
  workspaces: [],
  bindings: {},
  ui: { activeTaskId: null, openTaskIds: [] },
  composing: null,
  unread: new Set(unread),
})
const list = (tasks: Task[]) =>
  createElement('div', null, ...tasks.map((task) => createElement(Row, { key: task.id, task, wide: true })))
const drawn = () => [...state.renders.values()].reduce((sum, count) => sum + count, 0)

afterEach(() => {
  state.renders.clear()
  state.listeners.clear()
})

it('draws again only the row of the thread a list refresh changed', () => {
  let tasks = Array.from({ length: 40 }, (_, index) => thread(index, 1))
  publish(storeOf(tasks))
  const dom = mountFake()
  dom.render(list(tasks))
  expect(drawn()).toBe(40)

  // The host answers with every thread read again, one of them renamed.
  state.renders.clear()
  const read = Array.from({ length: 40 }, (_, index) => thread(index, 2))
  read[7] = { ...read[7]!, title: 'Renamed' }
  tasks = keepNewerTasks(tasks, read)
  dom.update(() => {
    publish(storeOf(tasks))
    dom.render(list(tasks))
  })
  expect(drawn()).toBe(1)
  expect(state.renders.get('t7')).toBe(1)
  expect(dom.text()).toContain('Renamed')

  // A fact the row reads from the store, such as unread, draws that row alone.
  state.renders.clear()
  dom.update(() => publish(storeOf(tasks, ['t3'])))
  expect([...state.renders]).toEqual([['t3', 1]])
  dom.unmount()
})

it('drew every row again on each refresh when the list took each read as it came', () => {
  // As the list was: every thread a new object from each read, and rows that were not memoized.
  const plain = (tasks: Task[]) =>
    createElement('div', null, ...tasks.map((task) => createElement(TaskRow, { key: task.id, task, wide: true })))
  const tasks = Array.from({ length: 40 }, (_, index) => thread(index, 1))
  publish(storeOf(tasks))
  const dom = mountFake()
  dom.render(plain(tasks))
  state.renders.clear()
  const read = Array.from({ length: 40 }, (_, index) => thread(index, 2))
  dom.update(() => {
    publish(storeOf(read))
    dom.render(plain(read))
  })
  expect(drawn()).toBe(40)
  dom.unmount()
})

it('keeps a thread that reads the same, and never takes an older read over a newer one', () => {
  const held = [thread(1, 5), thread(2, 5)]
  // Read again with nothing changed: the same list and the same threads.
  const same = keepNewerTasks(held, [thread(1, 6), thread(2, 6)])
  expect(same).toBe(held)
  // A late answer read before the last one does not bring back what it said then.
  const late = keepNewerTasks(same, [{ ...thread(1, 5.5), title: 'Old title' }, thread(2, 5.5)])
  expect(late).toBe(held)
  // A newer read that changes one thread replaces only that one.
  const renamed = keepNewerTasks(late, [{ ...thread(1, 7), title: 'New title' }, thread(2, 7)])
  expect(renamed[0]!.title).toBe('New title')
  expect(renamed[1]).toBe(held[1])
  // One that moved to another model is taken too, since its cards name it.
  const settings = { provider: 'claude-code', model: 'claude-opus-5-6', effort: null } as AgentSettings
  const runs = (at: number, model: string, cursor: number) => ({
    ...thread(1, at),
    mainSession: { id: 's', settings: { ...settings, model }, cursor, lastSeq: cursor },
  })
  const before = [runs(1, 'claude-opus-5-6', 1)]
  expect(keepNewerTasks(before, [runs(2, 'claude-opus-5-6', 9)])).toBe(before)
  expect(keepNewerTasks(before, [runs(3, 'claude-sonnet-5-6', 9)])[0]!.mainSession?.settings.model).toBe(
    'claude-sonnet-5-6',
  )
  // A thread the host no longer lists leaves the list.
  expect(keepNewerTasks(renamed, [thread(2, 8)])).toEqual([held[1]])
})

it("gives the hover card the project's name, and none for a thread outside any project", () => {
  const cardProject = (task: Task, projectName: string) => {
    publish(storeOf([task]))
    const dom = mountFake()
    dom.render(createElement(TaskRow, { task, projectName, wide: true }))
    dom.unmount()
    return state.card.projectName
  }
  expect(cardProject({ ...thread(1, 1), projectId: 'ramu' }, 'Ramu')).toBe('Ramu')
  expect(cardProject({ ...thread(1, 1), projectId: NO_PROJECT }, 'No project')).toBeUndefined()
})
