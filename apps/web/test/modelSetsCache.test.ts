import { beforeEach, expect, it, vi } from 'vitest'
import type { ModelPreferences, ProviderCatalog } from '@ramu/shared/types'
import { recommendedSets } from '@ramu/shared/providers/modelDefaults'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('../src/ipc', () => ({
  invokerFor:
    (host: string) =>
    (method: string, ...args: unknown[]) =>
      invoke(host, method, ...args),
}))

const good: ProviderCatalog[] = [
  {
    provider: 'codex',
    models: [
      { provider: 'codex', id: 'gpt', name: 'GPT', efforts: ['low'], defaultEffort: 'low', isDefault: true },
      { provider: 'codex', id: 'mini', name: 'Mini', efforts: ['low'], defaultEffort: 'low', isDefault: false },
    ],
  },
]
const own: ModelPreferences = {
  defaultBarMode: 'model',
  sets: [{ id: 'mine', name: 'Mine', steps: [{ id: 'a', name: 'A', provider: 'codex', model: 'gpt', effort: 'low' }] }],
  defaultSetId: 'mine',
  defaultStepId: 'a',
}
const lost = () => new Error('Connection lost')
/** What a host answers, a method at a time; an error is thrown. */
let host: Record<string, unknown>
const calls = (method: string) => invoke.mock.calls.filter(([, name]) => name === method).length

let store: typeof import('../src/models/modelSetsCache')
beforeEach(async () => {
  vi.resetModules()
  store = await import('../src/models/modelSetsCache')
  host = { 'settings.models.get': own, 'agent.catalog': good }
  invoke.mockReset()
  invoke.mockImplementation(async (_host: string, method: string) => {
    const answer = host[method]
    if (answer instanceof Error) throw answer
    return answer
  })
})

it('reads a host ahead once, so its shell can start with it', async () => {
  await store.warmModelSets('a')
  expect(store.hostModels('a')).toMatchObject({ catalogs: good, preferences: own, state: 'ready' })
  await store.warmModelSets('a')
  expect(calls('agent.catalog')).toBe(1)
})

it('does not take a failed list for an answer: it is read again, and the sets stay', async () => {
  host['agent.catalog'] = lost()
  await store.warmModelSets('a')
  expect(store.hostModels('a')).toMatchObject({ catalogs: [], state: 'failed', preferences: own })
  host['agent.catalog'] = good
  await store.warmModelSets('a')
  expect(store.hostModels('a')).toMatchObject({ catalogs: good, state: 'ready' })
})

it('keeps the list and the sets it has when neither can be read', async () => {
  await store.readHostModels('a')
  host = { 'settings.models.get': lost(), 'agent.catalog': lost() }
  await store.readHostModels('a')
  expect(store.hostModels('a')).toMatchObject({ catalogs: good, preferences: own, state: 'ready' })
  expect(store.hostModels('b')).toMatchObject({ catalogs: [], preferences: null, state: 'loading' })
})

it('saves nothing over sets it could not read', async () => {
  host['settings.models.get'] = lost()
  await store.readHostModels('a')
  const stand = store.hostModels('a').preferences!
  await expect(store.saveHostModelSets('a', { ...stand, defaultBarMode: 'effort' })).rejects.toThrow(/not been read/)
  expect(calls('settings.app.patch')).toBe(0)
})

it('updates untouched default sets from a list with models, never from an empty or failed one', async () => {
  const generated = recommendedSets([{ provider: 'codex', models: good[0]!.models.slice(0, 1) }])
  host['settings.models.get'] = generated
  host['settings.app.snapshot'] = { settings: [{ path: '$models', schema: {} }] }
  for (const answer of [[], lost()]) {
    host['agent.catalog'] = answer
    await store.readHostModels('a')
    expect(store.hostModels('a').preferences).toEqual(generated)
  }
  await new Promise((resolve) => setTimeout(resolve))
  expect(calls('settings.app.patch')).toBe(0)
  host['agent.catalog'] = good
  await store.readHostModels('a')
  await vi.waitFor(() => expect(calls('settings.app.patch')).toBe(1))
})

it('does not put back sets that changed while they were read', async () => {
  let answer!: (value: ModelPreferences) => void
  host['settings.models.get'] = new Promise((resolve) => (answer = resolve))
  const reading = store.readHostModels('a')
  const pushed = { ...own, defaultBarMode: 'effort' as const }
  store.setHostModelSets('a', pushed)
  answer(own)
  await reading
  expect(store.hostModels('a').preferences).toEqual(pushed)
})
