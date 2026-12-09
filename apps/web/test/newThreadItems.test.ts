import { expect, it, vi } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import type { MenuEntry } from '../src/Menu'
import { newThreadItems, type NewThreadTarget } from '../src/work/newThreadItems'
import { newThreadChat, openChat, setNewThreadChat, shownTopic } from '../src/work/newThreadChat'
import { setShownRamuChat } from '../src/ramu/shownChat'

const summary = (items: MenuEntry[]) =>
  items.map((entry) => (entry.separator ? '---' : entry.heading !== undefined ? `# ${entry.heading}` : entry.label))

const select = (items: MenuEntry[], key: string) => {
  const entry = items.find((item) => item.key === key)
  if (!entry || entry.separator || entry.heading !== undefined) throw new Error(`no item ${key}`)
  entry.onSelect?.()
}

it("lists each reachable host's projects under its name, then No project", () => {
  const start = vi.fn<(target: NewThreadTarget) => void>()
  const items = newThreadItems({
    sources: [
      { host: 'mac', projects: [{ id: 'ramu', name: 'Ramu' }] },
      { host: 'away', projects: [{ id: 'site', name: 'Site' }] },
      { host: 'linux', projects: [{ id: 'api', name: 'API' }] },
    ],
    computers: [
      { id: 'mac', name: 'Mac', status: 'connected' },
      { id: 'away', name: 'Away', status: 'offline' },
      { id: 'linux', name: 'Linux box', status: 'connected' },
    ],
    noProjectHost: 'mac',
    start,
  })
  expect(summary(items)).toEqual(['# Mac', 'Ramu', '# Linux box', 'API', '---', 'No project'])
  select(items, 'linux:api')
  expect(start).toHaveBeenLastCalledWith({ host: 'linux', projectId: 'api', topicId: null })
  select(items, 'none')
  expect(start).toHaveBeenLastCalledWith({ host: 'mac', projectId: NO_PROJECT, topicId: null })
})

it('names no host with one host, and offers only No project when it has no projects', () => {
  const start = vi.fn<(target: NewThreadTarget) => void>()
  const one = { id: 'mac', name: 'Mac', status: 'connected' as const }
  expect(
    summary(
      newThreadItems({
        sources: [{ host: 'mac', projects: [{ id: 'ramu', name: 'Ramu' }] }],
        computers: [one],
        noProjectHost: 'mac',
        start,
      }),
    ),
  ).toEqual(['Ramu', '---', 'No project'])
  expect(
    summary(
      newThreadItems({ sources: [{ host: 'mac', projects: [] }], computers: [one], noProjectHost: 'mac', start }),
    ),
  ).toEqual(['No project'])
})

it("puts a thread in the chat it was started from on that host, and in each other host's main chat", () => {
  const start = vi.fn<(target: NewThreadTarget) => void>()
  const items = newThreadItems({
    sources: [
      { host: 'mac', projects: [{ id: 'ramu', name: 'Ramu' }] },
      { host: 'linux', projects: [{ id: 'api', name: 'API' }] },
    ],
    computers: [
      { id: 'mac', name: 'Mac', status: 'connected' },
      { id: 'linux', name: 'Linux box', status: 'connected' },
    ],
    noProjectHost: 'mac',
    chat: { host: 'mac', topicId: 'billing' },
    start,
  })
  select(items, 'mac:ramu')
  expect(start).toHaveBeenLastCalledWith({ host: 'mac', projectId: 'ramu', topicId: 'billing' })
  select(items, 'none')
  expect(start).toHaveBeenLastCalledWith({ host: 'mac', projectId: NO_PROJECT, topicId: 'billing' })
  select(items, 'linux:api')
  expect(start).toHaveBeenLastCalledWith({ host: 'linux', projectId: 'api', topicId: null })
})

it('takes the topic shown in the center for New thread with no chat of its own, else the main chat', () => {
  const topics = [{ id: 'billing', taskId: 'billing-chat' }]
  setShownRamuChat('mac', 'billing-chat')
  expect(shownTopic('mac', topics)).toBe('billing')
  // The main chat, or no chat at all on screen.
  setShownRamuChat('mac', 'main-chat')
  expect(shownTopic('mac', topics)).toBeNull()
  setShownRamuChat('mac', null)
  expect(shownTopic('mac', topics)).toBeNull()
  expect(shownTopic('linux', topics)).toBeNull()
})

it('keeps the chosen chat per host, and treats a closed topic as the main chat', () => {
  setNewThreadChat('mac', 'billing')
  expect(newThreadChat('mac')).toBe('billing')
  expect(newThreadChat('linux')).toBeNull()
  expect(openChat('billing', [{ id: 'billing' }])).toBe('billing')
  expect(openChat('billing', [])).toBeNull()
  expect(openChat(null, [{ id: 'billing' }])).toBeNull()
  setNewThreadChat('mac', null)
  expect(newThreadChat('mac')).toBeNull()
})
