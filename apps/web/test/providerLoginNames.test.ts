import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { defaultLoginName } from '@ramu/shared/providers/accountLabel'
import type { ProviderStatus } from '@ramu/shared/providers/providers'

const state = vi.hoisted(() => ({ reveal: true }))

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
}))
vi.mock('../src/ipc', () => ({
  bridge: { on: vi.fn() },
  invokerFor: () => vi.fn(),
  invokeOn: vi.fn(),
  invoke: vi.fn(),
  ramu: { invoke: vi.fn() },
}))
vi.mock('../src/workspace/workspaceLifetime', () => ({ workspaceVisible: () => true, onWorkspaceVisibility: vi.fn() }))
vi.mock('../src/Menu', () => ({ timeAgo: () => 'just now' }))
vi.mock('../src/models/ProviderIcon', () => ({ ProviderIcon: () => null }))
vi.mock('../src/settings/modelLimits', () => ({ useModelLimits: () => ({ provider: () => undefined }) }))
vi.mock('../src/settings/AccountIdentity', () => ({ AccountIdentityPicker: () => null }))
vi.mock('../src/settings/ProviderAccountControls', () => ({ ProviderAddAccount: () => null }))
vi.mock('../src/settings/ProviderCompatibility', () => ({ ProviderCompatibility: () => null }))
vi.mock('../src/settings/SettingsScope', () => ({
  SettingsField: ({ children }: { children: unknown }) => children,
  SettingsFieldNotice: () => null,
  SettingTitleHosts: () => null,
}))
vi.mock('../src/settings/accountNames', async () => {
  const { accountLabel } = await import('@ramu/shared/providers/accountLabel')
  const { t } = await import('../src/i18n')
  return {
    useAccountNamesShown: () => state.reveal,
    useAccountLabel:
      (place: 'accounts') =>
      (
        provider: 'claude-code',
        accountId: string,
        login: { email?: string; apiKey?: boolean },
        config: NonNullable<unknown>,
      ) =>
        accountLabel({ config: config as never, provider, accountId, login, shown: state.reveal, place, say: t }),
  }
})

import { ProviderCard } from '../src/settings/ProviderCard'

const status = {
  provider: 'claude-code',
  installed: true,
  binary: '/usr/local/bin/claude',
  version: '2.0.0',
  signIn: {
    default: { signedIn: true, email: 'main@x.io', detail: 'main@x.io', plan: 'max_5x' },
    a1: { signedIn: true, email: 'second@x.io', detail: 'second@x.io', plan: 'pro' },
    a2: { signedIn: true, email: 'work@x.io', detail: 'work@x.io', plan: 'team' },
  },
} as unknown as ProviderStatus

const renderCard = (reveal: boolean) => {
  state.reveal = reveal
  return renderToStaticMarkup(
    createElement(ProviderCard, {
      provider: 'claude-code',
      status,
      preferences: {
        binary: '',
        accounts: [{ id: 'a1' }, { id: 'a2', name: 'Work' }],
      },
      enabled: true,
      lastEnabled: false,
      accountUsage: [],
      signingIn: false,
      updating: null,
      onChange: vi.fn(),
      onLogin: vi.fn(),
      onToggleAccount: vi.fn(),
      onReorder: vi.fn(),
      onRename: vi.fn(),
      onRemove: vi.fn(),
      onAddAccount: vi.fn(),
      onRestoreDefault: vi.fn(),
      onUpdate: vi.fn(),
      onBrowse: vi.fn(),
      onCheckAgain: vi.fn(),
    }),
  )
}

describe('ProviderCard login display names', () => {
  it('shows Main login and Login 2 for unnamed logins with email on the status line', () => {
    const html = renderCard(true)
    expect(html).toContain('>Main login<')
    expect(html).toContain('>Login 2<')
    expect(html).toContain('Signed in · main@x.io · Max')
    expect(html).toContain('Signed in · second@x.io · Pro')
    // Custom-named login keeps its name with email while shown, without duplicating the email on the status line.
    expect(html).toContain('>Work · work@x.io<')
    expect(html).not.toContain('Signed in · work@x.io')
  })

  it('keeps default names and masks emails when account names are hidden', () => {
    const html = renderCard(false)
    expect(html).toContain('>Main login<')
    expect(html).toContain('>Login 2<')
    expect(html).toContain('>Work<')
    expect(html).not.toContain('main@x.io')
    expect(html).not.toContain('second@x.io')
    expect(html).not.toContain('work@x.io')
    expect(html).toContain('m•••@x•••.io')
  })

  it('matches defaultLoginName for API keys and unnamed logins', () => {
    const t = (text: string, values?: Record<string, string | number>) =>
      text.replace('{0}', String(values?.['0'] ?? ''))
    const config = { 'claude-code': { binary: '', accounts: [{ id: 'a1' }] } }
    expect(defaultLoginName(config, 'claude-code', 'default', t, true)).toBe('API key')
    expect(defaultLoginName(config, 'claude-code', 'a1', t, true)).toBe('API key 2')
  })
})
