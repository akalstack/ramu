import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type UsageReading } from '@ramu/shared/types'

const readings: UsageReading[] = [
  { provider: 'codex', window: 'weekly', usedPercent: 100, status: 'limited', updatedAt: 0 },
  { provider: 'claude-code', window: 'weekly', usedPercent: 22, status: 'ok', updatedAt: 0 },
]
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useSyncExternalStore: () => readings,
  useEffect() {},
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en-US',
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
}))
vi.mock('../src/ipc', () => ({ bridge: { on: vi.fn() }, invokerFor: () => vi.fn(), invokeOn: vi.fn() }))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: [] }) }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: vi.fn() }) }))
vi.mock('../src/workspace/workspaceLifetime', () => ({ workspaceVisible: () => true, onWorkspaceVisibility: vi.fn() }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: DEFAULT_APP_PREFERENCES }),
}))
vi.mock('../src/models/ProviderIcon', () => ({ ProviderIcon: () => null }))
const shown = vi.hoisted(() => ({
  model: null as null | { hostId: string; provider: string; model: string },
  models: [] as { hostId: string; provider: string; model: string; accountId?: string; beside: boolean }[],
}))
vi.mock('../src/models/shownModel', () => ({
  useShownModels: () => (shown.model ? [{ ...shown.model, beside: false }] : shown.models),
}))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({
    catalogs: [
      {
        provider: 'antigravity',
        models: ['gemini-4-neon', 'claude-opus-5-5'].map((id) => ({ provider: 'antigravity', id, efforts: [] })),
      },
    ],
  }),
}))
import { PlanLimitList, UsageMeter } from '../src/settings/Usage'

it('shows each signed-in provider in the status bar in the app order, filled with what its fullest window has left', () => {
  const html = renderToStaticMarkup(createElement(UsageMeter))
  // The bar fills with the room left, as on the Usage page; a plan at its limit is empty and says so.
  expect(html).toContain('78% left')
  expect(html).toContain('width:78%')
  expect(html).toContain('Limited')
  expect(html).toContain('width:0%')
  expect(html).not.toContain('width:100%')
  expect(html.indexOf('Claude')).toBeLessThan(html.indexOf('Codex'))
})

it('shows the limit of the model on show, lists the rest on hover, and is limited only when every group is', () => {
  const saved = readings.splice(
    0,
    readings.length,
    { provider: 'antigravity', window: 'weekly', scope: 'Gemini', usedPercent: 40, status: 'ok', updatedAt: 0 },
    {
      provider: 'antigravity',
      window: 'weekly',
      scope: 'Claude and GPT',
      usedPercent: 100,
      status: 'limited',
      updatedAt: 0,
    },
  )
  const render = () => renderToStaticMarkup(createElement(UsageMeter))
  // No model on show: the provider still has a model with room.
  expect(render()).toContain('>60% left<')
  shown.model = { hostId: 'local', provider: 'antigravity', model: 'claude-opus-5-5' }
  expect(render()).toContain('>Limited<')
  shown.model = { hostId: 'local', provider: 'antigravity', model: 'gemini-4-neon' }
  const html = render()
  expect(html).toContain('>60% left<')
  expect(html).toContain('Claude and GPT weekly · Limit reached')
  shown.model = null
  readings.splice(0, readings.length, ...saved)
})

it('names and marks each login when two of a provider are on screen, and neither when there is one', () => {
  const saved = readings.splice(
    0,
    readings.length,
    { provider: 'claude-code', window: 'weekly', usedPercent: 36, status: 'ok', updatedAt: 0 },
    { provider: 'claude-code', accountId: 'work', window: 'weekly', usedPercent: 5, status: 'ok', updatedAt: 0 },
  )
  const before = DEFAULT_APP_PREFERENCES.providerBinaries
  DEFAULT_APP_PREFERENCES.providerBinaries = {
    ...before,
    'claude-code': { ...before?.['claude-code'], accounts: [{ id: 'work', name: 'Work' }] },
  } as typeof before
  const box = { hostId: 'local', provider: 'claude-code', model: 'claude-sonnet-5-5' }
  const render = () => renderToStaticMarkup(createElement(UsageMeter))
  shown.models = [
    { ...box, accountId: 'work', beside: false },
    { ...box, accountId: 'default', beside: true },
  ]
  const two = render()
  expect(two.match(/data-login-badge/g)).toHaveLength(2)
  expect(two).toMatch(
    /aria-label="Plan usage\. Claude[^"]* · Work: Weekly 95% left; Claude[^"]* · [^"]+: Weekly 64% left"/,
  )
  expect(two.indexOf('>95% left<')).toBeLessThan(two.indexOf('>64% left<'))
  shown.models = [shown.models[0]!]
  const one = render()
  expect(one).not.toContain('data-login-badge')
  expect(one).not.toContain('Work')
  shown.models = []
  DEFAULT_APP_PREFERENCES.providerBinaries = before
  readings.splice(0, readings.length, ...saved)
})

