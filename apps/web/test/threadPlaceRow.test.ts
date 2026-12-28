import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Computer, type RepositoryBinding, type Task } from '@ramu/shared/types'
import type { MenuEntry } from '../src/Menu'

const state = vi.hoisted(() => ({
  menus: {} as Record<string, MenuEntry[]>,
  computers: [] as Partial<Computer>[],
  bindings: [] as unknown[],
  statuses: [] as unknown[],
  isLocal: true,
  events: [] as string[],
}))
vi.mock('../src/Menu', () => ({
  afterMenuCloses: (open: () => void) => open(),
  Menu: ({ label, items }: { label: string; items: () => MenuEntry[] }) => {
    state.menus[label] = items()
    return label
  },
}))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({ copyText: async (text: string) => void state.events.push(`copy ${text}`) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
vi.mock('../src/chat/openInstructions', () => ({ openChatContext: () => state.events.push('context') }))
vi.mock('../src/git/SwitchBranch', () => ({ SwitchBranch: () => null }))
vi.mock('../src/git/useGitChangeCount', () => ({ useGitChanges: () => ({ branch: 'main', statuses: state.statuses }) }))
vi.mock('../src/workspace/WorktreeManagerHost', () => ({
  openWorktreeManager: (project: { id: string }) => state.events.push(`worktrees ${project.id}`),
}))
vi.mock('../src/workspace/ChangeFolderDialog', () => ({ ChangeFolderDialog: () => null }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: state.computers }) }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    id: 'here',
    isLocal: state.isLocal,
    invoke: async (...args: unknown[]) => void state.events.push(args.join(' ')),
  }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ select: (host: string, to: { kind: string }) => state.events.push(`${to.kind} ${host}`) }),
}))
vi.mock('../src/workspace/threadScreen', () => ({
  askThread: (_: string, action: string) => state.events.push(action),
}))
vi.mock('../src/workspace/workspace', () => {
  const store = {
    task: (id: string) => (id === 'c' ? chat : thread),
    tasks: [],
    projects: [],
    get bindings() {
      return { t: state.bindings, c: [] }
    },
    projectOf: (id: string) => (id === 't' ? { id: 'garden', name: 'garden', root: '/code/garden' } : undefined),
    newTask: (project?: string) => state.events.push(`new ${project ?? ''}`),
    openView: (id: string, view: { kind: string; repoId?: string }) =>
      state.events.push(`${view.kind} ${id} ${view.repoId}`),
  }
  return { useWorkspace: () => store }
})
import { ThreadPlaceRow } from '../src/composer/ThreadPlaceRow'

const thread = { id: 't', projectId: 'garden', title: 'Water', mode: 'current', branch: 'main' } as Task
const chat = {
  ...thread,
  id: 'c',
  projectId: NO_PROJECT,
  branch: null,
  contextItems: 0,
  channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
} as Task
const binding: Partial<RepositoryBinding> = {
  repoId: 'r',
  repoName: 'garden',
  cwd: '/code/garden',
  mode: 'current',
  setupState: 'ready',
}

const draw = (task: Task) => {
  state.menus = {}
  renderToStaticMarkup(createElement(ThreadPlaceRow, { task }))
  return Object.fromEntries(
    Object.entries(state.menus).map(([label, items]) => [
      label,
      items.filter((item) => !item.separator).map((item) => item.key),
    ]),
  )
}
const choose = (menu: string, key: string) => {
  const entry = state.menus[menu]!.find((item) => item.key === key)! as { onSelect: () => void }
  entry.onSelect()
}

beforeEach(() => {
  state.events = []
  state.isLocal = true
  state.bindings = [binding]
  state.statuses = []
  state.computers = [
    { id: 'here', name: 'Mac mini', status: 'connected', local: true },
    { id: 'server', name: 'Server', status: 'connected' },
    { id: 'away', name: 'Laptop', status: 'offline' },
  ]
})

it('names a thread’s folder, host and branch, each with what can be done with it', () => {
  expect(draw(thread)).toEqual({
    'Folder: /code/garden': ['reveal', 'copy-path', 'terminal', 'change', 'worktrees'],
    'Host: Mac mini': ['new', 'new-on', 'continue'],
    'Branch: main': ['switch-r', 'copy-branch-r'],
  })
  choose('Folder: /code/garden', 'reveal')
  choose('Folder: /code/garden', 'copy-path')
  choose('Folder: /code/garden', 'terminal')
  choose('Host: Mac mini', 'new')
  choose('Host: Mac mini', 'continue')
  choose('Folder: /code/garden', 'worktrees')
  choose('Branch: main', 'copy-branch-r')
  expect(state.events).toEqual([
    'files.reveal t r ',
    'copy /code/garden',
    'terminal t r',
    'new garden',
    'continue-host',
    'worktrees garden',
    'copy main',
  ])
  const on = state.menus['Host: Mac mini']!.find((item) => item.key === 'new-on') as { submenu: MenuEntry[] }
  expect(on.submenu.map((item) => item.key)).toEqual(['server'])
})

it('shows nothing a folder on another host or a single host cannot do', () => {
  state.isLocal = false
  state.computers = [{ id: 'here', name: 'Server', status: 'connected' }]
  const shown = draw(thread)
  expect(shown['Folder: /code/garden']).toEqual(['copy-path', 'terminal', 'change', 'worktrees'])
  expect(shown['Host: Server']).toEqual(['new'])
})

it('leaves out the branch where there is no Git, and gives a project its context instead of another folder', () => {
  state.bindings = [{ ...binding, notGit: true, folderOnly: true }]
  expect(Object.keys(draw(thread))).toEqual(['Folder: /code/garden', 'Host: Mac mini'])
  expect(draw(chat)).toEqual({ Folder: ['terminal', 'context'], 'Host: Mac mini': ['new', 'new-on', 'continue'] })
})

it('names each repository’s branch where a thread works in several', () => {
  const api = { ...binding, repoId: 'a', repoName: 'api', cwd: '/code/api', checkedOut: 'dev' }
  state.bindings = [binding, api, { ...api, repoId: 'w', repoName: 'web' }]
  state.statuses = [
    { repoId: 'r', status: { branch: 'main' } },
    { repoId: 'w', status: { branch: null } },
  ]
  const label = 'Branch: garden: main, api: dev, web: Detached HEAD'
  expect(draw(thread)[label]).toEqual([
    'repo-r',
    'switch-r',
    'copy-branch-r',
    'repo-a',
    'switch-a',
    'copy-branch-a',
    'repo-w',
    'switch-w',
  ])
  choose(label, 'copy-branch-a')
  expect(state.events).toEqual(['copy dev'])
})
