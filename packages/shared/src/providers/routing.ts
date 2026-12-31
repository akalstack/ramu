import type {
  AgentModel,
  AgentProvider,
  AgentSettings,
  FallbackStep,
  ProviderCatalog,
  ReasoningEffort,
  SwitchThreshold,
  UsageReading,
} from '../types'
import {
  providerEnabled,
  providerName,
  providerAccountOrder,
  usableAccountId,
  type AccountLogin,
  type ProviderConfiguration,
} from './providers'
import type { LimitChoice } from '../chat/startLimit'
import { usageAppliesTo } from '@ramu/shared/providers/usageScope'
import { usageLeftPercent } from '@ramu/shared/usage/presentation'

// One place decides where a chat or sub-agent continues when a provider's plan is nearly used up.
// The main process uses it to switch before sending; the composer chip uses it to show where the next message will go.

/** A reading with no reset time is trusted this long; providers only report while they run. */
/** Whether a model has a faster tier to offer beside Standard: Codex's priority tier or Claude's fast mode. */
export function offersFast(model: Pick<AgentModel, 'serviceTiers'> | undefined): boolean {
  return !!model?.serviceTiers?.some((tier) => tier === 'fast' || tier === 'priority')
}

/** Providers whose threads show the Standard and Fast choice: Codex and Claude. */
export function choosesSpeed(provider: AgentProvider, model: Pick<AgentModel, 'serviceTiers'> | undefined): boolean {
  return (provider === 'codex' || provider === 'claude-code') && offersFast(model)
}

export const READING_TTL_MS = 15 * 60_000
const EFFORT_ORDER: ReasoningEffort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']

export const stepKey = (step: { provider: AgentProvider; model: string }) => `${step.provider}:${step.model}`

/** The order used when none is configured: Claude Code, then Codex, each on its default model and effort. */
export function defaultOrder(catalogs: ProviderCatalog[]): FallbackStep[] {
  return (['claude-code', 'codex'] as const).map((provider) => {
    const model = catalogs.find((catalog) => catalog.provider === provider)?.models.find((entry) => entry.isDefault)
    return {
      id: `default-${provider}`,
      provider,
      model: model?.id ?? '',
      effort: model?.defaultEffort ?? null,
      serviceTier: 'standard',
    }
  })
}

/** Usage only goes down when a window resets, so a reading stays true until then. Without a reset time it ages out. */
export function readingCounts(reading: UsageReading, now: number): boolean {
  if (reading.resetsAt) return reading.resetsAt > now
  return now - reading.updatedAt < READING_TTL_MS
}

/** The fullest window that applies to this provider and model, or undefined when nothing is known. */
export function peakFor(
  usage: UsageReading[],
  provider: AgentProvider,
  model: string,
  now = Date.now(),
): UsageReading | undefined {
  return usage
    .filter((reading) => reading.provider === provider && usageAppliesTo(reading, model) && readingCounts(reading, now))
    .sort(
      (a, b) => (b.status === 'limited' ? 1 : 0) - (a.status === 'limited' ? 1 : 0) || b.usedPercent - a.usedPercent,
    )[0]
}

/**
 * The fullest current window of the one login a thread would use on `provider`: `accountId` when given (the thread's
 * own), else the chosen login, moved on to the next that is on when it is off. Another login's limit says nothing about
 * this one, and a reading that has lapsed counts for none.
 */
export function loginPeak(
  usage: UsageReading[],
  provider: AgentProvider,
  accountId: string | undefined,
  configuration: ProviderConfiguration | undefined,
  now = Date.now(),
): UsageReading | undefined {
  return loginReadings(usage, provider, accountId, configuration, now).sort(
    (a, b) => (b.status === 'limited' ? 1 : 0) - (a.status === 'limited' ? 1 : 0) || b.usedPercent - a.usedPercent,
  )[0]
}

