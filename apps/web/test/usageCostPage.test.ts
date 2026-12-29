import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { costSummary, filterCostReports, type CostFilter, type CostReport, type CostRow } from '@ramu/shared/usageCost'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en-US',
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
}))
vi.mock('../src/appearance', () => ({ useResolvedAppearance: () => 'dark' }))
vi.mock('../src/ipc', () => ({ bridge: { on: vi.fn() }, invokeOn: vi.fn(), invokerFor: () => vi.fn() }))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: [] }) }))
vi.mock('../src/models/ProviderIcon', () => ({ ProviderIcon: () => null }))
vi.mock('../src/settings/Usage', () => ({
  PlanLimitList: () => null,
  usePlanLimits: () => ({ hosts: [], sections: [], multiHost: false, reveal: true }),
}))
vi.mock('../src/settings/accountNames', () => ({ AccountNamesToggle: () => null }))

import { CostPage, type CostView } from '../src/usage/CostPage'

const row = (patch: Partial<CostRow>): CostRow => ({
  day: '2026-12-13',
  provider: 'claude-code',
  model: 'claude-opus-4-6',
  accountId: 'default',
  billed: false,
  turns: 2,
  input: 1000,
  output: 200,
  cacheRead: 600,
  cacheWrite: 0,
  untokened: 0,
  reportedUsd: null,
  estimatedUsd: 10,
  ...patch,
})

function renderCost(report: CostReport, filter: CostFilter = { provider: null, accountId: null }, localRate?: number) {
  const filtered = filterCostReports([report], filter)
  const summary = costSummary(filtered)
  const usage: CostView = {
    view: { tab: 'cost', days: 7, filter, host: null },
    change: vi.fn(),
    read: { key: '7|local:connected', reports: [{ hostId: 'local', name: 'Mac', report }], missing: [], catalogs: [] },
    limits: { hosts: [], sections: [], multiHost: false, reveal: true },
    currency: {
      currency: localRate ? 'IDR' : 'USD',
      rates: localRate ? { date: '2026-12-14', rates: { USD: 1, IDR: localRate } } : null,
      choose: vi.fn(),
      local: (usd: number) => (localRate ? `Rp ${Math.round(usd * localRate)}` : null),
    },
    accounts: [],
    filter,
    summary,
    costOf: () => summary,
  }
  return renderToStaticMarkup(createElement(CostPage, { usage }))
}

it('renders per-provider daily cost bars, legend, per-day readout and billed-vs-estimated info', () => {
  const report: CostReport = {
    since: new Date(2026, 11, 8).getTime(),
    days: 7,
    logins: [
      { provider: 'claude-code', accountId: 'default', billed: false, plan: 'ultra' },
      { provider: 'antigravity', accountId: 'default', billed: false, plan: 'Google AI Pro' },
      { provider: 'opencode', accountId: 'default', billed: true, plan: null },
    ],
    rows: [
      row({ day: '2026-12-13', provider: 'claude-code', turns: 6, estimatedUsd: 32 }),
      row({ day: '2026-12-14', provider: 'claude-code', turns: 8, estimatedUsd: 40 }),
      row({ day: '2026-12-14', provider: 'antigravity', model: 'gemini-3-pro', turns: 4, estimatedUsd: 12 }),
      row({
        day: '2026-12-14',
        provider: 'opencode',
        model: 'deepseek-r1',
        billed: true,
        turns: 3,
        estimatedUsd: 5,
        reportedUsd: 5,
      }),
    ],
  }
  const html = renderCost(report, { provider: null, accountId: null }, 16_000)
  // Per-day readout shows the latest active day total, local currency, billed-vs-estimated split, and each provider.
  expect(html).toContain('$57.00')
  expect(html).toContain('Rp 912000')
  expect(html).toContain('$52.00 estimated, $5.00 billed, 15 turns')
  expect(html).toContain('Claude')
  expect(html).toContain('Antigravity')
  expect(html).toContain('OpenCode')
  // Billed toggle is offered when billed work exists.
  expect(html).toContain('By provider')
  expect(html).toContain('Billed &amp; estimated')
  // Narrowing to Antigravity removes the other providers and hides the billed toggle when none is billed.
  const onlyAntigravity = renderCost(report, { provider: 'antigravity', accountId: null })
  expect(onlyAntigravity).toContain('$12.00 estimated, $0.00 billed, 4 turns')
  expect(onlyAntigravity).not.toContain('Billed &amp; estimated')
  expect(onlyAntigravity).not.toContain('OpenCode')
})

it('shows each plan as one row: its price, whether it paid for itself, and both amounts under the bar', () => {
  const html = renderCost(
    {
      since: new Date(2026, 11, 8).getTime(),
      days: 7,
      logins: [
        { provider: 'claude-code', accountId: 'default', billed: false, plan: 'pro', name: 'one@example.com' },
        { provider: 'claude-code', accountId: 'two', billed: false, plan: 'free', name: 'two@example.com' },
      ],
      rows: [row({ estimatedUsd: 40 }), row({ accountId: 'two', estimatedUsd: 3 })],
    },
    undefined,
    16000,
  )
  const [priced, unpriced] = html.split('data-plan-line=""').slice(1)
  const words = (part: string) => part.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')
  expect(words(priced!)).toContain('Claude Pro · |$20/mo|')
  expect(words(priced!)).toMatch(/Saved \$[\d.]+\|[\d.]+× its price\|/)
  expect(words(priced!)).toMatch(/Plan cost \$[\d.]+\|Work at API prices \$40.00\|/)
  // The whole login and the person's own currency are there on hover.
  expect(priced).toContain('title="one@example.com"')
  expect(priced).toContain('title="Rp 640000"')
  expect(priced).toContain('title="Plan price"')
  expect(words(unpriced!)).toContain('No known plan price')
  expect(words(unpriced!)).toContain('Work at API prices $3.00')
  expect(unpriced).not.toContain('title="Plan price"')
})
