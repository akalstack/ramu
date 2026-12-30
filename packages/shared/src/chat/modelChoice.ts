// How an agent names a model for a thread it starts (`opus-5.5`), and the short list it reads to choose one.
import { providerName, providerSearchText, withoutEmails } from '@ramu/shared/providers/providers'
import type { AgentModel, AgentProvider, ProviderCatalog } from '../types'

/** The handle a model is addressed by: its display name, as the model menu shows it, in lower case with dashes. */
export const modelHandle = (model: Pick<AgentModel, 'id' | 'name'>) =>
  (model.name || model.id).trim().toLowerCase().replace(/\s+/g, '-')

/** A current model before a legacy one with the same handle; a model id works too. */
export function findModelByHandle(models: readonly AgentModel[], handle: string): AgentModel | undefined {
  const wanted = handle.trim().replace(/^@/, '').toLowerCase()
  return (
    models.find((entry) => !entry.isLegacy && modelHandle(entry) === wanted) ??
    models.find((entry) => entry.id.toLowerCase() === wanted || modelHandle(entry) === wanted)
  )
}

export function modelHandles(models: readonly AgentModel[]): string[] {
  return models.filter((entry) => !entry.isLegacy).map((entry) => modelHandle(entry))
}

export interface AgentModelListing {
  provider: AgentProvider
  /** What the person calls the provider, which its id may not say (`cursor` is Grok Build). */
  providerName: string
  /** Why the provider cannot be used now, such as signed out. */
  unavailable?: string
  models: {
    handle: string
    name: string
    efforts: string[]
    contextWindow?: number
    default?: true
    /** What the provider's own sub-agent tool takes for this model, when `delegate` can run it as a native sub-agent. */
    subagent?: string
  }[]
  /** Models left out by the per-provider limit; a query narrows the list. */
  more: number
}

/**
 * What `agent_models` shows: each provider's current models, at most `perProvider` of them with its default first,
 * narrowed by a query on the name, handle or provider.
 */
export function agentModelList(
  catalogs: readonly ProviderCatalog[],
  query = '',
  perProvider = 8,
  subagentModel?: (provider: AgentProvider, modelId: string) => string | null,
): AgentModelListing[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (model: AgentModel) => {
    const text = `${providerSearchText(model.provider)} ${model.name} ${model.id} ${modelHandle(model)}`.toLowerCase()
    return words.every((word) => text.includes(word))
  }
  return catalogs.flatMap((catalog) => {
    const models = catalog.models
      .filter((model) => !model.isLegacy && matches(model))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    if (words.length && !models.length) return []
    return [
      {
        provider: catalog.provider,
        providerName: providerName(catalog.provider),
        ...(catalog.error ? { unavailable: withoutEmails(catalog.error) } : {}),
        models: models.slice(0, perProvider).map((model) => {
          const subagent = subagentModel?.(catalog.provider, model.id)
          return {
            handle: modelHandle(model),
            name: model.name || model.id,
            efforts: model.efforts,
            ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}),
            ...(model.isDefault ? { default: true as const } : {}),
            ...(subagent ? { subagent } : {}),
          }
        }),
        more: Math.max(0, models.length - perProvider),
      },
    ]
  })
}
