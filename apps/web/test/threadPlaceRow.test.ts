import { createElement, type ReactNode } from 'react'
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
  /** Each host's repositories, as its loaded store has them; a host left out has not loaded. */
  stores: {} as Record<string, { id: string; name: string; repository?: string | null }[]>,
  asked: {} as Record<string, unknown>,
  takesProjects: {} as Record<string, boolean | undefined>,
}))
vi.mock('../src/Menu', () => ({
  afterMenuCloses: (open: () => void) => open(),
  Menu: ({ label, icon, items }: { label: string; icon: ReactNode; items: () => MenuEntry[] }) => {
    state.menus[label] = items()
    return createElement('button', { 'aria-label': label }, icon)
  },
}))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({ copyText: async (text: string) => void state.events.push(`copy ${text}`) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
vi.mock('../src/navigation/SidebarChats', () => ({
  useInAppChatHosts: () => (host: string) => state.takesProjects[host],
}))
vi.mock('../src/git/hostQuery', () => ({
  queryInvokerFor: (host: string) => async (method: string) => {
    state.events.push(`${method} ${host}`)
    if (!state.asked[host]) throw new Error('away')
    return state.asked[host]
  },
}))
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
  useHostSelection: () => ({
    select: (host: string, to: { kind: string; projectId?: string }) =>
      state.events.push([to.kind, host, to.projectId].filter(Boolean).join(' ')),
  }),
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
    projectOf: (id: string) =>
      id === 't'
        ? { id: 'garden', name: 'garden', root: '/code/garden', repository: 'https://github.com/me/garden' }
        : undefined,
    newTask: (project?: string) => state.events.push(`new ${project ?? ''}`),
    openView: (id: string, view: { kind: string; repoId?: string }) =>
      state.events.push(`${view.kind} ${id} ${view.repoId}`),
  }
  return {
    useWorkspace: () => store,
    publishedStore: (host: string) => (state.stores[host] ? { projects: state.stores[host] } : null),
  }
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
/** What each chip says, by the first word of its label. */
const says = (task: Task) => {
  const html = renderToStaticMarkup(createElement(ThreadPlaceRow, { task }))
  return Object.fromEntries(
    [...html.matchAll(/<button aria-label="(\w+)[^"]*">(.*?)<\/button>/g)].map(([, chip, inside]) => [
      chip,
      inside!.replace(/<[^>]+>/g, ''),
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
  state.stores = {}
  state.asked = {}
  state.takesProjects = { server: true }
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

/** The rows of a menu's submenu, and pressing one. */
const HOST = 'Host: Mac mini'
const labelOf = (key: string) => {
  const { label } = state.menus[HOST]!.find((item) => item.key === key) as { label: ReactNode }
  return renderToStaticMarkup(createElement('b', null, label)).replace(/<[^>]+>/g, '')
}
const newOn = () => (state.menus[HOST]!.find((item) => item.key === 'new-on') as { submenu: MenuEntry[] }).submenu
const chooseHost = async (host: string) => {
  ;(newOn().find((item) => item.key === host) as { onSelect: () => void }).onSelect()
  await new Promise((done) => setTimeout(done))
}

it('starts another project from a project, here or on a host that can start one', async () => {
  state.computers.push({ id: 'old', name: 'Old', status: 'connected' }, { id: 'off', name: 'Off', status: 'connected' })
  state.takesProjects = { server: true, off: false }
  draw(chat)
  expect(labelOf('new').trim()).toBe('New project')
  expect(labelOf('new-on').trim()).toBe('New project on')
  expect(newOn().map((item) => item.key)).toEqual(['server'])
  choose(HOST, 'new')
  await chooseHost('server')
  expect(state.events).toEqual(['new here new-chat', 'new server new-chat'])
  // With no host that takes projects there is nothing to list, while the project can still go on elsewhere.
  state.takesProjects = {}
  expect(draw(chat)[HOST]).toEqual(['new', 'continue'])
  state.computers = [{ id: 'here', name: 'Mac mini', status: 'connected', local: true }]
  expect(draw(chat)[HOST]).toEqual(['new'])
})

it('starts a thread on another host in the same repository there', async () => {
  draw(thread)
  expect(labelOf('new').trim()).toBe('New thread')
  expect(labelOf('new-on').trim()).toBe('New thread on')
  // The same Git remote, whatever it is called there.
  state.stores.server = [
    { id: 'x', name: 'garden', repository: 'https://github.com/other/garden' },
    { id: 'y', name: 'plants', repository: 'https://github.com/me/garden' },
  ]
  await chooseHost('server')
  state.stores.server = [{ id: 'z', name: 'kitchen' }]
  await chooseHost('server')
  // Not loaded in this window: the host is asked, and one that does not answer still opens New thread.
  state.stores = {}
  state.asked.server = [{ id: 'y', name: 'plants', repository: 'https://github.com/me/garden' }]
  await chooseHost('server')
  state.asked = {}
  await chooseHost('server')
  expect(state.events).toEqual([
    'new server y',
    'new server',
    'projects.list server',
    'new server y',
    'projects.list server',
    'new server',
  ])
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

it('counts several repositories in place of listing them, with the branch they share', () => {
  const long = 'ramu/water-the-tomatoes-before-the-sun-is-high'
  const beds = ['garden', 'orchard', 'greenhouse'].map((repoName) => ({
    ...binding,
    repoId: repoName,
    repoName,
    cwd: `/code/${repoName}`,
    checkedOut: long,
  }))
  state.bindings = beds
  expect(says(thread)).toMatchObject({ Branch: `${long} · 3 repositories` })
  // The label and its tooltip still name them all.
  expect(Object.keys(draw(thread)).at(-1)).toBe(`Branch: garden: ${long}, orchard: ${long}, greenhouse: ${long}`)
  state.bindings = [beds[0], { ...beds[1], checkedOut: 'main' }]
  expect(says(thread)).toMatchObject({ Branch: '2 repositories' })
  state.bindings = [binding]
  expect(says(thread)).toMatchObject({ Folder: 'garden', Host: 'Mac mini', Branch: 'main' })
})

it('names the host in the row as lists do, and whole in its label', () => {
  state.computers = [{ id: 'here', name: 'This host', ownName: 'potting-shed.local', local: true, status: 'connected' }]
  expect(says(thread)).toMatchObject({ Host: 'potting-shed' })
  expect(Object.keys(draw(thread))).toContain('Host: potting-shed.local')
})