/** Every current window of that one login, whatever models each covers. */
export function loginReadings(
  usage: UsageReading[],
  provider: AgentProvider,
  accountId: string | undefined,
  configuration: ProviderConfiguration | undefined,
  now = Date.now(),
): UsageReading[] {
  const login = usableAccountId(configuration, provider, accountId ?? configuration?.[provider]?.accountId) ?? 'default'
  return usage.filter(
    (reading) =>
      reading.provider === provider && (reading.accountId ?? 'default') === login && readingCounts(reading, now),
  )
}

/** From here a window is worth a warning, before the limit itself is reached. */
const WARN_AT = 80

export const nearLimit = (reading: Pick<UsageReading, 'usedPercent' | 'status'>): boolean =>
  reading.status === 'limited' || reading.usedPercent >= WARN_AT

/** The readings a thread's own login counts against, with every other provider's left in for comparing routes. */
export function ownReadings(
  usage: UsageReading[],
  settings: Pick<AgentSettings, 'provider' | 'accountId'>,
  configuration: ProviderConfiguration | undefined,
): UsageReading[] {
  const accountId = settings.accountId ?? providerAccountOrder(configuration, settings.provider)[0] ?? 'default'
  return usage.filter(
    (reading) => reading.provider !== settings.provider || (reading.accountId ?? 'default') === accountId,
  )
}

/** The fullest window of a thread's own login that applies to the model it uses. */
export function ownPeak(
  usage: UsageReading[],
  settings: Pick<AgentSettings, 'provider' | 'model' | 'accountId'>,
  configuration: ProviderConfiguration | undefined,
  catalogs: ProviderCatalog[],
  now = Date.now(),
): UsageReading | undefined {
  const { provider } = settings
  const model = resolveStep({ id: '', provider, model: settings.model, effort: null }, catalogs)?.model
  return peakFor(ownReadings(usage, settings, configuration), provider, model ?? settings.model, now)
}

export function isOver(reading: UsageReading | undefined, switchAt: SwitchThreshold): boolean {
  return !!reading && (reading.status === 'limited' || (switchAt !== null && reading.usedPercent >= switchAt))
}

export function nearestEffort(wanted: ReasoningEffort | null, model: AgentModel): ReasoningEffort | null {
  if (!model.efforts.length) return null
  if (!wanted) return model.defaultEffort
  if (model.efforts.includes(wanted)) return wanted
  const at = EFFORT_ORDER.indexOf(wanted)
  return (
    [...model.efforts].sort(
      (a, b) =>
        Math.abs(EFFORT_ORDER.indexOf(a) - at) - Math.abs(EFFORT_ORDER.indexOf(b) - at) ||
        EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b),
    )[0] ?? model.defaultEffort
  )
}

/** Fills in the default model and maps the effort onto what the model supports; null when the model is not available. */
export function resolveStep(step: FallbackStep, catalogs: ProviderCatalog[]): FallbackStep | null {
  const models = catalogs.find((catalog) => catalog.provider === step.provider)?.models ?? []
  const model =
    models.find((entry) => (step.model ? entry.id === step.model : entry.isDefault)) ??
    (step.model ? undefined : models[0])
  if (!model) return null
  const fast = offersFast(model)
  return {
    ...step,
    model: model.id,
    effort: nearestEffort(step.effort, model),
    serviceTier: fast ? (step.serviceTier ?? 'standard') : 'standard',
  }
}

/**
 * The subscription login a thread uses on each provider: the only one a usage limit may bring it back to. A login billed
 * per use is never kept, since those may take over at any time.
 */
export type ThreadLogins = Partial<Record<AgentProvider, string>>

/**
 * The logins kept after one change of a thread's settings. The first login seen on a provider is kept; only a change the
 * person made (or one that followed from it, such as turning a login off) replaces it, never a usage limit's move.
 */
