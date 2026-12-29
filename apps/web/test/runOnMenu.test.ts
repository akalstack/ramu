import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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
  afterMenuCloses: (open: () => void) => open(),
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
        computer.id === 'server' ? 'Needs an update' : computer.id === 'away' ? 'Offline' : null,
    }),
  )
  const hosts = state.items.map((item) => ('label' in item ? item : null)!)
  expect(hosts.map((item) => [item.key, !!item.selected, !!item.disabled])).toEqual([
    ['here', true, false],
    ['server', false, true],
    ['away', false, true],
  ])
  expect(text(hosts[1]!.label)).toContain('Needs an update')
  expect(text(hosts[2]!.label)).toContain('Offline')
  hosts[0]!.onSelect?.()
  expect(picked).toEqual(['here'])
})

it('is not drawn with one host and nothing else to pick', () => {
  state.computers = [{ id: 'here', name: 'Mac mini', status: 'connected', local: true }]
  renderToStaticMarkup(createElement(RunOnMenu, { className: '', onPick: () => {}, unavailable: () => null }))
  expect(state.items).toEqual([])
})

const shown = () => state.items.map((item) => ('label' in item ? text(item.label).trim() : '—'))
const draw = (onAdd: () => void) =>
  renderToStaticMarkup(createElement(RunOnMenu, { className: '', onPick: () => {}, unavailable: () => null, onAdd }))

it('offers Add a host… after a line, with this computer alone too', () => {
  state.computers = [{ id: 'here', name: 'Mac mini', status: 'connected', local: true }]
  const add = vi.fn()
  draw(add)
  expect(shown()).toEqual(['Mac mini', '—', 'Add a host…'])
  const last = state.items.at(-1)!
  if ('onSelect' in last) last.onSelect?.()
  expect(add).toHaveBeenCalledOnce()
})

it('lists a host added over SSH by its name alone', () => {
  state.computers = [
    { id: 'here', name: 'Mac mini', status: 'connected', local: true },
    { id: 'server', name: 'Server', status: 'connected' },
    { id: 'box', name: 'Build box', status: 'connected', ssh: 'me@box' },
  ]
  draw(() => {})
  expect(shown()).toEqual(['Mac mini', 'Server', 'Build box', '—', 'Add a host…'])
})

it('no picker reads ~/.ssh/config: its names are suggested in Add a host only', () => {
  const src = join(import.meta.dirname, '../src')
  const readers = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => readFileSync(join(src, file), 'utf8').includes("'computers.sshHosts'"))
  expect(readers).toEqual([join('settings', 'access', 'AddHostDialog.tsx')])
})
