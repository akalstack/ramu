import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID, chatsSection } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import { SidebarChats } from '../src/navigation/SidebarChats'
import { ipcQueryKeyOn } from '../src/dataQueries'
import { mountFake } from './fakeDom'

// What this device remembers, as the desktop shell keeps it: a change reaches the mounted list.
const device = vi.hoisted(() => ({ kept: new Map<string, string>(), listeners: new Set<(key: string) => void>() }))
vi.mock('../src/deviceStorage', () => {
  const changed = (key: string) => device.listeners.forEach((listener) => listener(key))
  return {
    deviceStorage: {
      getItem: (key: string) => device.kept.get(key) ?? null,
      setItem: (key: string, value: string) => (device.kept.set(key, value), changed(key)),
      removeItem: (key: string) => (device.kept.delete(key), changed(key)),
      subscribe: (listener: (key: string) => void) => {
        device.listeners.add(listener)
        return () => device.listeners.delete(listener)
      },
    },
  }
})
vi.mock('../src/navigation/projectGroups', () => ({ removeGroup() {}, renameGroup() {} }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => async () => ({}) }))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({
    computers: [
      { id: 'a', name: 'mini.local', status: 'connected' },
      { id: 'b', name: 'MacBook', status: 'connected' },
    ],
  }),
}))
vi.mock('@/components/status-glyph', () => ({
  StatusGlyph: ({ label }: { label: string }) => createElement('span', null, `[${label}]`),
}))
// The drag's own words for a screen reader, which the list does not show.
vi.mock('@dnd-kit/core', async (original) => ({
  ...(await original<typeof import('@dnd-kit/core')>()),
  DndContext: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))

const FOLD = 'ramu.chat-app-folded:a:tg'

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
const chat = (id: string, lastActiveAt: number, own: Partial<Task> = {}) =>
  thread(id, {
    projectId: NO_PROJECT,
    channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
    lastActiveAt,
    ...own,
  })
const telegram = (id: string, lastActiveAt: number, own: Partial<Task> = {}) =>
  thread(id, { projectId: NO_PROJECT, channel: { id: 'tg', name: 'Telegram' }, lastActiveAt, ...own })

/** The section as the sidebar mounts it; `hostOf` puts each thread on its host. */
function section(
  tasks: Task[],
  { hostOf = () => 'a', quiet = false }: { hostOf?: (task: Task) => string; quiet?: boolean } = {},
) {
  const client = new QueryClient()
  for (const host of ['a', 'b'])
    client.setQueryData(ipcQueryKeyOn(host, 'channels.list'), { channels: [], canAdminister: true, inAppChat: true })
  return createElement(
    QueryClientProvider,
    { client },
    createElement(SidebarChats, {
      groups: chatsSection(tasks, hostOf).groups,
      hosts: ['a', 'b'],
      quiet,
      selected: null,
      rows: (list: { task: Task; depth: number }[]) =>
        list.map(({ task, depth }) => createElement('span', { key: task.id }, `<${task.id}:${depth}>`)),
    }),
  )
}

let dom: ReturnType<typeof mountFake> | null = null
const mount = (...args: Parameters<typeof section>) => {
  dom = mountFake()
  dom.render(section(...args))
  return dom
}
afterEach(() => {
  dom?.unmount()
  dom = null
  device.kept.clear()
  device.listeners.clear()
})

it('lists every host’s own chats as one list by recency with no heading, then a counted group per chat app', () => {
  const onB = new Set(['b-chat'])
  const text = mount(
    [
      chat('old', 1),
      telegram('tg-old', 2),
      chat('b-chat', 5),
      chat('new', 9),
      thread('helper', { reportsTo: 'old', lastActiveAt: 50 }),
      telegram('tg-new', 7),
    ],
    { hostOf: (task) => (onB.has(task.id) ? 'b' : 'a') },
  ).text()
  expect(text).toContain('<new:0><b-chat:0><old:0><helper:1>Telegram· 2<tg-new:0><tg-old:0>')
  // Nothing names the hosts' own chats: no "Chat" and no "Chat on <host>" heading.
  expect(text.slice(0, text.indexOf('<new:0>'))).toBe('Projects')
  expect(text).not.toContain('Chat on')
})

it('names each host on its group only when two hosts link the same app', () => {
  const one = mount([telegram('a-tg', 1)]).text()
  expect(one).toContain('Telegram· 1')
  expect(one).not.toContain('mini')
  dom!.unmount()
  const two = mount([telegram('a-tg', 1), telegram('b-tg', 2)], {
    hostOf: (task) => (task.id === 'b-tg' ? 'b' : 'a'),
  }).text()
  expect(two).toContain('Telegram · mini· 1<a-tg:0>Telegram · MacBook· 1<b-tg:0>')
})

it('remembers a folded group on this device, and marks it while a chat inside needs the person or works', () => {
  device.kept.set(FOLD, '1')
  const needs = mount([chat('mine', 1), telegram('tg', 2, { status: 'needs-input' })]).text()
  expect(needs).toContain('<mine:0>Telegram· 1[A conversation needs you]')
  expect(needs).not.toContain('<tg:0>')
  dom!.unmount()
  expect(mount([telegram('tg', 2, { status: 'running' })]).text()).toContain('Telegram· 1[A conversation is working]')
  dom!.unmount()
  // Open, the rows say it themselves; a filter shows its matches whatever the fold says.
  expect(mount([telegram('tg', 2)], { quiet: true }).text()).toContain('Telegram· 1<tg:0>')
  dom!.unmount()
  device.kept.clear()
  expect(mount([telegram('tg', 2, { status: 'needs-input' })]).text()).toBe('ProjectsStart a projectTelegram· 1<tg:0>')
})

it('keeps a folded group folded when a chat inside starts needing the person, and marks it', () => {
  device.kept.set(FOLD, '1')
  const list = mount([telegram('tg', 2), telegram('tg-2', 1)])
  list.render(section([telegram('tg', 2, { status: 'needs-input' }), telegram('tg-2', 1)]))
  expect(list.text()).toContain('Telegram· 2[A conversation needs you]')
  expect(list.text()).not.toContain('<tg:0>')
})

it('lists the person’s groups between the projects in none and the chat apps, with their fold and what waits inside', () => {
  const work = { id: 'g', name: 'Work', place: 0, at: 1 }
  const tasks = [
    chat('free', 9, { group: null }),
    chat('one', 5, { group: work, status: 'running' }),
    chat('two', 4, { group: work }),
    telegram('tg', 1),
  ]
  expect(mount(tasks).text()).toBe('Projects<free:0>Work· 2<one:0><two:0>Telegram· 1<tg:0>')
  dom!.unmount()
  device.kept.set('ramu.project-group-folded:g', '1')
  expect(mount(tasks).text()).toBe('Projects<free:0>Work· 2[A conversation is working]Telegram· 1<tg:0>')
  dom!.unmount()
  // A filter shows its matches whatever the fold says.
  expect(mount(tasks, { quiet: true }).text()).toBe('Projects<free:0>Work· 2<one:0><two:0>Telegram· 1<tg:0>')
})
