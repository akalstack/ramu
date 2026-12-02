import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ProviderStatus } from '@ramu/shared/providers/providers'
import type { AbilityCheck } from '@ramu/shared/providers/abilities'

vi.mock('../src/i18n', () => ({
  formatLocale: () => 'en-US',
  useLanguage() {},
  t: (text: string, vars?: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, k) => vars?.[k] ?? `{${k}}`),
}))
vi.mock('../src/settings/SettingsScope', () => ({
  useRemembered: <T>(_key: string, initial: T) => [initial, vi.fn()],
  useSettingsInvoke: () => vi.fn(),
}))
vi.mock('../src/models/ModelSets', () => ({
  modelDisplayName: (name: string) => name,
  useModelSets: () => ({ catalogs: [] }),
}))

import { ProviderAbilities } from '../src/settings/AbilitySettings'

const makeStatus = (abilities: AbilityCheck[]): ProviderStatus =>
  ({
    provider: 'claude-code',
    enabled: true,
    installed: true,
    abilities,
  }) as unknown as ProviderStatus

const baseCheck = {
  provider: 'claude-code' as const,
  accountId: 'default',
  version: '2.1.333',
  model: 'claude-sonnet',
  checkedAt: '2026-12-02T00:00:00.000Z',
}

it('renders compact status chips and deduplicates identical errors across failed abilities', () => {
  const repeatedError = 'Native CLI binary for darwin-arm64 not found. Set options.pathToClaudeCodeExecutable.'
  const html = renderToStaticMarkup(
    createElement(ProviderAbilities, {
      status: makeStatus([
        { ...baseCheck, ability: 'web_search', ok: false, detail: repeatedError },
        { ...baseCheck, ability: 'long_context', ok: false, detail: repeatedError },
        { ...baseCheck, ability: 'vision', ok: false, detail: repeatedError },
      ]),
      onChecked: vi.fn(),
    }),
  )
  expect(html).toContain('v2.1.333')
  expect(html).toContain('Web search')
  expect(html).toContain('Long documents')
  expect(html).toContain('Reading images')
  expect(html.split(`<p class="m-0">${repeatedError}</p>`).length - 1).toBe(1)
})

it('prefixes distinct failure details with the affected ability labels and omits repetitive passing copy', () => {
  const html = renderToStaticMarkup(
    createElement(ProviderAbilities, {
      status: makeStatus([
        { ...baseCheck, ability: 'web_search', ok: true, score: 1 },
        { ...baseCheck, ability: 'long_context', ok: false, detail: 'Window too small.' },
        { ...baseCheck, ability: 'vision', ok: false, detail: 'Image blocked.' },
      ]),
      onChecked: vi.fn(),
    }),
  )
  expect(html).not.toContain(' · Available · ')
  expect(html).toContain('Long documents: Window too small.')
  expect(html).toContain('Reading images: Image blocked.')
})
