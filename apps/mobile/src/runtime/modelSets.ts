import { MAX_FALLBACKS, nextFallbackRow } from '@ramu/shared/providers/fallbackRows'
import type { ProviderConfiguration } from '@ramu/shared/providers/providers'
import type { AgentModel, FallbackStep, ModelPreferences, ModelStep, ProviderCatalog } from '@ramu/shared/types'
import { modelStepLabel } from '@ramu/shared/providers/providers'

// The list edits behind Settings → Models on the phone: the fallback order and the model sets, kept within the bounds
// the host's schema accepts (`modelPreferences` and `fallback.order` in apps/server/src/ipc/preferences.ts), so a save
// is never refused for its shape.

export { MAX_FALLBACKS }
export const MAX_MODEL_SETS = 20
export const MAX_SET_STEPS = 20
export const MAX_SET_NAME = 80

/** The list with the entry at `index` moved by `delta` places; out of range leaves it as it was. */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = index + delta
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return [...list]
  const next = [...list]
  const [moved] = next.splice(index, 1)
  next.splice(to, 0, moved!)
  return next
}

/** A catalog model, with the provider its catalog lists it under. */
export type PickedModel = Pick<AgentModel, 'id' | 'efforts' | 'defaultEffort' | 'provider'> & {
  serviceTiers?: readonly string[]
}

/** A fallback step for `model`, keeping the previous step's id and its effort where the new model offers it. */
export function fallbackStepFor(model: PickedModel, id: string, previous?: FallbackStep | null): FallbackStep {
  return {
    id: previous?.id ?? id,
    // Another provider's login is not this one's.
    ...(previous?.accountId && model.provider === previous.provider ? { accountId: previous.accountId } : {}),
    provider: model.provider,
    model: model.id,
    effort: previous?.effort && model.efforts.includes(previous.effort) ? previous.effort : model.defaultEffort,
    serviceTier: model.serviceTiers?.some((tier) => tier === 'fast' || tier === 'priority')
      ? (previous?.serviceTier ?? 'standard')
      : 'standard',
  }
}

/** The next fallback the desktop's Add fallback picks; see `nextFallbackRow`. */
export function nextFallback(
  chain: readonly FallbackStep[],
  models: readonly PickedModel[],
  id: string,
  config?: ProviderConfiguration,
) {
  return nextFallbackRow<FallbackStep>(
    chain,
    models.map((model) => fallbackStepFor(model, id)),
    config,
  )
}

/** A model set's step for `model`, named as the bar shows it; another provider's login does not carry over. */
export function setStepFor(
  model: PickedModel,
  previous: ModelStep,
  catalogs: readonly ProviderCatalog[],
  effort?: ModelStep['effort'],
): ModelStep {
  const chosen =
    effort !== undefined && (effort === null || model.efforts.includes(effort))
      ? effort
      : previous.effort && model.efforts.includes(previous.effort)
        ? previous.effort
        : model.defaultEffort
  const { accountId, ...rest } = previous
  const step: ModelStep = {
    ...rest,
    ...(accountId && model.provider === previous.provider ? { accountId } : {}),
    provider: model.provider,
    model: model.id,
    effort: chosen,
    name: '',
  }
  return { ...step, name: modelStepLabel(step, catalogs).slice(0, 260) || model.id }
}

/** The preferences with one set's steps replaced; the default step follows when its step was removed. */
export function withSetSteps(models: ModelPreferences, setId: string, steps: ModelStep[]): ModelPreferences {
  if (!steps.length || steps.length > MAX_SET_STEPS) return models
  const next = { ...models, sets: models.sets.map((set) => (set.id === setId ? { ...set, steps } : set)) }
  if (next.defaultSetId === setId && !steps.some((step) => step.id === next.defaultStepId))
    next.defaultStepId = steps[0]!.id
  return next
}

/** A step added at the end of a set, copying its last step as the desktop does. */
export function addSetStep(models: ModelPreferences, setId: string, id: string): ModelPreferences {
  const set = models.sets.find((entry) => entry.id === setId)
  if (!set || set.steps.length >= MAX_SET_STEPS) return models
  return withSetSteps(models, setId, [...set.steps, { ...set.steps.at(-1)!, id }])
}

/** A set's steps without one; a set keeps at least one step. */
export function removeSetStep(models: ModelPreferences, setId: string, stepId: string): ModelPreferences {
  const set = models.sets.find((entry) => entry.id === setId)
  if (!set || set.steps.length < 2) return models
  return withSetSteps(
    models,
    setId,
    set.steps.filter((step) => step.id !== stepId),
  )
}

/** A new set named "New set" holding a copy of the first step of `from`. */
export function addModelSet(
  models: ModelPreferences,
  from: string,
  ids: { set: string; step: string },
  name = 'New set',
): ModelPreferences {
  const source = models.sets.find((entry) => entry.id === from) ?? models.sets[0]
  if (!source || models.sets.length >= MAX_MODEL_SETS) return models
  return {
    ...models,
    sets: [...models.sets, { id: ids.set, name, steps: [{ ...source.steps[0]!, id: ids.step }] }],
  }
}

/** The sets without one; the default moves to the first set left when it was the one removed. */
export function removeModelSet(models: ModelPreferences, setId: string): ModelPreferences {
  if (models.sets.length < 2) return models
  const sets = models.sets.filter((entry) => entry.id !== setId)
  if (sets.length === models.sets.length) return models
  if (models.defaultSetId !== setId) return { ...models, sets }
  return { ...models, sets, defaultSetId: sets[0]!.id, defaultStepId: sets[0]!.steps[0]!.id }
}

/** A set renamed; a blank or too long name is refused (null), as the host would. */
export function renameModelSet(models: ModelPreferences, setId: string, name: string): ModelPreferences | null {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > MAX_SET_NAME) return null
  return { ...models, sets: models.sets.map((set) => (set.id === setId ? { ...set, name: trimmed } : set)) }
}

/** New threads start on this set, at its first step; choosing a set clears a directly chosen default model. */
export function chooseDefaultSet(models: ModelPreferences, setId: string): ModelPreferences {
  const set = models.sets.find((entry) => entry.id === setId)
  if (!set) return models
  const { defaultModel: _chosen, ...rest } = models
  return { ...rest, defaultSetId: setId, defaultStepId: set.steps[0]!.id }
}

/** New threads start on this step of the default set. */
export function chooseDefaultStep(models: ModelPreferences, stepId: string): ModelPreferences {
  const set = models.sets.find((entry) => entry.id === models.defaultSetId)
  if (!set?.steps.some((step) => step.id === stepId)) return models
  const { defaultModel: _chosen, ...rest } = models
  return { ...rest, defaultStepId: stepId }
}
