// What a choice in the model picker changes. The picker holds one choice while it is open and saves it with one button,
// so a model, an effort, a login and a speed picked together are one change with one confirmation.
import { keptEffort } from '@ramu/shared/providers/workModel'
import type { AgentSettings } from '@ramu/shared/types'
import type { ModelChoice } from '../components/Composer'

type Options = NonNullable<ModelChoice['settings']>

/**
 * Changes some of a choice's options and keeps the rest, the login included. Only the options are carried: a thread's
 * settings also name its model, which must not come back over the one picked here.
 */
export function withOptions(value: ModelChoice, patch: Partial<Options>): ModelChoice {
  const { access = 'full', autoFallback = true, serviceTier, accountId } = value.settings ?? {}
  return {
    ...value,
    settings: {
      access,
      autoFallback,
      ...(serviceTier ? { serviceTier } : {}),
      ...(accountId ? { accountId } : {}),
      ...patch,
    },
  }
}

/**
 * Another model keeps the chosen effort where it has it, else starts at its own default (none leaves it to the provider),
 * as on the desktop. It runs at the usual speed unless it offers a choice.
 * Another provider starts on its own login: the old one's means nothing there.
 */
export function pickModel(
  value: ModelChoice,
  row: Pick<ModelChoice, 'provider' | 'model'> & { efforts: readonly string[]; defaultEffort: string },
  /** Whether the new model offers a choice of speed. */
  speeds: boolean,
): ModelChoice {
  const picked = { ...value, provider: row.provider, model: row.model, effort: keptEffort(value.effort, row) ?? '' }
  if (!value.settings) return picked
  const { accountId, serviceTier, ...rest } = withOptions(value, {}).settings as Options
  return {
    ...picked,
    settings: {
      ...rest,
      ...(speeds && serviceTier ? { serviceTier } : { serviceTier: 'standard' }),
      ...(accountId && row.provider === value.provider ? { accountId } : {}),
    },
  }
}

/** Whether the picker has nothing to save. */
export function sameChoice(a: ModelChoice, b: ModelChoice): boolean {
  const key = ({ provider, model, effort, settings }: ModelChoice) =>
    JSON.stringify([
      provider,
      model,
      effort,
      settings?.access ?? 'full',
      settings?.autoFallback ?? true,
      settings?.serviceTier ?? 'standard',
      settings?.accountId ?? '',
    ])
  return key(a) === key(b)
}

/** A thread's settings as the picker's choice. */
export function choiceOf(settings: AgentSettings): ModelChoice {
  return {
    provider: settings.provider,
    model: settings.model,
    effort: settings.effort ?? '',
    settings: {
      access: settings.access,
      autoFallback: settings.autoFallback,
      ...(settings.serviceTier ? { serviceTier: settings.serviceTier } : {}),
    },
  }
}

/** A start screen's settings as the picker's choice, with every option the person can set there. */
export function draftChoice(settings: AgentSettings): ModelChoice {
  return {
    provider: settings.provider,
    model: settings.model,
    effort: settings.effort ?? '',
    settings: {
      access: settings.access,
      autoFallback: settings.autoFallback,
      serviceTier: settings.serviceTier,
      accountId: settings.accountId,
    },
  }
}

/** A start screen's settings after `next` is picked in the model picker. */
export function choiceSettings(settings: AgentSettings, next: ModelChoice): AgentSettings {
  return {
    ...settings,
    // Cleared before the choice, which may name a login of the new provider.
    ...(next.provider !== settings.provider ? { accountId: undefined, serviceTier: 'standard' as const } : {}),
    ...next.settings,
    provider: next.provider,
    model: next.model,
    effort: (next.effort || null) as AgentSettings['effort'],
  }
}

/**
 * The model, effort and speed picked, on settings another host proposed: its access stays, and no login of this phone's
 * choosing goes along, since that host runs on its own.
 */
export function withPickedModel(settings: AgentSettings, choice: ModelChoice): AgentSettings {
  return {
    ...settings,
    provider: choice.provider,
    model: choice.model,
    effort: (choice.effort || null) as AgentSettings['effort'],
    serviceTier: choice.settings?.serviceTier ?? 'standard',
  }
}

/**
 * A thread's model, effort and options as the picker's choice, naming the login it runs on. A started thread's settings
 * name no login only when it runs on the default one, while the picker reads no login as the provider's selected login
 * a new thread starts on; without this the picker marked another login and picking the real one looked ignored.
 */
export function threadChoice(chat: {
  provider: ModelChoice['provider']
  model: string
  effort: string
  sessionId: string | null
  settings?: ModelChoice['settings']
}): ModelChoice {
  const { provider, model, effort, settings } = chat
  return {
    provider,
    model,
    effort,
    settings: settings && chat.sessionId && !settings.accountId ? { ...settings, accountId: 'default' } : settings,
  }
}
