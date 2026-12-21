import { beforeEach, expect, it, vi } from 'vitest'
import type { DirEntry, Project, RepositoryBinding } from '@ramu/shared/types'
import type { FileLinkMatch } from '@ramu/shared/workspace/fileLinkChecks'
import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'

const state = vi.hoisted(() => ({
  host: { id: 'studio', isLocal: false },
  invoke: vi.fn(() => Promise.resolve()),
  setSidebar: vi.fn(),
  openProject: vi.fn(),
  newTask: vi.fn(),
  select: vi.fn(),
  activeHost: 'studio',
  projects: [] as { id: string; root: string | null }[],
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  // The hooks run as plain functions here.
  useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useCallback: (run: unknown) => run,
}))
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: () => ({ data: undefined }),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string, args?: Record<string, string>) => (args ? value.replace('{0}', args['0']!) : value),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ ...state.host, status: 'connected', invoke: state.invoke }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ activeHost: state.activeHost, select: state.select }),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    projects: state.projects,
    repos: {},
    tasks: [],
    workspaceOf: (taskId: string) => `ws-${taskId}`,
    setSidebar: state.setSidebar,
    openProject: state.openProject,
    newTask: state.newTask,
  }),
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: false, canWrite: () => true }),
}))
vi.mock('../src/workspace/identities', () => ({
  useProjectIdentity: () => null,
  useIdentities: () => null,
  refreshIdentities: vi.fn(),
}))
vi.mock('../src/pages/pageIndex', () => ({ usePageIndex: () => ({ pages: new Map(), loaded: true }) }))
vi.mock('../src/components/project-icon', () => ({ useProjectIcons: () => undefined, refreshProjectIcons: vi.fn() }))
vi.mock('../src/models/LoginPicker', () => ({ LoginPicker: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/ipc', () => ({
  invoke: state.invoke,
  invokeOn: vi.fn(),
  invokeUncachedOn: vi.fn(),
  copyText: vi.fn(),
  ramu: { on: () => () => {} },
}))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: (error: Error) => error.message }))
import { useProjectMenu } from '../src/workspace/ProjectActions'
import { useOpenFileMatch } from '../src/workspace/useOpenFileLink'
import { explorerMenuEntries } from '../src/sidebar/explorer/menuEntries'
import { explorerTarget } from '../src/sidebar/explorer/explorerReveal'
import type { MenuEntry } from '../src/Menu'

const project: Project = { id: 'p1', name: 'web', root: '/code/web', createdAt: 0 }
const keys = (items: { key: string }[]) => items.map((item) => item.key)
const choose = (items: MenuEntry[], key: string) => {
  const item = items.find((entry) => entry.key === key)
  if (item && 'onSelect' in item) item.onSelect?.()
  else throw new Error(`No ${key} item`)
}
const on = (id: string, isLocal: boolean) => (state.host = { id, isLocal })

beforeEach(() => {
  vi.clearAllMocks()
  state.projects = []
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
})

it('offers Show in Files for a remote project instead of a Finder item, opening the project in the Explorer', () => {
  on('studio', false)
  const { items } = useProjectMenu(project)
  expect(keys(items)).toContain('files')
  expect(keys(items)).not.toContain('reveal')
  choose(items, 'files')
  expect(state.openProject).toHaveBeenCalledWith('p1')
  expect(state.setSidebar).toHaveBeenCalledWith('explorer')
  expect(state.select).not.toHaveBeenCalled()
})

it('brings a project’s own host on screen when the window shows another', () => {
  on('mini', false)
  choose(useProjectMenu(project).items, 'new')
  expect(state.newTask).toHaveBeenCalledWith('p1')
  expect(state.select).toHaveBeenCalledWith('mini', { kind: 'host' })
})

it('keeps Reveal in Finder for a project on this computer, beside Show in Files', () => {
  on('local', true)
  const { items } = useProjectMenu(project)
  expect(keys(items)).toEqual(expect.arrayContaining(['reveal', 'files']))
})

it('opens a folder outside a remote thread’s folders in Files on that host, not Finder', () => {
  on('studio', false)
  const folder: FileLinkMatch = { kind: 'folder', repoId: HOST_FILES_REPO, path: 'home/me/clone' }
  useOpenFileMatch('t1')(folder)
  expect(state.invoke).not.toHaveBeenCalled()
  expect(state.setSidebar).toHaveBeenCalledWith('explorer')
  expect(explorerTarget('studio', 'ws-t1')).toMatchObject({ repoId: HOST_FILES_REPO, path: 'home/me/clone' })
  // Another host's or thread's Explorer is not moved by it.
  expect(explorerTarget('local', 'ws-t1')).toBeNull()
  expect(explorerTarget('studio', 'ws-t2')).toBeNull()
})

it('reveals a folder outside a local thread’s folders in Finder', () => {
  on('local', true)
  const before = explorerTarget('studio', 'ws-t1')
  useOpenFileMatch('t1')({ kind: 'folder', repoId: HOST_FILES_REPO, path: 'Users/me/clone' })
  expect(state.invoke).toHaveBeenCalledWith('files.reveal', 't1', HOST_FILES_REPO, 'Users/me/clone')
  expect(state.setSidebar).not.toHaveBeenCalled()
  expect(explorerTarget('studio', 'ws-t1')).toBe(before)
})

it('opens a folder of the thread’s checkout in the Explorer on any host', () => {
  on('studio', false)
  useOpenFileMatch('t1')({ kind: 'folder', repoId: 'r1', path: 'src/app' })
  expect(state.setSidebar).toHaveBeenCalledWith('explorer')
  expect(explorerTarget('studio', 'ws-t1')).toMatchObject({ repoId: 'r1', path: 'src/app' })
})

it('leaves Reveal in Finder out of a remote tree’s menu and keeps it for this computer', () => {
  const entry: DirEntry = { name: 'src', path: 'src', kind: 'dir' }
  const menu = (isLocal: boolean) =>
    explorerMenuEntries({
      ws: {} as Parameters<typeof explorerMenuEntries>[0]['ws'],
      hostId: isLocal ? 'local' : 'studio',
      taskId: 't1',
      binding: { repoId: 'r1', repoName: 'web', cwd: '/code/web' } as RepositoryBinding,
      target: entry,
      targets: [entry],
      multi: false,
      busy: false,
      isLocal,
      pasteDir: 'src',
      setClip: () => {},
      begin: () => {},
      deletePicked: () => {},
      placeInto: () => Promise.resolve(true),
      paste: () => Promise.resolve(),
      download: () => {},
      systemFiles: [],
      copy: () => Promise.resolve(),
      fail: () => {},
    })
  expect(keys(menu(false))).not.toContain('reveal')
  choose(menu(true), 'reveal')
  expect(state.invoke).toHaveBeenCalledWith('files.reveal', 't1', 'r1', 'src')
})
