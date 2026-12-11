import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID, chatsSection } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type ChannelsSummary, type Task } from '@ramu/shared/types'
import { SidebarChats } from '../src/navigation/SidebarChats'
import { ipcQueryKeyOn } from '../src/dataQueries'

vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => async () => ({}) }))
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

function render(tasks: Task[], summary: Partial<ChannelsSummary> | null) {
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
        preferred: HOST,
        many: false,
        quiet: false,
        open() {},
        rows: (list: { task: Task; depth: number }[]) =>
          list.map(({ task, depth }) => createElement('span', { key: task.id }, `row:${task.id}:${depth}`)),
      }),
    ),
  )
  return { html, rest }
}

it('leads with Chats: the chats in the app, then each chat app, and keeps a busy chat out of the threads below', () => {
  const { html, rest } = render(
    [thread('work'), telegram('tg-dm'), chat('plan', { status: 'needs-input' }), chat('ideas')],
    { inAppChat: true },
  )
  expect(rest.map((task) => task.id)).toEqual(['work'])
  expect(html).toContain('aria-label="Chats"')
  expect(html).toContain('aria-label="New chat"')
  expect(html.indexOf('row:plan:0')).toBeLessThan(html.indexOf('row:tg-dm:0'))
  expect(html).toContain('>Telegram</span>')
  expect(html).not.toContain('Start a chat')
})

it('offers Start a chat on a fresh host, where chats are on and none exists yet', () => {
  const { html } = render([thread('work')], { inAppChat: true })
  expect(html).toContain('Start a chat')
  expect(html).toContain('aria-label="New chat"')
  expect(html).not.toContain('aria-label="Chats actions"')
})

it('drops the heading and the chats in the app while they are off, still showing linked chat apps', () => {
  const off = render([telegram('tg-dm')], { inAppChat: false })
  expect(off.html).not.toContain('aria-label="New chat"')
  expect(off.html).not.toContain('Start a chat')
  expect(off.html).toContain('row:tg-dm:0')
  // Off with no chat app conversation: nothing at all.
  expect(render([thread('work')], { inAppChat: false }).html).toBe('')
  // A host too old to say has no chats in the app, so no heading either.
  expect(render([thread('work')], {}).html).toBe('')
})

it('lists the threads reporting to a chat under it, and not below', () => {
  const { html, rest } = render(
    [chat('plan'), thread('fix', { reportsTo: 'plan' }), thread('own'), thread('elsewhere', { reportsTo: 'own' })],
    { inAppChat: true },
  )
  expect(html).toContain('row:fix:1')
  expect(html.indexOf('row:plan:0')).toBeLessThan(html.indexOf('row:fix:1'))
  expect(rest.map((task) => task.id)).toEqual(['own', 'elsewhere'])
})
