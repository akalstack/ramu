import { expect, it } from 'vitest'
import { indonesian } from '../src/locales/id'
import {
  convertUsd,
  costAccounts,
  costSummary,
  dayRange,
  defaultSelectedDay,
  filterCostReports,
  localCurrency,
  modelTitle,
  providerChartColor,
  threadCost,
  chosenCurrency,
  localMoney,
  CURRENCY_CODES,
  threadCostWords,
  threadCostShown,
  THREAD_COST_HIDDEN,
  assumesStandardSeat,
  planMonthlyPrice,
  tokenCost,
  usageWords,
  workUsage,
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
  // Team is priced per seat type at monthly billing; a seat of unknown type is priced as Standard.
  expect(planMonthlyPrice('claude-code', 'team_standard')).toBe(25)
  expect(planMonthlyPrice('claude-code', 'team_premium')).toBe(125)
  expect(planMonthlyPrice('claude-code', 'team')).toBe(25)
  expect(planMonthlyPrice('claude-code', 'enterprise_standard')).toBeNull()
  expect(planMonthlyPrice('codex', null)).toBeNull()
})

it('prices the plans checked on 2026-12-13: Codex Go and Business, Grok Build, and the Google AI Ultra tiers', () => {
  expect(planMonthlyPrice('codex', 'go')).toBe(8)
  // ChatGPT reports a Business workspace by its old name, Team, priced as a Standard seat.
  expect(planMonthlyPrice('codex', 'team')).toBe(25)
  expect(planMonthlyPrice('codex', 'business')).toBe(25)
  expect(assumesStandardSeat('codex', 'team')).toBe(true)
  expect(assumesStandardSeat('codex', 'plus')).toBe(false)
  expect(planMonthlyPrice('cursor', 'plus')).toBe(8)
  expect(planMonthlyPrice('cursor', 'Premium')).toBe(30)
  expect(planMonthlyPrice('cursor', 'super')).toBe(100)
  expect(planMonthlyPrice('cursor', 'ultra')).toBe(200)
  // Legacy Cursor plans stay priced for subscribers who kept them.
  expect(planMonthlyPrice('cursor', 'pro_plus')).toBe(60)
  expect(planMonthlyPrice('antigravity', 'Google AI Plus')).toBe(4.99)
  expect(planMonthlyPrice('antigravity', 'Google AI Ultra 5x')).toBe(99.99)
  expect(planMonthlyPrice('antigravity', 'Google AI Ultra 20x')).toBe(199.99)
  expect(planMonthlyPrice('antigravity', 'Google AI Ultra')).toBe(199.99)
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
  expect(summary.tokens).toEqual({ input: 900, output: 300, cacheRead: 600, cacheWrite: 0, unsplit: 0 })
  // Ultra costs $200 a month: first used on the period's second day, it counts for those 2 days, $13.33. A plan
  // without a known price is left out.
  expect(summary.plans).toEqual([
    {
      provider: 'claude-code',
      accountId: '@a@example.com',
      plan: 'max_20x',
      name: 'a@example.com',
      from: '2026-12-01',
      to: '2026-12-02',
      monthlyUsd: 200,
      planUsd: expect.closeTo(40 / 3),
      valueUsd: 50,
      savedUsd: expect.closeTo(50 - 40 / 3),
    },
  ])
  expect(summary.plansUsd).toBeCloseTo(40 / 3)
  expect(summary.models[0]).toMatchObject({ model: 'claude-opus-5-5', turns: 6, estimatedUsd: 55, billedUsd: 4 })
  expect(summary.models[0]!.logins).toEqual([
    { billed: false, plan: 'max_20x' },
    { billed: true, plan: null },
  ])
})

it('keeps input whose cache share was never recorded apart from new input', () => {
  const summary = costSummary([
    {
      since: new Date(2026, 11, 1).getTime(),
      days: 1,
      logins: [],
      rows: [
        row({ input: 1000, output: 10, cacheRead: 900, cacheWrite: 50 }),
        row({ input: 2e6, output: 20, unsplit: true }),
      ],
    },
  ])
  // Only the 50 tokens of the recorded turn are new input; the older turn's 2M stays apart, never counted twice.
  expect(summary.tokens).toEqual({ input: 50, output: 30, cacheRead: 900, cacheWrite: 50, unsplit: 2e6 })
})

