import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import type { MenuEntry } from '../src/Menu'

const state = vi.hoisted(() => ({
  row: null as null | (() => unknown[]),
  viewOnly: false,
  activeHost: 'studio',
  events: [] as string[],
  calls: [] as unknown[][],
  tasks: [] as unknown[],
  bindings: {} as Record<string, unknown[]>,
}))
vi.mock('../src/navigation/channelKinds', () => ({ useChannelKind: () => undefined }))
vi.mock('../src/sidebar/projects/ProjectHoverCard', () => ({ ProjectHoverCard: () => null }))
vi.mock('../src/composer/outbox', () => ({ useWaitingMessages: () => null }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({
    computers: [
      { id: 'studio', name: 'Studio', status: 'connected' },
      { id: 'mini', name: 'Mini', status: 'connected' },
    ],
  }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    id: 'studio',
    status: 'connected',
    isLocal: true,
    invoke: async (...call: unknown[]) => void state.calls.push(call),
  }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({
    activeHost: state.activeHost,
    select: (_host: string, to: { taskId: string }) => void state.events.push(`open ${to.taskId}`),
  }),
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: state.viewOnly, canWrite: () => !state.viewOnly }),
}))
vi.mock('../src/workspace/workspace', () => {
  const store = {
    get tasks() {
      return state.tasks
    },
    workspaces: [{ id: 'w', name: 'Garden', path: '/work/garden', branch: 'feat/water' }],
    get bindings() {
      return state.bindings
    },
    ui: { openTaskIds: [], activeTaskId: null },
    unread: new Set(),
    refresh: async () => {},
    projectOf: (id: string) => (id === 'c1' ? undefined : { id: 'garden', name: 'garden', root: '/code/garden' }),
    openTask: (id: string) => void state.events.push(`open ${id}`),
  }
  return {
    useWorkspace: () => store,
    useRowStore: () => store,
    useRowSelect: (select: (value: typeof store) => unknown) => select(store),
    useRowStoreReader: () => () => store,
  }
})
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ initialSettings: {} }),
  useInitialSettingsReader: () => () => ({}),
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({ useBulkActionsContext: () => ({}) }))
vi.mock('../src/sidebar/projects/threadSelection', () => ({
  threadSelection: {},
  useThreadSelection: () => new Set<string>(),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (whole, key: string) => values?.[key] ?? whole),
}))
vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys }))
vi.mock('../src/Menu', () => ({
  afterMenuCloses: (open: () => void) => open(),
  Dialog: () => null,
  useContextMenu: (_name: string, items: () => unknown[]) => {
    state.row = items
    return { onContextMenu() {}, onKeyDown() {}, openBelow() {}, menu: null }
  },
}))
vi.mock('../src/components/desktop-button', () => ({ Button: () => null }))
vi.mock('../src/sidebar/projects/TaskStateIcon', () => ({
  useStateIconIsPullRequest: () => false,
  TaskEnd: () => null,
}))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
vi.mock('../src/ipc', () => ({ copyText: async () => {} }))
const asked = vi.hoisted(() => vi.fn())
vi.mock('../src/workspace/threadScreen', () => ({
  askThread: (id: string, action: string) => {
    state.events.push(`${action} ${id}`)
    asked()
  },
  useThreadScreen() {},
}))
import { TaskRow } from '../src/sidebar/projects/TaskRow'
import { ipcQueryKeyOn, queryClient } from '../src/dataQueries'
import { useOpenThreadMenu } from '../src/workspace/threadMenu'
import { setGroupedProjects } from '../src/navigation/projectGroups'

const thread: Task = {
  id: 't1',
  projectId: 'garden',
  title: 'Water the beds',
  mode: 'worktree',
  workspaceId: 'w',
  status: 'idle',
  executionState: 'idle',
  branch: 'feat/water',
  createdAt: 1,
  pinnedAt: null,
  lastActiveAt: 1,
}
const chat: Task = {
  ...thread,
  id: 'c1',
  projectId: NO_PROJECT,
  workspaceId: null,
  branch: null,
  channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
}

