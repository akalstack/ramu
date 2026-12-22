import { describe, expect, it } from 'vitest'
import {
  accountLabel,
  accountNamesToggleText,
  accountPlaceShown,
  defaultLoginName,
  maskEmailsIn,
  type AccountPlace,
} from '../src/providers/accountLabel'
import type { ProviderConfiguration } from '../src/providers/providers'

const say = (text: string, values?: Record<string, string | number>) => text.replace('{0}', String(values?.['0'] ?? ''))
const one: ProviderConfiguration = { 'claude-code': { binary: '' } }
const two: ProviderConfiguration = { 'claude-code': { binary: '', accounts: [{ id: 'a1', name: 'Work' }] } }
const unnamedTwo: ProviderConfiguration = { 'claude-code': { binary: '', accounts: [{ id: 'a1' }] } }
const onlyAdded: ProviderConfiguration = {
  'claude-code': { binary: '', defaultAccountEnabled: false, defaultAccountRemoved: true, accounts: [{ id: 'a1' }] },
}
const email = { email: 'me@home.com' }

const label = (config: ProviderConfiguration, accountId: string | undefined, place: AccountPlace, shown: boolean) =>
  accountLabel({ config, provider: 'claude-code', accountId, login: email, shown, place, say })

describe('accountLabel', () => {
  it('names no login outside Settings › Accounts while the provider has a single one', () => {
    for (const place of ['mention', 'usage', 'picker'] as const) {
      for (const shown of [true, false]) {
        expect(label(one, undefined, place, shown)).toBeNull()
        expect(label(onlyAdded, 'a1', place, shown)).toBeNull()
      }
    }
    // Another provider's logins do not count.
    expect(
      accountLabel({ config: two, provider: 'codex', accountId: 'default', shown: true, place: 'mention', say }),
    ).toBe(null)
  })

  it('names every login the same way in every place while shown', () => {
    for (const place of ['mention', 'usage', 'picker', 'accounts'] as const) {
      expect(label(two, 'a1', place, true)).toBe('Work · me@home.com')
      expect(label(two, 'default', place, true)).toBe('me@home.com')
      expect(label(two, undefined, place, true)).toBe('me@home.com')
    }
    expect(
      accountLabel({ config: two, provider: 'claude-code', accountId: 'default', shown: true, place: 'picker', say }),
    ).toBe('Main login')
  })

  it('leaves a hidden mention to the provider name alone', () => {
    expect(label(two, 'default', 'mention', false)).toBeNull()
  })

  it('keeps only the place of a hidden login in lists, never its email', () => {
    for (const place of ['usage', 'picker'] as const) {
      expect(label(two, 'default', place, false)).toBe('Main login')
      expect(label(unnamedTwo, 'a1', place, false)).toBe('Login 2')
    }
    expect(
      accountLabel({
        config: unnamedTwo,
        provider: 'claude-code',
        accountId: 'a1',
        login: { apiKey: true },
        shown: false,
        place: 'usage',
        say,
      }),
    ).toBe('API key 2')
  })

  it('never shows an email in Settings › Accounts when hidden, even with a single login', () => {
    expect(label(one, 'default', 'accounts', false)).toBe('Main login')
    expect(label(one, 'default', 'accounts', true)).toBe('me@home.com')
    expect(label(unnamedTwo, 'a1', 'accounts', false)).toBe('Login 2')
  })
})

describe('defaultLoginName', () => {
  it('names the default login Main login and added logins by their place in the provider list', () => {
    const config: ProviderConfiguration = { 'claude-code': { binary: '', accounts: [{ id: 'a1' }, { id: 'b2' }] } }
    expect(defaultLoginName(config, 'claude-code', 'default', say)).toBe('Main login')
    expect(defaultLoginName(config, 'claude-code', undefined, say)).toBe('Main login')
    expect(defaultLoginName(config, 'claude-code', 'a1', say)).toBe('Login 2')
    expect(defaultLoginName(config, 'claude-code', 'b2', say)).toBe('Login 3')
    expect(defaultLoginName(config, 'claude-code', 'default', say, true)).toBe('API key')
    expect(defaultLoginName(config, 'claude-code', 'a1', say, true)).toBe('API key 2')
  })
})

describe('accountPlaceShown', () => {
  it('starts from the global setting until the place is toggled', () => {
    expect(accountPlaceShown(true, undefined)).toBe(true)
    expect(accountPlaceShown(false, undefined)).toBe(false)
    expect(accountPlaceShown(false, true)).toBe(true)
    expect(accountPlaceShown(true, false)).toBe(false)
  })
})

describe('maskEmailsIn', () => {
  it('masks each email in a provider’s sign-in text and leaves the rest', () => {
    expect(maskEmailsIn('Logged in as me@home.com (Max)')).toBe('Logged in as m•••@h•••.com (Max)')
    expect(maskEmailsIn('API usage billing')).toBe('API usage billing')
  })
})

describe('custom account names', () => {
  const named: ProviderConfiguration = {
    'claude-code': { binary: '', defaultAccountName: 'Personal', accounts: [{ id: 'a1', name: 'Work' }, { id: 'b2' }] },
  }
  const of = (accountId: string, place: AccountPlace, shown: boolean, login: { email?: string } | undefined = email) =>
    accountLabel({ config: named, provider: 'claude-code', accountId, login, shown, place, say })

  it('shows the name together with the email while names are shown, in every place', () => {
    for (const place of ['mention', 'usage', 'picker', 'accounts'] as const) {
      expect(of('default', place, true)).toBe('Personal · me@home.com')
      expect(of('a1', place, true)).toBe('Work · me@home.com')
    }
  })

  it('shows the name alone when its email is unknown, and keeps the API key mark', () => {
    expect(of('a1', 'picker', true, {})).toBe('Work')
    expect(of('a1', 'picker', true, { email: 'me@home.com', apiKey: true } as never)).toBe(
      'Work · me@home.com · API key',
    )
  })

  it('keeps showing a custom name while names are hidden, without the email', () => {
    for (const place of ['mention', 'usage', 'picker', 'accounts'] as const) {
      expect(of('default', place, false)).toBe('Personal')
      expect(of('a1', place, false)).toBe('Work')
    }
  })

  it('falls back to today’s label for a login with no custom name', () => {
    expect(of('b2', 'picker', true)).toBe('me@home.com')
    expect(of('b2', 'picker', true, {})).toBe('Login 3')
    expect(of('b2', 'picker', false)).toBe('Login 3')
    expect(of('b2', 'accounts', false)).toBe('Login 3')
    expect(of('b2', 'accounts', true)).toBe('me@home.com')
    expect(of('b2', 'mention', false)).toBeNull()
  })

  it('still names no login while the provider has a single one', () => {
    const single: ProviderConfiguration = { 'claude-code': { binary: '', defaultAccountName: 'Personal' } }
    expect(
      accountLabel({
        config: single,
        provider: 'claude-code',
        accountId: 'default',
        shown: true,
        place: 'picker',
        say,
      }),
    ).toBeNull()
    expect(
      accountLabel({
        config: single,
        provider: 'claude-code',
        accountId: 'default',
        shown: false,
        place: 'accounts',
        say,
      }),
    ).toBe('Personal')
  })
})

describe('accountNamesToggleText', () => {
  it('words the action the toggle will take, with a longer label for the tooltip', () => {
    expect(accountNamesToggleText(true)).toEqual({ text: 'Hide account', full: 'Hide account names' })
    expect(accountNamesToggleText(false)).toEqual({ text: 'Show account', full: 'Show account names' })
  })
})
