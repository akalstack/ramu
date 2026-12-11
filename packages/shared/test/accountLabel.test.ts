import { describe, expect, it } from 'vitest'
import { accountLabel, accountPlaceShown, maskEmailsIn, type AccountPlace } from '../src/providers/accountLabel'
import type { ProviderConfiguration } from '../src/providers/providers'

const say = (text: string, values?: Record<string, string | number>) => text.replace('{0}', String(values?.['0'] ?? ''))
const one: ProviderConfiguration = { 'claude-code': { binary: '' } }
const two: ProviderConfiguration = { 'claude-code': { binary: '', accounts: [{ id: 'a1', name: 'Work' }] } }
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
      expect(label(two, 'a1', place, true)).toBe('Work')
      expect(label(two, 'default', place, true)).toBe('me@home.com')
      expect(label(two, undefined, place, true)).toBe('me@home.com')
    }
    expect(
      accountLabel({ config: two, provider: 'claude-code', accountId: 'default', shown: true, place: 'picker', say }),
    ).toBe('Main login')
  })

  it('leaves a hidden mention to the provider name alone', () => {
    expect(label(two, 'a1', 'mention', false)).toBeNull()
    expect(label(two, 'default', 'mention', false)).toBeNull()
  })

  it('keeps only the place of a hidden login in lists, never its label or email', () => {
    for (const place of ['usage', 'picker'] as const) {
      expect(label(two, 'default', place, false)).toBe('Main login')
      expect(label(two, 'a1', place, false)).toBe('Login 2')
    }
    expect(
      accountLabel({
        config: two,
        provider: 'claude-code',
        accountId: 'a1',
        login: { apiKey: true },
        shown: false,
        place: 'usage',
        say,
      }),
    ).toBe('API key 2')
  })

  it('masks emails in Settings › Accounts when hidden, even with a single login', () => {
    expect(label(one, 'default', 'accounts', false)).toBe('m•••@h•••.com')
    expect(label(one, 'default', 'accounts', true)).toBe('me@home.com')
    expect(label(two, 'a1', 'accounts', false)).toBe('m•••@h•••.com')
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
