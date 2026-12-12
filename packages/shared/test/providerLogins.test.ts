import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_NAME_MAX,
  accountCustomName,
  changeLogins,
  cleanAccountName,
  onlyLoginOn,
  type ProviderConfiguration,
} from '../src/providers/providers'

const config = (entry: NonNullable<ProviderConfiguration['claude-code']>): ProviderConfiguration => ({
  'claude-code': entry,
})
const two = config({ binary: '', accounts: [{ id: 'work' }], accountOrder: ['default', 'work'] })

describe('changing a provider’s logins', () => {
  it('adds a login last, so the one in use stays first', () => {
    expect(changeLogins(two, 'claude-code', { kind: 'add', id: 'new' })).toMatchObject({
      accounts: [{ id: 'work' }, { id: 'new' }],
      accountOrder: ['default', 'work', 'new'],
      accountId: 'default',
    })
  })

  it('moves a login up and down, and new threads use the first one on', () => {
    const up = changeLogins(two, 'claude-code', { kind: 'move', id: 'work', by: -1 })
    expect(up).toMatchObject({ accountOrder: ['work', 'default'], accountId: 'work' })
    // Past either end nothing moves.
    expect(changeLogins(two, 'claude-code', { kind: 'move', id: 'work', by: 1 }).accountOrder).toEqual([
      'default',
      'work',
    ])
    expect(changeLogins(two, 'claude-code', { kind: 'order', order: ['work', 'ghost'] }).accountOrder).toEqual([
      'work',
      'default',
    ])
  })

  it('turns a login off, so the next one on is used', () => {
    expect(changeLogins(two, 'claude-code', { kind: 'toggle', id: 'default', enabled: false })).toMatchObject({
      defaultAccountEnabled: false,
      accountId: 'work',
    })
    expect(changeLogins(two, 'claude-code', { kind: 'toggle', id: 'work', enabled: false }).accounts[0]?.enabled).toBe(
      false,
    )
  })

  it('removes a login, and the CLI’s own login is turned off and listed again once added back', () => {
    expect(changeLogins(two, 'claude-code', { kind: 'remove', id: 'work' })).toMatchObject({
      accounts: [],
      accountOrder: ['default'],
      accountId: 'default',
    })
    const gone = changeLogins(two, 'claude-code', { kind: 'remove', id: 'default' })
    expect(gone).toMatchObject({
      accountOrder: ['work'],
      defaultAccountEnabled: false,
      defaultAccountRemoved: true,
      accountId: 'work',
    })
    const back = changeLogins(config({ binary: '', ...gone }), 'claude-code', { kind: 'restore-default' })
    expect(back).toMatchObject({
      accountOrder: ['work', 'default'],
      defaultAccountEnabled: true,
      defaultAccountRemoved: false,
    })
  })

  it('names the default login, keeps the name through other changes, and clears it with an empty name', () => {
    const named = changeLogins(two, 'claude-code', { kind: 'rename', id: 'default', name: '  Team   Max ' })
    expect(named.defaultAccountName).toBe('Team Max')
    expect(named.accounts).toEqual([{ id: 'work' }])
    const kept = config({ binary: '', ...named })
    expect(changeLogins(kept, 'claude-code', { kind: 'move', id: 'work', by: -1 }).defaultAccountName).toBe('Team Max')
    expect(
      changeLogins(kept, 'claude-code', { kind: 'rename', id: 'default', name: '   ' }).defaultAccountName,
    ).toBeUndefined()
  })

  it('cuts a name to its limit', () => {
    expect(cleanAccountName('x'.repeat(ACCOUNT_NAME_MAX + 5))).toHaveLength(ACCOUNT_NAME_MAX)
    expect(cleanAccountName(' Work\n laptop ')).toBe('Work laptop')
    expect(accountCustomName(two, 'claude-code', 'default')).toBeUndefined()
    expect(accountCustomName(config({ binary: '', defaultAccountName: ' ' }), 'claude-code', 'default')).toBeUndefined()
  })

  it('renames a login, and an empty name goes back to its sign-in email', () => {
    const named = changeLogins(two, 'claude-code', { kind: 'rename', id: 'work', name: '  Work  ' })
    expect(named.accounts).toEqual([{ id: 'work', name: 'Work' }])
    expect(
      changeLogins(config({ binary: '', accounts: named.accounts }), 'claude-code', {
        kind: 'rename',
        id: 'work',
        name: '',
      }).accounts,
    ).toEqual([{ id: 'work' }])
  })

  it('keeps the only login on from being turned off or removed', () => {
    expect(onlyLoginOn(two, 'claude-code', 'default')).toBe(false)
    const one = config({ binary: '', accounts: [{ id: 'work', enabled: false }] })
    expect(onlyLoginOn(one, 'claude-code', 'default')).toBe(true)
    expect(onlyLoginOn(one, 'claude-code', 'work')).toBe(false)
  })
})
