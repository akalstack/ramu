import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type UsageReading } from '@ramu/shared/types'

const state = vi.hoisted(() => ({ readings: [] as UsageReading[] }))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useSyncExternalStore: () => state.readings,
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
vi.mock('@/components/ui/dialog', () => {
  const box = ({ children }: { children?: ReactNode }) => createElement('div', null, children)
  return { Dialog: box, DialogContent: box, DialogHeader: box, DialogTitle: box, DialogDescription: box }
})
import { UsageRailButton } from '../src/usage/UsageSection'

const reading = (provider: UsageReading['provider'], usedPercent: number): UsageReading => ({
  provider,
  window: 'weekly',
  usedPercent,
  status: usedPercent >= 100 ? 'limited' : 'ok',
  updatedAt: 0,
})
const render = (readings: UsageReading[]) => {
  state.readings = readings
  return renderToStaticMarkup(createElement(UsageRailButton, { active: false, onClick() {} }))
}

it('draws the plain gauge and no dot while usage is normal', () => {
  const html = render([reading('claude-code', 40)])
  expect(html).not.toContain('stroke-dasharray')
  expect(html).not.toContain('data-tone')
  expect(html).toContain('aria-label="Usage, 40% of Claude plan"')
  expect(html).toContain('40% used')
})

it('marks high usage with an amber dot, naming the fullest plan', () => {
  const html = render([reading('claude-code', 82), reading('codex', 30)])
  expect(html).toContain('data-tone="warn"')
  expect(html).toContain('aria-label="Usage, 82% of Claude plan"')
})

it('marks a reached limit with a red dot', () => {
  const html = render([reading('claude-code', 50), reading('codex', 100)])
  expect(html).toContain('data-tone="bad"')
  expect(html).toContain('aria-label="Usage, Codex plan limit reached"')
})

it('is a plain gauge named Usage without readings', () => {
  const html = render([])
  expect(html).not.toContain('data-tone')
  expect(html).toContain('aria-label="Usage"')
})
