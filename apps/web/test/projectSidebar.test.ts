import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { NO_PROJECT, type Project, type Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  ws: {} as Record<string, unknown>,
  menu: [] as { key?: string }[],
  viewOnly: false,
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\d+)\}/g, (_, index: string) => values?.[index] ?? ''),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => state.ws,
  useWorkspaceOf: () => state.ws,
  projectCtx: (id: string) => `project:${id}`,
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'mac', isLocal: true, invoke: vi.fn() }),
}))
vi.mock('../src/workspace/addProject', () => ({
  useAddProject: () => ({ busy: false, addDropped: vi.fn() }),
  pickHostFolder: vi.fn(),
}))
vi.mock('../src/sidebar/projects/sidebarExpansion', () => ({
  useSidebarExpansion: () => ({ isExpanded: () => true, setExpanded: vi.fn() }),
  useSharedSidebarSection: () => ({ open: true, setOpen: vi.fn() }),
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({
  ThreadSelectionScope: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/sidebar/projects/TaskRow', () => ({
  TaskRow: ({ task }: { task: Task }) => createElement('span', { 'data-thread': task.id }, task.title),
}))
vi.mock('../src/sidebar/projects/ThreadList', () => ({
  sectionRows: (sections: { items: Task[] }[], render: (task: Task) => ReactNode) =>
    sections.flatMap((section) => section.items.map((task) => ({ key: task.id, render: () => render(task) }))),
  ThreadList: ({ rows }: { rows: { key: string; render: () => ReactNode }[] }) =>
    rows.map((row) => createElement('div', { key: row.key }, row.render())),
}))
vi.mock('../src/Menu', () => ({
  useContextMenu: (_name: string, items: typeof state.menu) => {
    state.menu = items
    return { menu: null, onContextMenu: vi.fn(), onKeyDown: vi.fn() }
  },
  Dialog: () => null,
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: state.viewOnly, canWrite: () => !state.viewOnly }),
}))
vi.mock('../src/pages/pageIndex', () => ({ usePageIndex: () => ({ pages: new Map() }) }))
vi.mock('../src/pages/openPage', () => ({ openPage: vi.fn() }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/workspace/threadListMotion', () => ({ animateThreadListChange: vi.fn() }))
vi.mock('../src/sidebar/projects/threadUndo', () => ({ offerThreadUndo: vi.fn() }))
vi.mock('../src/workspace/identities', () => ({
  useIdentities: () => null,
  useProjectIdentity: () => null,
  refreshIdentities: vi.fn(),
}))
vi.mock('../src/settings/IdentityChip', () => ({ identityReason: String, identityTextColor: String }))
vi.mock('../src/sidebar/projects/ProjectHoverCard', () => ({ ProjectHoverCard: () => null }))
vi.mock('../src/sidebar/projects/ProjectRoutingDialog', () => ({ ProjectRoutingDialog: () => null }))
vi.mock('../src/sidebar/projects/CiSetup', () => ({ CiSetupDialog: () => null }))
vi.mock('../src/live/ShipSection', () => ({ ShipSection: () => null }))
vi.mock('@/components/ui/hover-card', () => ({
  HoverCard: ({ children }: { children: ReactNode }) => children,
  HoverCardTrigger: ({ children }: { children: ReactNode }) => createElement('div', {}, children),
}))
vi.mock('../src/FadeText', () => ({ FadeText: ({ text }: { text: string }) => createElement('span', {}, text) }))
import { ProjectSidebar } from '../src/sidebar/ProjectSidebar'

const project = (id: string, name: string) => ({ id, name }) as Project
const thread = (id: string, projectId: string, fields: Partial<Task> = {}) =>
  ({ id, title: `title-${id}`, projectId, status: 'idle', lastActiveAt: 1, ...fields }) as Task
const projects = [project('shop', 'Shop'), project('blog', 'Blog')]
const tasks = [
  thread('checkout', 'shop', { lastActiveAt: 5 }),
  thread('cart', 'shop', { lastActiveAt: 4 }),
  thread('shipped', 'shop', { doneAt: 3 }),
  thread('pinned', 'shop', { pinnedAt: 2 }),
  thread('post', 'blog'),
  thread('notes', NO_PROJECT),
]

function workspace(activeTaskId: string | null, composing: string | null = null) {
  return {
    ui: { activeTaskId },
    composing,
    tasks,
    projects,
    repos: {},
    unread: new Set<string>(),
    task: (id: string) => tasks.find((entry) => entry.id === id),
    projectOf: (ctx: string) =>
      projects.find(
        (entry) => `project:${entry.id}` === ctx || tasks.find((t) => t.id === ctx)?.projectId === entry.id,
      ),
    newTask: vi.fn(),
    openProject: vi.fn(),
  }
}

const listed = () =>
  [...renderToStaticMarkup(createElement(ProjectSidebar)).matchAll(/data-thread="([^"]+)"/g)].map((match) => match[1])

beforeEach(() => {
  state.menu = []
  state.viewOnly = false
})

it('lists only the open thread’s project: its pinned, open and finished threads, never another project’s', () => {
  state.ws = workspace('checkout')
  const html = renderToStaticMarkup(createElement(ProjectSidebar))
  expect(listed()).toEqual(['pinned', 'checkout', 'cart', 'shipped'])
  expect(html).toContain('Shop')
  expect(html).not.toContain('Blog')
})

it('follows an open project page and a new thread being written in a project', () => {
  state.ws = workspace('project:blog')
  expect(listed()).toEqual(['post'])
  state.ws = workspace('checkout', 'blog')
  expect(listed()).toEqual(['post'])
})

it('lists the threads without a project beside one of them, with New thread without a project', () => {
  state.ws = workspace('notes')
  const html = renderToStaticMarkup(createElement(ProjectSidebar))
  expect(listed()).toEqual(['notes'])
  expect(html).toContain('New thread without a project')
})

it('keeps New thread, Finish line… and Set up CI… in the open project’s menu', () => {
  state.ws = workspace('checkout')
  renderToStaticMarkup(createElement(ProjectSidebar))
  expect(state.menu.map((entry) => entry.key)).toEqual(expect.arrayContaining(['new', 'finish-line', 'ci', 'remove']))
})