export function keepLogins(
  kept: ThreadLogins,
  change: {
    previous?: Pick<AgentSettings, 'provider' | 'accountId'>
    settings: Pick<AgentSettings, 'provider' | 'accountId'>
    limitMove?: boolean
  },
  apiKeyLogins: ReadonlySet<string>,
): ThreadLogins {
  const logins = { ...kept }
  const keep = ({ provider, accountId }: Pick<AgentSettings, 'provider' | 'accountId'>, replace: boolean) => {
    if (apiKeyLogins.has(accountKey(provider, accountId))) return
    if (replace || !logins[provider]) logins[provider] = accountId || 'default'
  }
  const { previous, settings, limitMove } = change
  if (previous) keep(previous, false)
  keep(
    settings,
    !limitMove &&
      !!previous &&
      accountKey(previous.provider, previous.accountId) !== accountKey(settings.provider, settings.accountId),
  )
  return logins
}

export interface RouteContext {
  usage: UsageReading[]
  catalogs: ProviderCatalog[]
  switchAt: SwitchThreshold
  now?: number
  /** Steps already used for this chat, as `provider:model`. */
  attempted?: ReadonlySet<string>
  /** All enabled logins and their readings, before considering a different model. */
  accounts?: { configuration: ProviderConfiguration; usage: UsageReading[] }
  attemptedAccounts?: ReadonlySet<string>
  /** Logins that run on an API key, as `provider:account`; see `nextAccount`. */
  apiKeyLogins?: ReadonlySet<string>
  /** Logins known to be signed out, as `provider:account`; a row naming one is skipped. */
  signedOut?: ReadonlySet<string>
  /** Providers whose runtime is proven incompatible on this host: never an automatic destination, and not a usage limit. */
  blocked?: ReadonlySet<AgentProvider>
  /** The login the chat runs on now; a step on the same provider stays on it unless another login runs on an API key. */
  from?: { provider: AgentProvider; accountId?: string; model?: string }
  /** The thread's own login on each provider it has used. */
  logins?: ThreadLogins
}

/** A step to move to. `pinned`: its row of the fallback order names the login. */
export type RouteStep = FallbackStep & { pinned?: true }

/** `provider:model@account`: what counts as tried for a row that names its login. */
export const rowKey = (step: FallbackStep) => `${stepKey(step)}@${step.accountId || 'default'}`

/** The keys to add to `attempted` for a step that was tried or refused. */
export const triedKeys = (step: RouteStep): string[] => (step.pinned ? [rowKey(step)] : [stepKey(step), rowKey(step)])

/** Whether rows of the order name logins of `provider`; Ramu then moves only between the listed ones. */
export const namesLogins = (order: FallbackStep[], provider: AgentProvider): boolean =>
  order.some((step) => step.provider === provider && !!step.accountId)

/**
 * The subscription logins a step on `provider` may take without the person choosing. A thread staying on its provider
 * keeps its login (and, from a login billed per use, may go back to its own). One coming from another provider goes back
 * only to the login it used there, even when that one is off or at its limit; a provider it has never used starts on the
 * first login.
 */
function ownLogins(provider: AgentProvider, context: RouteContext): ReadonlySet<string> {
  const order = providerAccountOrder(context.accounts?.configuration, provider)
  const kept = context.logins?.[provider]
  if (context.from?.provider !== provider) return new Set([kept ?? order[0]!])
  const current = context.from.accountId || order[0]!
  return new Set(kept && context.apiKeyLogins?.has(accountKey(provider, current)) ? [current, kept] : [current])
}

/**
 * The logins a step on `provider` may start on: the thread's own and any that runs on an API key. Moving to another
 * subscription because one is limited works around the plan's limit; see `nextAccount`.
 */
function automaticAccounts(provider: AgentProvider, context: RouteContext): string[] {
  const own = ownLogins(provider, context)
  return providerAccountOrder(context.accounts?.configuration, provider).filter((id) => {
    const key = accountKey(provider, id)
    return !context.signedOut?.has(key) && (own.has(id) || context.apiKeyLogins?.has(key))
  })
}

