import { expect, it } from 'vitest'
import {
  defaultWorkModel,
  lightWorkModel,
  resolveWorkModel,
  upkeepChoice,
  withOwnLogin,
  withStepLogin,
  withWorkModel,
} from '../src/providers/workModel'
import { DEFAULT_AGENT_SETTINGS, type AgentModel, type ModelPreferences } from '../src/types'

const models: ModelPreferences = {
  sets: [
    { id: 's', name: 'Set', steps: [{ id: 'd', name: 'Default', provider: 'codex', model: 'gpt', effort: 'medium' }] },
  ],
  defaultSetId: 's',
  defaultStepId: 'd',
}
const thread = { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code' as const, model: 'opus', accountId: 'work' }

it('runs on the thread’s model and login unless a setting names another', () => {
  expect(resolveWorkModel(null, { thread, models })).toMatchObject({ model: 'opus', accountId: 'work' })
  expect(resolveWorkModel({ use: 'thread' }, { thread, models })).toMatchObject({ model: 'opus', accountId: 'work' })
  expect(resolveWorkModel({ use: 'default' }, { thread, models })).toEqual({
    provider: 'codex',
    model: 'gpt',
    effort: 'medium',
  })
  const chosen = { provider: 'claude-code' as const, model: 'haiku', effort: null, accountId: 'personal' }
  expect(resolveWorkModel(chosen, { thread, models })).toBe(chosen)
})

it('falls back to whichever of the thread and the default model is known', () => {
  expect(resolveWorkModel(null, { models })).toMatchObject({ model: 'gpt' })
  expect(resolveWorkModel({ use: 'default' }, { thread })).toMatchObject({ model: 'opus' })
  expect(resolveWorkModel(null, {})).toBeNull()
})

it('keeps the thread’s login only for its own provider when the choice names none', () => {
  expect(withWorkModel(thread, { provider: 'claude-code', model: 'haiku', effort: null }).accountId).toBe('work')
  expect(withWorkModel(thread, { provider: 'codex', model: 'gpt', effort: null }).accountId).toBeUndefined()
  expect(
    withWorkModel(thread, { provider: 'claude-code', model: 'haiku', effort: null, accountId: 'personal' }).accountId,
  ).toBe('personal')
  expect(withWorkModel(thread, null)).toBe(thread)
})

it('leaves a login behind with its provider, also when both providers have one by the same id', () => {
  const onDefault = { ...thread, accountId: 'default' }
  expect(withOwnLogin(onDefault, { ...onDefault, model: 'sonnet' }).accountId).toBe('default')
  const moved = withOwnLogin(onDefault, { ...onDefault, provider: 'codex' as const, model: 'gpt' })
  expect(moved).not.toHaveProperty('accountId')
  expect(moved).toMatchObject({ provider: 'codex', model: 'gpt' })
  // A choice still counting down, changed back, is merged over the thread's own settings and keeps its login.
  expect(withOwnLogin(onDefault, { ...onDefault, provider: 'claude-code' as const }).accountId).toBe('default')
})

it("runs a chosen step on the login it names, else keeps the thread's login only on the same provider", () => {
  const thread = { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code' as const, accountId: 'work' }
  expect(withStepLogin(thread, { accountId: 'home' }, { ...thread, model: 'opus' }).accountId).toBe('home')
  expect(withStepLogin(thread, {}, { ...thread, model: 'opus' }).accountId).toBe('work')
  expect(withStepLogin(thread, {}, { ...thread, provider: 'codex' as const, model: 'gpt' }).accountId).toBeUndefined()
  const models = {
    sets: [
      {
        id: 's',
        name: 'S',
        steps: [
          { id: 'a', name: 'A', provider: 'claude-code' as const, model: 'opus', effort: null, accountId: 'home' },
        ],
      },
    ],
    defaultSetId: 's',
    defaultStepId: 'a',
  }
  expect(defaultWorkModel(models)).toEqual({ provider: 'claude-code', model: 'opus', effort: null, accountId: 'home' })
})

it('runs work outside any thread on Upkeep model, else on a model Background model names, else the default model', () => {
  const haiku = { provider: 'claude-code' as const, model: 'haiku', effort: null, accountId: 'work' }
  const sonnet = { provider: 'claude-code' as const, model: 'sonnet', effort: null }
  expect(upkeepChoice({ maintenanceModel: null })).toEqual({ use: 'default' })
  expect(upkeepChoice({ maintenanceModel: { use: 'thread' } })).toEqual({ use: 'default' })
  expect(upkeepChoice({ maintenanceModel: haiku })).toEqual(haiku)
  expect(upkeepChoice({ maintenanceModel: haiku, upkeepModel: sonnet })).toEqual(sonnet)
  // Its default, null, follows Background model.
  expect(upkeepChoice({ maintenanceModel: haiku, upkeepModel: null })).toEqual(haiku)
  expect(upkeepChoice({ maintenanceModel: haiku, upkeepModel: { use: 'default' } })).toEqual({ use: 'default' })
  expect(upkeepChoice(undefined)).toEqual({ use: 'default' })
})

it('starts new threads on a model chosen directly, before the default step', () => {
  const chosen = { provider: 'codex' as const, model: 'gpt', effort: 'low' as const, accountId: 'work' }
  expect(defaultWorkModel({ ...models, defaultModel: chosen })).toEqual(chosen)
})

const offered = (
  provider: AgentModel['provider'],
  ...entries: [string, string, Partial<AgentModel>?][]
): AgentModel[] =>
  entries.map(([id, name, extra]) => ({
    provider,
    id,
    name,
    efforts: [],
    defaultEffort: null,
    isDefault: false,
    ...extra,
  }))

it('picks the newest current light model of the thread’s provider and keeps its login', () => {
  const claude = offered(
    'claude-code',
    ['opus', 'Opus'],
    ['claude-haiku-4-5', 'Haiku 4.5', { releasedAt: '2025-10-01' }],
    ['claude-haiku-5-5', 'Haiku 5.5', { releasedAt: '2026-11-01', efforts: ['low'], defaultEffort: 'low' }],
    ['claude-haiku-3', 'Haiku 3', { releasedAt: '2027-01-01', isLegacy: true }],
  )
  expect(lightWorkModel(thread, claude)).toEqual({
    provider: 'claude-code',
    model: 'claude-haiku-5-5',
    effort: 'low',
    accountId: 'work',
  })
})

it('finds no light model on a thread already on one, a provider without one, or a top model named mini', () => {
  const claude = offered('claude-code', ['opus', 'Opus'], ['haiku', 'Haiku'])
  expect(lightWorkModel({ ...thread, model: 'haiku' }, claude)).toBeNull()
  expect(lightWorkModel(thread, offered('claude-code', ['opus', 'Opus'], ['sonnet', 'Sonnet']))).toBeNull()
  expect(lightWorkModel(thread, offered('claude-code', ['opus-mini', 'Opus Mini']))).toBeNull()
  // Another provider's models never count, even with a matching name.
  expect(lightWorkModel(thread, offered('codex', ['gpt-5-mini', 'GPT-5 mini']))).toBeNull()
})

it('keeps an OpenCode thread on its own upstream provider', () => {
  const opencode = offered(
    'opencode',
    ['openrouter/google/gemini-flash', 'Gemini Flash'],
    ['anthropic/claude-haiku-5-5', 'Claude Haiku 5.5'],
  )
  expect(
    lightWorkModel({ provider: 'opencode', model: 'anthropic/claude-opus-5-5', accountId: undefined }, opencode),
  ).toEqual({ provider: 'opencode', model: 'anthropic/claude-haiku-5-5', effort: null })
})
