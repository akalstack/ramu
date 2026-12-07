import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NO_PROJECT, type Project, type Task } from '@ramu/shared/types'
import type { MergedPullRequestRow } from '@ramu/shared/pullRequests'

const state = vi.hoisted(() => ({
  ws: {} as Record<string, unknown>,
  hosts: ['mac'],
  tasks: {} as Record<string, Task[]>,
  filters: {
    status: 'active',
    project: null as string | null,
    identity: null as string | null,
    grouping: 'needs' as 'needs' | 'board',
  },
  topic: null as { id: string; title: string; threadIds: string[] } | null,
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\d+)\}/g, (_, index: string) => values?.[index] ?? ''),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => state.ws }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac', status: 'connected' }) }))
vi.mock('../src/ramu/topics', () => ({
  selectTopic: vi.fn(),
  useSelectedTopic: () => state.topic?.id ?? null,
  useRamuTopics: () => ({ data: state.topic ? [state.topic] : [] }),
}))
vi.mock('../src/workspace/addProject', () => ({ useAddProject: () => ({ busy: false, addDropped: vi.fn() }) }))
vi.mock('../src/sidebar/projects/sidebarExpansion', () => ({
  useSidebarExpansion: () => ({ isExpanded: () => true, setExpanded: vi.fn() }),
  useSharedSidebarSection: () => ({ open: true, setOpen: vi.fn() }),
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({
  ThreadSelectionScope: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/workspace/computers', () => ({
  useScopedHosts: () => state.hosts.map((id) => ({ id })),
  useComputers: () => ({ computers: state.hosts.map((id) => ({ id, name: id })) }),
}))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: () => [] }))
vi.mock('@tanstack/react-query', async (actual) => ({
  ...(await actual<typeof import('@tanstack/react-query')>()),
  useQueries: () => [],
}))
vi.mock('../src/git/PullRequestsPage', () => ({ showPullRequest: vi.fn() }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: vi.fn() }))
vi.mock('../src/Menu', () => ({ timeAgo: () => '1h' }))
vi.mock('../src/workspace/identities', () => ({ useHostsIdentities: () => () => undefined }))
vi.mock('../src/sidebar/threadFilters', () => ({
  useThreadFilters: () => state.filters,
  isFiltered: (filters: typeof state.filters) => filters.status !== 'active' || filters.project !== null,
  clearThreadFilters: vi.fn(),
}))
vi.mock('../src/work/hostThreads', () => ({
  useHostThreads: (hosts: { id: string }[]) =>
    hosts.map(({ id }) => ({ host: id, tasks: state.tasks[id] ?? [], projects, store: null })),
  MergedRow: ({
    task,
    source,
    depth = 0,
    hideAgents,
  }: {
    task: Task
    source: { host: string }
    depth?: number
    hideAgents?: boolean
  }) =>
    createElement(
      'span',
      {
        'data-thread': `${'-'.repeat(depth)}${task.id}`,
        'data-host': source.host,
        'data-project':
          task.projectId === NO_PROJECT ? 'No project' : projects.find((p) => p.id === task.projectId)?.name,
        'data-agents': !hideAgents,
      },
      task.title,
    ),
}))
vi.mock('../src/sidebar/ThreadBoard', () => ({
  BoardRow: ({ task }: { task: Task }) =>
    createElement('span', { 'data-thread': task.id, 'data-board': '' }, task.title),
}))
vi.mock('../src/sidebar/projects/OlderDoneRow', () => ({
  DoneThreadList: ({ rows }: { rows: { key: string; render: () => ReactNode }[] }) =>
    rows.map((row) => createElement('div', { key: row.key }, row.render())),
}))
vi.mock('../src/sidebar/projects/Collapse', () => ({
  Collapse: ({ children }: { children: ReactNode }) => createElement('div', {}, children),
}))
import { WorkList } from '../src/work/WorkList'

const projects = [
  { id: 'shop', name: 'Shop' },
  { id: 'blog', name: 'Blog' },
] as Project[]
const thread = (id: string, projectId: string, fields: Partial<Task> = {}) =>
  ({ id, title: `title-${id}`, projectId, status: 'idle', lastActiveAt: 1, providers: ['codex'], ...fields }) as Task

