import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { SettingScope } from '@ramu/shared/settingScopes'

vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values?.[key] ?? ''),
  useLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), invokeOn: vi.fn(), ramu: {} }))
vi.mock('../src/Menu', () => ({
  Menu: ({ icon, items }: { icon: string; items: { label: string; submenu?: { label: string }[] }[] }) =>
    createElement(
      'span',
      { 'data-menu': true },
      icon,
      items.map((item) => `${item.label}:${(item.submenu ?? []).map((entry) => entry.label).join('/')}`).join(','),
    ),
}))

const { SettingHosts } = await import('../src/settings/SettingHosts')
type Scope = import('../src/settings/SettingsScope').SettingsScope
type Host = import('../src/settings/SettingsScope').SettingHost

const host = (id: string, name: string, value: unknown): Host => ({
  id,
  name,
  current: id === 'laptop',
  state: 'ready',
  value,
  isDefault: false,
  schema: { type: 'boolean' },
})
const computers = [
  { id: 'laptop', name: 'Laptop', status: 'connected' },
  { id: 'server', name: 'Home server', status: 'connected' },
]
const scope = (where: SettingScope, page: SettingScope, hosts: Host[], differing: string[] = []) =>
  ({
    ready: true,
    primaryId: 'laptop',
    target: 'server',
    readOnlyHosts: [],
    available: computers,
    connectedHosts: computers,
    scopeOf: () => where,
    pageScope: page,
    hosts: () => hosts,
    differing: () =>
      hosts
        .filter((entry) => differing.includes(entry.id))
        .map((entry) => ({ id: entry.id, name: entry.name, locked: false, value: 'value' in entry && entry.value })),
  }) as unknown as Scope
const render = (settings: Scope) => renderToStaticMarkup(createElement(SettingHosts, { path: 'x', scope: settings }))

it('labels a device setting “This device” when its page is about something else', () => {
  expect(render(scope('device', 'everywhere', []))).toContain('This device')
  expect(render(scope('device', 'device', []))).not.toContain('This device')
})

it('names the host a host setting belongs to', () => {
  expect(render(scope('host', 'everywhere', []))).toContain('Home server')
  expect(render(scope('host', 'host', []))).toBe('')
})

it('lists a hybrid setting’s overrides with a way to remove each, and offers another', () => {
  const html = render(
    scope('hybrid', 'host', [host('laptop', 'Laptop', true), host('server', 'Home server', false)], ['server']),
  )
  expect(html).toContain('Override on Home server')
  expect(html).toContain('· Off')
  expect(html).toContain('aria-label="Remove override on Home server"')
  expect(html).not.toContain('Differs on')
  // The laptop holds the shared value, so it can take an override of the other choice.
  expect(html).toContain('Override…Laptop:Off')
})
