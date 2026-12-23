import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { SidebarThreadsSection } from '../src/navigation/SidebarThreadsSection'

// A static render reads the server's snapshot, which is never folded; read the device's value as the app does.
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read() }
})
const kept = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
    subscribe: () => () => {},
  },
}))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))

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

const render = (tasks: Task[], quiet = false) =>
  renderToStaticMarkup(
    createElement(SidebarThreadsSection, {
      tasks,
      quiet,
      selected: null,
      newThreadLabel: 'New thread (⌘N)',
      onNewThread() {},
      children: createElement('span', null, 'rows'),
    }),
  )

afterEach(() => kept.clear())

it('heads the threads with their own fold and a New thread button whose tooltip names its shortcut', () => {
  const html = render([thread('work')])
  expect(html).toContain('aria-label="Threads"')
  expect(html).toContain('aria-expanded="true"')
  expect(html).toContain('aria-label="New thread (⌘N)"')
  expect(html).toContain('title="New thread (⌘N)"')
  expect(html).toContain('rows')
  expect(html).not.toContain('Start a thread')
})

it('offers Start a thread with nothing to list, and says nothing matches while the list is narrowed', () => {
  expect(render([])).toContain('Start a thread')
  const narrowed = render([], true)
  expect(narrowed).toContain('No threads match these filters')
  expect(narrowed).not.toContain('Start a thread')
})

it('stays folded once folded, with a mark on the heading while a thread needs the person', () => {
  kept.set('ramu.threads-folded', '1')
  const html = render([thread('question', { status: 'needs-input' })])
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('rows')
  expect(html).toContain('A thread needs you')
  expect(render([thread('calm')])).not.toContain('A thread needs you')
})