function render(
  tasks: Task[],
  others: Record<string, Task[]> = {},
  { query = '', pullRequests = [] }: { query?: string; pullRequests?: MergedPullRequestRow[] } = {},
) {
  state.ws = { ui: { activeTaskId: tasks[0]?.id ?? null }, tasks, projects, unread: new Set<string>() }
  state.tasks = { mac: tasks, ...others }
  state.hosts = ['mac', ...Object.keys(others)]
  const html = renderToStaticMarkup(createElement(WorkList, { query, pullRequests }))
  return { html, listed: [...html.matchAll(/data-thread="([^"]+)"/g)].map((match) => match[1]) }
}

it('lists every project’s threads by state, naming each one’s project, with Done last', () => {
  const { html, listed } = render([
    thread('cart', 'shop', { lastActiveAt: 4 }),
    thread('post', 'blog', { status: 'needs-input' }),
    thread('notes', NO_PROJECT, { status: 'running' }),
    thread('kept', 'shop', { pinnedAt: 2 }),
    thread('shipped', 'shop', { doneAt: 3 }),
  ])
  expect(listed).toEqual(['kept', 'post', 'notes', 'cart', 'shipped'])
  for (const heading of ['Pinned', 'Needs you', 'Running', 'Idle', 'Done']) expect(html).toContain(heading)
  expect(html).toContain('data-project="Blog"')
  expect(html).toContain('data-project="No project"')
})

it('groups the open threads as a board by lifecycle state when asked, with Done still last', () => {
  state.filters.grouping = 'board'
  try {
    const { html, listed } = render([
      thread('cart', 'shop', { status: 'running', executionState: 'running' }),
      thread('post', 'blog', { status: 'needs-input', executionState: 'needs-input' }),
      thread('eta', 'shop', {
        executionState: 'idle',
        lifecycle: { state: 'verified', verified: { checks: ['pnpm test'] } },
      }),
      thread('shipped', 'shop', { doneAt: 3 }),
    ])
    expect(listed).toEqual(['cart', 'post', 'eta', 'shipped'])
    for (const heading of ['Running', 'Waiting', 'Verified', 'Done']) expect(html).toContain(heading)
    expect(html).not.toContain('Needs you')
  } finally {
    state.filters.grouping = 'needs'
  }
})

it('nests a thread under the thread that started it', () => {
  const { listed } = render([
    thread('parent', 'shop', { lastActiveAt: 2 }),
    thread('review', 'shop', { lastActiveAt: 5, startedFrom: { groupId: 'g', taskId: 'parent', title: null } }),
  ])
  expect(listed).toEqual(['parent', '-review'])
})

it('drops the agent mark only while every thread has the same one agent', () => {
  expect(render([thread('a', 'shop'), thread('b', 'blog')]).html).toContain('data-agents="false"')
  expect(render([thread('a', 'shop'), thread('b', 'blog', { providers: ['claude-code'] })]).html).toContain(
    'data-agents="true"',
  )
})

it('says when there are no threads', () => {
  expect(render([]).html).toContain('No threads yet')
})

it('follows the Ramu selection: a topic lists only the threads it started', () => {
  state.topic = { id: 'billing', title: 'Billing revamp', threadIds: ['b'] }
  try {
    const { html, listed } = render([thread('a', 'shop'), thread('b', 'blog')])
    expect(listed).toEqual(['b'])
    expect(html).toContain('Threads in Billing revamp')
  } finally {
    state.topic = null
  }
  expect(render([thread('a', 'shop'), thread('b', 'blog')]).listed).toEqual(['a', 'b'])
})

it('lists every host’s threads, with or without a project, and counts each one once', () => {
  const { html, listed } = render([thread('cart', 'shop', { status: 'running' })], {
    mini: [thread('connect', NO_PROJECT, { status: 'running' }), thread('old', 'blog', { status: 'archived' })],
  })
  expect(listed).toEqual(['cart', 'connect'])
  expect(html).toContain('data-host="mini"')
  expect(html).toMatch(/Running[\s\S]*?>2</)
  expect(html).not.toContain('Archived')
})

describe('filters', () => {
  afterEach(() => {
    state.filters = { status: 'active', project: null, identity: null, grouping: 'needs' }
  })
  const tasks = () => [
    thread('cart', 'shop'),
    thread('notes', NO_PROJECT),
    thread('shipped', 'shop', { doneAt: 3 }),
    thread('old', 'blog', { status: 'archived' }),
  ]
  it('narrows to one project, or to threads outside any', () => {
    state.filters.project = 'Shop'
    expect(render(tasks()).listed).toEqual(['cart', 'shipped'])
    state.filters.project = NO_PROJECT
    expect(render(tasks()).listed).toEqual(['notes'])
  })
  it('shows only the state chosen', () => {
    state.filters.status = 'archived'
    expect(render(tasks()).listed).toEqual(['old'])
    state.filters.status = 'done'
    expect(render(tasks()).listed).toEqual(['shipped'])
    state.filters.status = 'all'
    expect(render(tasks()).listed).toEqual(['cart', 'notes', 'shipped', 'old'])
  })
  it('says so when the filters hide every thread, with a way to clear them', () => {
    state.filters.project = 'Blog'
    const { html, listed } = render(tasks())
    expect(listed).toEqual([])
    expect(html).toContain('No threads match these filters')
    expect(html).toContain('Clear filters')
  })
})

it('narrows to the threads whose title or project has every word typed in the filter field', () => {
  const tasks = [
    thread('cart', 'shop', { title: 'Fix the cart total' }),
    thread('post', 'blog', { title: 'Draft post' }),
  ]
  expect(render(tasks, {}, { query: 'cart' }).listed).toEqual(['cart'])
  expect(render(tasks, {}, { query: 'blog draft' }).listed).toEqual(['post'])
  expect(render(tasks, {}, { query: 'nothing' }).html).toContain('No threads match these filters')
})

it('lists pull requests waiting on the person under Ready to land, counted with its threads', () => {
  const pr = (number: number, host = 'mac') =>
    ({
      host,
      pr: { number, title: `PR ${number}`, url: `https://example.test/${number}`, updatedAt: 1 },
      stage: 'review-required',
      projectName: 'Shop',
      sources: [],
    }) as unknown as MergedPullRequestRow
  const { html } = render([thread('ready', 'shop', { status: 'ready-for-review' })], {}, { pullRequests: [pr(412)] })
  expect(html).toMatch(/Ready to land[\s\S]*?>2</)
  expect(html).toContain('PR 412')
  // Another host's pull request stays out while the host filter hides that host.
  expect(render([], {}, { pullRequests: [pr(7, 'mini')] }).html).not.toContain('PR 7')
})
