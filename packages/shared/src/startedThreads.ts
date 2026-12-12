// The person's rules for threads agents start (Settings › Models › Models for started threads): which providers they
// may run on, a model for each task size, and when to switch providers. Free of runtime imports, so the phone loads it.
import type { AgentModel, AgentProvider, AppPreferences, ProviderSwitch, StartedThreadRules, TaskSize } from './types'

/** No rules yet: any provider, Automatic for every size, and switching when another has more room left. */
export const DEFAULT_STARTED_THREAD_RULES: StartedThreadRules = {
  providers: [],
  strong: null,
  mid: null,
  small: null,
  switchProviders: 'room',
  excludedModels: [],
}

/** Each task size as Settings › Models › Models for started threads names it. */
export const TASK_SIZE_LABELS: Readonly<Record<TaskSize, string>> = {
  strong: 'Large tasks: design, security, debugging',
  mid: 'Routine changes',
  small: 'Small tasks: renames, docs, lookups',
}

/** Each switch rule as that setting offers it. */
export const PROVIDER_SWITCH_LABELS: Readonly<Record<ProviderSwitch, string>> = {
  room: 'When another has more room left',
  limit: 'Only when one is at its limit',
  never: 'Never',
}

type RulePreferences = Partial<
  Pick<AppPreferences, 'startedThreads' | 'balanceProviders' | 'projectProviders' | 'visibleModels'>
>

/**
 * The person's rules for started threads, from stored preferences of any age: before the rules existed, Balance across
 * providers off meant moving only at a limit, which the switch rule keeps.
 */
export function startedThreadRules(preferences: RulePreferences): StartedThreadRules {
  const saved = preferences.startedThreads
  if (saved) return { ...DEFAULT_STARTED_THREAD_RULES, ...saved }
  return {
    ...DEFAULT_STARTED_THREAD_RULES,
    switchProviders: preferences.balanceProviders === false ? 'limit' : 'room',
  }
}

/**
 * The providers a project's started threads may run on, or null for any: the person's allowed list, narrowed to the
 * project's own provider when one is set. A project provider outside the list leaves it the only one, as the narrower
 * rule.
 */
export function allowedProviders(preferences: RulePreferences, projectId?: string): ReadonlySet<AgentProvider> | null {
  const project = projectId ? preferences.projectProviders?.[projectId] : undefined
  if (project) return new Set([project])
  const list = startedThreadRules(preferences).providers
  return list.length ? new Set(list) : null
}

/** Whether a provider is allowed by `allowedProviders`' answer. */
export const providerAllowed = (allowed: ReadonlySet<AgentProvider> | null, provider: AgentProvider) =>
  !allowed || allowed.has(provider)

/**
 * The allowed list after one provider is switched on or off. Every provider on is the empty list (any, including ones
 * signed in later); the last one is never switched off, since started threads need somewhere to run.
 */
export function switchAllowedProvider(
  list: readonly AgentProvider[],
  all: readonly AgentProvider[],
  provider: AgentProvider,
  on: boolean,
): AgentProvider[] {
  const current = list.length ? all.filter((entry) => list.includes(entry)) : [...all]
  const next = on
    ? all.filter((entry) => entry === provider || current.includes(entry))
    : current.filter((entry) => entry !== provider)
  if (!next.length) return [...list]
  return next.length === all.length ? [] : next
}

/** A model's tier from its family name; a name Ramu does not know counts as mid-tier. */
export function modelSize(model: Pick<AgentModel, 'id' | 'name'>): TaskSize {
  const name = `${model.id} ${model.name}`.toLowerCase()
  if (/haiku|mini\b|-mini|nano|lite\b|-lite|small/.test(name)) return 'small'
  if (/opus|ultra|\bpro\b|-pro\b|\bmax\b/.test(name)) return 'strong'
  return 'mid'
}

/** Each tier with a cost hint, as Models Ramu may pick notes it beside a model. */
export const MODEL_TIER_NOTES: Readonly<Record<TaskSize, string>> = {
  strong: 'Strongest · costs the most',
  mid: 'Mid-tier · moderate cost',
  small: 'Small · cheapest',
}

/** A model's key in the exclusions Models Ramu may pick stores. */
export const orchestrationKey = (model: { provider: string; id: string }) => `${model.provider}:${model.id}`

/**
 * Whether Ramu may pick a model by itself for a thread an agent starts: listed in Providers and not taken off
 * Models Ramu may pick. The list only narrows what Providers lists, so a model hidden there is never picked.
 */
export function orchestrationAllows(
  preferences: RulePreferences,
  model: { provider: AgentProvider; id: string },
): boolean {
  // Providers' list, as isModelListed reads it, inline so this file keeps no runtime imports.
  const listed = preferences.visibleModels?.[model.provider]
  return (
    (!listed || listed.includes(model.id)) &&
    !startedThreadRules(preferences).excludedModels.includes(orchestrationKey(model))
  )
}

/**
 * The exclusions of Models Ramu may pick after "Only cheaper models": every strongest-tier model is taken off, the rest
 * put back. A list that would be left empty keeps every model, since started threads need something to run on.
 */
export function cheaperModelsOnly(models: readonly Pick<AgentModel, 'provider' | 'id' | 'name'>[]): string[] {
  const strong = models.filter((model) => modelSize(model) === 'strong')
  return strong.length === models.length ? [] : strong.map(orchestrationKey)
}