it('lists subscription work no priced plan covers, so the value adds up to plans, keys and the rest', () => {
  const summary = costSummary([
    {
      since: new Date(2026, 11, 1).getTime(),
      days: 1,
      logins: [
        { provider: 'claude-code', accountId: 'ultra', billed: false, plan: 'ultra' },
        { provider: 'claude-code', accountId: 'default', billed: false, plan: 'free', name: 'me@example.com' },
        { provider: 'codex', accountId: 'default', billed: false, plan: null },
        { provider: 'claude-code', accountId: 'key', billed: true, plan: null },
      ],
      rows: [
        row({ accountId: 'ultra', estimatedUsd: 30 }),
        row({ accountId: 'default', estimatedUsd: 400 }),
        row({ provider: 'codex', estimatedUsd: 2 }),
        row({ accountId: 'key', billed: true, estimatedUsd: 5, reportedUsd: 5 }),
        row({ provider: 'cursor', accountId: 'idle', estimatedUsd: 0 }),
      ],
    },
  ])
  expect(summary.plans.map((plan) => plan.accountId)).toEqual(['ultra'])
  expect(summary.unpricedPlans).toEqual([
    { provider: 'claude-code', accountId: '@me@example.com', plan: 'free', name: 'me@example.com', valueUsd: 400 },
    { provider: 'codex', accountId: 'default', plan: null, valueUsd: 2 },
  ])
  const unpriced = summary.unpricedPlans.reduce((sum, plan) => sum + plan.valueUsd, 0)
  expect(summary.plans[0]!.valueUsd + unpriced + summary.billedUsd).toBe(summary.estimatedUsd)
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
    ['claude-code', '@work@example.com', 4],
    ['claude-code', 'home', 1],
    ['codex', 'default', 2],
  ])
  expect(costSummary(filterCostReports(reports, { provider: 'claude-code', accountId: null })).estimatedUsd).toBe(5)
  const work = costSummary(filterCostReports(reports, { provider: 'claude-code', accountId: '@work@example.com' }))
  expect([work.estimatedUsd, work.turns, work.plans.map((plan) => plan.accountId)]).toEqual([
    4,
    4,
    ['@work@example.com'],
  ])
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

it('counts one login signed in on two hosts once, with one plan price, however each host names it', () => {
  const since = new Date(2026, 11, 1).getTime()
  const reports: CostReport[] = [
    {
      since,
      days: 30,
      logins: [{ provider: 'claude-code', accountId: 'default', billed: false, plan: 'ultra', name: 'Me@Work.com' }],
      rows: [row({ accountId: 'default', day: '2026-12-01', turns: 2, estimatedUsd: 100 })],
    },
    {
      since,
      days: 30,
      logins: [{ provider: 'claude-code', accountId: 'a1b2', billed: false, plan: 'ultra', name: 'me@work.com' }],
      rows: [row({ accountId: 'a1b2', day: '2026-12-02', turns: 1, estimatedUsd: 50 })],
    },
  ]
  const summary = costSummary(reports)
  expect(summary.plans).toHaveLength(1)
  expect(summary.plans[0]).toMatchObject({ valueUsd: 150, from: '2026-12-01', to: '2026-12-30', planUsd: 200 })
  expect(summary.plansUsd).toBe(200)
  expect(costAccounts(reports)).toEqual([expect.objectContaining({ accountId: '@me@work.com', turns: 3 })])
  const one = costSummary(filterCostReports(reports, { provider: 'claude-code', accountId: '@me@work.com' }))
  expect(one.turns).toBe(3)
})

it('names a plan’s days as a short range', () => {
  expect(dayRange('2026-11-28', '2026-12-04', 'en-US')).toBe('Nov 28 – Dec 4')
  expect(dayRange('2026-12-04', '2026-12-04', 'en-US')).toBe('Dec 4')
})

