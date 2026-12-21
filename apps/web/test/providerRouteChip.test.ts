import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ProviderConfiguration } from '@ramu/shared/providers/providers'
import {
  DEFAULT_APP_PREFERENCES,
  type AgentSettings,
  type ProviderCatalog,
  type UsageReading,
} from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  menus: [] as { label: string; className: string; items: any[]; disabled?: boolean }[],
  usage: [] as UsageReading[],
  accountUsage: [] as UsageReading[],
  providerBinaries: {} as ProviderConfiguration,
  calls: [] as unknown[][],
}))
const catalogs: ProviderCatalog[] = [
  {
    provider: 'claude-code',
    models: [
      {
        provider: 'claude-code',
        id: 'sonnet',
        name: 'Sonnet',
        efforts: ['low'],
        defaultEffort: 'low',
        isDefault: true,
      },
    ],
  },
  {
    provider: 'codex',
    models: [
      { provider: 'codex', id: 'gpt-x', name: 'GPT X', efforts: ['low'], defaultEffort: 'low', isDefault: true },
    ],
  },
]
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  formatLocale: () => 'en-US',
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`)),
}))
vi.mock('../src/Menu', () => ({
  Menu: (props: { label: string; className: string; items: any[] }) => {
    state.menus.push(props)
    return createElement('span', { 'data-menu': props.label })
  },
}))
vi.mock('../src/settings/Usage', () => ({
  useUsage: () => state.usage,
  useAccountUsage: () => state.accountUsage,
  resetText: () => null,
  usageTone: () => 'bad',
  windowLabel: () => '5h',
}))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({
    preferences: { ...DEFAULT_APP_PREFERENCES, providerBinaries: state.providerBinaries },
  }),
}))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ catalogs }),
  modelDisplayName: (name: string) => name,
}))
vi.mock('../src/models/ProviderIcon', () => ({ ProviderIcon: () => null }))
vi.mock('../src/ipc', () => ({
  invoke: (...args: unknown[]) => {
    state.calls.push(args)
    return Promise.resolve(args[0] === 'agent.providerHold' ? null : { id: 's' })
  },
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    id: 'local',
    isLocal: true,
    status: 'connected',
    invoke: (...args: unknown[]) => {
      state.calls.push(args)
      return Promise.resolve(args[0] === 'agent.providerHold' ? null : { id: 's' })
    },
  }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: () => {} }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: (error: unknown) => String(error) }))

const { ProviderRouteChip } = await import('../src/models/ProviderRoute')
const { autoResumeControl } = await import('../src/models/autoResumeMenu')

const settings: AgentSettings = {
  provider: 'claude-code',
  model: 'sonnet',
  effort: 'low',
  access: 'full',
  autoFallback: true,
}
const control = autoResumeControl({}, undefined, () => {})
const render = (props: { limited?: boolean; withControl?: boolean; accountId?: string; readOnly?: boolean }) =>
  renderToStaticMarkup(
    createElement(ProviderRouteChip, {
      sessionId: 's',
      settings: { ...settings, accountId: props.accountId },
      limited: props.limited,
      readOnly: props.readOnly,
      autoResume: props.withControl === false ? undefined : control,
    }),
  )
const labels = (items: any[]) => items.map((item) => item.label ?? item.heading ?? '—')
beforeEach(() => {
  state.menus = []
  state.usage = []
  state.accountUsage = []
  state.providerBinaries = {}
  state.calls = []
})

it('leaves the chip row empty when there is nothing to warn about, with or without Auto-resume', () => {
  expect(render({})).toBe('')
  expect(render({ withControl: false })).toBe('')
})

it('shows no chip above the composer near a limit, and keeps the three Auto-resume items at one', () => {
  state.usage = [
    { provider: 'claude-code', window: 'five_hour', usedPercent: 92, status: 'warning', updatedAt: Date.now() },
  ]
  expect(render({})).toBe('')
  expect(state.menus).toEqual([])
  render({ limited: true })
  expect(labels(state.menus[0]!.items)).toEqual(expect.arrayContaining(['Use default (on)', 'On', 'Off']))
})

it('leaves where to continue to the limit line, which offers one choice for all of it', () => {
  render({ limited: true })
  expect(labels(state.menus[0]!.items)[1]).toBe('Auto-resume at a usage limit')
})

// A limit never moves a thread to another subscription login on its own (provider terms); only API-key logins, which
// the host knows and answers through agent.nextRoute, may take over. The local estimate goes to the next provider.
it('previews the next provider rather than another Claude subscription, and reads the thread account independently', () => {
  state.providerBinaries = { 'claude-code': { binary: '', accounts: [{ id: 'second', name: 'Second' }] } }
  state.accountUsage = [
    { provider: 'claude-code', window: 'five_hour', usedPercent: 100, status: 'limited', updatedAt: Date.now() },
    {
      provider: 'claude-code',
      accountId: 'second',
      window: 'five_hour',
      usedPercent: 3,
      status: 'ok',
      updatedAt: Date.now(),
    },
    {
      provider: 'claude-code',
      accountId: 'second',
      window: 'weekly',
      usedPercent: 98,
      status: 'warning',
      updatedAt: Date.now(),
    },
  ]
  render({})
  expect(state.menus[0]!.label).toContain('Sending with Codex:')
  state.menus = []
  expect(render({ accountId: 'second' })).toBe('')
  expect(state.menus).toEqual([])
})

it('keeps provider status visible while disabling routing controls for a viewer', () => {
  const html = render({ limited: true, readOnly: true })
  expect(html).toContain('data-menu=')
  expect(state.menus.length).toBeGreaterThan(0)
  expect(state.menus.every((menu) => menu.disabled)).toBe(true)
})
