import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { AccountStatus } from '@ramu/shared/account'
import type { Computer, NetworkDevice, UsageReading } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  computers: [] as Partial<Computer>[],
  account: null as AccountStatus | null,
  usage: [] as UsageReading[],
  logins: [] as { name: string; readings: UsageReading[] }[],
  devices: [] as Partial<NetworkDevice>[],
}))
vi.mock('../src/workspace/hostWork', () => ({
  useHostWork: (computers: { id: string; running?: number }[]) => (id: string) => ({
    working: computers.find((computer) => computer.id === id)?.running ?? 0,
    waiting: 0,
  }),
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
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/settings/modelLimits', () => ({
  useModelLimits: () => ({
    provider: (readings: UsageReading[]) => [...readings].sort((a, b) => b.usedPercent - a.usedPercent)[0],
  }),
}))
vi.mock('../src/settings/Usage', () => ({
  useVisibleUsage: () => state.usage,
  usePlanLimits: () => ({
    sections: state.logins.length
      ? [
          {
            provider: 'claude-code',
            rows: state.logins.map((login) => ({
              ...login,
              provider: 'claude-code',
              places: [{ hostId: 'local', accountId: login.name }],
            })),
          },
        ]
      : [],
  }),
  PlanLimitList: ({ limits }: { limits: { sections: { rows: { name: string }[] }[] } }) =>
    limits.sections.flatMap((section) => section.rows.map((row) => row.name)).join('|'),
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
  needsYouText: (count: number) => (count ? `${count} need you` : ''),
  connectingNow: ({ status, again }: Computer) => status === 'connecting' && !again,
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
vi.mock('@/components/ui/hover-card', () => ({
  HoverCard: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
  HoverCardContent: ({ children }: { children?: ReactNode }) => createElement('aside', null, children),
  HoverCardTrigger: ({ render, children }: { render: { props: object }; children?: ReactNode }) =>
    createElement('button', render.props, children),
}))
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
const render = () => renderToStaticMarkup(createElement(HostsFooter, { onUsage() {}, onSettings() {} }))

beforeEach(() => {
  state.account = null
  state.usage = []
  state.logins = []
  state.devices = []
})

it('says how many hosts are online, and which are not', () => {
  state.computers = [computer('local', 'MacBook', 'connected', 2), computer('cloud', 'ramu-cloud', 'connected')]
  expect(render()).toContain('aria-label="Hosts: 2 hosts, online"')
  state.computers = [computer('local', 'MacBook', 'connected'), computer('cloud', 'ramu-cloud', 'offline')]
  expect(render()).toContain('aria-label="Hosts: 2 hosts, 1 of 2 online"')
})

it('says Connecting while hosts have yet to answer, and counts them once they had their time', () => {
  state.computers = [computer('local', 'MacBook', 'connected'), computer('cloud', 'ramu-cloud', 'connecting')]
  const html = render()
  expect(html).toContain('aria-label="Hosts: 2 hosts, Connecting…"')
  expect(html).not.toMatch(/online|text-need/)
  // One the person tries again was already known to be away.
  state.computers = [computer('local', 'MacBook', 'connected'), { ...state.computers[1], again: true }]
  expect(render()).toContain('aria-label="Hosts: 2 hosts, 1 of 2 online"')
})

it('lists each host with its state, leaving plan usage to Usage and limits', () => {
  state.computers = [computer('local', 'MacBook', 'connected', 2), computer('cloud', 'ramu-cloud', 'offline')]
  state.usage = [{ provider: 'claude-code', window: 'weekly', usedPercent: 40, status: 'ok', updatedAt: 0 }]
  const html = render()
  expect(html).toContain('MacBook')
  expect(html).toContain('2 running')
  expect(html).toContain('ramu-cloud')
  expect(html).toContain('offline')
  expect(html).not.toContain('40%')
})

it('says what waits on the person first, in the need colour', () => {
  state.computers = [{ ...computer('local', 'MacBook', 'connected', 3), needsInput: 2 }]
  const html = render()
  expect(html).toMatch(/text-need">2 need you<\/span> · 3 running/)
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

it('holds phone pairing, managing hosts and Settings with who is signed in, showing Usage and limits only near a limit', () => {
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
  renderToStaticMarkup(createElement(HostsFooter, { usageOpen, onUsage() {}, onSettings() {} }))
const reading = (usedPercent: number, status: UsageReading['status'] = 'ok'): UsageReading => ({
  provider: 'claude-code',
  window: 'weekly',
  usedPercent,
  status,
  updatedAt: 0,
})

it('shows the Usage and limits gauge only while a provider is close to or at its limit', () => {
  state.computers = [computer('local', 'MacBook', 'connected')]
  state.usage = [reading(40)]
  expect(renderRail()).not.toContain('hosts-usage')
  for (const usage of [[reading(40), reading(75)], [reading(10, 'limited')]]) {
    state.usage = usage
    const html = renderRail()
    expect(html).toContain('usage-warning')
    expect(renderRail(true)).toContain('aria-pressed="true"')
  }
})

it('says in the card and to a screen reader how many logins are near or at their limit, with a dot to match', () => {
  const near = { name: 'near', readings: [reading(95)] }
  const full = { name: 'full', readings: [reading(100, 'limited')] }
  const free = { name: 'free', readings: [reading(10)] }
  const cases = [
    { logins: [free, near], text: '1 login close to its limit', dot: 'bg-need' },
    { logins: [near, near], text: '2 logins close to their limit', dot: 'bg-need' },
    { logins: [full], text: '1 login at its limit', dot: 'bg-bad' },
    { logins: [near, full, full], text: '2 logins at their limit, 1 login close to its limit', dot: 'bg-bad' },
  ]
  for (const { logins, text, dot } of cases) {
    state.usage = [reading(100, 'limited')]
    state.logins = logins
    const html = render()
    expect(html).toContain(`aria-description="${text}"`)
    expect(html).toContain(`>${text}</div>`)
    expect(html.match(/class="usage-warning [^"]*"/)?.[0]).toContain(dot)
  }
})

it('keeps the list in its own order and says when another login can go on', () => {
  state.usage = [reading(100, 'limited')]
  state.logins = [
    { name: 'free', readings: [reading(10)] },
    { name: 'full', readings: [reading(100, 'limited')] },
  ]
  expect(render()).toContain('free|full')
  expect(render()).toContain('still has a login with room')
  state.logins = [{ name: 'full', readings: [reading(100, 'limited')] }]
  expect(render()).not.toContain('still has a login with room')
})

it('speaks for the logins in use when a host cannot list them all', () => {
  state.usage = [reading(80)]
  expect(render()).toContain('aria-description="1 login close to its limit"')
})

it('gives every icon-only button in the footer something to show on hover', () => {
  state.usage = [reading(80)]
  const html = render()
  expect(html).toContain('title="Settings (mod+,)"')
  expect(html).toContain('<aside>')
})
