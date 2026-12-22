// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createContext, createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  DEFAULT_APP_PREFERENCES,
  type AppPreferences,
  type FallbackStep,
  type ProviderCatalog,
  type UsageReading,
} from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  usage: [] as unknown[],
  logins: {} as Record<string, unknown>,
  preferences: {} as unknown,
  scope: null as unknown,
}))
const catalogs = vi.hoisted(() =>
  ['claude-code', 'codex', 'cursor'].map((provider) => ({
    provider,
    models: [{ provider, id: 'main', name: 'Main', efforts: [], defaultEffort: null, isDefault: true }],
  })),
) as unknown as ProviderCatalog[]
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), bridge: {}, ramu: {} }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/Menu', () => ({ Dropdown: () => null }))
vi.mock('@/components/combobox', () => ({ Combobox: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/settings/SettingsScope', () => ({
  SettingsField: ({ children }: { children: React.ReactNode }) => children,
  SettingTitleHosts: () => null,
  SettingsScopeContext: createContext(null),
  useSettingsInvoke: () => vi.fn(),
}))
vi.mock('@/components/settings-row', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => children
  return { SettingsRow: Pass, SettingsTitle: Pass, SettingsGroupTitle: Pass }
})
vi.mock('../src/models/LoginPicker', () => ({ LoginPicker: () => null }))
vi.mock('../src/models/ModelSets', () => ({ effortDisplayName: String, useModelSets: () => ({ catalogs }) }))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: state.preferences }) }))
vi.mock('../src/settings/Usage', () => ({
  useAccountLogins: () => state.logins,
  useAccountUsage: () => state.usage,
  useUsage: () => [],
  limitLines: () => '',
  usageTone: () => '',
}))
const { FallbackSettings } = await import('../src/settings/FallbackSettings')

const row = (provider: FallbackStep['provider'], accountId?: string): FallbackStep => ({
  id: `${provider}@${accountId}`,
  provider,
  model: 'main',
  effort: null,
  ...(accountId ? { accountId } : {}),
})
const full = (provider: FallbackStep['provider']): UsageReading => ({
  provider,
  window: 'five_hour',
  usedPercent: 100,
  status: 'limited',
  source: 'notice',
  updatedAt: Date.now(),
  resetsAt: Date.now() + 3_600_000,
})
const changed = vi.fn()
// Dragging rows announces in a status of its own.
const warning = () =>
  [...document.querySelectorAll('[role=status]')].map((each) => each.textContent).find(Boolean) ?? null
const show = (order: FallbackStep[], extra: Partial<AppPreferences> = {}) => {
  const value: AppPreferences = {
    ...DEFAULT_APP_PREFERENCES,
    defaultAutoFallback: true,
    fallback: { switchAt: null, autoResume: true, order },
    ...extra,
  }
  state.preferences = value
  render(createElement(FallbackSettings, { value, onChange: changed, busy: false }))
  return [...document.querySelectorAll('[data-row-state]')].map((each) => each.textContent)
}
beforeEach(() => {
  state.usage = []
  state.logins = {}
  changed.mockReset()
})
afterEach(cleanup)

it('marks what each row can do now, with no warning while one has room', () => {
  state.usage = [full('codex')]
  state.logins = { cursor: { default: { signedOut: true } } }
  const rows = show([row('claude-code'), row('codex'), row('cursor')])
  expect(rows[0]).toBe('Ready')
  expect(rows[1]).toMatch(/^At its limit until /)
  expect(rows[2]).toBe('Signed out, skipped')
  expect(warning()).toBeNull()
})

it('warns once when no row can be used, with a way to add a model', () => {
  state.usage = [full('claude-code'), full('codex')]
  show([row('claude-code'), row('codex')])
  expect(warning()).toContain('No fallback model has room. A thread at its limit waits for the reset.')
  fireEvent.click(screen.getByRole('button', { name: 'Add a model' }))
  expect(changed.mock.calls[0]![0].fallback.order.map((step: FallbackStep) => step.provider)).toEqual([
    'claude-code',
    'codex',
    'cursor',
  ])
})

it('warns about an empty list, but not where the person chose to wait', () => {
  show([])
  expect(warning()).toContain('No other fallback model is listed.')
  cleanup()
  show([], { defaultAutoFallback: false })
  expect(warning()).toBeNull()
})
