// Which model a thread an agent starts runs on when the agent names none: a model sized to the task, on the signed-in
// provider with the most room left for the time until its window resets. Pure, so the server and tests share it.
import type { AgentModel, AgentProvider, ProviderCatalog, ReasoningEffort, UsageReading } from './types'
import { usageAppliesTo } from './providers/usageScope'
import { usageHit } from './usage/limits'

/** The strongest model, a mid-tier one or a small one. */
export type TaskSize = 'strong' | 'mid' | 'small'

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

/** A model's tier from its family name; a name Ramu does not know counts as mid-tier. */
export function modelSize(model: Pick<AgentModel, 'id' | 'name'>): TaskSize {
  const name = `${model.id} ${model.name}`.toLowerCase()
  if (/haiku|mini\b|-mini|nano|lite\b|-lite|small/.test(name)) return 'small'
  if (/opus|ultra|\bpro\b|-pro\b|\bmax\b/.test(name)) return 'strong'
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
  /** `size`: picked for the task on the same provider; `room`: moved to the provider with the most room. */
  why: 'size' | 'room'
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

/**
 * The model a new thread runs on: sized to its task, on its starter's provider unless another signed-in provider has
 * clearly more room (`balance`), and never on a provider at its limit while another has room. A thread keeps its
 * provider afterwards: this only picks where it starts.
 */
export function routeModel(
  catalogs: readonly ProviderCatalog[],
  readings: readonly UsageReading[],
  size: TaskSize,
  current: AgentProvider,
  {
    balance,
    now,
    paid,
    only,
  }: { balance: boolean; now: number; paid?: ReadonlySet<AgentProvider>; only?: AgentProvider },
): RoutedModel | null {
  const usable = catalogs.filter(
    // A login that pays per token is used only where the thread already runs: moving there would spend money.
    (catalog) =>
      (!only || catalog.provider === only) &&
      catalog.models.length > 0 &&
      (!catalog.error || catalog.provider === current) &&
      (catalog.provider === current || catalog.provider === only || !paid?.has(catalog.provider)),
  )
  const options = usable.flatMap((catalog) => {
    // The closest model whose own windows are not at their limit, as when only one model group is limited.
    const ranked = closest(catalog.models, size).map((model) => ({
      model,
      spare: providerSpare(readings, catalog.provider, now, model.id) ?? UNKNOWN_SPARE,
    }))
    const pick = ranked.find((option) => option.spare !== -Infinity) ?? ranked[0]
    return pick ? [pick] : []
  })
  if (!options.length) return null
  const own = options.find((option) => option.model.provider === current)
  // Another provider takes the thread only with clearly more room, so a near tie keeps work on the starter's plan.
  const best = [...options].sort((a, b) => b.spare - a.spare)[0]!
  // Unknown room where the thread starts counts as even, so only a provider with known room to spare takes it.
  const baseline = !own ? -Infinity : own.spare === UNKNOWN_SPARE ? 0 : own.spare
  const moved = balance || (own && own.spare === -Infinity) ? best.spare > baseline + 10 : false
  const chosen = moved || !own ? best : own
  const effort = chosen.model.efforts.includes(EFFORT[size]) ? EFFORT[size] : chosen.model.defaultEffort
  return { model: chosen.model, effort, size, why: chosen === own ? 'size' : 'room' }
}
