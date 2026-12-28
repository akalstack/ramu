import type { AgentModel, AgentProvider, AgentSettings, ReasoningEffort } from '../types/agent'
import type { ModelPreferences } from '../types/settings'

/** One model and the login it runs on; no login means the provider's first one. */
export interface WorkModel {
  provider: AgentProvider
  model: string
  effort: ReasoningEffort | null
  accountId?: string
}

/**
 * The model one kind of Ramu's own work runs on, as a setting stores it. `thread` (also what `null` means) is the model
 * and login of the thread the work is for; `default` is the default step of the default model set.
 */
export type WorkModelChoice = WorkModel | { use: 'default' | 'thread' } | null

/** What new threads start on: the model chosen directly, else the default set's default step; null when there is none. */
export function defaultWorkModel(models: ModelPreferences | null | undefined): WorkModel | null {
  if (models?.defaultModel) return models.defaultModel
  const step = models?.sets
    .find((set) => set.id === models.defaultSetId)
    ?.steps.find((entry) => entry.id === models.defaultStepId)
  return step
    ? {
        provider: step.provider,
        model: step.model,
        effort: step.effort,
        ...(step.accountId ? { accountId: step.accountId } : {}),
      }
    : null
}

/** A thread's model and login as work for that thread names it, before the thread exists. */
export function threadWorkModel(
  settings: Pick<AgentSettings, 'provider' | 'model' | 'effort' | 'accountId'>,
): WorkModel {
  return {
    provider: settings.provider,
    model: settings.model,
    effort: settings.effort,
    ...(settings.accountId ? { accountId: settings.accountId } : {}),
  }
}

/**
 * The model work runs on. `thread` uses the thread's model and login, and falls back to the default model where the work
 * has no thread. `default` uses the default model, and falls back to the thread's where no default is set. Null only
 * when neither is known.
 */
export function resolveWorkModel(
  choice: WorkModelChoice,
  context: {
    thread?: Pick<AgentSettings, 'provider' | 'model' | 'effort' | 'accountId'> | null
    models?: ModelPreferences | null
  },
): WorkModel | null {
  const use = choice ? ('use' in choice ? choice.use : null) : 'thread'
  if (!use) return choice as WorkModel
  const thread = context.thread
    ? {
        provider: context.thread.provider,
        model: context.thread.model,
        effort: context.thread.effort,
        ...(context.thread.accountId ? { accountId: context.thread.accountId } : {}),
      }
    : null
  const fallback = defaultWorkModel(context.models)
  return use === 'thread' ? (thread ?? fallback) : (fallback ?? thread)
}

/** Model classes made for quick, cheap answers, and the top classes a name like "Opus Mini" would still belong to. */
const LIGHT_MODEL = /\b(haiku|mini|nano|flash|lite|small)\b/
const TOP_MODEL = /\b(opus|max|ultra|pro)\b/

/**
 * A light model (Haiku, a mini, a Flash…) of the thread's own provider, for small work that needs no reasoning when the
 * person chose no model for it: on the thread's Opus, a suggested next message cost several times as much. On OpenCode,
 * whose ids name the upstream provider first, only that provider's models count, since another may not be signed in.
 * The newest current one wins. Null when the provider offers none, or the thread already runs on one.
 */
export function lightWorkModel(
  thread: Pick<AgentSettings, 'provider' | 'model' | 'accountId'>,
  models: readonly AgentModel[],
): WorkModel | null {
  const upstream = thread.model.includes('/') ? `${thread.model.split('/')[0]}/` : ''
  const light = (model: Pick<AgentModel, 'id' | 'name'>) => {
    const name = `${model.id} ${model.name}`.toLowerCase()
    return LIGHT_MODEL.test(name) && !TOP_MODEL.test(name)
  }
  const current = models.find((model) => model.id === thread.model)
  if (light({ id: thread.model, name: current?.name ?? '' })) return null
  const released = (model: AgentModel) => (model.releasedAt ? Date.parse(model.releasedAt) || 0 : 0)
  const pick = models
    .filter((model) => model.provider === thread.provider && model.id.startsWith(upstream) && light(model))
    .sort((a, b) => Number(!!a.isLegacy) - Number(!!b.isLegacy) || released(b) - released(a))[0]
  return pick
    ? {
        provider: thread.provider,
        model: pick.id,
        effort: pick.defaultEffort,
        ...(thread.accountId ? { accountId: thread.accountId } : {}),
      }
    : null
}

/** `next` without a login chosen for another provider than its own: ids can match across providers. */
export function withOwnLogin<T extends AgentSettings>(from: Pick<AgentSettings, 'provider'>, next: T): T {
  if (next.provider === from.provider || next.accountId === undefined) return next
  const own = { ...next }
  delete own.accountId
  return own
}

/**
 * Settings after choosing a model step: the step's own login when it names one, else the thread's login while the
 * provider stays the same (`withOwnLogin`).
 */
export function withStepLogin<T extends AgentSettings>(
  from: Pick<AgentSettings, 'provider'>,
  step: { accountId?: string },
  next: T,
): T {
  if (step.accountId) return { ...next, accountId: step.accountId }
  return withOwnLogin(from, next)
}

/**
 * Settings for work that starts from `base` (the thread's, or the defaults) and runs on `model`. The base's login stays
 * only for the same provider and when the choice names none: another provider's login is not this one's.
 */
export function withWorkModel<T extends AgentSettings>(base: T, model: WorkModel | null): T {
  if (!model) return base
  const accountId = model.accountId ?? (model.provider === base.provider ? base.accountId : undefined)
  const next = { ...base, provider: model.provider, model: model.model, effort: model.effort }
  if (accountId) next.accountId = accountId
  else delete next.accountId
  return next
}

/**
 * What Ramu's work outside any thread runs on: Upkeep model when it names one, else Background model when it names a
 * model (as both were one setting before), else the default model. "Same as thread" has no thread here, so it reads as
 * the default model.
 */
export function upkeepChoice(
  intelligence:
    | {
        maintenanceModel?: WorkModelChoice
        upkeepModel?: WorkModelChoice
      }
    | null
    | undefined,
): WorkModelChoice {
  const own = intelligence?.upkeepModel
  if (own) return 'use' in own && own.use === 'thread' ? { use: 'default' } : own
  const background = intelligence?.maintenanceModel
  return background && !('use' in background) ? background : { use: 'default' }
}

/** The effort a newly picked model runs at: the one chosen before where it has it, else its own default. */
export const keptEffort = <T extends string>(
  chosen: T | null | undefined,
  model: { efforts: readonly T[]; defaultEffort: T | null },
): T | null => (chosen && model.efforts.includes(chosen) ? chosen : model.defaultEffort)
