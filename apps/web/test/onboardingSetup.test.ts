import { describe, expect, it } from 'vitest'
import { recommendedSets, isGeneratedModelSet } from '@ramu/shared/providers/modelDefaults'
import type { AgentModel, ModelPreferences } from '@ramu/shared/types'
import { activeProviders, providerChoice, withDefaultModel, withModelStep } from '../src/onboarding/defaultModel'
import { STEP_KINDS, stepIndex } from '../src/onboarding/flow'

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

describe('onboarding steps', () => {
  it('asks five things, choosing token use after the review and ending on what happens while the person is away', () => {
    expect(STEP_KINDS).toEqual(['agents', 'tokens', 'review', 'access', 'away'])
  })

  it('resumes progress saved on a step of the longer setup at the step that took it over', () => {
    expect(stepIndex('tokens')).toBe(1)
    expect(stepIndex('review')).toBe(2)
    expect(stepIndex('access')).toBe(3)
    // The longer setup's model steps came right after signing in, and its last steps were about reach while away.
    for (const old of ['mode', 'model:claude-code', 'effort:codex', 'limits']) expect(stepIndex(old)).toBe(1)
    for (const old of ['identities', 'reach', 'usage', 'project']) expect(stepIndex(old)).toBe(4)
    // A step this setup never had, or nothing usable, starts over rather than failing.
    for (const old of ['unknown', 'brief', 'abilities', 'plugins', '', ':']) expect(stepIndex(old)).toBe(0)
  })
})
