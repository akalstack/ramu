import type { UsageReading } from '@ramu/shared/types'
import { describe, expect, it } from 'vitest'
import { UsageService, claudeReadings, claudeUsageReadings } from '../src/providers/usage'
import { parseTaskMessage, parseTaskReport, taskMessagePrompt } from '@ramu/shared/chat/agentTasks'

describe('Claude plan usage', () => {
  it('reads every window of a real rate_limit_event, with reset times in milliseconds', () => {
    const info = {
      status: 'allowed',
      resetsAt: 1791693000,
      rateLimitType: 'five_hour',
      overageStatus: 'rejected',
      unifiedWindows: {
        five_hour: { utilization: 0.73, resetsAt: 1791693000 },
        seven_day: { utilization: 0.61, resetsAt: 1791957600 },
      },
    }
    expect(claudeReadings(info, [], 7)).toEqual([
      {
        provider: 'claude-code',
        window: 'five_hour',
        usedPercent: 73,
        resetsAt: 1791693000000,
        status: 'ok',
        updatedAt: 7,
      },
      {
        provider: 'claude-code',
        window: 'weekly',
        usedPercent: 61,
        resetsAt: 1791957600000,
        status: 'ok',
        updatedAt: 7,
      },
    ])
  })
  it('maps model-specific windows, warnings and rejections', () => {
    expect(
      claudeReadings({
        status: 'allowed_warning',
        rateLimitType: 'five_hour',
        unifiedWindows: {
          five_hour: { utilization: 0.917, resetsAt: 1_800_000_000 },
          seven_day_opus: { utilization: 0.4 },
        },
      }),
    ).toMatchObject([
      { window: 'five_hour', usedPercent: 92, status: 'warning' },
      { window: 'weekly', scope: 'Opus', usedPercent: 40, status: 'ok' },
    ])
    expect(claudeReadings({ status: 'rejected', rateLimitType: 'seven_day' })).toMatchObject([
      { window: 'weekly', usedPercent: 100, status: 'limited' },
    ])
  })
  it('understands the single-window form the typings describe, and ignores unknown windows', () => {
    expect(
      claudeReadings({
        status: 'allowed',
        rateLimitType: 'seven_day_sonnet',
        utilization: 0.4,
        resetsAt: 1_800_000_000,
      }),
    ).toMatchObject([{ window: 'weekly', scope: 'Sonnet', usedPercent: 40 }])
    expect(claudeReadings({ status: 'allowed', rateLimitType: 'overage', utilization: 0.1 })).toEqual([])
  })
  it('keeps the last known percent when an event only changes the status', () => {
    const previous = claudeReadings({ rateLimitType: 'five_hour', utilization: 0.5, resetsAt: 1_800_000_000 })
    expect(claudeReadings({ status: 'allowed', rateLimitType: 'five_hour' }, previous)).toMatchObject([
      { usedPercent: 50, resetsAt: 1_800_000_000_000 },
    ])
  })
})

describe('Messages relayed to sub-agents', () => {
  it('round-trips the addressed message', () => {
    const text = taskMessagePrompt(
      'claude-code',
      { agentId: 't1', name: 'Map "auth"', status: 'running', address: 'auth-mapper' },
      'Also list TODOs\n\nThanks',
    )
    expect(parseTaskMessage(text)).toEqual({
      name: "Map 'auth'",
      address: 'auth-mapper',
      body: 'Also list TODOs\n\nThanks',
    })
    expect(parseTaskMessage('just a message')).toBeNull()
  })
})