/** What a row of the fallback order can do now. */
export type FallbackRowState =
  | { state: 'ready'; step: RouteStep }
  /** `until` is when it has room again, null when unknown; `near` while only the switching percentage is passed. */
  | { state: 'limited'; until: number | null; near?: true }
  /** `current` is the model and login the thread already runs on; `unavailable` a model this host cannot run. */
  | { state: 'current' | 'signed-out' | 'off' | 'subscription' | 'unavailable' }

/** The windows of these readings that keep a model from being switched to: when the last of them resets. */
function limitedState(readings: UsageReading[], step: FallbackStep, context: RouteContext, now: number) {
  const over = readings.filter((reading) => {
    const peak = peakFor([reading], step.provider, step.model, now)
    return isOver(peak, context.switchAt)
  })
  const resets = over.map((reading) => reading.resetsAt ?? null)
  const until = resets.length && !resets.includes(null) ? Math.max(...(resets as number[])) : null
  const near = over.length > 0 && !over.some((reading) => reading.status === 'limited' || reading.usedPercent >= 100)
  return { state: 'limited' as const, until, ...(near ? { near: true as const } : {}) }
}

/** Whether a row of the fallback order can take over now, and why not: the one check behind every automatic switch. */
export function fallbackRowState(entry: FallbackStep, context: RouteContext): FallbackRowState {
  const now = context.now ?? Date.now()
  const configuration = context.accounts?.configuration
  if (configuration && !providerEnabled(configuration, entry.provider)) return { state: 'off' }
  const step = resolveStep(entry, context.catalogs)
  if (!step || context.blocked?.has(step.provider)) return { state: 'unavailable' }
  const from = context.from?.provider === step.provider ? context.from : undefined
  const ownModel =
    !!from &&
    resolveStep({ id: '', provider: from.provider, model: from.model ?? '', effort: null }, context.catalogs)?.model ===
      step.model
  const readingsOf = (accountId: string) =>
    (context.accounts?.usage ?? context.usage).filter((reading) => (reading.accountId ?? 'default') === accountId)
  const over = (readings: UsageReading[]) => isOver(peakFor(readings, step.provider, step.model, now), context.switchAt)

  if (step.accountId) {
    const account = step.accountId
    const key = accountKey(step.provider, account)
    // Turned off or removed since the row was saved.
    if (configuration && !providerAccountOrder(configuration, step.provider).includes(account)) return { state: 'off' }
    if (context.signedOut?.has(key)) return { state: 'signed-out' }
    // A row is a choice of order, not leave to work around a limit: another subscription stays the person's to pick
    // (see `nextAccount`), so only the login a model would start on anyway, or one billed per use, is taken.
    if (!ownLogins(step.provider, context).has(account) && !context.apiKeyLogins?.has(key))
      return { state: 'subscription' }
    if (ownModel && account === (from.accountId || providerAccountOrder(configuration, step.provider)[0]))
      return { state: 'current' }
    const readings = readingsOf(account)
    if (context.attempted?.has(rowKey(step)) || over(readings)) return limitedState(readings, step, context, now)
    return { state: 'ready', step: { ...step, pinned: true } }
  }

  if (!context.accounts) {
    if (context.attempted?.has(stepKey(step)))
      return ownModel ? { state: 'current' } : limitedState(context.usage, step, context, now)
    return over(context.usage) ? limitedState(context.usage, step, context, now) : { state: 'ready', step }
  }
  if (ownModel && context.attempted?.has(stepKey(step))) return { state: 'current' }
  const logins = automaticAccounts(step.provider, context)
  if (!logins.length) {
    const signedOut = (id: string) => !!context.signedOut?.has(accountKey(step.provider, id))
    // Its own login is off or removed and the rest are subscriptions, or every one that could take over is signed out.
    return [...ownLogins(step.provider, context)].some(signedOut) ||
      providerAccountOrder(configuration, step.provider).every(signedOut)
      ? { state: 'signed-out' }
      : { state: 'subscription' }
  }
  const accountId = context.attempted?.has(stepKey(step)) ? undefined : logins.find((login) => !over(readingsOf(login)))
  if (accountId) return { state: 'ready', step: { ...step, accountId } }
  // The first login to have room again takes it.
  const limits = logins.map((login) => limitedState(readingsOf(login), step, context, now))
  return limits.sort((a, b) => (a.until ?? Infinity) - (b.until ?? Infinity))[0]!
}

