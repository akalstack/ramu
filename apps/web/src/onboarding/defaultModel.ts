import { MAX_FALLBACKS } from '@ramu/shared/providers/fallbackRows'
import {
  providerAccountOrder,
  providerEnabled,
  type ProviderConfiguration,
  type ProviderStatus,
} from '@ramu/shared/providers/providers'
import type {
  AgentModel,
  AgentProvider,
  AppPreferences,
  FallbackStep,
  ModelPreferences,
  ModelStep,
  ReasoningEffort,
} from '@ramu/shared/types'
import { MAX_SET_STEPS } from '../settings/constants'

/** The model and effort new threads start on, as setup picks them. */
export interface DefaultModelChoice {
  provider: AgentProvider
  model: string
  effort: ReasoningEffort | null
  /** The login it runs on; absent is any login. */
  accountId?: string
}

const LADDER: ReasoningEffort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']

/**
 * A provider's model as setup saves it: the saved default when it is this provider's, else the provider's recommended
 * model at its recommended effort.
 */
export function providerChoice(
  saved: DefaultModelChoice,
  provider: AgentProvider,
  models: AgentModel[],
): DefaultModelChoice {
  const own = models.filter((model) => model.provider === provider)
  const kept =
    saved.provider === provider
      ? own.find((model) => model.id === saved.model || (!saved.model && model.isDefault))
      : undefined
  if (kept) return withModel(kept, saved.effort)
  const fallback = own.find((model) => model.isDefault) ?? own[0]
  return fallback ? withModel(fallback, null) : { provider, model: '', effort: null }
}

/**
 * The providers setup sets a model for, in this order: installed, turned on and offering models, with the
 * one new threads start on first.
 */
export function activeProviders(
  installed: AgentProvider[],
  models: AgentModel[],
  lead: AgentProvider,
): AgentProvider[] {
  const offered = installed.filter((provider) => models.some((model) => model.provider === provider))
  return offered.includes(lead) ? [lead, ...offered.filter((provider) => provider !== lead)] : offered
}

/** A model's choice at an effort it supports, else at the model's own default effort. */
function withModel(model: AgentModel, effort: ReasoningEffort | null): DefaultModelChoice {
  return {
    provider: model.provider,
    model: model.id,
    effort: effort && model.efforts.includes(effort) ? effort : (model.defaultEffort ?? model.efforts[0] ?? null),
  }
}

const sameStep = (step: Pick<ModelStep, 'provider' | 'model' | 'effort'>, choice: DefaultModelChoice) =>
  step.provider === choice.provider && step.model === choice.model && step.effort === choice.effort

/**
 * Where the choice sits in the sets: an existing step as it is, so the automatic set keeps following the catalog;
 * otherwise a new step beside the same model's other efforts in the default set, keeping the slider ordered from light
 * to thorough, or a new set when that one is full and `allowNewSet` says so.
 */
function placeStep(
  preferences: ModelPreferences,
  choice: DefaultModelChoice,
  name: string,
  allowNewSet: boolean,
): { preferences: ModelPreferences; setId: string; stepId: string } | null {
  if (!choice.model) return null
  const current = preferences.sets.find((set) => set.id === preferences.defaultSetId) ?? preferences.sets[0]
  const ordered = current ? [current, ...preferences.sets.filter((set) => set !== current)] : preferences.sets
  // A step on the same login first, else the same model's step on another.
  for (const matches of [
    (step: ModelStep) => sameStep(step, choice) && step.accountId === choice.accountId,
    (step: ModelStep) => sameStep(step, choice),
  ])
    for (const set of ordered) {
      const found = set.steps.find(matches)
      if (found) return { preferences, setId: set.id, stepId: found.id }
    }
  const step: ModelStep = { id: crypto.randomUUID(), name: name.slice(0, 260), ...choice }
  if (!current || current.steps.length >= MAX_SET_STEPS) {
    if (!allowNewSet) return null
    const set = { id: crypto.randomUUID(), name: name.slice(0, 80), steps: [step] }
    return { preferences: { ...preferences, sets: [...preferences.sets, set] }, setId: set.id, stepId: step.id }
  }
  const rank = (effort: ReasoningEffort | null) => (effort ? LADDER.indexOf(effort) : -1)
  const siblings = current.steps.flatMap((entry, index) =>
    entry.provider === choice.provider && entry.model === choice.model ? [{ entry, index }] : [],
  )
  const after = siblings.filter(({ entry }) => rank(entry.effort) < rank(choice.effort)).at(-1)
  const at = siblings.length ? (after ? after.index + 1 : siblings[0]!.index) : current.steps.length
  const steps = [...current.steps.slice(0, at), step, ...current.steps.slice(at)]
  const { generated: _generated, ...rest } = current
  return {
    preferences: { ...preferences, sets: preferences.sets.map((set) => (set === current ? { ...rest, steps } : set)) },
    setId: current.id,
    stepId: step.id,
  }
}

