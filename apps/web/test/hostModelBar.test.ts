import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS } from '@ramu/shared/types'
import { HostCatalogModelBar, HostModelBar } from '../src/views/agent/components/HostModelBar'

const state = vi.hoisted(() => ({
  values: [] as unknown[],
  cursor: 0,
  effects: [] as (() => void)[],
  invokeOn: vi.fn(),
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState(initial: unknown) {
    const index = state.cursor++
    if (!(index in state.values)) state.values[index] = initial
    return [
      state.values[index],
      (value: unknown) => {
        state.values[index] =
          typeof value === 'function' ? (value as (current: unknown) => unknown)(state.values[index]) : value
      },
    ]
  },
  useEffect(effect: () => void) {
    const index = state.cursor++
    if (!(index in state.values)) {
      state.values[index] = true
      state.effects.push(effect as () => void)
    }
  },
}))
vi.mock('../src/ipc', () => ({ invokeOn: state.invokeOn }))
vi.mock('../src/models/ModelBar', () => ({ ModelBar: () => null }))
vi.mock('../src/models/ModelSets', () => ({
  ModelSetsOverride: () => null,
  recommendedSets: () => ({ sets: [{ id: 'recommended', steps: [] }] }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ HostProvider: () => null }))
vi.mock('../src/settings/AppSettings', () => ({
  AppSettingsOverride: () => null,
  useAppSettings: () => ({
    preferences: { fontSize: 13, favoriteModels: ['here'], visibleModels: {}, providerBinaries: { codex: {} } },
    save: vi.fn(),
    reload: vi.fn(),
  }),
}))

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement<Record<string, unknown>>(node)) return []
  if (node.type === HostCatalogModelBar) {
    return [node, ...elements(HostCatalogModelBar(node.props as Parameters<typeof HostCatalogModelBar>[0]))]
  }
  return [node, ...elements(node.props.children as ReactNode)]
}
const named = (tree: ReactElement[], name: string) =>
  tree.find((node) => typeof node.type === 'function' && node.type.name === name) as
    ReactElement<Record<string, unknown>> | undefined

const settings = { ...DEFAULT_AGENT_SETTINGS, provider: 'codex' as const, model: 'gpt-5.5', access: 'auto' as const }
const render = () => {
  state.cursor = 0
  return HostModelBar({ hostId: 'vps', settings, onChange: () => {}, disabled: false, fallback: 'Runs gpt-5.5' })
}

beforeEach(() => {
  state.values = []
  state.effects = []
  state.invokeOn.mockReset()
})

it('shows the plan as text until that host answers, then the model bar on that host’s own models', async () => {
  const preferences = { sets: [{ id: 'there', steps: [] }], defaultSetId: 'there', defaultStepId: 'a' }
  const catalogs = [{ provider: 'codex', models: [] }]
  state.invokeOn.mockImplementation(async (_host: string, method: string) =>
    method === 'settings.models.get'
      ? preferences
      : method === 'agent.catalog'
        ? catalogs
        : { favoriteModels: ['there'], visibleModels: { codex: ['gpt-5.5'] } },
  )
  expect(render()).toBe('Runs gpt-5.5')
  state.effects.forEach((effect) => effect())
  await new Promise((resolve) => setTimeout(resolve))
  expect(state.invokeOn.mock.calls.map(([host, method]) => `${host}:${method}`)).toEqual([
    'vps:settings.models.get',
    'vps:agent.catalog',
    'vps:settings.app.get',
  ])
  const tree = elements(render())
  expect(named(tree, 'HostProvider')!.props.hostId).toBe('vps')
  const app = named(tree, 'AppSettingsOverride')!.props.value as { preferences: Record<string, unknown> }
  // That host's favorites, and no login to pick: its logins are its own.
  expect(app.preferences).toMatchObject({ favoriteModels: ['there'], providerBinaries: {}, fontSize: 13 })
  const sets = named(tree, 'ModelSetsOverride')!.props.value as { preferences: unknown; catalogs: unknown }
  expect(sets).toMatchObject({ preferences, catalogs })
  expect(named(tree, 'ModelBar')!.props).toMatchObject({ settings, settingsHost: 'vps' })
})

it('uses the recommended sets on a host that never saved its own', async () => {
  state.invokeOn.mockImplementation(async (_host: string, method: string) =>
    method === 'settings.models.get'
      ? null
      : method === 'agent.catalog'
        ? []
        : { favoriteModels: [], visibleModels: {} },
  )
  render()
  state.effects.forEach((effect) => effect())
  await new Promise((resolve) => setTimeout(resolve))
  const sets = named(elements(render()), 'ModelSetsOverride')!.props.value as { preferences: unknown }
  expect(sets.preferences).toEqual({ sets: [{ id: 'recommended', steps: [] }] })
})