it('adds up a thread’s turns by kind and values each at its model’s price or its reported cost', () => {
  const usage = workUsage(
    [
      { model: 'priced', input: 1_000_000, output: 100_000, cacheRead: 900_000, cacheWrite: 50_000, reportedUsd: null },
      { model: 'unpriced', input: 1000, output: 1000, cacheRead: 0, cacheWrite: 0, reportedUsd: 0.5 },
    ],
    (model) => (model === 'priced' ? { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } : null),
  )
  expect(usage).toMatchObject({ fresh: 51_000, cacheRead: 900_000, cacheWrite: 50_000, output: 101_000 })
  expect(usage.tokens).toBe(1_102_000)
  expect(usage.usd).toBeCloseTo(0.15 + 0.27 + 0.1875 + 1.5 + 0.5)
  expect(usageWords(usage)).toBe('1.1M tokens, 90% cached, $2.61')
})

it('leaves the cost out once any turn has neither a price nor a reported cost', () => {
  const usage = workUsage(
    [{ model: '', input: 2000, output: 500, cacheRead: 0, cacheWrite: 0, reportedUsd: null }],
    () => null,
  )
  expect(usage.usd).toBeNull()
  expect(usageWords(usage)).toBe('3k tokens')
})

it("adds a thread's rows into one figure, an estimate when a plan paid for any of it, and words it quietly", () => {
  const row = (patch: Partial<CostReport['rows'][number]>): CostReport['rows'][number] => ({
    day: '2026-12-13',
    provider: 'claude-code',
    model: 'opus',
    accountId: 'default',
    billed: false,
    turns: 1,
    input: 1_000_000,
    output: 200_000,
    cacheRead: 0,
    cacheWrite: 0,
    untokened: 0,
    reportedUsd: null,
    estimatedUsd: 0.3,
    ...patch,
  })
  const of = (rows: CostReport['rows']) => threadCost({ since: 0, days: 0, rows, logins: [] })
  const plan = of([row({}), row({ estimatedUsd: 0.12 })])!
  expect(plan).toEqual({ tokens: 2_400_000, usd: 0.42, estimated: true })
  expect(threadCostWords(plan).line).toEqual({ key: '{0} est. · {1} tokens', values: { 0: '$0.42', 1: '2.4M' } })
  // An API key the provider billed, at what it reported, is the bill itself.
  const billed = of([row({ billed: true, reportedUsd: 0.004, estimatedUsd: 0.004 })])!
  expect(billed.estimated).toBe(false)
  expect(threadCostWords(billed).line).toEqual({ key: '{0} · {1} tokens', values: { 0: '<$0.01', 1: '1.2M' } })
  // A model without a price shows tokens only, never $0.
  const unpriced = of([row({}), row({ estimatedUsd: null })])!
  expect(unpriced.usd).toBeNull()
  expect(threadCostWords(unpriced).line).toEqual({ key: '{0} tokens', values: { 0: '2.4M' } })
  expect(of([])).toBeNull()
  expect(of([row({ input: 0, output: 0, untokened: 1 })])).toBeNull()
  for (const words of [plan, billed, unpriced].map((cost) => threadCostWords(cost))) {
    expect(Object.hasOwn(indonesian, words.line.key)).toBe(true)
    expect(Object.hasOwn(indonesian, words.hint)).toBe(true)
  }
})

it('shows money in the chosen currency, the region’s by default, and dollars when there is no rate', () => {
  expect(chosenCurrency(null, 'id-ID')).toBe('IDR')
  expect(chosenCurrency('', 'en-GB')).toBe('GBP')
  expect(chosenCurrency('EUR', 'id-ID')).toBe('EUR')
  expect(CURRENCY_CODES[0]).toBe('USD')
  expect(CURRENCY_CODES).toContain('IDR')
  expect(CURRENCY_CODES).toContain('EUR')
  const rates = { date: '2026-12-13', rates: { IDR: 16_400 } }
  const rupiah = localMoney(0.42, 'IDR', rates, 'id-ID')!
  expect(rupiah.replace(/\s/g, ' ')).toBe('Rp 6.888')
  expect(localMoney(0.42, 'USD', rates, 'en-US')).toBeNull()
  expect(localMoney(0.42, 'EUR', rates, 'en-US')).toBeNull()
  const cost = { tokens: 1_200_000, usd: 0.42, estimated: true }
  expect(threadCostWords(cost, (usd) => localMoney(usd, 'IDR', rates, 'id-ID')).line.values[0]).toBe(rupiah)
  expect(threadCostWords(cost, () => null).line.values[0]).toBe('$0.42')
})

