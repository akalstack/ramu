import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { NO_PROJECT, type Project, type Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  ws: {} as Record<string, unknown>,
  topic: null as { id: string; title: string; threadIds: string[] } | null,
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\d+)\}/g, (_, index: string) => values?.[index] ?? ''),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => state.ws }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac' }) }))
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
vi.mock('../src/sidebar/projects/TaskRow', () => ({
  TaskRow: ({
    task,
    depth = 0,
    projectName,
    hideAgents,
  }: {
    task: Task
    depth?: number
    projectName?: string
    hideAgents?: boolean
  }) =>
    createElement(
      'span',
      { 'data-thread': `${'-'.repeat(depth)}${task.id}`, 'data-project': projectName, 'data-agents': !hideAgents },
      task.title,
    ),
}))
vi.mock('../src/sidebar/projects/OlderDoneRow', () => ({
  DoneThreadList: ({ rows }: { rows: { key: string; render: () => ReactNode }[] }) =>
    rows.map((row) => createElement('div', { key: row.key }, row.render())),
}))
vi.mock('../src/sidebar/projects/Collapse', () => ({
  Collapse: ({ children }: { children: ReactNode }) => createElement('div', {}, children),
}))
import { ThreadSidebar } from '../src/sidebar/ThreadSidebar'

const projects = [
  { id: 'shop', name: 'Shop' },
  { id: 'blog', name: 'Blog' },
] as Project[]
const thread = (id: string, projectId: string, fields: Partial<Task> = {}) =>
  ({ id, title: `title-${id}`, projectId, status: 'idle', lastActiveAt: 1, providers: ['codex'], ...fields }) as Task

function render(tasks: Task[]) {
  state.ws = { ui: { activeTaskId: tasks[0]?.id ?? null }, tasks, projects, unread: new Set<string>() }
  const html = renderToStaticMarkup(createElement(ThreadSidebar))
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
  for (const heading of ['Pinned', 'Needs you', 'Working', 'Idle', 'Done']) expect(html).toContain(heading)
  expect(html).toContain('data-project="Blog"')
  expect(html).toContain('data-project="No project"')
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
