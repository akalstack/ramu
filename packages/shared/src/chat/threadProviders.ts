import type { AgentProvider } from '../types'
import { providerName } from '../providers/providers'
import { modelDisplayName } from '../providers/modelLabel'

/** One time an agent worked in a thread: a session's provider, or a provider a session handed off from. */
export interface ProviderUse {
  provider: AgentProvider
  at: number
}

/** How many agents a thread row shows: the one leading now and the latest two before it. */
export const PROVIDER_STACK_LIMIT = 3

/**
 * Every agent that has worked in a thread, oldest first by when each last worked, with the one leading it now last.
 * A model switch to another provider or a helper on another provider adds one, so a row can show the
 * thread's whole cast instead of a single mark that a handoff would make wrong.
 */
export function threadProviders(uses: readonly ProviderUse[], current: AgentProvider | null): AgentProvider[] {
  const last = new Map<AgentProvider, number>()
  for (const use of uses) last.set(use.provider, Math.max(last.get(use.provider) ?? -Infinity, use.at))
  const earlier = [...last]
    .filter(([provider]) => provider !== current)
    .sort((a, b) => a[1] - b[1])
    .map(([provider]) => provider)
  return current ? [...earlier, current] : earlier
}

/** The part of a thread's agents a row has room for, the leading one last. */
export function providerStack(providers: readonly AgentProvider[]): AgentProvider[] {
  return providers.slice(-PROVIDER_STACK_LIMIT)
}

/**
 * The agent a routine's runs start on, for the mark beside it: its provider and the words naming it. A routine that
 * sends into an existing thread runs on that thread's own agent, and an older host may send no settings, so those
 * have none and show no mark rather than a wrong one. A routine without a fixed model runs on the provider's default.
 */
export function routineAgent(routine: {
  targetTaskId?: string | null
  settings?: { provider?: AgentProvider; model?: string }
}): { provider: AgentProvider; label: string } | null {
  const provider = routine.settings?.provider
  if (!provider || routine.targetTaskId) return null
  const model = routine.settings?.model?.trim()
  return { provider, label: model ? `${providerName(provider)} · ${modelDisplayName(model)}` : providerName(provider) }
}