/** The first chain entry that is available, not tried yet and under the threshold. */
export function nextStep(chain: FallbackStep[], context: RouteContext): RouteStep | null {
  for (const entry of chain) {
    const row = fallbackRowState(entry, context)
    if (row.state === 'ready') return row.step
  }
  return null
}

/**
 * Why no fallback takes over from a model at its limit. `empty`: the order lists no other model. `refused`: a row had
 * room but could not carry the conversation. `not-allowed`: only providers the person keeps started threads off.
 * `asks-only`: it answers someone who may only ask, whom only its own provider can be held to.
 * `mixed`: each row is out for a reason of its own.
 */
export type NoFallbackReason =
  | 'wait'
  | 'stop'
  | 'empty'
  | 'limited'
  | 'refused'
  | 'subscription'
  | 'signed-out'
  | 'off'
  | 'unavailable'
  | 'not-allowed'
  | 'asks-only'
  | 'mixed'

/** What the rows come to together: null while one can take over. */
export function noFallbackOf(rows: readonly Pick<FallbackRowState, 'state'>[]): NoFallbackReason | null {
  const states = new Set(rows.map((row) => row.state))
  if (states.has('ready')) return null
  if (states.has('limited')) return 'limited'
  states.delete('current')
  const [only, ...rest] = [...states] as ('signed-out' | 'off' | 'subscription' | 'unavailable')[]
  return only ? (rest.length ? 'mixed' : only) : 'empty'
}

/** The usage reading that requires switching models. */
export interface RouteDecision {
  step: RouteStep
  reason: string
  peak: UsageReading
}

export function windowName(reading: UsageReading): string {
  const base =
    reading.window === 'five_hour'
      ? '5-hour'
      : reading.window === 'monthly'
        ? 'monthly'
        : reading.window === 'quota'
          ? 'quota'
          : 'weekly'
  return reading.scope ? `${reading.scope} ${base}` : base
}

export function limitReason(provider: AgentProvider, peak: UsageReading): string {
  const reset = peak.resetsAt
    ? ` (resets ${new Date(peak.resetsAt).toLocaleString(undefined, peak.resetsAt - Date.now() > 20 * 3600_000 ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })})`
    : ''
  const left = usageLeftPercent(peak) ?? Math.round(100 - peak.usedPercent)
  return `${providerName(provider)}'s ${windowName(peak)} limit ${peak.status === 'limited' ? 'was reached' : `had ${left}% left`}${reset}`
}

/** Switch only when the current model reaches the usage threshold and another entry has room. */
export function planRoute(
  settings: Pick<AgentSettings, 'provider' | 'model' | 'autoFallback'> &
    Partial<Pick<AgentSettings, 'accountId' | 'effort' | 'serviceTier'>>,
  order: FallbackStep[],
  context: RouteContext,
): RouteDecision | null {
  if (!settings.autoFallback) return null
  // An empty model means the provider's default: look up which model that is, so model-specific windows and attempts match.
  const model =
    resolveStep({ id: '', provider: settings.provider, model: settings.model, effort: null }, context.catalogs)
      ?.model ?? settings.model
  const current = stepKey({ provider: settings.provider, model })
  const attempted = new Set(context.attempted ?? [])
  attempted.add(stepKey(settings))
  attempted.add(current)
  const accountId =
    settings.accountId ??
    (context.accounts ? providerAccountOrder(context.accounts.configuration, settings.provider)[0] : undefined) ??
    'default'
  const usage = context.accounts
    ? context.accounts.usage.filter((reading) => (reading.accountId ?? 'default') === accountId)
    : context.usage
  const peak = peakFor(usage, settings.provider, model, context.now)
  if (peak && isOver(peak, context.switchAt)) {
    if (context.accounts && !namesLogins(order, settings.provider)) {
      const next = nextAccount(
        { ...settings, accountId },
        providerAccountOrder(context.accounts.configuration, settings.provider),
        { ...context, usage: context.accounts.usage, attempted: context.attemptedAccounts },
      )
      if (next)
        return {
          step: {
            id: '',
            provider: settings.provider,
            model,
            effort: settings.effort ?? null,
            serviceTier: settings.serviceTier,
            accountId: next,
          },
          peak,
          reason: limitReason(settings.provider, peak),
        }
    }
    const step = nextStep(order, { ...context, attempted, from: { provider: settings.provider, accountId, model } })
    return step ? { step, peak, reason: limitReason(settings.provider, peak) } : null
  }
  return null
}