/** The preferences with a step running on `accountId`, or on any login. The automatic set stops being automatic. */
function withStepAccount(preferences: ModelPreferences, stepId: string, accountId?: string): ModelPreferences {
  return {
    ...preferences,
    sets: preferences.sets.map((set) => {
      if (!set.steps.some((step) => step.id === stepId && step.accountId !== accountId)) return set
      const { generated: _generated, ...own } = set
      return {
        ...own,
        steps: set.steps.map((step) => {
          if (step.id !== stepId) return step
          const { accountId: _account, ...rest } = step
          return accountId ? { ...rest, accountId } : rest
        }),
      }
    }),
  }
}

/** Makes the choice, login included, the step new threads start on. Returns the same object when nothing changes. */
export function withDefaultModel(
  preferences: ModelPreferences,
  choice: DefaultModelChoice,
  name: string,
): ModelPreferences {
  const found = placeStep(preferences, choice, name, true)
  if (!found) return preferences
  const step = found.preferences.sets.flatMap((set) => set.steps).find((entry) => entry.id === found.stepId)
  const placed =
    step?.accountId === choice.accountId
      ? found
      : { ...found, preferences: withStepAccount(found.preferences, found.stepId, choice.accountId) }
  // A model chosen directly in Settings wins over the default step, so it follows the choice made here.
  const direct = preferences.defaultModel
  if (direct && !(sameStep(direct, choice) && direct.accountId === choice.accountId))
    placed.preferences = { ...placed.preferences, defaultModel: choice }
  if (
    placed.preferences === preferences &&
    placed.setId === preferences.defaultSetId &&
    placed.stepId === preferences.defaultStepId
  )
    return preferences
  return { ...placed.preferences, defaultSetId: placed.setId, defaultStepId: placed.stepId }
}

/**
 * Keeps another provider's choice one move away: a step in the default set, leaving where new threads start alone.
 * A full set is left as it is. Returns the same object when nothing changes.
 */
export function withModelStep(
  preferences: ModelPreferences,
  choice: DefaultModelChoice,
  name: string,
): ModelPreferences {
  return placeStep(preferences, choice, name, false)?.preferences ?? preferences
}

const signedIn = (status: Pick<ProviderStatus, 'signIn'>) =>
  Object.values(status.signIn ?? {}).some((login) => login.signedIn)

/**
 * Whether setup has a login or a fallback to choose. An agent signed in before Ramu was installed counts its step as
 * done, so setup would otherwise open past the only place that asks.
 */
export function asksAboutModels(
  statuses: readonly Pick<ProviderStatus, 'provider' | 'signIn' | 'installed'>[],
  config: ProviderConfiguration | undefined,
): boolean {
  const usable = statuses.filter(
    (status) => status.installed && providerEnabled(config, status.provider) && signedIn(status),
  )
  return usable.length > 1 || usable.some((status) => providerAccountOrder(config, status.provider).length > 1)
}

/**
 * The model setup suggests for a usage limit: the recommended one of another provider that is signed in. Null when there
 * is none, or when the person's own fallback order already lists one of another provider.
 */
export function suggestedFallback(
  statuses: readonly Pick<ProviderStatus, 'provider' | 'signIn'>[],
  offered: readonly AgentProvider[],
  lead: DefaultModelChoice,
  models: AgentModel[],
  order: readonly FallbackStep[] | undefined,
): DefaultModelChoice | null {
  const ready = new Set(statuses.filter(signedIn).map((status) => status.provider))
  if (!ready.has(lead.provider)) return null
  const others = offered.filter((provider) => provider !== lead.provider && ready.has(provider))
  if (order?.some((step) => others.includes(step.provider)) || (order?.length ?? 0) >= MAX_FALLBACKS) return null
  const choice = others[0] ? providerChoice(lead, others[0], models) : null
  return choice?.model ? choice : null
}

/** The settings with the suggestion as the next model at a limit, after the person's own order or the default model. */
export function withSuggestedFallback(
  preferences: AppPreferences,
  lead: DefaultModelChoice,
  suggestion: DefaultModelChoice,
): AppPreferences {
  const row = (choice: DefaultModelChoice): FallbackStep => ({ id: crypto.randomUUID(), ...choice })
  const { accountId: _account, ...first } = lead
  return {
    ...preferences,
    // The order only counts while threads switch at a limit.
    defaultAutoFallback: true,
    fallback: { ...preferences.fallback, order: [...(preferences.fallback.order ?? [row(first)]), row(suggestion)] },
  }
}
