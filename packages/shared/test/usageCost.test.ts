import { expect, it } from 'vitest'
import {
  convertUsd,
  costAccounts,
  costSummary,
  filterCostReports,
  localCurrency,
  modelTitle,
  planMonthlyPrice,
  tokenCost,
  type CostReport,
  type CostRow,
} from '../src/usageCost'

const row = (patch: Partial<CostRow>): CostRow => ({
  day: '2026-12-01',
  provider: 'claude-code',
  model: 'claude-opus-5-5',
  accountId: 'default',
  billed: false,
  turns: 1,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  untokened: 0,
  reportedUsd: null,
  estimatedUsd: 0,
  ...patch,
})

it('prices cached reads and writes at their own rates and the rest of the input at full', () => {
  const price = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 }
  // 1M fresh input, 2M cache reads, 0.4M cache writes, 0.1M output.
  expect(tokenCost({ input: 3.4e6, output: 1e5, cacheRead: 2e6, cacheWrite: 4e5 }, price)).toBeCloseTo(
    5 + 1 + 2.5 + 2.5,
  )
  // A price without cache rates charges cached input as input.
  expect(tokenCost({ input: 1e6, output: 0, cacheRead: 1e6 }, { input: 2, output: 8 })).toBeCloseTo(2)
})

it("knows Claude's plans by both names, and nothing for a plan it has no price for", () => {
  expect(planMonthlyPrice('claude-code', 'max_20x')).toBe(200)
  expect(planMonthlyPrice('claude-code', 'Ultra')).toBe(200)
  expect(planMonthlyPrice('claude-code', 'max_5x')).toBe(100)
  expect(planMonthlyPrice('antigravity', 'Google AI Pro')).toBe(19.99)
  expect(planMonthlyPrice('codex', 'enterprise')).toBeNull()
  expect(planMonthlyPrice('codex', null)).toBeNull()
})

it('sums days, models and tokens, keeps billed apart from plan work, and values each plan against its price', () => {
  const report: CostReport = {
    since: new Date(2026, 10, 30).getTime(),
    days: 3,
    logins: [
      { provider: 'claude-code', accountId: 'default', billed: false, plan: 'max_20x', name: 'a@example.com' },
      { provider: 'claude-code', accountId: 'key', billed: true, plan: null },
      { provider: 'codex', accountId: 'default', billed: false, plan: 'enterprise' },
    ],
    rows: [
      row({ day: '2026-12-01', turns: 3, input: 1000, output: 200, cacheRead: 600, estimatedUsd: 30 }),
      row({ day: '2026-12-02', turns: 2, input: 500, output: 100, estimatedUsd: 20 }),
      row({ day: '2026-12-02', accountId: 'key', billed: true, reportedUsd: 4, estimatedUsd: 5 }),
      row({ day: '2026-12-02', provider: 'codex', model: 'gpt-6', estimatedUsd: null, untokened: 1 }),
    ],
  }
  const summary = costSummary([report])
  // Every day of the period shows, the quiet one as zero.
  expect(summary.days.map((day) => [day.day, day.estimatedUsd, day.billedUsd])).toEqual([
    ['2026-11-30', 0, 0],
    ['2026-12-01', 30, 0],
    ['2026-12-02', 20, 4],
  ])
  expect(summary.estimatedUsd).toBe(55)
  // What the key was billed is the provider's own figure, not the estimate.
  expect(summary.billedUsd).toBe(4)
  expect(summary.unpriced).toBe(1)
  expect(summary.untokened).toBe(1)
  expect(summary.tokens).toEqual({ input: 900, output: 300, cacheRead: 600, cacheWrite: 0 })
  // Ultra costs $200 a month, $20 for these 3 days; a plan without a known price is left out.
  expect(summary.plans).toEqual([
    {
      provider: 'claude-code',
      accountId: 'default',
      plan: 'max_20x',
      name: 'a@example.com',
      monthlyUsd: 200,
      planUsd: 20,
      valueUsd: 50,
      savedUsd: 30,
    },
  ])
  expect(summary.plansUsd).toBe(20)
  expect(summary.savedUsd).toBe(30)
  expect(summary.models[0]).toMatchObject({ model: 'claude-opus-5-5', turns: 6, estimatedUsd: 55, billedUsd: 4 })
  expect(summary.models[0]!.logins).toEqual([
    { billed: false, plan: 'max_20x' },
    { billed: true, plan: null },
  ])
})

