import { describe, expect, it } from 'vitest'
import { recommendedSets, isGeneratedModelSet } from '@ramu/shared/providers/modelDefaults'
import type { AgentModel, ModelPreferences } from '@ramu/shared/types'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import {
  activeProviders,
  asksAboutModels,
  providerChoice,
  suggestedFallback,
  withDefaultModel,
  withModelStep,
  withSuggestedFallback,
} from '../src/onboarding/defaultModel'

const model = (id: string, efforts: AgentModel['efforts'], extra: Partial<AgentModel> = {}): AgentModel => ({
  provider: 'claude-code',
  id,
  name: id,
  efforts,
  defaultEffort: efforts[1] ?? efforts[0] ?? null,
  isDefault: false,
  ...extra,
})
const sonnet = model('sonnet', ['low', 'medium', 'high'], { isDefault: true })
const opus = model('opus', ['high', 'medium', 'low', 'max'])
const haiku = model('haiku', [])
const models = [haiku, opus, sonnet]

const preferences = (): ModelPreferences => ({
  defaultBarMode: 'model',
  sets: [
    {
      id: 'mine',
      name: 'Mine',
      steps: [
        { id: 's-low', name: 'Sonnet Low', provider: 'claude-code', model: 'sonnet', effort: 'low' },
        { id: 's-high', name: 'Sonnet High', provider: 'claude-code', model: 'sonnet', effort: 'high' },
        { id: 'o-high', name: 'Opus High', provider: 'claude-code', model: 'opus', effort: 'high' },
      ],
    },
  ],
  defaultSetId: 'mine',
  defaultStepId: 's-low',
})

describe('onboarding default model', () => {
  it('starts each provider on the saved default when it is that provider’s, else on its recommended model', () => {
    const saved = { provider: 'claude-code' as const, model: 'opus', effort: 'max' as const }
    expect(providerChoice(saved, 'claude-code', models)).toEqual(saved)
    expect(providerChoice({ ...saved, model: '' }, 'claude-code', models)).toEqual({
      provider: 'claude-code',
      model: 'sonnet',
      effort: 'medium',
    })
    const codex = model('gpt', ['low', 'high'], { provider: 'codex', isDefault: true, defaultEffort: 'low' })
    expect(providerChoice(saved, 'codex', [...models, codex])).toEqual({
      provider: 'codex',
      model: 'gpt',
      effort: 'low',
    })
    // A saved effort the model does not have falls back to the model's own default.
    expect(providerChoice({ ...saved, effort: 'xhigh' }, 'claude-code', models).effort).toBe('medium')
  })

  it('asks about each installed provider with models, the one new threads start on first', () => {
    const codex = model('gpt', ['low'], { provider: 'codex' })
    const all = [...models, codex]
    expect(activeProviders(['claude-code', 'codex', 'cursor'], all, 'codex')).toEqual(['codex', 'claude-code'])
    expect(activeProviders(['claude-code', 'codex'], all, 'cursor')).toEqual(['claude-code', 'codex'])
    expect(activeProviders([], all, 'codex')).toEqual([])
  })

  it('adds another provider’s choice as a step without moving where new threads start', () => {
    const before = preferences()
    const next = withModelStep(before, { provider: 'codex', model: 'gpt', effort: 'low' }, 'GPT Low')
    expect(next.defaultStepId).toBe('s-low')
    expect(next.sets[0]!.steps.at(-1)).toMatchObject({ provider: 'codex', model: 'gpt', name: 'GPT Low' })
    expect(withModelStep(before, { provider: 'claude-code', model: 'opus', effort: 'high' }, 'x')).toBe(before)
  })

  it('selects a matching step instead of adding one, and changes nothing when it is already the default', () => {
    const before = preferences()
    expect(withDefaultModel(before, { provider: 'claude-code', model: 'sonnet', effort: 'low' }, 'x')).toBe(before)
    const next = withDefaultModel(before, { provider: 'claude-code', model: 'opus', effort: 'high' }, 'x')
    expect(next.defaultStepId).toBe('o-high')
    expect(next.sets).toBe(before.sets)
  })

  it('adds a missing choice beside the same model’s other efforts, so the slider stays ordered', () => {
    const next = withDefaultModel(preferences(), { provider: 'claude-code', model: 'sonnet', effort: 'medium' }, 'S M')
    const steps = next.sets[0]!.steps
    expect(steps.map((step) => `${step.model}:${step.effort}`)).toEqual([
      'sonnet:low',
      'sonnet:medium',
      'sonnet:high',
      'opus:high',
    ])
    expect(next.defaultStepId).toBe(steps[1]!.id)
    const appended = withDefaultModel(preferences(), { provider: 'claude-code', model: 'haiku', effort: null }, 'H')
    expect(appended.sets[0]!.steps.at(-1)).toMatchObject({ model: 'haiku', name: 'H' })
  })

  it('keeps the automatic set following the catalog when the choice is already one of its steps', () => {
    const generated = recommendedSets([{ provider: 'claude-code', models }])
    const step = generated.sets[0]!.steps.find((entry) => entry.id !== generated.defaultStepId)!
    const next = withDefaultModel(generated, step, 'x')
    expect(next.defaultStepId).toBe(step.id)
    expect(isGeneratedModelSet(next.sets[0]!)).toBe(true)
  })

  it('saves nothing before a model is known', () => {
    const before = preferences()
    expect(withDefaultModel(before, { provider: 'codex', model: '', effort: null }, '')).toBe(before)
  })
})

