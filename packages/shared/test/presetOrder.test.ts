import { describe, expect, it } from 'vitest'
import { migrateModelDefaults, recommendedSets } from '../src/providers/modelDefaults'
import { isDefaultStep, listedSteps } from '../src/providers/presetOrder'
import type { AgentModel, AgentProvider, ProviderCatalog, ReasoningEffort } from '../src/types'

const model = (provider: AgentProvider, id: string, efforts: ReasoningEffort[], isDefault = false): AgentModel => ({
  provider,
  id,
  name: id,
  isDefault,
  efforts,
  defaultEffort: efforts[0] ?? null,
})
const catalogs: ProviderCatalog[] = [
  {
    provider: 'codex',
    models: [
      model('codex', 'gpt-6-luna', ['low', 'high']),
      model('codex', 'gpt-6.1-sol', ['low', 'medium'], true),
      model('codex', 'gpt-6-astra', ['low', 'medium']),
    ],
  },
]
const claude: ProviderCatalog = {
  provider: 'claude-code',
  models: [
    model('claude-code', 'claude-sonnet-5-6', ['medium', 'high'], true),
    model('claude-code', 'claude-opus-5-6', ['high', 'max']),
    model('claude-code', 'claude-haiku-5-5', []),
    model('claude-code', 'claude-fable-5-2', ['high']),
  ],
}

describe('the order a list shows presets in', () => {
  it('shows the automatic preset strongest first and leaves the saved order and default alone', () => {
    const preferences = recommendedSets(catalogs)
    const set = preferences.sets[0]!
    const saved = structuredClone(set)
    expect(listedSteps(set).map((step) => step.id)).toEqual([
      'astra-medium',
      'astra-light',
      'sol-medium',
      'sol-light',
      'luna-high',
    ])
    expect(set).toEqual(saved)
    expect(set.steps[0]!.id).toBe('luna-high')
    expect(preferences.defaultStepId).toBe('sol-light')
    // Before any model list is known the placeholders read the same way.
    expect(listedSteps(recommendedSets([]).sets[0]!)[0]!.id).toBe('astra-medium')
  })

  it('puts each provider’s models where the provider ranks them, and never drops or repeats one', () => {
    const set = recommendedSets([...catalogs, claude]).sets[0]!
    const shown = listedSteps(set)
    expect(shown.map((step) => step.id).sort()).toEqual(set.steps.map((step) => step.id).sort())
    const only = recommendedSets([claude]).sets[0]!
    const order = [...new Set(listedSteps(only).map((step) => step.model.split('-')[1]))]
    expect(order).toEqual(['fable', 'opus', 'sonnet', 'haiku'].filter((name) => order.includes(name)))
    expect(order.length).toBeGreaterThan(1)
  })

  it('knows the current models of the main providers, newest first in a family, and guesses only the rest', () => {
    const shown = (provider: AgentProvider, ids: string[]) =>
      listedSteps(recommendedSets([{ provider, models: ids.map((id) => model(provider, id, ['high'])) }]).sets[0]!).map(
        (step) => step.model,
      )
    for (const [provider, strongestFirst] of [
      ['opencode', ['openai/gpt-6.3-astra', 'openai/gpt-6.2-sol', 'openai/gpt-6.1-terra', 'openai/gpt-6-luna']],
      [
        'antigravity',
        ['gemini-4-carbon', 'gemini-4-neon', 'gemini-helium', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
      ],
      ['opencode', ['openai/gpt-6.3-astra', 'openai/gpt-6.2-astra', 'openai/gpt-6-astra']],
      ['cursor', ['made-up-max', 'made-up', 'made-up-mini']],
    ] as [AgentProvider, string[]][]) {
      expect(shown(provider, [...strongestFirst].reverse())).toEqual(strongestFirst)
    }
  })

  it('keeps the default of someone who already has presets', () => {
    const before = recommendedSets(catalogs)
    const chosen = { ...before, defaultStepId: 'astra-light' }
    expect(migrateModelDefaults(chosen, recommendedSets(catalogs)).defaultStepId).toBe('astra-light')
    const marked = listedSteps(chosen.sets[0]!).filter((step) => isDefaultStep(chosen, 'recommended', step.id))
    expect(marked.map((step) => step.id)).toEqual(['astra-light'])
    // A default model chosen on its own is not one of the preset's steps.
    const own = { ...chosen, defaultModel: { provider: 'codex' as const, model: 'gpt-6-luna', effort: 'low' as const } }
    expect(isDefaultStep(own, 'recommended', 'astra-light')).toBe(false)
  })

  it('keeps the order of a preset the person made or changed', () => {
    const set = recommendedSets(catalogs).sets[0]!
    const changed = { ...set, steps: [set.steps[2]!, set.steps[0]!, set.steps[4]!] }
    expect(listedSteps(changed)).toBe(changed.steps)
    const own = { id: 'mine', name: 'Mine', steps: set.steps }
    expect(listedSteps(own)).toBe(own.steps)
  })
})
