import { expect, it } from 'vitest'
import { costReport, type StoredCostRow } from '../src/agent/costReport'

const stored = (patch: Partial<StoredCostRow>): StoredCostRow => ({
  day: '2026-12-01',
  provider: 'claude-code',
  model: 'claude-opus-5-5',
  accountId: 'default',
  turns: 1,
  input: 2e6,
  output: 1e5,
  cacheRead: 1e6,
  cacheWrite: 0,
  untokened: 0,
  reportedUsd: null,
  ...patch,
})

it('values turns at the API price, falls back to the reported cost, and marks API-key and OpenCode work billed', () => {
  const report = costReport({
    rows: [
      stored({}),
      stored({ accountId: 'key', reportedUsd: 3 }),
      stored({ model: 'unknown-model', reportedUsd: 0.25 }),
      stored({ model: '' }),
      stored({ provider: 'opencode', model: 'anthropic/claude-fable', reportedUsd: 0.1 }),
    ],
    since: 0,
    days: 30,
    price: (_provider, model) => (model === 'claude-opus-5-5' ? { input: 5, output: 25, cacheRead: 0.5 } : null),
    login: (_provider, accountId) =>
      accountId === 'key' ? { billed: true, plan: null } : { billed: false, plan: 'max_20x' },
  })
  // 1M fresh input at $5, 1M cache reads at $0.50 and 0.1M output at $25.
  expect(report.rows[0]).toMatchObject({ billed: false, estimatedUsd: 8 })
  expect(report.rows[1]).toMatchObject({ billed: true, estimatedUsd: 8, reportedUsd: 3 })
  expect(report.rows[2]!.estimatedUsd).toBe(0.25)
  expect(report.rows[3]!.estimatedUsd).toBeNull()
  expect(report.rows[4]).toMatchObject({ billed: true, estimatedUsd: 0.1 })
  expect(report.logins.map((login) => [login.provider, login.accountId, login.plan])).toEqual([
    ['claude-code', 'default', 'max_20x'],
    ['claude-code', 'key', null],
    ['opencode', 'default', 'max_20x'],
  ])
})
