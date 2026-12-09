import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { AccountStatus } from '@ramu/shared/account'
import type { Computer, NetworkDevice, UsageReading } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  computers: [] as Partial<Computer>[],
  account: null as AccountStatus | null,
  usage: [] as UsageReading[],
  devices: [] as Partial<NetworkDevice>[],
}))
vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
  useLanguage: () => 'en',
}))
vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys }))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/Menu', () => ({ timeAgo: () => '2m' }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: { devices: state.devices } }) }))
vi.mock('../src/workspace/HostProvider', () => ({ HostProvider: ({ children }: { children: ReactNode }) => children }))
vi.mock('../src/models/ProviderIcon', () => ({ ProviderIcon: () => null }))
vi.mock('../src/usage/UsageSection', () => ({
  providerPeaks: (readings: UsageReading[]) => readings.map((peak) => ({ provider: peak.provider, peak })),
}))
vi.mock('../src/settings/Usage', () => ({
  useVisibleUsage: () => state.usage,
  windowLabel: () => 'Weekly',
  usageStatusText: () => 'ok',
}))
vi.mock('../src/settings/AccountProfile', () => ({
  useOwnAccount: () => state.account,
  AccountAvatar: () => createElement('span', { 'data-avatar': '' }),
}))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({ computers: state.computers }),
  StatusDot: () => null,
  activityText: (computer: Computer) => (computer.running ? `${computer.running} running` : ''),
  statusText: (status: string) => status,
  hostRoute: () => '',
}))
// The popover's content shows inline, so the test reads what opening it shows.
vi.mock('@/components/ui/popover', () => {
  const box = ({ children }: { children?: ReactNode }) => createElement('div', null, children)
  return {
    Popover: box,
    PopoverContent: box,
    PopoverTrigger: ({ render, children }: { render: { props: object }; children?: ReactNode }) =>
      createElement('button', render.props, children),
  }
})
const { HostsFooter } = await import('../src/navigation/HostsFooter')

const computer = (id: string, name: string, status: Computer['status'], running = 0): Partial<Computer> => ({
  id,
  name,
  status,
  running,
  needsInput: 0,
  local: id === 'local',
  url: null,
})
const render = () =>
  renderToStaticMarkup(createElement(HostsFooter, { collapsed: false, onUsage() {}, onSettings() {} }))

beforeEach(() => {
  state.account = null
  state.usage = []
  state.devices = []
})

it('says how many hosts are online, and which are not', () => {
  state.computers = [computer('local', 'MacBook', 'connected', 2), computer('cloud', 'ramu-cloud', 'connected')]
  expect(render()).toContain('aria-label="Hosts: 2 hosts, online"')
  state.computers = [computer('local', 'MacBook', 'connected'), computer('cloud', 'ramu-cloud', 'offline')]
  expect(render()).toContain('aria-label="Hosts: 2 hosts, 1 of 2 online"')
})

it('lists each host with its state, and usage only for the ones it can reach', () => {
  state.computers = [computer('local', 'MacBook', 'connected', 2), computer('cloud', 'ramu-cloud', 'offline')]
  state.usage = [{ provider: 'claude-code', window: 'weekly', usedPercent: 40, status: 'ok', updatedAt: 0 }]
  const html = render()
  expect(html).toContain('MacBook')
  expect(html).toContain('2 running')
  expect(html).toContain('ramu-cloud')
  expect(html).toContain('offline')
  expect(html.match(/>40%</g)).toHaveLength(1)
  expect(html).toContain('role="img" aria-label="Claude Weekly 40%"')
})

it('says what waits on the person first, in the need colour', () => {
  state.computers = [{ ...computer('local', 'MacBook', 'connected', 3), needsInput: 2 }]
  const html = render()
  expect(html).toMatch(/text-need">2 waiting<\/span> · 3 running/)
  expect(html).toContain('this host')
})

it('lists paired phones, not paired computers or hosts', () => {
  state.computers = [computer('local', 'MacBook', 'connected')]
  state.devices = [
    { id: 'p', name: 'iPhone 16', lastSeenAt: 1, os: { os: 'ios', form: 'phone' } },
    { id: 'c', name: 'Studio Mac', lastSeenAt: 1, os: { os: 'macos', form: 'computer' } },
    { id: 'h', name: 'Cloud box', lastSeenAt: 1, kind: 'host', os: { os: 'linux', form: 'phone' } },
  ]
  const html = render()
  expect(html).toContain('iPhone 16')
  expect(html).toContain('paired · seen 2m ago')
  expect(html).not.toContain('Studio Mac')
  expect(html).not.toContain('Cloud box')
})

it('holds phone pairing, managing hosts and Settings with who is signed in, leaving Usage and limits to the rail', () => {
  state.computers = [computer('local', 'MacBook', 'connected')]
  state.account = {
    signedIn: true,
    user: { id: 'u', name: 'Ada', email: 'ada@example.com', image: null },
  } as AccountStatus
  const html = render()
  expect(html).toContain('aria-label="Hosts: MacBook, online"')
  for (const label of ['Connect a phone', 'Manage hosts…', 'Settings', 'ada@example.com']) expect(html).toContain(label)
  expect(html).not.toContain('Usage and limits')
})

const renderRail = (usageOpen = false) =>
  renderToStaticMarkup(createElement(HostsFooter, { collapsed: true, usageOpen, onUsage() {}, onSettings() {} }))
const reading = (usedPercent: number, status: UsageReading['status'] = 'ok'): UsageReading => ({
  provider: 'claude-code',
  window: 'weekly',
  usedPercent,
  status,
  updatedAt: 0,
})

it('puts a Usage and limits shortcut in the rail, filled while that view is open', () => {
  state.computers = [computer('local', 'MacBook', 'connected')]
  expect(render()).not.toContain('hosts-usage')
  const html = renderRail()
  expect(html).toMatch(/aria-label="Usage and limits" title="Usage and limits" aria-pressed="false"/)
  expect(html.indexOf('hosts-usage')).toBeLessThan(html.indexOf('hosts-pill'))
  expect(renderRail(true)).toContain('aria-pressed="true"')
})

it('marks the rail shortcut while a provider is close to or at its limit', () => {
  state.computers = [computer('local', 'MacBook', 'connected')]
  state.usage = [reading(40)]
  expect(renderRail()).not.toContain('usage-warning')
  for (const usage of [[reading(40), reading(75)], [reading(10, 'limited')]]) {
    state.usage = usage
    const html = renderRail()
    expect(html).toContain('usage-warning')
    expect(html).toContain('aria-description="A provider is close to or at its limit"')
  }
})