type Shown = string | { [folder: string]: Shown[] }
/** What the person reads: words, shortcut and grey, with submenus inside. */
const read = (entries: MenuEntry[]): Shown[] =>
  entries.map((entry) => {
    if (entry.separator) return '—'
    if (entry.heading !== undefined) return `# ${entry.heading}`
    const words = renderToStaticMarkup(createElement('i', null, entry.label))
    if (entry.submenu) return { [words]: read(entry.submenu) }
    return [words, entry.keys, entry.danger && 'danger', entry.disabled && 'grey'].filter(Boolean).join(' ')
  })
const words = (shown: Shown[]): unknown[] =>
  shown.map((entry) =>
    typeof entry === 'string'
      ? entry.replace(/<[^>]+>/g, '').trim()
      : Object.entries(entry).map(([folder, items]) => [folder.replace(/<[^>]+>/g, '').trim(), words(items)])[0],
  )
const row = (task: Task) => {
  renderToStaticMarkup(createElement(TaskRow, { task }))
  return state.row!() as MenuEntry[]
}
const title = (task: Task) => {
  let entries: MenuEntry[] = []
  const Title = () => {
    entries = useOpenThreadMenu(task).entries()
    return null
  }
  renderToStaticMarkup(createElement(Title))
  return entries
}
/** Select is the one entry a list row adds. */
const withoutSelect = (entries: MenuEntry[]) =>
  entries.filter((entry) => entry.key !== 'select').filter((entry, index) => index > 0 || !entry.separator)

beforeEach(() => {
  state.viewOnly = false
  state.activeHost = 'studio'
  state.events = []
  state.tasks = [thread, chat]
})

const cases: Record<string, Task> = {
  'a running thread': { ...thread, status: 'running', startedFrom: { groupId: 'g', taskId: 'c1', title: 'Chat' } },
  'a done thread': { ...thread, doneAt: 5 },
  'a fork': { ...thread, id: 't2', startedFrom: { groupId: 'fork:1', taskId: 't1', title: 'Water the beds' } },
  'a chat': chat,
  'a chat app’s conversation': { ...chat, id: 'c2', channel: { id: 'tg', name: 'Telegram', kept: true } },
  'an archived thread': { ...thread, status: 'archived' },
}
for (const [name, task] of Object.entries(cases))
  for (const viewOnly of [false, true])
    it(`gives the row and the title one menu for ${name}${viewOnly ? ' on a view-only device' : ''}`, () => {
      state.viewOnly = viewOnly
      const onRow = row(task)
      expect(read(withoutSelect(onRow))).toEqual(read(title(task)))
      expect(onRow.some((entry) => entry.key === 'select')).toBe(!viewOnly && task.status !== 'archived')
      // Another host's row offers the same, with nothing greyed out or missing.
      state.activeHost = 'mini'
      expect(read(row(task))).toEqual(read(title(task)))
    })

it('orders a thread’s menu by use, without what the row under the message box offers', () => {
  expect(words(read(title({ ...cases['a fork']!, status: 'running' })))).toEqual([
    'Rename…',
    'Rename workspace…',
    'Pin',
    'Copy link',
    'Copy conversation as text',
    '—',
    'Continue in new thread',
    'Merge back into Water the beds',
    '—',
    'Find in conversation mod+f',
    'Hide tool calls',
    'Agents mod+alt+a',
    'Side questions mod+shift+a',
    '—',
    'Pull requests…',
    'Schedule a message…',
    '# Reports to Water the beds',
    'Stop reporting back',
    ['Follow in project…', expect.anything()],
    'Report a problem…',
    '—',
    'Mark done',
    'Archive',
    'Stop thread',
    '—',
    'Delete… danger',
  ])
})

it('shows a view-only device only what it may do', () => {
  state.viewOnly = true
  expect(title(thread).map((entry) => entry.key)).toEqual([
    'place-0',
    'copy-path',
    'sep-place',
    'copy',
    'sep-find',
    'find',
    'tool-calls',
    'agents',
    'aside',
  ])
})

