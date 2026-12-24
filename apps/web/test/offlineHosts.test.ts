import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ComputerStatus } from '@ramu/shared/types'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key])),
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'here' }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), ramu: { on: () => () => {}, hostId: 'here' } }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/computers', () => ({ statusText: (status: string) => status }))

const { OfflineHostsLine } = await import('../src/components/offline-hosts')
const { Row } = await import('../src/components/list-row')

const host = (id: string, name: string, status: ComputerStatus = 'connected') => ({ id, name, status })
const draw = (hosts: ReturnType<typeof host>[], away: string[], at: number | null = Date.now() - 7_200_000) =>
  renderToStaticMarkup(
    createElement(OfflineHostsLine, { hosts, away: new Set(away), saved: () => (at === null ? null : { at }) }),
  )

it('draws one line however many hosts are offline', () => {
  const hosts = [host('here', 'This Mac'), host('a', 'Studio'), host('b', 'Server'), host('c', 'Mini')]
  expect(draw(hosts, ['a'])).toContain('Studio is offline')
  expect(draw(hosts, ['a'])).toContain('updated 2h ago')
  const several = draw(hosts, ['a', 'b', 'c'])
  expect(several).toContain('3 hosts offline')
  expect(several).not.toContain('Studio')
  expect(several.match(/<button/g)).toHaveLength(1)
})

it('cuts a long name and keeps the time', () => {
  const html = draw([host('here', 'This Mac'), host('a', 'n'.repeat(200))], ['a'])
  expect(html).toMatch(/<span class="[^"]*truncate[^"]*"[^>]*>n{200} is offline<\/span>/)
  expect(html).toMatch(/<span class="flex-none[^"]*">· updated 2h ago<\/span>/)
})

it('holds its room while every host answers, and takes none with no other host', () => {
  const room = draw([host('here', 'This Mac'), host('a', 'Studio')], [])
  expect(room).toContain('h-6')
  expect(room).not.toContain('<button')
  expect(draw([host('here', 'This Mac')], [])).toBe('')
})

it('marks an offline host’s row in words too, with a quieter title', () => {
  const row = (offline: boolean) =>
    renderToStaticMarkup(createElement(Row, { title: 'Fix login', lines: 2, offline, onClick() {} }))
  expect(row(true)).toContain('aria-label="Offline"')
  expect(row(true)).toMatch(/row-title[^"]*text-muted-foreground/)
  expect(row(false)).not.toContain('Offline')
})
