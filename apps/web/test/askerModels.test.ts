// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentProvider, type ProviderCatalog } from '@ramu/shared/types'
import { recommendedSets } from '@ramu/shared/providers/modelDefaults'
import { AskerModels, ModelSetsOverride, useModelSets } from '../src/models/ModelSets'

afterEach(cleanup)

const catalog = (provider: AgentProvider): ProviderCatalog => ({
  provider,
  models: [{ provider, id: 'main', name: 'Main', isDefault: true, efforts: [], defaultEffort: null }],
})
const step = (provider: AgentProvider) => ({ id: provider, name: provider, provider, model: 'main', effort: null })

/** What a picker below is offered. */
function Offered() {
  const { catalogs, preferences, why } = useModelSets()
  const steps = preferences.sets.map((set) => set.steps.map((entry) => entry.provider).join())
  return createElement(
    'output',
    null,
    [catalogs.map((entry) => entry.provider).join(), steps.join('|'), why].join(' / '),
  )
}

it('offers a thread that answers someone who may only ask Claude Code alone, and says why', () => {
  const value = {
    preferences: {
      ...recommendedSets([]),
      sets: [
        { id: 'both', name: 'Both', steps: [step('claude-code'), step('codex')] },
        { id: 'other', name: 'Other', steps: [step('codex')] },
      ],
    },
    catalogs: [catalog('claude-code'), catalog('codex')],
    state: 'ready' as const,
    reading: false,
    error: null,
    save: async () => {},
    reload: async () => {},
    initialSettings: DEFAULT_AGENT_SETTINGS,
  }
  const shown = (asks: boolean) => {
    const { container, unmount } = render(
      createElement(ModelSetsOverride, {
        value,
        children: createElement(AskerModels, { asks, children: createElement(Offered) }),
      }),
    )
    const text = container.textContent
    unmount()
    return text
  }
  expect(shown(false)).toBe('claude-code,codex / claude-code,codex|codex / ')
  expect(shown(true)).toBe(
    'claude-code / claude-code / This thread answers someone who can only ask, so it stays on Claude Code.',
  )
})
