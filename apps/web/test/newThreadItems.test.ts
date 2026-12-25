import { expect, it, vi } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import type { MenuEntry } from '../src/Menu'
import { newThreadItems, type NewThreadTarget } from '../src/work/newThreadItems'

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
  expect(summary(items)).toEqual(['# Mac', 'Ramu', '# Linux box', 'API', '---', 'No repository'])
  select(items, 'linux:api')
  expect(start).toHaveBeenLastCalledWith({ host: 'linux', projectId: 'api' })
  select(items, 'none')
  expect(start).toHaveBeenLastCalledWith({ host: 'mac', projectId: NO_PROJECT })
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
  ).toEqual(['Ramu', '---', 'No repository'])
  expect(
    summary(
      newThreadItems({ sources: [{ host: 'mac', projects: [] }], computers: [one], noProjectHost: 'mac', start }),
    ),
  ).toEqual(['No repository'])
})
