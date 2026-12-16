import { describe, expect, it } from 'vitest'
import { isDuplicateRow, nextFallbackRow, rowLoginProblem, withFreeLogin } from '../src/providers/fallbackRows'
import { accountKey, nextStep, planRoute } from '../src/providers/routing'
import { commonSettings, type SettingSchema, type SettingsSnapshot } from '../src/settingsCompatibility'
import type { FallbackStep, ProviderCatalog, UsageReading } from '../src/types'

const catalogs: ProviderCatalog[] = (['claude-code', 'codex'] as const).map((provider) => ({
  provider,
  models: ['big', 'small'].map((id) => ({
    provider,
    id,
    name: id,
    isDefault: id === 'big',
    efforts: [],
    defaultEffort: null,
  })),
}))
const configuration = {
  'claude-code': { binary: '', accounts: [{ id: 'sub' }, { id: 'key' }] },
}
const row = (id: string, accountId?: string, model = 'big', provider: FallbackStep['provider'] = 'claude-code') => ({
  id,
  provider,
  model,
  effort: null,
  ...(accountId ? { accountId } : {}),
})
const limited = (accountId: string): UsageReading => ({
  provider: 'claude-code',
  accountId,
  window: 'five_hour',
  usedPercent: 100,
  status: 'limited',
  updatedAt: Date.now(),
})
const settings = { provider: 'claude-code' as const, model: 'big', autoFallback: true }
const context = (usage: UsageReading[]) => ({
  usage,
  catalogs,
  switchAt: null,
  accounts: { configuration, usage },
  apiKeyLogins: new Set([accountKey('claude-code', 'key')]),
})

describe('fallback rows that name a login', () => {
  const order = [row('a', 'default'), row('b', 'key'), row('c', undefined, 'big', 'codex')]

  it('tries the same model on the next listed login', () => {
    const decision = planRoute(settings, order, context([limited('default')]))
    expect(decision?.step).toMatchObject({ id: 'b', model: 'big', accountId: 'key' })
  })

  it('never takes another subscription, listed or not', () => {
    const listed = [row('a', 'default'), row('b', 'sub'), row('c', undefined, 'big', 'codex')]
    expect(planRoute(settings, listed, context([limited('default')]))?.step.id).toBe('c')
    const fromCodex = { ...context([]), from: { provider: 'codex' as const } }
    expect(nextStep([row('b', 'sub')], fromCodex)).toBeNull()
    expect(nextStep([row('a', 'default')], fromCodex)?.accountId).toBe('default')
  })

  it('moves only between listed logins once rows name them', () => {
    const listed = [row('a', 'default'), row('c', undefined, 'big', 'codex')]
    expect(planRoute(settings, listed, context([limited('default')]))?.step.id).toBe('c')
    const unnamed = [row('a'), row('c', undefined, 'big', 'codex')]
    expect(planRoute(settings, unnamed, context([limited('default')]))?.step.accountId).toBe('key')
  })

  it('skips a row whose login is off, removed, signed out, limited or tried', () => {
    const from = { ...context([]), from: { provider: 'codex' as const } }
    const rows = [row('b', 'key'), row('s', undefined, 'small')]
    const pick = (extra: object) => nextStep(rows, { ...from, ...extra })?.id
    expect(pick({})).toBe('b')
    const off = { 'claude-code': { binary: '', accounts: [{ id: 'key', enabled: false }] } }
    expect(pick({ accounts: { configuration: off, usage: [] } })).toBe('s')
    expect(pick({ accounts: { configuration: { 'claude-code': { binary: '' } }, usage: [] } })).toBe('s')
    expect(pick({ signedOut: new Set([accountKey('claude-code', 'key')]) })).toBe('s')
    expect(pick({ accounts: { configuration, usage: [limited('key')] } })).toBe('s')
    expect(pick({ attempted: new Set(['claude-code:big@key']) })).toBe('s')
  })

  it('counts only an identical model and login as a duplicate', () => {
    const chain = [row('a', 'default'), row('b', 'key')]
    expect(isDuplicateRow(chain, row('n', 'key'))).toBe(true)
    expect(isDuplicateRow(chain, row('n', 'sub'))).toBe(false)
    expect(isDuplicateRow(chain, row('n'))).toBe(false)
    expect(isDuplicateRow(chain, row('n', 'key', 'small'))).toBe(false)
    expect(withFreeLogin(chain, row('n', 'key'), configuration)).not.toHaveProperty('accountId')
    expect(nextFallbackRow(chain, [row('n'), row('m', undefined, 'small')], configuration)?.model).toBe('small')
    expect(nextFallbackRow([row('a'), row('b', 'default')], [row('n')], configuration)?.accountId).toBe('sub')
  })

  it('says why a row is passed over', () => {
    expect(rowLoginProblem(configuration, 'claude-code', 'sub', undefined)).toBe('subscription')
    expect(rowLoginProblem(configuration, 'claude-code', 'sub', { apiKey: true })).toBeNull()
    expect(rowLoginProblem(configuration, 'claude-code', 'default', undefined)).toBeNull()
    expect(rowLoginProblem(configuration, 'claude-code', 'gone', undefined)).toBe('off')
    expect(rowLoginProblem(configuration, 'claude-code', undefined, undefined)).toBeNull()
  })

  it('offers no login choice when one of the edited hosts cannot store it', () => {
    const schema = (properties: Record<string, SettingSchema>): SettingSchema => ({
      type: 'array',
      items: { type: 'object', properties },
    })
    const snapshot = (value: SettingSchema): SettingsSnapshot => ({
      protocol: 1,
      settings: [{ path: 'fallback.order', schema: value, value: [], agentMayChange: true }],
    })
    const older = schema({ model: { type: 'string' } })
    const newer = schema({ model: { type: 'string' }, accountId: { type: 'string' } })
    for (const hosts of [
      [older, newer],
      [newer, older],
    ])
      expect(commonSettings(hosts.map(snapshot))[0]?.schema).toEqual(older)
  })
})