describe('onboarding login and fallback', () => {
  const choice = { provider: 'claude-code' as const, model: 'sonnet', effort: 'low' as const }

  it('puts the login on the default step, and any login takes it off again', () => {
    const named = withDefaultModel(preferences(), { ...choice, accountId: 'work' }, 'x')
    expect(named.sets[0]!.steps[0]).toMatchObject({ id: 's-low', accountId: 'work' })
    expect(named.sets[0]!.steps).toHaveLength(3)
    expect(withDefaultModel(named, { ...choice, accountId: 'work' }, 'x')).toBe(named)
    expect(withDefaultModel(named, choice, 'x')).toEqual(preferences())
  })

  it('follows a default model chosen directly in Settings, which wins over the default step', () => {
    const direct = { ...preferences(), defaultModel: choice }
    expect(withDefaultModel(direct, choice, 'x')).toBe(direct)
    expect(withDefaultModel(direct, { ...choice, accountId: 'work' }, 'x').defaultModel?.accountId).toBe('work')
  })

  const gpt = model('gpt', ['low', 'high'], { provider: 'codex', isDefault: true, defaultEffort: 'low' })
  const all = [...models, gpt]
  const status = (provider: 'claude-code' | 'codex', signedIn: boolean) => ({
    provider,
    signIn: { default: { signedIn } },
  })
  const both = ['claude-code', 'codex'] as const

  it('suggests a model of another signed-in provider, and nothing with one provider signed in', () => {
    const signedIn = [status('claude-code', true), status('codex', true)]
    const suggestion = { provider: 'codex', model: 'gpt', effort: 'low' }
    expect(suggestedFallback(signedIn, both, choice, all, undefined)).toEqual(suggestion)
    expect(
      suggestedFallback([status('claude-code', true), status('codex', false)], both, choice, all, undefined),
    ).toBeNull()
    expect(suggestedFallback([status('claude-code', true)], ['claude-code'], choice, all, undefined)).toBeNull()
    // The person's own order already moves to it.
    const own = [{ id: 'a', provider: 'codex' as const, model: 'other', effort: null }]
    expect(suggestedFallback(signedIn, both, choice, all, own)).toBeNull()
  })

  it('opens on the model step only when there is a login or a fallback to choose', () => {
    const on = (provider: 'claude-code' | 'codex', signedIn = true) => ({
      ...status(provider, signedIn),
      installed: true,
    })
    const several = { 'claude-code': { binary: '', accounts: [{ id: 'work' }] } }
    expect(asksAboutModels([on('claude-code')], undefined)).toBe(false)
    expect(asksAboutModels([on('claude-code'), on('codex', false)], undefined)).toBe(false)
    expect(asksAboutModels([on('claude-code'), on('codex')], undefined)).toBe(true)
    expect(asksAboutModels([on('claude-code')], several)).toBe(true)
    expect(asksAboutModels([on('claude-code'), on('codex')], { codex: { binary: '', enabled: false } })).toBe(false)
  })

  it('writes the same Provider fallback setting, keeping rows already there', () => {
    const suggestion = { provider: 'codex' as const, model: 'gpt', effort: 'low' as const }
    const fresh = withSuggestedFallback(DEFAULT_APP_PREFERENCES, { ...choice, accountId: 'work' }, suggestion)
    expect(fresh.fallback.order).toEqual([
      { id: expect.any(String), ...choice },
      { id: expect.any(String), ...suggestion },
    ])
    expect(fresh.fallback.switchAt).toBe(DEFAULT_APP_PREFERENCES.fallback.switchAt)
    const row = { id: 'mine', provider: 'claude-code' as const, model: 'opus', effort: null }
    const kept = withSuggestedFallback(
      { ...DEFAULT_APP_PREFERENCES, defaultAutoFallback: false, fallback: { ...fresh.fallback, order: [row] } },
      choice,
      suggestion,
    )
    expect(kept.fallback.order!.map((step) => step.model)).toEqual(['opus', 'gpt'])
    expect(kept.defaultAutoFallback).toBe(true)
  })
})
