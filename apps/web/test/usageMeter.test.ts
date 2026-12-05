import { createElement, type ReactNode } from 'react'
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
vi.mock('@/components/ui/dialog', () => {
  const box = ({ children }: { children?: ReactNode }) => createElement('div', null, children)
  return { Dialog: box, DialogContent: box, DialogHeader: box, DialogTitle: box, DialogDescription: box }
})
import { UsageMeter } from '../src/settings/Usage'

it('shows each signed-in provider in the status bar in the app order, with its fullest window', () => {
  const html = renderToStaticMarkup(createElement(UsageMeter))
  expect(html).toContain('22%')
  expect(html).toContain('100%')
  expect(html.indexOf('Claude')).toBeLessThan(html.indexOf('Codex'))
})