/** `provider:model` for a chat's settings, with the provider's default model filled in. */
export function settingsKey(settings: Pick<AgentSettings, 'provider' | 'model'>, catalogs: ProviderCatalog[]): string {
  return stepKey({
    provider: settings.provider,
    model:
      resolveStep({ id: '', provider: settings.provider, model: settings.model, effort: null }, catalogs)?.model ??
      settings.model,
  })
}

export const accountKey = (provider: AgentProvider, accountId: string | undefined) =>
  `${provider}:${accountId || 'default'}`

/**
 * The next login of the same provider to continue on: the first of `accounts` that runs on an API key, is not the
 * chat's own, not tried yet and under the threshold. `usage` holds readings for every account; an account with no reading is assumed to have room.
 */
export function nextAccount(
  settings: Pick<AgentSettings, 'provider' | 'model' | 'accountId'>,
  accounts: string[],
  context: {
    usage: UsageReading[]
    catalogs: ProviderCatalog[]
    switchAt: SwitchThreshold
    now?: number
    attempted?: ReadonlySet<string>
    blocked?: ReadonlySet<AgentProvider>
    apiKeyLogins?: ReadonlySet<string>
    signedOut?: ReadonlySet<string>
  },
): string | null {
  if (context.blocked?.has(settings.provider)) return null
  const model =
    resolveStep({ id: '', provider: settings.provider, model: settings.model, effort: null }, context.catalogs)
      ?.model ?? settings.model
  const current = settings.accountId || 'default'
  for (const account of accounts) {
    if (account === current || context.attempted?.has(accountKey(settings.provider, account))) continue
    // Moving on to another subscription when one runs out works around the plan's limit, which provider terms forbid
    // (Anthropic's limits assume ordinary individual use; OpenAI's terms bar circumventing rate limits). A login billed
    // per use through an API key may take over; the person can still pick any login themselves.
    if (!context.apiKeyLogins?.has(accountKey(settings.provider, account))) continue
    if (context.signedOut?.has(accountKey(settings.provider, account))) continue
    const readings = context.usage.filter((reading) => (reading.accountId ?? 'default') === account)
    if (isOver(peakFor(readings, settings.provider, model, context.now), context.switchAt)) continue
    return account
  }
  return null
}

/**
 * The best place for the person to continue on in one press at a limit: the first row of the fallback order that has
 * room. Unlike a switch Ramu makes itself, it may be another subscription login, so a client only offers it. A row for
 * the thread's own provider that names no login stands for the thread's own model on another login, and a login billed
 * per use comes first, as it does in `planRoute`. `prefer` is a login of the thread's provider to offer before others.
 */
