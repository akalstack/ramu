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

const now = Date.now()
const hour = 3_600_000
const list = (provider: 'claude-code' | 'antigravity', logins: { name: string; readings: Partial<UsageReading>[] }[]) =>
  renderToStaticMarkup(
    createElement(PlanLimitList, {
      limits: {
        hosts: [],
        multiHost: false,
        reveal: true,
        sections: [
          {
            provider,
            rows: logins.map(({ name, readings: own }, index) => ({
              provider,
              name,
              badge: { letter: name[0]!, color: index },
              email: name,
              hosts: ['Mac'],
              places: [{ hostId: 'local', accountId: name }],
              namedBy: { hostId: 'local', accountId: name },
              where: [{ hostId: 'local', host: 'Mac', inUse: index === 0 }],
              inUse: index === 0,
              newest: now,
              readings: own.map((reading) => ({
                provider,
                window: 'weekly' as const,
                usedPercent: 10,
                status: 'ok' as const,
                updatedAt: now,
                ...reading,
              })),
            })),
          },
        ],
      },
    }),
  )

it('says when a login may run out early in words, with the mark past the end of its bar', () => {
  const html = list('claude-code', [
    {
      name: 'Claude',
      readings: [
        { window: 'five_hour', usedPercent: 60, resetsAt: now + 0.6 * 5 * hour },
        { window: 'quota', usedPercent: 30, resetsAt: now + 2 * hour },
      ],
    },
  ])
  expect(html).toContain('May run out before')
  expect(html).toContain('70%<span')
  // 40% left where an even use would have left 60%; a quota says nothing about its length.
  expect(html.match(/clamp\(0px, calc\([\d.]+%/g)).toEqual([expect.stringMatching(/calc\((59\.9|60)/)])
  // A single login needs no badge and no count.
  expect(html).not.toContain('data-login-badge')
  expect(html).not.toContain('1 logins')
})

it('keeps one place for each window down the panel, empty where a login has none', () => {
  const html = list('antigravity', [
    {
      name: 'first',
      readings: [
        { scope: 'Gemini', window: 'weekly', usedPercent: 68 },
        { scope: 'Gemini', window: 'five_hour', usedPercent: 9 },
      ],
    },
    {
      name: 'second',
      readings: [
        { scope: 'Claude and GPT', window: 'weekly', usedPercent: 100, status: 'limited', resetsAt: now + 2 * hour },
        { scope: 'Gemini', window: 'weekly', usedPercent: 20 },
      ],
    },
  ])
  const [, first, second] = html.split('<li')
  const windows = (row: string) =>
    [...row.matchAll(/class="sr-only">([^:]+):|<span aria-hidden="true"><\/span>/g)].map((m) => m[1] ?? null)
  expect(windows(first!)).toEqual(['5-hour · Gemini', 'Weekly · Gemini', null])
  expect(windows(second!)).toEqual([null, 'Weekly · Gemini', 'Weekly · Claude and GPT'])
  expect(first).toContain('In use')
  expect(second).not.toContain('In use')
  expect(second).toContain('Limit reached · back in 2h')
  expect(html.match(/data-login-badge/g)).toHaveLength(2)
  expect(html).toContain('2 logins · 1 with room')
})

it('marks on each plan limit where an even use would stand, and none at a limit', () => {
  const half = { window: 'five_hour' as const, usedPercent: 20, resetsAt: Date.now() + 2.5 * hour }
  const marks = (html: string) => html.match(/calc\(\d+(\.\d+)?% - 1px\)/g) ?? []
  const html = list('claude-code', [{ name: 'Work', readings: [half] }])
  expect(marks(html)).toHaveLength(1)
  expect(html).toContain('title="50% of the window passed, 80% left"')
  expect(
    marks(list('claude-code', [{ name: 'Work', readings: [{ ...half, usedPercent: 100, status: 'limited' }] }])),
  ).toEqual([])
})
