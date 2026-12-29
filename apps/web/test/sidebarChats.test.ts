import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID, chatsSection } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type ChannelsSummary, type Task } from '@ramu/shared/types'
import { SidebarChats } from '../src/navigation/SidebarChats'
import { ipcQueryKeyOn } from '../src/dataQueries'

const state = vi.hoisted(() => ({
  buttons: [] as ComponentProps<'button'>[],
  invoked: [] as string[],
  onNewChat: vi.fn(),
}))
vi.mock('../src/navigation/projectGroups', () => ({ removeGroup() {}, renameGroup() {} }))
vi.mock('../src/git/hostQuery', () => ({
  queryInvokerFor: () => async (method: string) => {
    state.invoked.push(method)
    return {}
  },
}))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant: _v, size: _s, ...props }: ComponentProps<'button'> & { variant?: string; size?: string }) => {
    state.buttons.push(props)
    return createElement('button', props)
  },
}))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))

const HOST = 'host-1'

const thread = (id: string, own: Partial<Task> = {}): Task =>
  ({
    id,
    projectId: 'p1',
    title: id,
    status: 'idle',
    mode: 'current',
    createdAt: 0,
    lastActiveAt: 0,
    pinnedAt: null,
    doneAt: null,
    ...own,
  }) as Task

const chat = (id: string, own: Partial<Task> = {}) =>
  thread(id, { projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true }, ...own })
const telegram = (id: string) => thread(id, { projectId: NO_PROJECT, channel: { id: 'tg', name: 'Telegram' } })

function render(tasks: Task[], summary: Partial<ChannelsSummary> | null, quiet = false) {
  const client = new QueryClient()
  if (summary)
    client.setQueryData(ipcQueryKeyOn(HOST, 'channels.list'), { channels: [], canAdminister: true, ...summary })
  const { groups, rest } = chatsSection(tasks, () => HOST)
  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(SidebarChats, {
        groups,
        hosts: [HOST],
        onNewChat: state.onNewChat,
        quiet,
        selected: null,
        rows: (list: { task: Task; depth: number }[]) =>
          list.map(({ task, depth }) => createElement('span', { key: task.id }, `row:${task.id}:${depth}`)),
      }),
    ),
  )
  return { html, rest }
}

beforeEach(() => {
  state.buttons = []
  state.invoked = []
  vi.clearAllMocks()
})

it('leads with Chats: the chats in the app, then each chat app, and keeps a busy chat out of the threads below', () => {
  const { html, rest } = render(
    [thread('work'), telegram('tg-dm'), chat('plan', { status: 'needs-input' }), chat('ideas')],
    { inAppChat: true },
  )
  expect(rest.map((task) => task.id)).toEqual(['work'])
  expect(html).toContain('aria-label="Projects"')
  expect(html).toContain('aria-label="New project"')
  expect(html.indexOf('row:plan:0')).toBeLessThan(html.indexOf('row:tg-dm:0'))
  expect(html).toContain('>Telegram</span>')
  expect(html).not.toContain('Start a project')
})

it('offers Start a chat on a fresh host, where chats are on and none exists yet', () => {
  const { html } = render([thread('work')], { inAppChat: true })
  expect(html).toContain('Start a project')
  expect(html).toContain('aria-label="New project"')
  expect(html).not.toContain('aria-label="Projects actions"')
})

it('has no heading on a host too old for projects, still showing linked chat apps', () => {
  const off = render([telegram('tg-dm')], {})
  expect(off.html).not.toContain('aria-label="New project"')
  expect(off.html).not.toContain('Start a project')
  expect(off.html).toContain('row:tg-dm:0')
  // With no chat app conversation: nothing at all.
  expect(render([thread('work')], {}).html).toBe('')
})

it('gives the threads reporting to a chat with it, and keeps them out of the threads below', () => {
  const { html, rest } = render(
    [chat('plan'), thread('fix', { reportsTo: 'plan' }), thread('own'), thread('elsewhere', { reportsTo: 'own' })],
    { inAppChat: true },
  )
  expect(html).toContain('row:fix:1')
  expect(html.indexOf('row:plan:0')).toBeLessThan(html.indexOf('row:fix:1'))
  expect(rest.map((task) => task.id)).toEqual(['own', 'elsewhere'])
})

it('lists no row for a new chat until its first message, and "+" opens its screen without making one', () => {
  // The task list says no agent has worked in it: nobody has written in it yet.
  const unsent = render([thread('work'), chat('fresh', { providers: [] })], { inAppChat: true })
  expect(unsent.html).not.toContain('row:fresh')
  expect(unsent.rest.map((task) => task.id)).toEqual(['work'])
  expect(unsent.html).toContain('Start a project')
  // Once its first message is sent, it lists like any chat.
  expect(render([chat('fresh', { providers: ['claude-code'] })], { inAppChat: true }).html).toContain('row:fresh:0')
  // A list that cannot say who worked in a chat keeps it.
  expect(render([chat('older')], { inAppChat: true }).html).toContain('row:older:0')

  state.buttons.find((button) => button['aria-label'] === 'New project')!.onClick!({} as never)
  expect(state.onNewChat).toHaveBeenCalledOnce()
  expect(state.invoked).not.toContain('chats.start')
})

it('says that no chat matches while the list is narrowed, instead of offering to start one', () => {
  const { html } = render([thread('work')], { inAppChat: true }, true)
  expect(html).toContain('No projects match these filters')
  expect(html).not.toContain('Start a project')
  expect(render([chat('plan')], { inAppChat: true }, true).html).not.toContain('No projects match these filters')
})

it('keeps the heading for an older host whose projects are off, since starting one there turns them on', () => {
  expect(render([thread('work')], { inAppChat: false }).html).toContain('aria-label="New project"')
})
