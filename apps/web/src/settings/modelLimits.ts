import type { AgentProvider, UsageReading } from '@ramu/shared/types'
import { resolveStep } from '@ramu/shared/providers/routing'
import { providerUsage, relevantUsage } from '@ramu/shared/usage/presentation'
import { useModelSets } from '../models/ModelSets'

/** Which of one login's limits to show, matched against the models this host offers. */
export function useModelLimits() {
  const { catalogs } = useModelSets()
  const resolve = (provider: AgentProvider, model: string) =>
    resolveStep({ id: '', provider, model, effort: null }, catalogs)?.model ?? model
  return {
    /** An empty model means the provider's default. */
    resolve,
    /** The limit a provider as a whole stands at. */
    provider: (readings: readonly UsageReading[], provider: AgentProvider) =>
      providerUsage(
        readings,
        provider,
        (catalogs.find((entry) => entry.provider === provider)?.models ?? [])
          .filter((model) => !model.isLegacy)
          .map((model) => model.id),
      ),
    /** The limit one model counts against. */
    model: (readings: UsageReading[], provider: AgentProvider, model: string) =>
      relevantUsage(readings, { provider, model: resolve(provider, model) }),
  }
}
