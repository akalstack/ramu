import { expect, it } from 'vitest'
import type { AgentModel, ProviderCatalog } from '@ramu/shared/types'
import { ModelNews } from '../src/providers/modelNews'

const model = (id: string, extra: Partial<AgentModel> = {}) =>
  ({ id, name: id.toUpperCase(), efforts: [], defaultEffort: null, isDefault: false, ...extra }) as AgentModel
const catalog = (provider: ProviderCatalog['provider'], models: AgentModel[]): ProviderCatalog => ({ provider, models })

function setup() {
  const store = new Map<string, unknown>()
  let now = 1_000
  const news = new ModelNews(
    {
      get: (key, fallback) => (store.has(key) ? (store.get(key) as typeof fallback) : fallback),
      set: (key, value) => store.set(key, value),
    },
    () => now,
  )
  const isNew = (provider: ProviderCatalog['provider'], id: string) =>
    news.tag(catalog(provider, [model(id)])).models[0]!.releasedAt !== undefined
  return { news, isNew, advance: (ms: number) => (now += ms) }
}

it('learns a provider quietly, then tags a model it starts offering as New', () => {
  const { news, isNew } = setup()
  news.observe([catalog('claude-code', [model('opus'), model('sonnet')])])
  expect(isNew('claude-code', 'opus')).toBe(false)
  news.observe([catalog('claude-code', [model('opus'), model('sonnet'), model('opus-6')])])
  expect(isNew('claude-code', 'opus-6')).toBe(true)
  // Turning a provider on does not tag everything it offers.
  news.observe([catalog('codex', [model('gpt-6')])])
  expect(isNew('codex', 'gpt-6')).toBe(false)
})

it('tags a model New for two weeks when no release date says otherwise', () => {
  const { news, advance } = setup()
  news.observe([catalog('claude-code', [model('opus')])])
  news.observe([catalog('claude-code', [model('opus'), model('opus-6'), model('dated', { releasedAt: '2026-01-01' })])])
  const tagged = news.tag(
    catalog('claude-code', [model('opus'), model('opus-6'), model('dated', { releasedAt: '2026-01-01' })]),
  )
  expect(tagged.models.map((entry) => entry.releasedAt)).toEqual([undefined, '1970-01-01', '2026-01-01'])
  advance(15 * 24 * 60 * 60_000)
  expect(news.tag(catalog('claude-code', [model('opus-6')])).models[0]!.releasedAt).toBeUndefined()
})

it('learns quietly what a provider offers after its login or plan changes, then tags releases again', () => {
  const { news, isNew } = setup()
  news.observe([catalog('codex', [model('gpt-5.5')])])
  news.accessChanged('codex')
  // A failed read after the change says nothing about the new login yet.
  news.observe([{ provider: 'codex', models: [], error: 'offline' }])
  news.observe([catalog('codex', [model('gpt-5.5'), model('gpt-6'), model('gpt-6.2')])])
  expect(isNew('codex', 'gpt-6')).toBe(false)
  news.observe([catalog('codex', [model('gpt-5.5'), model('gpt-6'), model('gpt-6.2'), model('gpt-7')])])
  expect(isNew('codex', 'gpt-7')).toBe(true)
})