export function limitChoice(
  settings: Pick<AgentSettings, 'provider' | 'model' | 'effort' | 'accountId' | 'serviceTier'>,
  order: FallbackStep[],
  context: RouteContext & Required<Pick<RouteContext, 'accounts'>>,
  prefer?: string,
): LimitChoice | null {
  const now = context.now ?? Date.now()
  const { configuration, usage } = context.accounts
  const { provider } = settings
  const model =
    resolveStep({ id: '', provider, model: settings.model, effort: null }, context.catalogs)?.model ?? settings.model
  const own = settings.accountId ?? providerAccountOrder(configuration, provider)[0] ?? 'default'
  const billed = (accountId: string) => !!context.apiKeyLogins?.has(accountKey(provider, accountId))
  const hasRoom = (on: AgentProvider, runs: string, accountId: string) =>
    providerEnabled(configuration, on) &&
    !context.blocked?.has(on) &&
    providerAccountOrder(configuration, on).includes(accountId) &&
    !context.signedOut?.has(accountKey(on, accountId)) &&
    !(on === provider && accountId === own && runs === model) &&
    !isOver(
      peakFor(
        usage.filter((reading) => (reading.accountId ?? 'default') === accountId),
        on,
        runs,
        now,
      ),
      context.switchAt,
    )
  const ownModel = (logins: string[]): LimitChoice | null => {
    const accountId = logins.find(
      (id) => id !== own && !context.attemptedAccounts?.has(accountKey(provider, id)) && hasRoom(provider, model, id),
    )
    if (!accountId) return null
    const serviceTier = settings.serviceTier ?? 'standard'
    return { provider, model: settings.model, effort: settings.effort, serviceTier, accountId }
  }
  const logins = [...new Set([...(prefer ? [prefer] : []), ...providerAccountOrder(configuration, provider)])]
  if (!namesLogins(order, provider)) {
    const takesOver = ownModel(logins.filter(billed))
    if (takesOver) return takesOver
  }
  for (const entry of order) {
    const step = resolveStep(entry, context.catalogs)
    if (!step) continue
    const tried = !!context.attempted?.has(step.accountId ? rowKey(step) : stepKey(step))
    const candidates = step.accountId
      ? [step.accountId]
      : step.provider === provider
        ? [own]
        : providerAccountOrder(configuration, step.provider)
    const accountId = tried ? undefined : candidates.find((id) => hasRoom(step.provider, step.model, id))
    if (accountId)
      return {
        provider: step.provider,
        model: step.model,
        effort: step.effort,
        serviceTier: step.serviceTier ?? 'standard',
        accountId,
      }
    const another = step.provider === provider && !step.accountId ? ownModel(logins) : null
    if (another) return another
  }
  return ownModel(logins)
}

/**
 * Picker rows with those at their limit last: within each provider, and a provider with nothing left after the others.
 * The order is otherwise kept.
 */
export function limitedLast<T extends { provider: AgentProvider }>(
  rows: readonly T[],
  limited: (row: T) => boolean,
): T[] {
  const groups = new Map<AgentProvider, { room: T[]; out: T[] }>()
  for (const row of rows) {
    const group = groups.get(row.provider) ?? { room: [], out: [] }
    groups.set(row.provider, group)
    group[limited(row) ? 'out' : 'room'].push(row)
  }
  return [...groups.values()]
    .sort((a, b) => Number(!a.room.length) - Number(!b.room.length))
    .flatMap(({ room, out }) => [...room, ...out])
}

/** What each row of the order can do now, for the settings that edit it; the same checks as a switch makes. */
export function fallbackRowStates(
  order: readonly FallbackStep[],
  {
    logins,
    configuration,
    ...context
  }: Pick<RouteContext, 'usage' | 'catalogs' | 'switchAt' | 'now'> & {
    configuration: ProviderConfiguration | undefined
    /** Each provider's logins as the host last read them. */
    logins: Readonly<Record<string, Readonly<Record<string, AccountLogin>>>>
  },
): FallbackRowState[] {
  const having = (has: (login: AccountLogin) => boolean | undefined) =>
    new Set(
      Object.entries(logins).flatMap(([provider, own]) =>
        Object.entries(own).flatMap(([id, login]) => (has(login) ? [`${provider}:${id}`] : [])),
      ),
    )
  const known: RouteContext = {
    ...context,
    accounts: { configuration: configuration ?? {}, usage: context.usage },
    apiKeyLogins: having((login) => login.apiKey),
    signedOut: having((login) => login.signedOut),
  }
  return order.map((entry) => fallbackRowState(entry, known))
}
