import { expect, it } from 'vitest'
import type { UsageReading } from '../src/types'
import { shownPlanReadings, type ProviderConfiguration } from '../src/providers/providers'

const reading = (provider: UsageReading['provider'], accountId?: string): UsageReading => ({
  provider,
  window: 'five_hour',
  usedPercent: 10,
  status: 'ok',
  updatedAt: 1,
  ...(accountId ? { accountId } : {}),
})

it('shows plan usage only for providers and logins that are on and signed in', () => {
  const config: ProviderConfiguration = {
    codex: { binary: 'codex', accounts: [{ id: 'work' }, { id: 'off', enabled: false }, { id: 'out' }] },
    cursor: { binary: 'cursor', enabled: false },
  }
  const all = [
    reading('codex'),
    reading('codex', 'work'),
    reading('codex', 'off'),
    reading('codex', 'out'),
    reading('codex', 'gone'),
    reading('cursor'),
    reading('claude-code'),
  ]
  const shown = shownPlanReadings(all, config, new Set(['codex:out']))
  expect(shown.map((r) => `${r.provider}:${r.accountId ?? 'default'}`)).toEqual([
    'codex:default',
    'codex:work',
    'claude-code:default',
  ])
})

it('treats settings without logins or sign-in state as everything on', () => {
  expect(shownPlanReadings([reading('codex')], undefined)).toHaveLength(1)
  expect(shownPlanReadings([reading('codex')], { codex: { binary: 'codex', defaultAccountEnabled: false } })).toEqual(
    [],
  )
})