describe('Claude on-demand usage', () => {
  it('maps the usage endpoint: percentages as given, ISO reset times, plan, unknown windows ignored', () => {
    const readings = claudeUsageReadings(
      {
        subscription_type: 'team',
        rate_limits: {
          five_hour: { utilization: 75, resets_at: '2026-10-11T04:29:59.905286+00:00' },
          seven_day: { utilization: 61, resets_at: '2026-10-14T05:59:59.905309+00:00' },
          seven_day_opus: null,
          extra_usage: { utilization: 100 },
          tangelo: null,
        } as never,
      },
      9,
    )
    expect(readings).toEqual([
      {
        provider: 'claude-code',
        window: 'five_hour',
        usedPercent: 75,
        resetsAt: Date.parse('2026-10-11T04:29:59.905Z'),
        status: 'ok',
        plan: 'team',
        updatedAt: 9,
      },
      {
        provider: 'claude-code',
        window: 'weekly',
        usedPercent: 61,
        resetsAt: Date.parse('2026-10-14T05:59:59.905Z'),
        status: 'ok',
        plan: 'team',
        updatedAt: 9,
      },
    ])
    expect(claudeUsageReadings({ rate_limits: null })).toEqual([])
  })

  it('names a Max login Ultra or Max from its rate limit tier, as its sign-in does', () => {
    const response = { subscription_type: 'max', rate_limits: { five_hour: { utilization: 10 } } as never }
    expect(claudeUsageReadings(response, 1, 'max_20x')[0]!.plan).toBe('max_20x')
    expect(claudeUsageReadings(response, 1, 'max_5x')[0]!.plan).toBe('max_5x')
    expect(claudeUsageReadings(response, 1)[0]!.plan).toBe('max')
    expect(claudeUsageReadings({ ...response, subscription_type: 'pro' }, 1, 'max_20x')[0]!.plan).toBe('pro')
  })

  it('names a Team login by its seat type, and leaves it Team when the seat type is unknown', () => {
    const response = { subscription_type: 'team', rate_limits: { five_hour: { utilization: 10 } } as never }
    expect(claudeUsageReadings(response, 1, 'team_premium')[0]!.plan).toBe('team_premium')
    expect(claudeUsageReadings(response, 1, 'team_standard')[0]!.plan).toBe('team_standard')
    expect(claudeUsageReadings(response, 1)[0]!.plan).toBe('team')
    // A tier left from another plan does not rename the login.
    expect(claudeUsageReadings(response, 1, 'max_20x')[0]!.plan).toBe('team')
  })

  it('reads model-scoped weekly allowances as windows of their own model', () => {
    const readings = claudeUsageReadings(
      {
        rate_limits: {
          seven_day: { utilization: 40, resets_at: null },
          model_scoped: [
            { display_name: 'Fable', utilization: 100, resets_at: '2026-12-14T00:00:00Z' },
            { display_name: 'Opus', utilization: 10, resets_at: null },
            { utilization: 5 },
          ],
        },
      },
      9,
    )
    expect(readings.map((r) => `${r.scope ?? '-'} ${r.window} ${r.usedPercent} ${r.status}`)).toEqual([
      '- weekly 40 ok',
      'Fable weekly 100 limited',
      'Opus weekly 10 ok',
    ])
  })
})

it('keeps only limit notices for providers that report usage only at a limit', () => {
  const service = new UsageService(
    () => [
      { provider: 'opencode', window: 'weekly', usedPercent: 40, status: 'ok', updatedAt: 1 },
      {
        provider: 'cursor',
        window: 'five_hour',
        usedPercent: 100,
        status: 'limited',
        source: 'notice',
        updatedAt: Date.now(),
      },
      { provider: 'codex', window: 'weekly', usedPercent: 5, status: 'ok', updatedAt: 1 },
      { provider: 'antigravity', window: 'weekly', scope: 'Gemini', usedPercent: 40, status: 'ok', updatedAt: 1 },
    ],
    () => {},
    () => {},
  )
  expect(service.all().map((r) => r.provider)).toEqual(['cursor', 'codex', 'antigravity'])
})

it("replaces a login's limit notice once its quota is read, and keeps it while no read works", () => {
  const notice: UsageReading = {
    provider: 'antigravity',
    window: 'five_hour',
    usedPercent: 100,
    status: 'limited',
    source: 'notice',
    updatedAt: Date.now(),
  }
  const service = new UsageService(
    () => [notice, { ...notice, accountId: 'work' }],
    () => {},
    () => {},
  )
  service.update([notice])
  expect(service.all()).toHaveLength(2)
  service.update([
    { provider: 'antigravity', window: 'weekly', scope: 'Gemini', usedPercent: 27, status: 'ok', updatedAt: 2 },
  ])
  expect(service.all()).toEqual([
    { ...notice, accountId: 'work' },
    { provider: 'antigravity', window: 'weekly', scope: 'Gemini', usedPercent: 27, status: 'ok', updatedAt: 2 },
  ])
})

it('clears a limit notice when a read succeeds without any window, and keeps it when the read fails', () => {
  const now = Date.now()
  const notice: UsageReading = {
    provider: 'antigravity',
    window: 'weekly',
    usedPercent: 100,
    resetsAt: now + 6 * 24 * 3_600_000,
    status: 'limited',
    source: 'notice',
    updatedAt: now,
  }
  const service = new UsageService(
    () => [notice],
    () => {},
    () => {},
  )
  service.update([])
  expect(service.all()).toEqual([notice])
  service.update([], [{ provider: 'antigravity' }])
  expect(service.all()).toEqual([])
})

