import { afterEach, expect, it } from 'vitest'
import type { AgentSettings, UsageReading } from '@ramu/shared/types'
import type { ProviderConfiguration } from '@ramu/shared/providers/providers'
import { spareLogin } from '../src/agent/backgroundAnalysis'
import { configureProviderBinaries } from '../src/providers/providerBinaries'

afterEach(() => configureProviderBinaries({}))

const config: ProviderConfiguration = {
  'claude-code': {
    binary: '',
    accounts: [
      { id: 'work', name: 'Work' },
      { id: 'home', name: 'Home' },
    ],
  },
}
const settings = { provider: 'claude-code', model: '', accountId: 'default' } as AgentSettings
const limited = (accountId: string): UsageReading =>
  ({ provider: 'claude-code', accountId, window: 'weekly', usedPercent: 100, status: 'limited' }) as UsageReading

it("finds another of the provider's logins with room for Ramu's own work, a subscription included", () => {
  configureProviderBinaries(config)
  expect(spareLogin(settings, config, [limited('default')], new Set())).toBe('work')
  expect(spareLogin(settings, config, [limited('default'), limited('work')], new Set())).toBe('home')
  expect(spareLogin(settings, config, [], new Set(['claude-code:work', 'claude-code:home']))).toBeNull()
  expect(spareLogin({ ...settings, provider: 'cursor' }, config, [], new Set())).toBeNull()
})
