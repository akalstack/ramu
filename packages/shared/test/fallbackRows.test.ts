import { describe, expect, it } from 'vitest'
import {
  isDuplicateRow,
  nextFallbackRow,
  rowLoginProblem,
  withFreeLogin,
  fallbackRowLine,
  noFallbackText,
} from '../src/providers/fallbackRows'
import type { FallbackRowState, NoFallbackReason } from '../src/providers/routing'
import { translate } from '../src/i18n'
import {
  accountKey,
  fallbackRowState,
  keepLogins,
  nextStep,
  planRoute,
  type ThreadLogins,
} from '../src/providers/routing'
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

describe('the words for a limit no fallback takes over from', () => {
  it('say each reason in English and Indonesian', () => {
    const reasons = {
      wait: 'Set to wait instead of switching models.',
      stop: 'Set to stop instead of switching models.',
      empty: 'No other fallback model is listed.',
      limited: 'No fallback model has room.',
      refused: 'No fallback model could take over.',
      subscription: 'The fallback is another subscription login, which Ramu never takes on its own.',
      'signed-out': 'The fallback login is signed out.',
      off: 'The fallback login is off.',
      unavailable: 'The fallback model is not available on this host.',
      'asks-only': 'This thread answers someone who can only ask, so it stays on Claude Code.',
      'not-allowed': 'No fallback model is allowed for started threads.',
      mixed: 'No fallback model can be used now.',
    } satisfies Record<NoFallbackReason, string>
    for (const [reason, text] of Object.entries(reasons)) {
      expect(noFallbackText(reason as NoFallbackReason)).toBe(text)
      expect(translate('id', text)).not.toBe(text)
    }
    // A newer host may have a reason of its own.
    expect(noFallbackText('something new' as NoFallbackReason)).toBe(reasons.mixed)
  })

  it('say what a row can do now', () => {
    const say = (row: FallbackRowState, until: string | null = null) => {
      const line = fallbackRowLine(row, until)
      expect(translate('id', line.text)).not.toBe(line.text)
      return translate('en', line.text, line.values)
    }
    expect(say({ state: 'ready', step: {} as never })).toBe('Ready')
    expect(say({ state: 'limited', until: 1 }, '15:30')).toBe('At its limit until 15:30')
    expect(say({ state: 'limited', until: null })).toBe('At its limit')
    expect(say({ state: 'limited', until: 1, near: true }, '15:30')).toBe('Near its limit until 15:30')
    expect(say({ state: 'signed-out' })).toBe('Signed out, skipped')
    expect(say({ state: 'off' })).toBe('Login off, skipped')
    expect(say({ state: 'subscription' })).toBe('Skipped at a limit')
    expect(say({ state: 'unavailable' })).toBe('Not available on this host, skipped')
  })
})

describe('the logins a thread used', () => {
  const keys = new Set([accountKey('claude-code', 'key')])
  const on = (provider: 'claude-code' | 'codex', accountId: string) => ({ provider, accountId })
  const back = (logins: ThreadLogins, extra: object = {}) => ({
    ...context([]),
    from: { provider: 'codex' as const },
    logins,
    ...extra,
  })

  it('keeps the first one seen, replaced by the person’s choice and never by a limit', () => {
    let kept = keepLogins(
      {},
      { previous: on('claude-code', 'sub'), settings: on('codex', 'default'), limitMove: true },
      keys,
    )
    expect(kept).toEqual({ 'claude-code': 'sub', codex: 'default' })
    kept = keepLogins(
      kept,
      { previous: on('codex', 'default'), settings: on('claude-code', 'key'), limitMove: true },
      keys,
    )
    expect(kept['claude-code']).toBe('sub')
    kept = keepLogins(kept, { previous: on('claude-code', 'key'), settings: on('claude-code', 'default') }, keys)
    expect(kept['claude-code']).toBe('default')
  })

  it('brings a row without a login, or naming one, back only to that login', () => {
    const logins = { 'claude-code': 'sub' }
    expect(nextStep([row('a')], back(logins))?.accountId).toBe('sub')
    expect(nextStep([row('a', 'default')], back(logins))).toBeNull()
    expect(nextStep([row('a', 'sub')], back(logins))?.accountId).toBe('sub')
  })

  it('says why when that login is at its limit, off or signed out', () => {
    const usage = [limited('sub')]
    const at = back({ 'claude-code': 'sub' }, { usage, accounts: { configuration, usage }, apiKeyLogins: new Set() })
    expect(fallbackRowState(row('a'), at).state).toBe('limited')
    const removed = back({ 'claude-code': 'gone' }, { apiKeyLogins: new Set() })
    expect(fallbackRowState(row('a'), removed).state).toBe('subscription')
    const out = back({ 'claude-code': 'sub' }, { apiKeyLogins: new Set(), signedOut: new Set(['claude-code:sub']) })
    expect(fallbackRowState(row('a'), out).state).toBe('signed-out')
  })
})
