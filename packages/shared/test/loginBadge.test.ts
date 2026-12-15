import { describe, expect, it } from 'vitest'
import { loginBadge, threadLogin } from '../src/providers/loginBadge'
import type { ProviderConfiguration } from '../src/providers/providers'

const one: ProviderConfiguration = { 'claude-code': { binary: '' } }
const two: ProviderConfiguration = { 'claude-code': { binary: '', accounts: [{ id: 'a1' }] } }
const named: ProviderConfiguration = { 'claude-code': { binary: '', accounts: [{ id: 'a1', name: 'work' }] } }

describe('threadLogin', () => {
  it('names no login while the provider has a single one on', () => {
    expect(threadLogin(one, 'claude-code', undefined)).toBeNull()
    expect(threadLogin({}, 'claude-code', 'default')).toBeNull()
    // An older host that sends no provider settings at all.
    expect(threadLogin(undefined, 'claude-code', 'a1')).toBeNull()
    const off: ProviderConfiguration = { 'claude-code': { binary: '', accounts: [{ id: 'a1', enabled: false }] } }
    expect(threadLogin(off, 'claude-code', undefined)).toBeNull()
    // Another provider's logins do not count.
    expect(threadLogin(two, 'codex', undefined)).toBeNull()
  })

  it("is the thread's own login, else the one new work uses", () => {
    expect(threadLogin(two, 'claude-code', 'a1')).toBe('a1')
    expect(threadLogin(two, 'claude-code', undefined)).toBe('default')
    expect(threadLogin({ 'claude-code': { ...two['claude-code']!, accountId: 'a1' } }, 'claude-code', undefined)).toBe(
      'a1',
    )
  })

  it('moves with a thread whose login was turned off', () => {
    const three: ProviderConfiguration = {
      'claude-code': { binary: '', accounts: [{ id: 'a1', enabled: false }, { id: 'a2' }, { id: 'a3' }] },
    }
    expect(threadLogin(three, 'claude-code', 'a1')).toBe('default')
  })
})

describe('loginBadge', () => {
  it('shows the first letter of the given name, shown or hidden', () => {
    expect(loginBadge(named, 'claude-code', 'a1', { email: 'me@home.com' }, true).letter).toBe('W')
    expect(loginBadge(named, 'claude-code', 'a1', { email: 'me@home.com' }, false).letter).toBe('W')
  })

  it("shows the email's first letter only while names show, else the login's place", () => {
    expect(loginBadge(two, 'claude-code', 'default', { email: 'ana@home.com' }, true).letter).toBe('A')
    expect(loginBadge(two, 'claude-code', 'default', { email: 'ana@home.com' }, false).letter).toBe('1')
    expect(loginBadge(two, 'claude-code', 'a1', { email: 'bo@work.com' }, false).letter).toBe('2')
    // Before the host says whose login it is.
    expect(loginBadge(two, 'claude-code', 'a1', undefined, true).letter).toBe('2')
  })

  it('keeps a color per login, different between the logins of a provider', () => {
    const many: ProviderConfiguration = {
      'claude-code': { binary: '', accounts: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((id) => ({ id })) },
    }
    const ids = ['default', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6']
    const colors = ids.map((id) => loginBadge(many, 'claude-code', id, undefined, true).color)
    expect(new Set(colors).size).toBe(ids.length)
    // Reordering or renaming the logins leaves each one's color as it was.
    const arranged: ProviderConfiguration = {
      'claude-code': {
        ...many['claude-code']!,
        accountOrder: [...ids].reverse(),
        accounts: many['claude-code']!.accounts!.map((account) => ({ ...account, name: `x${account.id}` })),
      },
    }
    expect(ids.map((id) => loginBadge(arranged, 'claude-code', id, undefined, true).color)).toEqual(colors)
  })
})