it('reads a model id as a name when no catalog names it', () => {
  expect(modelTitle('claude-opus-5-5')).toBe('Claude Opus 5.5')
  expect(modelTitle('anthropic/claude-fable-5-2')).toBe('Claude Fable 5.2')
  expect(modelTitle('gpt-6-mini')).toBe('GPT-6 Mini')
  expect(modelTitle('opus[1m]')).toBe('Opus')
})

it('picks the local currency from the locale, and converts dollars only with a rate', () => {
  expect(localCurrency('id-ID')).toBe('IDR')
  expect(localCurrency('id')).toBe('IDR')
  expect(localCurrency('en-GB')).toBe('GBP')
  expect(localCurrency('de-DE')).toBe('EUR')
  expect(localCurrency('en-US')).toBe('USD')
  expect(localCurrency('en')).toBe('USD')
  const rates = { date: '2026-12-02', rates: { USD: 1, IDR: 16_000 } }
  expect(convertUsd(2, 'IDR', rates)).toBe(32_000)
  expect(convertUsd(2, 'USD', null)).toBe(2)
  expect(convertUsd(2, 'EUR', rates)).toBeNull()
})

it('narrows the figures to one provider or one login, and lists each login once across hosts', () => {
  const report = (rows: CostRow[]): CostReport => ({
    since: new Date(2026, 11, 1).getTime(),
    days: 1,
    rows,
    logins: [
      { provider: 'claude-code', accountId: 'work', billed: false, plan: 'max_20x', name: 'work@example.com' },
      { provider: 'claude-code', accountId: 'home', billed: false, plan: 'pro' },
      { provider: 'codex', accountId: 'default', billed: false, plan: 'plus' },
    ],
  })
  const reports = [
    report([
      row({ accountId: 'work', turns: 3, estimatedUsd: 3 }),
      row({ accountId: 'home', turns: 1, estimatedUsd: 1 }),
    ]),
    report([
      row({ provider: 'codex', model: 'gpt-6', turns: 2, estimatedUsd: 2 }),
      row({ accountId: 'work', turns: 1, estimatedUsd: 1 }),
    ]),
  ]
  expect(costAccounts(reports).map((account) => [account.provider, account.accountId, account.turns])).toEqual([
    ['claude-code', 'work', 4],
    ['claude-code', 'home', 1],
    ['codex', 'default', 2],
  ])
  expect(costSummary(filterCostReports(reports, { provider: 'claude-code', accountId: null })).estimatedUsd).toBe(5)
  const work = costSummary(filterCostReports(reports, { provider: 'claude-code', accountId: 'work' }))
  expect([work.estimatedUsd, work.turns, work.plans.map((plan) => plan.accountId)]).toEqual([4, 4, ['work']])
  expect(costSummary(filterCostReports(reports, { provider: null, accountId: null })).turns).toBe(7)
})

it('counts Ramu’s own work in every total and apart from agents, by purpose', () => {
  const report: CostReport = {
    since: new Date(2026, 11, 1).getTime(),
    days: 1,
    rows: [
      row({ turns: 3, input: 900, output: 100, estimatedUsd: 6 }),
      row({ turns: 2, input: 90, output: 10, estimatedUsd: 0.5, purpose: 'title' }),
      row({ provider: 'codex', model: 'gpt-6', input: 40, output: 10, estimatedUsd: 1, purpose: 'review' }),
      row({ estimatedUsd: null, purpose: 'title', untokened: 1 }),
    ],
    logins: [],
  }
  const summary = costSummary([report])
  expect([summary.turns, summary.estimatedUsd, summary.days[0]?.turns]).toEqual([7, 7.5, 7])
  expect(summary.agents).toEqual({ turns: 3, tokens: 1000, estimatedUsd: 6 })
  expect(summary.own).toEqual({
    turns: 4,
    tokens: 150,
    estimatedUsd: 1.5,
    purposes: [
      { purpose: 'review', turns: 1, tokens: 50, estimatedUsd: 1 },
      { purpose: 'title', turns: 3, tokens: 100, estimatedUsd: 0.5 },
    ],
  })
  // A purpose this build does not know, from a newer host, still counts as Ramu's work.
  const newer = costSummary([{ ...report, rows: [row({ purpose: 'later' as never, estimatedUsd: 2 })] }])
  expect(newer.own.purposes).toEqual([{ purpose: 'other', turns: 1, tokens: 0, estimatedUsd: 2 }])
})
