import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type UsageReading } from '@ramu/shared/types'

const reading = (accountId: string | undefined, window: UsageReading['window'], usedPercent: number): UsageReading => ({
  provider: 'claude-code',
  ...(accountId ? { accountId } : {}),
  window,
  usedPercent,
  status: usedPercent >= 100 ? 'limited' : 'ok',
  updatedAt: Date.now(),
})
const state = vi.hoisted(() => ({ hosts: [] as unknown[], reveal: true }))
state.hosts = [
  {
    hostId: 'local',
    host: 'Mac',
    readings: [reading(undefined, 'five_hour', 74), reading('second', 'five_hour', 100)],
    emails: { 'claude-code': { default: 'me@x.io', second: 'team@x.io' } },
    logins: {},
    config: undefined,
  },
  {
    hostId: 'vps',
    host: 'vps',
    readings: [reading('acc-9', 'weekly', 66)],
    emails: { 'claude-code': { 'acc-9': 'ME@x.io' } },
    logins: {},
    config: { 'claude-code': { binary: '', accountId: 'acc-9' } },
  },
]
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useSyncExternalStore: () => [reading(undefined, 'five_hour', 74)],
  // The dialog is open and its hosts are read.
  useState: (initial: unknown) => [initial === false ? true : initial === null ? state.hosts : initial, vi.fn()],
  useEffect() {},
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en-US',
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
}))
vi.mock('../src/ipc', () => ({ bridge: { on: vi.fn() }, invokerFor: () => vi.fn(), invokeOn: vi.fn() }))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: [] }) }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: vi.fn() }) }))
vi.mock('../src/workspace/workspaceLifetime', () => ({ workspaceVisible: () => true, onWorkspaceVisibility: vi.fn() }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({
    preferences: {
      ...DEFAULT_APP_PREFERENCES,
      providerBinaries: { 'claude-code': { binary: '', accounts: [{ id: 'second', name: 'Team' }] } },
    },
  }),
}))
// The Usage panel's eye toggle, as the test sets it.
vi.mock('../src/settings/accountNames', async () => {
  const { accountLabel } = await import('@ramu/shared/providers/accountLabel')
  const { t } = await import('../src/i18n')
  const preferences = { 'claude-code': { binary: '', accounts: [{ id: 'second', name: 'Team' }] } }
  return {
    useAccountNamesShown: () => state.reveal,
    useAccountLabel:
      (place: 'usage') =>
      (provider: 'claude-code', accountId: string, login: { email?: string }, config = preferences) =>
        accountLabel({ config, provider, accountId, login, shown: state.reveal, place, say: t }),
  }
})
vi.mock('../src/models/ProviderIcon', () => ({ ProviderIcon: () => null }))
vi.mock('@/components/ui/dialog', () => {
  const box = ({ children }: { children?: ReactNode }) => createElement('div', null, children)
  return { Dialog: box, DialogContent: box, DialogHeader: box, DialogTitle: box, DialogDescription: box }
})
import { PlanLimitList, usePlanLimits } from '../src/settings/Usage'

function PlanLimits() {
  return createElement(PlanLimitList, { limits: usePlanLimits(true) })
}

it('shows a login signed in on two hosts once, with where it is used, and every other login', () => {
  const html = renderToStaticMarkup(createElement(PlanLimits))
  // One row for me@x.io across Mac and vps, one for the second login: two, not three.
  expect(html).toContain('2 logins · 1 with room')
  expect(html).toContain('>This host<')
  expect(html).toContain('>vps<')
  expect(html).not.toMatch(/in use/i)
  expect(html).toContain('26% left')
  expect(html).toContain('34% left')
  expect(html).toContain('Limit reached')
  // Names show by default: the label given, else the email.
  expect(html).toContain('>me@x.io<')
  expect(html).toContain('>Team · team@x.io<')
})

it('keeps each login’s place or the name the person gave it once its eye toggle hides names, never an email', () => {
  state.reveal = false
  const html = renderToStaticMarkup(createElement(PlanLimits))
  expect(html).toContain('>Main login<')
  expect(html).toContain('>Team<')
  expect(html).not.toContain('Login 2')
  expect(html).not.toContain('x.io')
  state.reveal = true
})

it('lists every login with the one chosen in Usage first and marked, rather than only that one', () => {
  const draw = (chosen: { provider: 'claude-code' | 'codex'; accountId: string | null } | null) =>
    renderToStaticMarkup(createElement(() => createElement(PlanLimitList, { limits: usePlanLimits(true), chosen })))
  const order = (html: string) => [html.indexOf('>Team · team@x.io<'), html.indexOf('>me@x.io<')]
  // Nothing chosen: the login in use leads, nothing says Selected.
  let html = draw(null)
  expect(order(html)[1]).toBeLessThan(order(html)[0]!)
  expect(html).not.toContain('Selected')
  // A login chosen by its email across hosts leads and is marked; the other still shows.
  html = draw({ provider: 'claude-code', accountId: '@team@x.io' })
  expect(order(html)[0]).toBeLessThan(order(html)[1]!)
  expect(html.match(/Selected/g)).toHaveLength(1)
  expect(html).toContain('2 logins · 1 with room')
  // The provider as a whole: its section says so, and no login is singled out.
  html = draw({ provider: 'claude-code', accountId: null })
  expect(html.match(/Selected/g)).toHaveLength(1)
  expect(order(html)[1]).toBeLessThan(order(html)[0]!)
  // Another provider with no plan here leaves every plan listed, unmarked.
  html = draw({ provider: 'codex', accountId: null })
  expect(html).toContain('>Team · team@x.io<')
  expect(html).not.toContain('Selected')
})
