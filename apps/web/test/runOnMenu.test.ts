import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Computer } from '@ramu/shared/types'
import type { MenuEntry } from '../src/Menu'
import { RunOnMenu } from '../src/workspace/RunOnMenu'

const state = vi.hoisted(() => ({
  items: [] as MenuEntry[],
  computers: [] as Partial<Computer>[],
}))
vi.mock('../src/Menu', () => ({
  Menu: ({ items }: { items: MenuEntry[] }) => {
    state.items = items
    return null
  },
}))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ activeHost: 'here' }) }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({ computers: state.computers }),
  StatusDot: () => null,
}))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))

const text = (node: ReactNode): string =>
  isValidElement(node) ? renderToStaticMarkup(node as ReactElement).replace(/<[^>]+>/g, ' ') : String(node ?? '')

beforeEach(() => {
  state.items = []
  state.computers = [
    { id: 'here', name: 'Mac mini', status: 'connected', local: true },
    { id: 'server', name: 'Server', status: 'connected' },
    { id: 'away', name: 'Laptop', status: 'offline' },
  ]
})

it('lists every host with the one on screen chosen, and greys out those that cannot take the work with why', () => {
  const picked: string[] = []
  renderToStaticMarkup(
    createElement(RunOnMenu, {
      className: '',
      onPick: (computer) => picked.push(computer.id),
      unavailable: (computer) =>
        computer.id === 'server' ? 'Projects off' : computer.id === 'away' ? 'Offline' : null,
    }),
  )
  const hosts = state.items.map((item) => ('label' in item ? item : null)!)
  expect(hosts.map((item) => [item.key, !!item.selected, !!item.disabled])).toEqual([
    ['here', true, false],
    ['server', false, true],
    ['away', false, true],
  ])
  expect(text(hosts[1]!.label)).toContain('Projects off')
  expect(text(hosts[2]!.label)).toContain('Offline')
  hosts[0]!.onSelect?.()
  expect(picked).toEqual(['here'])
})

it('is not drawn with one host and nothing else to pick', () => {
  state.computers = [{ id: 'here', name: 'Mac mini', status: 'connected', local: true }]
  renderToStaticMarkup(createElement(RunOnMenu, { className: '', onPick: () => {}, unavailable: () => null }))
  expect(state.items).toEqual([])
})