it('lifts a limit on the clock: a lapsed notice is gone and a lapsed window starts over', () => {
  const now = Date.now()
  const service = new UsageService(
    () => [
      {
        provider: 'antigravity',
        window: 'five_hour',
        usedPercent: 100,
        resetsAt: now - 1,
        status: 'limited',
        source: 'notice',
        updatedAt: now - 3_600_000,
      },
      { provider: 'codex', window: 'five_hour', usedPercent: 100, resetsAt: now - 1, status: 'limited', updatedAt: 1 },
    ],
    () => {},
    () => {},
  )
  expect(service.all(now)).toEqual([
    { provider: 'codex', window: 'five_hour', usedPercent: 0, status: 'ok', updatedAt: 1 },
  ])
})

it('keeps account windows separate and only exposes the selected account', async () => {
  const { configureProviderBinaries } = await import('../src/providers/providerBinaries')
  const stored: UsageReading[][] = []
  const service = new UsageService(
    () => [],
    (readings) => stored.push(readings),
    () => {},
  )
  const base = {
    provider: 'codex' as const,
    window: 'five_hour' as const,
    status: 'ok' as const,
    updatedAt: Date.now(),
  }
  try {
    configureProviderBinaries({})
    service.update([
      { ...base, usedPercent: 99 },
      { ...base, usedPercent: 10, accountId: 'work' },
    ])
    expect(service.list().map((reading) => reading.usedPercent)).toEqual([99])
    configureProviderBinaries({ codex: { binary: '', accountId: 'work', accounts: [{ id: 'work', name: 'Work' }] } })
    expect(service.list().map((reading) => reading.usedPercent)).toEqual([10])
    expect(service.list({ codex: 'default' }).map((reading) => reading.usedPercent)).toEqual([99])
    expect(stored.at(-1)).toHaveLength(2)
  } finally {
    configureProviderBinaries({})
  }
})

describe('sub-agent notes in older threads', () => {
  it('reads a note and a question, hiding the reply hint', () => {
    expect(parseTaskReport(`[Sub-agent "Map 'auth'" says]\nFound two call sites`)).toEqual({
      name: "Map 'auth'",
      verb: 'says',
      body: 'Found two call sites',
    })
    const ask = '[Sub-agent "Map" asks]\nRename or wrap?\n\n(Reply with answer_subagent, agent "c1".)'
    expect(parseTaskReport(ask)).toEqual({ name: 'Map', verb: 'asks', body: 'Rename or wrap?' })
  })
})

it('leaves out and then drops the readings of a login that was removed', () => {
  const accounts = new Set(['default', 'second'])
  const stored: UsageReading[][] = []
  const base = { provider: 'claude-code' as const, window: 'weekly' as const, status: 'ok' as const, updatedAt: 1 }
  const service = new UsageService(
    () => [
      { ...base, usedPercent: 10 },
      { ...base, usedPercent: 20, accountId: 'second' },
      { ...base, usedPercent: 30, accountId: 'removed' },
    ],
    (readings) => stored.push(readings),
    () => {},
    (_provider, accountId) => accounts.has(accountId),
  )
  expect(service.all().map((reading) => reading.usedPercent)).toEqual([10, 20])
  service.update([{ ...base, usedPercent: 11 }])
  expect(stored.at(-1)!.map((reading) => reading.accountId ?? 'default')).toEqual(['default', 'second'])
})

it('shows RAMU_FAKE_USAGE readings in place of saved ones, before logins can be checked', () => {
  const saved: UsageReading = {
    provider: 'codex',
    window: 'weekly',
    usedPercent: 100,
    status: 'limited',
    plan: 'free',
    updatedAt: 1,
  }
  process.env.RAMU_FAKE_USAGE = JSON.stringify([{ provider: 'codex', window: 'weekly', usedPercent: 27 }])
  try {
    const service = new UsageService(
      () => [saved],
      () => {},
      () => {},
      () => {
        throw new Error('Preferences are not loaded yet')
      },
    )
    expect(service.list().map((reading) => [reading.window, reading.usedPercent, reading.status])).toEqual([
      ['weekly', 27, 'ok'],
    ])
  } finally {
    delete process.env.RAMU_FAKE_USAGE
  }
})

it('stops showing the gauges of a removed login before any new reading arrives', () => {
  const accounts = new Set(['default'])
  const base = { provider: 'codex' as const, window: 'five_hour' as const, status: 'ok' as const, updatedAt: 1 }
  const service = new UsageService(
    () => [{ ...base, usedPercent: 40 }],
    () => {},
    () => {},
    (_provider, accountId) => accounts.has(accountId),
  )
  expect(service.list().map((reading) => reading.usedPercent)).toEqual([40])
  accounts.delete('default')
  expect(service.list()).toEqual([])
})
