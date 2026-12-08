import { createElement, isValidElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Task, WorkspaceUiState } from '@ramu/shared/types'
import { ChatBreadcrumb, ShowInLink } from '../src/navigation/NavHeader'
import { NO_ORIGIN, openThread } from '../src/navigation/openThread'
import { createNavHistory } from '../src/navigation/history'

const state = vi.hoisted(() => ({
  buttons: [] as ComponentProps<'button'>[],
  topic: null as string | null,
  selectTopic: vi.fn(),
  ws: {
    ui: { sidebar: 'ramu' } as Pick<WorkspaceUiState, 'sidebar'>,
    task: (_id: string) => undefined as Task | undefined,
    tasks: [] as Task[],
    openTask: vi.fn(),
    setSidebar: vi.fn(),
    showRamu: vi.fn(),
    showSection: vi.fn(),
  },
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string, args: Record<string, string> = {}) =>
    value.replace(/\{(\w+)\}/g, (_, key: string) => args[key] ?? `{${key}}`),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => state.ws }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'h', status: 'connected' }) }))
vi.mock('../src/ramu/topics', () => ({
  selectTopic: state.selectTopic,
  selectedTopic: () => state.topic,
  useSelectedTopic: () => state.topic,
  useRamuTopics: () => ({ data: [{ id: 'topic', taskId: 'topic-chat', title: 'Launch', threadIds: ['t1'] }] }),
}))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant: _v, size: _s, ...props }: ComponentProps<'button'> & { variant?: string; size?: string }) => {
    state.buttons.push(props)
    return createElement('button', props)
  },
}))

const thread = { id: 't1', title: 'Fix login', kind: 'thread' } as unknown as Task
/** A thread no topic looks after: the main chat's. */
const mainThread = { id: 't2', title: 'Tidy docs', kind: 'thread' } as unknown as Task
const topicChat = { id: 'topic-chat', title: 'Launch', kind: 'ramu-chat', topic: { id: 'topic' } } as unknown as Task

beforeEach(() => {
  state.buttons = []
  state.topic = null
  vi.clearAllMocks()
  const tasks = [thread, mainThread, topicChat]
  state.ws.task = (id) => tasks.find((task) => task.id === id)
  state.ws.tasks = tasks
})

/** The fake store, as the helper takes it: only the fields it reads are real. */
const store = () => state.ws as unknown as Parameters<typeof openThread>[0]

const text = (node: unknown): string =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(text).join('')
      : isValidElement(node)
        ? text((node.props as { children?: unknown }).children)
        : ''
const render = (sidebar: WorkspaceUiState['sidebar'], task: Task) => {
  state.ws.ui = { sidebar }
  return renderToStaticMarkup(
    createElement('div', null, createElement(ChatBreadcrumb, { task }), createElement(ShowInLink, { task })),
  )
}
const click = (label: string) =>
  state.buttons.find((button) => button.title === label || text(button.children) === label)!.onClick!({} as never)

it('returns from a thread opened in a topic to that topic, by its breadcrumb and by Back', () => {
  state.topic = 'topic'
  const html = render('ramu', thread)
  expect(html).toContain('Launch')
  expect(html).not.toContain('Show in')
  click('Back to Launch')
  expect(state.selectTopic).toHaveBeenCalledWith('h', 'topic')
  expect(state.ws.showSection).toHaveBeenCalledWith('ramu', null)

  // Back walks the same way: the thread, then the topic it was opened from.
  const history = createNavHistory()
  history.record({ host: 'h', sidebar: 'ramu', taskId: null, topicId: 'topic' })
  history.record({ host: 'h', sidebar: 'ramu', taskId: 't1', topicId: 'topic' })
  expect(history.back()).toEqual({ host: 'h', sidebar: 'ramu', taskId: null, topicId: 'topic' })
})

it("names the chat that looks after a thread, and nothing in a thread's own list", () => {
  // A thread no topic holds is the main chat's.
  expect(render('ramu', mainThread)).toContain('>Main chat<')
  // A topic's thread names its topic, even opened while the main chat was chosen.
  expect(render('ramu', thread)).toContain('>Launch<')
  click('Back to Launch')
  expect(state.selectTopic).toHaveBeenCalledWith('h', 'topic')
  expect(render('projects', thread)).toBe('<div></div>')
})

it('names the main chat by the name the person gave it', () => {
  state.ws.tasks = [{ id: 'main', title: 'Ops desk', kind: 'ramu-chat' } as unknown as Task]
  expect(render('ramu', mainThread)).toContain('>Ops desk<')
})

it('links a thread opened from Needs you to its home, and keeps Needs you until it is followed', () => {
  expect(render('needs-you', thread)).toContain('Show in Threads')
  expect(render('needs-you', thread)).not.toContain('Breadcrumb')
  click('Show in Threads')
  expect(state.ws.openTask).toHaveBeenCalledWith('t1')
  expect(state.ws.setSidebar).toHaveBeenCalledWith('projects')

  vi.clearAllMocks()
  state.buttons = []
  render('needs-you', topicChat)
  click('Show in chat')
  expect(state.selectTopic).toHaveBeenCalledWith('h', 'topic')
  expect(state.ws.showRamu).toHaveBeenCalled()
  expect(state.ws.openTask).not.toHaveBeenCalled()
})

it('keeps Needs you and Ramu beside a thread opened from them, and opens the rest at home', () => {
  state.ws.ui = { sidebar: 'needs-you' }
  openThread(store(), 'h', 't1')
  // Needs you's own list stays, with the thread marked in it.
  expect(state.ws.setSidebar).toHaveBeenLastCalledWith('needs-you')

  state.ws.ui = { sidebar: 'ramu' }
  openThread(store(), 'h', 't1')
  expect(state.ws.setSidebar).toHaveBeenLastCalledWith('ramu')

  // A notification or search result names no place, so Threads opens it, whatever was on screen.
  vi.clearAllMocks()
  state.ws.ui = { sidebar: 'needs-you' }
  openThread(store(), 'h', 't1', NO_ORIGIN)
  expect(state.ws.openTask).toHaveBeenCalledWith('t1')
  expect(state.ws.setSidebar).toHaveBeenCalledWith('projects')

  // A conversation never opens as a thread pane: it is Ramu's chat on its topic.
  vi.clearAllMocks()
  state.ws.ui = { sidebar: 'projects' }
  openThread(store(), 'h', 'topic-chat', NO_ORIGIN)
  expect(state.selectTopic).toHaveBeenCalledWith('h', 'topic')
  expect(state.ws.showRamu).toHaveBeenCalled()
  expect(state.ws.openTask).not.toHaveBeenCalled()
})
