// Which model a thread an agent starts runs on when the agent names none: the person's model for the task's size, else a
// model sized to the task, on an allowed signed-in provider with the most room left for the time until its window
// resets. Pure, so the server and tests share it.
import type {
  AgentModel,
  AgentProvider,
  ProviderCatalog,
  ProviderSwitch,
  ReasoningEffort,
  StartedThreadModel,
  TaskSize,
  UsageReading,
} from './types'
import { usageAppliesTo } from './providers/usageScope'
import { modelSize, providerAllowed } from './startedThreads'
import { usageHit } from './usage/limits'

const STRONG_WORK =
  /\b(design|architect\w*|security|vulnerab\w*|threat|debug\w*|investigat\w*|root cause|race condition|deadlock|flaky|performance|refactor\w* across)\b/i
const SMALL_WORK =
  /\b(rename|typo|readme|docs?|documentation|changelog|look ?up|find where|bump|version|comments?|small fix|one[- ]line|translate|wording)\b/i
/** A brief this long is a large piece of work whatever its words say. */
const LONG_BRIEF = 4000
/** Only a short brief counts as a small task. */
const SHORT_BRIEF = 800

/** How big the work in a brief is, from its words and length: design, security and debugging need the strongest. */
export function taskSize(prompt: string): TaskSize {
  if (STRONG_WORK.test(prompt) || prompt.length > LONG_BRIEF) return 'strong'
  if (SMALL_WORK.test(prompt) && prompt.length <= SHORT_BRIEF) return 'small'
  return 'mid'
}

const ORDER: TaskSize[] = ['small', 'mid', 'strong']
const EFFORT: Record<TaskSize, ReasoningEffort> = { strong: 'high', mid: 'medium', small: 'low' }
const WINDOW_HOURS: Partial<Record<UsageReading['window'], number>> = { five_hour: 5, weekly: 168, monthly: 720 }

/**
 * How far a provider's plan is under the pace that would just last until each window resets, in percentage points:
 * positive has room to spare, negative runs out before the reset at this rate. The tightest window counts. A plan at
 * its limit is -Infinity, including a limit known only from a notice, until it resets; given a model, only the windows
 * that meter it count, so one model group at its limit leaves the others free. A provider with no readings is null.
 */
export function providerSpare(
  readings: readonly UsageReading[],
  provider: AgentProvider,
  now: number,
  model?: string,
): number | null {
  const own = readings.filter(
    (reading) =>
      reading.provider === provider && (model === undefined ? !reading.scope : usageAppliesTo(reading, model)),
  )
  if (own.some((reading) => usageHit(reading, now))) return -Infinity
  // A notice proves a limit, never room; a window past its reset has started over and is unknown until read again.
  const measured = own.filter((reading) => reading.source !== 'notice' && (!reading.resetsAt || reading.resetsAt > now))
  if (!measured.length) return null
  return Math.min(
    ...measured.map((reading) => {
      const remaining = 100 - reading.usedPercent
      const hours = WINDOW_HOURS[reading.window]
      if (!hours || !reading.resetsAt) return remaining - 50
      const left = Math.min(1, (reading.resetsAt - now) / 3_600_000 / hours)
      return remaining - left * 100
    }),
  )
}

/**
 * A provider without readings ranks below any with known room and above one at its limit: unknown room is not the
 * same as room, but it beats a certain limit.
 */
const UNKNOWN_SPARE = -1_000

export interface RoutedModel {
  model: AgentModel
  effort: ReasoningEffort | null
  size: TaskSize
  /**
   * `size`: picked for the task on the starter's provider; `room`: moved to the provider with the most room; `rule`:
   * the person's model for this size; `allowed`: moved because the starter's provider is not allowed.
   */
  why: 'size' | 'room' | 'rule' | 'allowed'
  /** The login the person's model for this size runs on, when they chose one. */
  accountId?: string
}

/** A provider's models from closest to the size asked for, preferring the stronger one on a tie. */
function closest(models: readonly AgentModel[], size: TaskSize): AgentModel[] {
  const usable = models.filter((model) => !model.isLegacy)
  const want = ORDER.indexOf(size)
  return [...usable].sort((a, b) => {
    const da = Math.abs(ORDER.indexOf(modelSize(a)) - want)
    const db = Math.abs(ORDER.indexOf(modelSize(b)) - want)
    if (da !== db) return da - db
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1
    return ORDER.indexOf(modelSize(b)) - ORDER.indexOf(modelSize(a))
  })
}

