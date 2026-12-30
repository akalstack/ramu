import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentModel, AgentProvider, ProviderCatalog } from '@ramu/shared/types'
import { CatalogService } from '../src/agent/catalogService'
import * as catalog from '../src/agent/catalog'

const model = (provider: AgentProvider, id: string): AgentModel => ({
  provider,
  id,
  name: id,
  efforts: [],
  defaultEffort: null,
  isDefault: true,
})
const lists = (provider: AgentProvider, ...ids: string[]): ProviderCatalog => ({
  provider,
  models: ids.map((id) => model(provider, id)),
})
const failed = (provider: AgentProvider): ProviderCatalog => ({ provider, models: [], error: 'Too slow' })
const names = (catalogs: ProviderCatalog[]) =>
  Object.fromEntries(catalogs.map((entry) => [entry.provider, entry.models.map((item) => item.id)]))

const discovery = vi.spyOn(catalog, 'discoverCatalogs')
const service = () => {
  const made: CatalogService = new CatalogService({
    preferences: () => undefined,
    catalog: () => made.discoverCatalog(false),
    providerQuery: () => {
      throw new Error('Must not launch a provider')
    },
  })
  return made
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('RAMU_FAKE_AGENT', '0')
  discovery.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it('keeps what a provider last listed when it fails or lists nothing, beside the others', async () => {
  const catalogs = service()
  discovery.mockResolvedValueOnce([lists('codex', 'gpt'), lists('claude-code', 'opus')])
  await catalogs.discoverCatalog(false)
  discovery.mockResolvedValueOnce([failed('codex'), lists('claude-code', 'opus', 'sonnet')])
  expect(names(await catalogs.discoverCatalog(true))).toEqual({ codex: ['gpt'], 'claude-code': ['opus', 'sonnet'] })
  discovery.mockResolvedValueOnce([lists('codex'), lists('claude-code', 'opus')])
  expect(names(await catalogs.discoverCatalog(true)).codex).toEqual(['gpt'])
  // One that stays away says why in the end.
  vi.advanceTimersByTime(61 * 60_000)
  discovery.mockResolvedValueOnce([failed('codex'), lists('claude-code', 'opus')])
  expect((await catalogs.discoverCatalog(true))[0]).toMatchObject({ models: [], error: 'Too slow' })
})

it('answers with the list it has while it asks a provider that failed again', async () => {
  const catalogs = service()
  discovery.mockResolvedValueOnce([failed('codex'), lists('claude-code', 'opus')])
  await catalogs.discoverCatalog(false)
  vi.advanceTimersByTime(31_000)
  let answer!: (found: ProviderCatalog[]) => void
  discovery.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
  expect(names(await catalogs.discoverCatalog(false))).toEqual({ codex: [], 'claude-code': ['opus'] })
  answer([lists('codex', 'gpt'), lists('claude-code', 'opus')])
  await vi.advanceTimersByTimeAsync(0)
  expect(names(await catalogs.discoverCatalog(false)).codex).toEqual(['gpt'])
  expect(discovery).toHaveBeenCalledTimes(2)
})

it('waits for the providers when it has listed nothing yet', async () => {
  const catalogs = service()
  discovery.mockResolvedValueOnce([failed('codex')])
  await catalogs.discoverCatalog(false)
  vi.advanceTimersByTime(31_000)
  discovery.mockResolvedValueOnce([lists('codex', 'gpt')])
  expect(names(await catalogs.discoverCatalog(false)).codex).toEqual(['gpt'])
})

it('forgets what a provider listed once its login changed, and keeps the rest', async () => {
  const catalogs = service()
  discovery.mockResolvedValueOnce([lists('codex', 'gpt'), lists('claude-code', 'opus')])
  await catalogs.discoverCatalog(false)
  catalogs.invalidateCatalog('codex')
  discovery.mockResolvedValueOnce([failed('codex'), failed('claude-code')])
  const answer = await catalogs.discoverCatalog(false)
  expect(names(answer)).toEqual({ codex: [], 'claude-code': ['opus'] })
  expect(answer[0]!.error).toBe('Too slow')
})

it('does not take the answer of a discovery that began before the login changed', async () => {
  const catalogs = service()
  let answer!: (found: ProviderCatalog[]) => void
  discovery.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
  const before = catalogs.discoverCatalog(false)
  catalogs.invalidateCatalog('codex')
  answer([lists('codex', 'old-login')])
  await before
  discovery.mockResolvedValueOnce([failed('codex')])
  expect(names(await catalogs.discoverCatalog(false)).codex).toEqual([])
})