it('opens the thread first, then acts, from a row on any host', () => {
  const choose = (key: string) => {
    const entry = row(thread).find((item) => item.key === key)!
    if (!entry.separator && entry.heading === undefined) entry.onSelect!()
  }
  for (const action of ['find', 'aside', 'agents']) {
    state.events = []
    choose(action)
    expect(state.events).toEqual(['open t1', `${action} t1`])
  }
  state.activeHost = 'mini'
  state.events = []
  choose('schedule')
  expect(state.events).toEqual(['open t1', 'schedule t1'])
})

it('gives every row of a project’s menu something to do, and pauses or resumes the project itself', () => {
  for (const [paused, label, method, ...button] of [
    [false, 'Pause project', 'chats.pauseFrom', 'menu'],
    [true, 'Resume project', 'chats.resume'],
  ] as const) {
    state.calls = []
    const entries = title({ ...chat, paused }).flatMap((entry) =>
      entry.separator || entry.heading !== undefined ? [] : [entry],
    )
    expect(entries.filter((entry) => !entry.submenu && !entry.onSelect)).toEqual([])
    const chosen = entries.find((entry) => words(read([entry]))[0] === label)!
    chosen.onSelect!()
    expect(state.calls).toEqual([[method, 'c1', ...button]])
  }
})

it('offers a project’s threads and files beside its details, with its context once it was read', () => {
  const labels = () => words(read(title(chat)))
  const at = (list: unknown[]) => list.slice(list.indexOf('Project details'), list.indexOf('Project details') + 3)
  expect(at(labels())).toEqual(['Project details', 'Threads', 'Files'])
  queryClient.setQueryData(ipcQueryKeyOn('studio', 'chats.context', 'c1'), [
    { kind: 'repository', id: 'garden', name: 'garden', path: '/code/garden' },
    { kind: 'folder', path: '/notes/plans', name: 'plans' },
  ])
  expect(at(labels())).toEqual(['Project details', 'Threads', ['Files', ['Project folder', 'garden', 'plans']]])
  state.viewOnly = true
  expect(at(labels()).slice(0, 2)).toEqual(['Project details', 'Threads'])
  expect(labels()).not.toContain('Files')
  queryClient.clear()
})

it('says where a thread works when no row under a message box does', () => {
  const place = (task: Task) => words(read(title(task))).slice(0, 2)
  const starting = { ...thread, executionState: undefined } as Task
  expect(place(thread)[0]).toBe('Rename…')
  expect(place(starting)).toEqual(['# garden · Isolated worktree · feat/water', 'Copy path'])
  expect(place({ ...starting, mode: 'current', workspaceId: null, branch: 'main' })[0]).toBe(
    '# garden · Current checkout · main',
  )
  state.bindings = {
    t1: [
      { repoId: 'g', repoName: 'garden', checkedOut: 'main' },
      { repoId: 'a', repoName: 'api', checkedOut: 'dev' },
    ],
  }
  state.viewOnly = true
  expect(place(thread)).toEqual(['# garden · Isolated worktree · main', '# api · Isolated worktree · dev'])
  state.bindings = {}
})

it('offers a project the groups of every host, a new one and the way out, but not on a host that keeps none', () => {
  const work = { id: 'g', name: 'Work', place: 0, at: 1 }
  const source = (host: string, tasks: Task[]) => ({ host, store: null, projects: [], tasks }) as never
  const project = { ...chat, group: work }
  setGroupedProjects([
    source('studio', [project]),
    source('mini', [{ ...chat, id: 'c3', group: { ...work, id: 'h', name: 'Home', place: 1 } }]),
  ])
  const offered = (task: Task) => {
    const entry = title(task).find((each) => each.key === 'group')
    if (!entry || !('submenu' in entry)) return undefined
    return entry.submenu!.map((each): [string, boolean] => [each.key, 'selected' in each && !!each.selected])
  }
  expect(offered(project)).toEqual([
    ['g', true],
    ['h', false],
    ['groups-separator', false],
    ['new-group', false],
    ['no-group', false],
  ])
  expect(offered({ ...chat, group: null })?.map(([key]) => key)).toEqual(['g', 'h', 'groups-separator', 'new-group'])
  expect(offered(chat)).toBeUndefined()
  expect(offered(thread)).toBeUndefined()
})
