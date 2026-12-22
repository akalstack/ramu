import { describe, expect, it } from 'vitest'
import type { UsageReading } from '../src/types'
import { ANY_LOGIN, ANY_LOGIN_HELP, loginChoices } from '../src/providers/loginChoices'
import type { ProviderConfiguration } from '../src/providers/providers'

const now = new Date(2026, 11, 21, 12, 0).getTime()
const reading = (accountId: string, usedPercent: number, resetsAt: number | null = null): UsageReading =>
  ({
    provider: 'claude-code',
    accountId,
    window: 'five_hour',
    usedPercent,
    status: usedPercent >= 100 ? 'limited' : 'ok',
    resetsAt,
    updatedAt: now,
  }) as UsageReading

const config: ProviderConfiguration = {
  'claude-code': { binary: '', accounts: [{ id: 'work' }, { id: 'key' }, { id: 'old', enabled: false }] },
}
const choices = (over: Partial<Parameters<typeof loginChoices>[0]> = {}) =>
  loginChoices({
    config,
    provider: 'claude-code',
    model: 'opus',
    accountId: undefined,
    readings: [],
    name: (id) => `Login ${id}`,
    language: 'en',
    now,
    ...over,
  })

describe('login picker choices', () => {
  it('starts with any login, selected for a setting that names none', () => {
    const picker = choices()!
    expect(picker.selected).toBe('')
    expect(picker.problem).toBeUndefined()
    expect(picker.choices[0]).toMatchObject({ id: '', label: ANY_LOGIN, note: ANY_LOGIN_HELP, disabled: false })
    expect(picker.choices.slice(1).map((choice) => choice.label)).toEqual([
      'Login default',
      'Login work',
      'Login key',
      'Login old',
    ])
  })

  it('says how much room each login has, when a limit lifts, and which are signed out or off', () => {
    const picker = choices({
      readings: [reading('default', 40, now + 3_600_000), reading('work', 100, now + 3.5 * 3_600_000)],
      logins: { key: { signedOut: true } },
    })!
    const notes = Object.fromEntries(picker.choices.map((choice) => [choice.id, [choice.state, choice.note]]))
    expect(notes.default).toEqual(['ready', '60% of the 5-hour limit left'])
    expect(notes.work![0]).toBe('limited')
    expect(notes.work![1]).toMatch(/^At its limit until 3:30\sPM$/)
    expect(notes.key).toEqual(['signed-out', 'Signed out'])
    expect(notes.old).toEqual(['off', 'Off'])
    expect(picker.choices.filter((choice) => choice.disabled).map((choice) => choice.id)).toEqual(['old'])
  })

  it('offers nothing for a single login', () => {
    const single: ProviderConfiguration = { 'claude-code': { binary: '', accounts: [{ id: 'old', enabled: false }] } }
    expect(choices({ config: undefined })).toBeNull()
    expect(choices({ config: single })).toBeNull()
    expect(choices({ config: single, accountId: 'default' })).toBeNull()
  })

  it('keeps showing a named login that was turned off or removed, even beside a single login', () => {
    const off = choices({ accountId: 'old' })!
    expect(off.selected).toBe('old')
    expect(off.choices.find((choice) => choice.id === 'old')).toMatchObject({ state: 'off', disabled: false })
    expect(off.problem).toBe('This login is off or removed, so Ramu uses any login.')
    const removed = choices({ config: undefined, accountId: 'gone' })!
    expect(removed.choices.map((choice) => choice.state)).toEqual(['any', 'ready', 'removed'])
    expect(removed.choices.at(-1)).toMatchObject({ id: 'gone', label: 'Removed login' })
    expect(removed.problem).toBeDefined()
  })

  it('greys out what another fallback row pairs, and says why a row is skipped', () => {
    const row = (accountId: string | undefined) =>
      choices({ accountId, taken: (id) => id === undefined, logins: { key: { apiKey: true } } })!
    expect(row('key').choices[0]!.disabled).toBe(true)
    expect(row('key').problem).toBeUndefined()
    expect(row('work').problem).toContain('never switches to another subscription')
    expect(row('old').problem).toBe('This login is off or removed, so the row is skipped.')
  })

  it('reads in Indonesian', () => {
    expect(choices({ language: 'id' })!.choices[0]!.label).toBe('Login apa saja, dipilih Ramu')
  })
})