interface RouteOptions {
  now: number
  /** When the thread may go to another provider; see `ProviderSwitch`. */
  switchProviders: ProviderSwitch
  /** Providers whose logins pay per token: used only where the thread already runs. */
  paid?: ReadonlySet<AgentProvider>
  /** The providers it may run on; null allows any. */
  allowed?: ReadonlySet<AgentProvider> | null
  /** The person's model for this task size, used while its provider is allowed, signed in and has room. */
  pick?: StartedThreadModel | null
  /**
   * The models Ramu may pick by itself (the person's Models Ramu may pick); absent allows every model. The person's own
   * `pick` is never filtered by it.
   */
  mayPick?: (model: AgentModel) => boolean
}

/**
 * The model a new thread runs on: the person's model for its size when they set one; otherwise sized to its task, on
 * its starter's provider unless switching is allowed and another allowed provider has clearly more room (`room`), or
 * the starter's is at its limit (`room` and `limit`). A starter's provider that is not allowed is always left. A thread
 * keeps its provider afterwards: this only picks where it starts.
 */
export function routeModel(
  catalogs: readonly ProviderCatalog[],
  readings: readonly UsageReading[],
  size: TaskSize,
  current: AgentProvider,
  { now, switchProviders, paid, allowed = null, pick, mayPick }: RouteOptions,
): RoutedModel | null {
  const effortFor = (model: AgentModel, wanted: ReasoningEffort | null) =>
    wanted && model.efforts.includes(wanted) ? wanted : model.defaultEffort
  if (pick && providerAllowed(allowed, pick.provider)) {
    const catalog = catalogs.find((entry) => entry.provider === pick.provider && !entry.error)
    const model = catalog?.models.find((entry) => entry.id === pick.model)
    // At its limit the pick waits unless switching is off; Automatic takes over until it resets.
    const full = providerSpare(readings, pick.provider, now, pick.model) === -Infinity
    if (model && (!full || switchProviders === 'never'))
      return {
        model,
        effort: effortFor(model, pick.effort),
        size,
        why: 'rule',
        ...(pick.accountId ? { accountId: pick.accountId } : {}),
      }
  }
  const currentAllowed = providerAllowed(allowed, current)
  // Left out of Models Ramu may pick, a model is as if the provider did not offer it, so sizing takes the nearest one left.
  const pickable = (catalog: ProviderCatalog) => (mayPick ? catalog.models.filter(mayPick) : catalog.models)
  const usable = catalogs.filter(
    // A login that pays per token is used only where the thread already runs, or as the one provider allowed: moving
    // there otherwise would spend money.
    (catalog) =>
      providerAllowed(allowed, catalog.provider) &&
      pickable(catalog).length > 0 &&
      (!catalog.error || catalog.provider === current) &&
      (catalog.provider === current || allowed?.size === 1 || !paid?.has(catalog.provider)),
  )
  const options = usable.flatMap((catalog) => {
    // The closest model whose own windows are not at their limit, as when only one model group is limited.
    const ranked = closest(pickable(catalog), size).map((model) => ({
      model,
      spare: providerSpare(readings, catalog.provider, now, model.id) ?? UNKNOWN_SPARE,
    }))
    const first = ranked.find((option) => option.spare !== -Infinity) ?? ranked[0]
    return first ? [first] : []
  })
  if (!options.length) return null
  const own = currentAllowed ? options.find((option) => option.model.provider === current) : undefined
  // Another provider takes the thread only with clearly more room, so a near tie keeps work on the starter's plan.
  const best = [...options].sort((a, b) => b.spare - a.spare)[0]!
  // Unknown room where the thread starts counts as even, so only a provider with known room to spare takes it.
  const baseline = !own ? -Infinity : own.spare === UNKNOWN_SPARE ? 0 : own.spare
  const mayMove = switchProviders === 'room' || (switchProviders === 'limit' && !!own && own.spare === -Infinity)
  const moved = mayMove && best.spare > baseline + 10
  const chosen = moved || !own ? best : own
  const why = chosen === own ? 'size' : currentAllowed ? 'room' : 'allowed'
  return { model: chosen.model, effort: effortFor(chosen.model, EFFORT[size]), size, why }
}
