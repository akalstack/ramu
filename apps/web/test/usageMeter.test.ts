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
const shown = vi.hoisted(() => ({ model: null as null | { hostId: string; provider: string; model: string } }))
vi.mock('../src/models/shownModel', () => ({ useShownModel: () => shown.model }))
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

it('shows each signed-in provider in the status bar in the app order, with the room its fullest window has left', () => {
  const html = renderToStaticMarkup(createElement(UsageMeter))
  // 22% used reads as the room left, its bar filled that far; a plan at its limit has an empty bar and says so.
  expect(html).toContain('78% left')
  expect(html).toContain('width:78%')
  expect(html).toContain('Limited')
  expect(html).toContain('width:0%')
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
  expect(html).toContain('62% of the window passed, 40% used')
  expect(html).not.toContain('Under pace')
  expect(html).not.toContain('Ahead of pace')
  expect(html).not.toContain('On pace')
  expect(html).toMatch(/clamp\(0px, calc\(62(?:\.\d+)?% - 1px\), calc\(100% - 2px\)\)/)
  // Quota window has unknown length: bar renders, but no pace tick or label for 30% used.
  expect(html).toContain('30% used')
  expect(html).not.toContain('30% used"')
})