it('shows each thread’s cost until the device hides it', () => {
  expect(threadCostShown(null)).toBe(true)
  expect(threadCostShown('')).toBe(true)
  expect(threadCostShown(THREAD_COST_HIDDEN)).toBe(false)
})

it('breaks daily and period cost down per provider in consistent order, keeping billed apart from plan work', () => {
  const report: CostReport = {
    since: new Date(2026, 11, 1).getTime(),
    days: 3,
    logins: [
      { provider: 'claude-code', accountId: 'default', billed: false, plan: 'ultra' },
      { provider: 'claude-code', accountId: 'key', billed: true, plan: null },
      { provider: 'codex', accountId: 'default', billed: false, plan: 'plus' },
      { provider: 'antigravity', accountId: 'default', billed: false, plan: 'Google AI Pro' },
      { provider: 'opencode', accountId: 'default', billed: true, plan: null },
    ],
    rows: [
      row({ day: '2026-12-01', provider: 'codex', turns: 4, input: 1000, output: 100, estimatedUsd: 12 }),
      row({ day: '2026-12-01', provider: 'claude-code', turns: 2, input: 2000, output: 200, estimatedUsd: 20 }),
      row({
        day: '2026-12-01',
        provider: 'claude-code',
        accountId: 'key',
        billed: true,
        turns: 1,
        estimatedUsd: 5,
        reportedUsd: 4,
      }),
      row({ day: '2026-12-02', provider: 'antigravity', turns: 3, estimatedUsd: 15 }),
      row({ day: '2026-12-02', provider: 'opencode', billed: true, turns: 2, estimatedUsd: 6, reportedUsd: 6 }),
      row({ day: '2026-12-02', provider: 'claude-code', turns: 5, estimatedUsd: 18 }),
    ],
  }
  const summary = costSummary([report])
  // Period providers are ranked by total plotted cost: Claude (42) > Antigravity (15) > Codex (12) > OpenCode (6).
  expect(
    summary.providers.map((entry) => [entry.provider, entry.estimatedUsd, entry.billedUsd, entry.totalUsd]),
  ).toEqual([
    ['claude-code', 38, 4, 42],
    ['antigravity', 15, 0, 15],
    ['codex', 12, 0, 12],
    ['opencode', 0, 6, 6],
  ])
  // Every day's providers follow the exact same order, and sum to the day's billed and estimated totals.
  expect(
    summary.days[0]!.providers.map((entry) => [entry.provider, entry.estimatedUsd, entry.billedUsd, entry.totalUsd]),
  ).toEqual([
    ['claude-code', 20, 4, 24],
    ['codex', 12, 0, 12],
  ])
  expect(
    summary.days[1]!.providers.map((entry) => [entry.provider, entry.estimatedUsd, entry.billedUsd, entry.totalUsd]),
  ).toEqual([
    ['claude-code', 18, 0, 18],
    ['antigravity', 15, 0, 15],
    ['opencode', 0, 6, 6],
  ])
  // Quiet final day has no providers; defaultSelectedDay chooses the latest active day (index 1).
  expect(summary.days[2]!.providers).toEqual([])
  expect(defaultSelectedDay(summary.days)).toBe(1)

  // Narrowing by provider keeps only that provider in both period and daily breakdowns.
  const onlyCodex = costSummary(filterCostReports([report], { provider: 'codex', accountId: null }))
  expect(onlyCodex.providers.map((entry) => entry.provider)).toEqual(['codex'])
  expect(onlyCodex.days[0]!.providers).toEqual([
    { provider: 'codex', billedUsd: 0, estimatedUsd: 12, totalUsd: 12, turns: 4 },
  ])
  expect(defaultSelectedDay(onlyCodex.days)).toBe(0)

  // Distinct provider colors on both dark and light surfaces, plus a neutral fallback.
  const darkColors = new Set(
    (['claude-code', 'codex', 'antigravity', 'opencode', 'cursor'] as const).map((p) => providerChartColor(p, true)),
  )
  expect(darkColors.size).toBe(5)
  expect(providerChartColor('unknown' as never, false)).toBe('#666670')
})