it('draws a pace tick, label and accessible summary on plan usage windows with a known reset, and hides it otherwise', () => {
  const now = Date.now()
  const hour = 3_600_000
  const html = renderToStaticMarkup(
    createElement(PlanLimitList, {
      limits: {
        hosts: [
          {
            hostId: 'local',
            host: 'This host',
            readings: [],
            emails: {},
            accountKeys: {},
            logins: {},
            config: undefined,
          },
        ],
        multiHost: false,
        reveal: true,
        sections: [
          {
            provider: 'claude-code',
            rows: [
              {
                provider: 'claude-code',
                name: 'Claude',
                email: null,
                hosts: ['This host'],
                places: [{ hostId: 'local', accountId: 'default' }],
                namedBy: { hostId: 'local', accountId: 'default' },
                where: [{ hostId: 'local', host: 'This host', inUse: true }],
                inUse: true,
                newest: now,
                readings: [
                  {
                    provider: 'claude-code',
                    window: 'five_hour',
                    usedPercent: 40,
                    resetsAt: now + Math.round(0.38 * 5 * hour),
                    status: 'ok',
                    updatedAt: now,
                  },
                  {
                    provider: 'claude-code',
                    window: 'quota',
                    usedPercent: 30,
                    resetsAt: now + 2 * hour,
                    status: 'ok',
                    updatedAt: now,
                  },
                ],
              },
            ],
          },
        ],
      },
    }),
  )
  expect(html).toContain('62% of the window passed, 60% left')
  expect(html).not.toContain('Under pace')
  expect(html).not.toContain('Ahead of pace')
  expect(html).not.toContain('On pace')
  expect(html).toMatch(/clamp\(0px, calc\((?:38|37\.9\d*)% - 1px\), calc\(100% - 2px\)\)/)
  // Quota window has unknown length: bar renders, but no pace tick or label for 70% left.
  expect(html).toContain('70% left')
  expect(html).not.toContain('70% left"')
})

it('groups scoped plan bars by plan with 5-hour before weekly and keeps each plan together', () => {
  const now = Date.now()
  const hour = 3_600_000
  const longName = 'A Very Long Plan Name That Should Truncate Cleanly Without Breaking Layout'
  const html = renderToStaticMarkup(
    createElement(PlanLimitList, {
      limits: {
        hosts: [
          {
            hostId: 'local',
            host: 'This host',
            readings: [],
            emails: {},
            accountKeys: {},
            logins: {},
            config: undefined,
          },
        ],
        multiHost: false,
        reveal: true,
        sections: [
          {
            provider: 'antigravity',
            rows: [
              {
                provider: 'antigravity',
                name: 'Antigravity',
                email: null,
                hosts: ['This host'],
                places: [{ hostId: 'local', accountId: 'default' }],
                namedBy: { hostId: 'local', accountId: 'default' },
                where: [{ hostId: 'local', host: 'This host', inUse: true }],
                inUse: true,
                newest: now,
                readings: [
                  {
                    provider: 'antigravity',
                    scope: 'Claude and GPT',
                    window: 'five_hour',
                    usedPercent: 100,
                    resetsAt: now + 2 * hour,
                    status: 'limited',
                    updatedAt: now,
                  },
                  {
                    provider: 'antigravity',
                    scope: 'Gemini',
                    window: 'weekly',
                    usedPercent: 68,
                    resetsAt: now + 72 * hour,
                    status: 'ok',
                    updatedAt: now,
                  },
                  {
                    provider: 'antigravity',
                    scope: 'Gemini',
                    window: 'five_hour',
                    usedPercent: 9,
                    resetsAt: now + 4 * hour,
                    status: 'ok',
                    updatedAt: now,
                  },
                  {
                    provider: 'antigravity',
                    scope: 'Claude and GPT',
                    window: 'weekly',
                    usedPercent: 50,
                    resetsAt: now + 96 * hour,
                    status: 'ok',
                    updatedAt: now,
                  },
                  {
                    provider: 'antigravity',
                    scope: longName,
                    window: 'weekly',
                    usedPercent: 22,
                    resetsAt: now + 48 * hour,
                    status: 'ok',
                    updatedAt: now,
                  },
                ],
              },
            ],
          },
        ],
      },
    }),
  )
  const claudePos = html.indexOf('>Claude and GPT<')
  const limitPos = html.indexOf('Limit reached')
  const fiftyPos = html.indexOf('50% left')
  const geminiPos = html.indexOf('>Gemini<')
  const ninePos = html.indexOf('91% left')
  const thirtyTwoPos = html.indexOf('32% left')
  const longPos = html.indexOf(`>${longName}<`)
  const seventyEightPos = html.indexOf('78% left')
  expect(claudePos).toBeGreaterThan(-1)
  expect(claudePos).toBeLessThan(limitPos)
  expect(limitPos).toBeLessThan(fiftyPos)
  expect(fiftyPos).toBeLessThan(geminiPos)
  expect(geminiPos).toBeLessThan(ninePos)
  expect(ninePos).toBeLessThan(thirtyTwoPos)
  expect(thirtyTwoPos).toBeLessThan(longPos)
  expect(longPos).toBeLessThan(seventyEightPos)
})
