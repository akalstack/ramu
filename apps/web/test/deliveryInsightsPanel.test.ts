import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { DeliveryInsights } from '@ramu/shared/deliveryInsights'
import { DeliveryInsightsPanel } from '../src/live/DeliveryInsightsPanel'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string, args: Record<string, unknown> = {}) =>
    value.replace(/\{(\w+)\}/g, (_, key: string) => String(args[key])),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ repos: { project: [{ id: 'repo', projectId: 'project', name: 'shop', root: '/shop' }] } }),
}))
const insights: DeliveryInsights = {
  days: 7,
  deliveries: 4,
  landed: 3,
  inLine: { median: 120_000, p90: 600_000, count: 4 },
  inChecks: null,
  bounces: [
    { reason: 'conflict', count: 2 },
    { reason: 'review', count: 1 },
  ],
  slowestChecks: [{ command: 'pnpm check', median: 300_000, max: 900_000, runs: 3 }],
  flakyTests: [{ name: 'cart.test.ts', count: 2, lastSeen: 1 }],
}
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({ data: insights, isFetching: false, isError: false }),
}))

describe('delivery insights', () => {
  it('shows time in line and in checks, why work went back, the slowest checks and flaky tests', () => {
    const html = renderToStaticMarkup(createElement(DeliveryInsightsPanel, { projectId: 'project' }))
    expect(html).toContain('3 of 4 landed')
    expect(html).toContain('2m median · 10m p90')
    expect(html).toContain('No data yet')
    expect(html.indexOf('Conflict with main')).toBeLessThan(html.indexOf('Blocked by the review'))
    expect(html).toContain('pnpm check')
    expect(html).toContain('5m median · 15m max')
    expect(html).toContain('cart.test.ts')
    expect(html).toContain('7 days')
    expect(html).toContain('30 days')
  })
})
