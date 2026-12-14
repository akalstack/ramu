// What agents' work cost: tokens by day, model and login, valued at each model's public API price, beside what API keys
// were really billed and what subscriptions cost. The host adds up its own turns; devices add hosts together and
// draw the page. Every figure that rests on a missing price or count says so rather than counting it as zero.
import type { AgentProvider } from './types'

/** A model's public API price, in US dollars per million tokens. */
export interface TokenPrice {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

/**
 * What a model call Ramu made for its own work was for: drafting a title or commit message, answering an aside,
 * reviewing, keeping memory. Agents' turns have none.
 */
export const OWN_WORK_PURPOSES = [
  'title',
  'commit',
  'pull-request',
  'branch-name',
  'aside',
  'suggestion',
  'review',
  'learning',
  'memory',
  'tool-review',
  'theme',
  'page',
  'routing',
  'brief',
  'other',
] as const
export type OwnWorkPurpose = (typeof OWN_WORK_PURPOSES)[number]

/** What each purpose is called on the Usage page; English, translated where it is shown. */
export const OWN_WORK_LABELS: Record<OwnWorkPurpose, string> = {
  title: 'Thread titles',
  commit: 'Commit messages',
  'pull-request': 'Pull request drafts',
  'branch-name': 'Branch names',
  aside: 'Asides',
  suggestion: 'Next-message suggestions',
  review: 'Change reviews',
  learning: 'Learning reviews',
  memory: 'Memory cleanup',
  'tool-review': 'Tool reviews',
  theme: 'Theme drafts',
  page: 'Page AI',
  routing: 'Project and model choices',
  brief: 'Morning brief',
  other: 'Other',
}

/** A stored or received purpose as one this build knows; anything else counts as other work. */
export function ownWorkPurpose(value: unknown): OwnWorkPurpose {
  return (OWN_WORK_PURPOSES as readonly unknown[]).includes(value) ? (value as OwnWorkPurpose) : 'other'
}

/** One host's finished turns for one day, provider, model and login. */
export interface CostRow {
  /** Local day, YYYY-MM-DD. */
  day: string
  provider: AgentProvider
  /** The model id the turns ran on; empty when the provider's default was used and not named. */
  model: string
  accountId: string
  /** The login pays per token through an API key (or a provider such as OpenCode that bills its own routes). */
  billed: boolean
  turns: number
  /** Everything read, cached or not. */
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** Turns that reported no token counts. */
  untokened: number
  /** What the provider reported the turns cost, when it did. */
  reportedUsd: number | null
  /** The turns at the model's API price; null when neither a price nor a reported cost is known. */
  estimatedUsd: number | null
  /** Set when the calls were Ramu's own work rather than agents' turns; hosts that do not count it never set it. */
  purpose?: OwnWorkPurpose
  /**
   * The turns were saved before Ramu recorded cache reads and writes, so their input counts what was read from and
   * written to the cache in a share no one knows. Hosts that do not tell never set it.
   */
  unsplit?: boolean
}

/** A login that did work in the period, with the plan it is on. */
export interface CostLogin {
  provider: AgentProvider
  accountId: string
  billed: boolean
  /** The plan as the provider reports it (`max_20x`, `plus`, `Google AI Pro`), when known. */
  plan: string | null
  /** An e-mail address or the name the person gave the login, when known. */
  name?: string
}

export interface CostReport {
  /** The first local day counted, as a timestamp. */
  since: number
  days: number
  rows: CostRow[]
  logins: CostLogin[]
}

/** The longest period a report covers. */
export const MAX_COST_DAYS = 90

/** What a turn's tokens cost at a price: cached reads and writes at their own rates, the rest of the input at full. */
export function tokenCost(
  tokens: { input: number; output: number; cacheRead?: number; cacheWrite?: number },
  price: TokenPrice,
): number {
  const cacheRead = tokens.cacheRead ?? 0
  const cacheWrite = tokens.cacheWrite ?? 0
  const fresh = Math.max(0, tokens.input - cacheRead - cacheWrite)
  return (
    (fresh * price.input +
      cacheRead * (price.cacheRead ?? price.input) +
      cacheWrite * (price.cacheWrite ?? price.input) +
      tokens.output * price.output) /
    1e6
  )
}

/** A thread's work in tokens and money, for an agent to read in one line. */
export interface WorkUsage {
  /** Every token read or written: new input, cache writes, cache reads and output. */
  tokens: number
  /** New input, neither read from nor written to the cache. */
  fresh: number
  cacheRead: number
  cacheWrite: number
  output: number
  /** At API prices, or what the provider reported; null when some turn had neither. */
  usd: number | null
}

/** Adds up stored turns, each valued at its model's price or else at the cost its provider reported. */
export function workUsage(
  rows: readonly {
    model: string
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    reportedUsd: number | null
  }[],
  price: (model: string) => TokenPrice | null,
): WorkUsage {
  const usage: WorkUsage = { tokens: 0, fresh: 0, cacheRead: 0, cacheWrite: 0, output: 0, usd: 0 }
  for (const row of rows) {
    usage.cacheRead += row.cacheRead
    usage.cacheWrite += row.cacheWrite
    usage.fresh += Math.max(0, row.input - row.cacheRead - row.cacheWrite)
    usage.output += row.output
    const known = row.model ? price(row.model) : null
    const usd = known ? tokenCost(row, known) : row.reportedUsd
    usage.usd = usage.usd === null || usd === null ? null : usage.usd + usd
  }
  usage.tokens = usage.fresh + usage.cacheRead + usage.cacheWrite + usage.output
  return usage
}

/** Tokens in a short form an agent reads at a glance: 840k, 1.2M. */
export function compactTokens(tokens: number): string {
  return tokens >= 1_000_000
    ? `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
    : tokens >= 1000
      ? `${Math.round(tokens / 1000)}k`
      : String(tokens)
}

/**
 * "312k tokens, 92% cached, $0.39": the share read from the cache is what makes a large count cheap, so it stands
 * beside the count. The cost is left out when it is unknown.
 */
export function usageWords(usage: WorkUsage): string {
  const input = usage.fresh + usage.cacheRead + usage.cacheWrite
  const parts = [`${compactTokens(usage.tokens)} tokens`]
  if (input > 0 && usage.cacheRead > 0) parts.push(`${Math.round((usage.cacheRead / input) * 100)}% cached`)
  if (usage.usd !== null) parts.push(usdWords(usage.usd))
  return parts.join(', ')
}

/** Dollars in cents, with a cost too small to show in cents kept above zero: $0.42, <$0.01. */
export const usdWords = (usd: number): string => (usd > 0 && usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`)

/** What one thread's finished turns used, for the quiet line in its header. */
export interface ThreadCost {
  /** Everything read, cached or not, and written. */
  tokens: number
  /** At API prices, or as reported; null when some of its turns have neither a price nor a reported cost. */
  usd: number | null
  /**
   * The money is what the work would have cost at API prices, not a bill: a subscription paid for some of it, or no
   * provider reported what it charged.
   */
  estimated: boolean
}

/** Adds a thread's rows of the cost report into one figure; null when its turns reported no tokens. */
export function threadCost(report: CostReport): ThreadCost | null {
  let tokens = 0
  let usd: number | null = 0
  let estimated = false
  for (const row of report.rows) {
    tokens += row.input + row.output
    usd = usd === null || row.estimatedUsd === null ? null : usd + row.estimatedUsd
    if (!row.billed || row.estimatedUsd !== row.reportedUsd) estimated = true
  }
  return tokens > 0 ? { tokens, usd, estimated } : null
}

/** An English line and its values, for each device to translate. */
export interface ThreadCostWords {
  /** "$0.42 · 1.2M tokens", with "est." after an estimated cost. */
  line: { key: string; values: Record<string, string> }
  /** Says where the money figure comes from, for the line's tooltip or the screen reader. */
  hint: string
}

/**
 * The quiet "$0.42 est. · 1.2M tokens" a thread shows, and what the figure rests on. `local` gives the amount in the
 * device's currency ("Rp 6.900"), or null to keep dollars.
 */
export function threadCostWords(cost: ThreadCost, local?: (usd: number) => string | null): ThreadCostWords {
  const tokens = compactTokens(cost.tokens)
  if (cost.usd === null)
    return { line: { key: '{0} tokens', values: { 0: tokens } }, hint: 'No published price for some of its models' }
  const values = { 0: local?.(cost.usd) ?? usdWords(cost.usd), 1: tokens }
  return cost.estimated
    ? { line: { key: '{0} est. · {1} tokens', values }, hint: 'Estimated at API prices from this thread’s tokens' }
    : { line: { key: '{0} · {1} tokens', values }, hint: 'Reported by the provider' }
}

const planKey = (plan: string) =>
  plan
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')

/**
 * Monthly list prices in US dollars of the plans providers report, by provider and plan, at monthly billing (annual
 * billing is cheaper). Claude's Max 20x is now called Ultra; both spellings are listed. A plan not here has no price,
 * so no saving is shown for it.
 *
 * Claude Team is priced per seat, and each seat type has its own price and usage limit. Checked 2026-12-13 on
 * https://claude.com/pricing/team and https://support.claude.com/en/articles/9266767-what-is-the-team-plan:
 * - Standard: $25/seat/month monthly, $20 annual. Includes Claude Code, at 1.25x Pro's per-session usage.
 * - Premium: $125/seat/month monthly, $100 annual. Includes Claude Code, at 6.25x Pro's per-session usage.
 * - 2 to 150 seats. Both seat types have a 5-hour session limit and a weekly limit.
 * A Team login whose seat type is not known (`team`) is priced as Standard, the cheaper and more common seat.
 * Enterprise has no price here: self-serve seats are $20/month and all usage is billed at API rates on top.
 *
 * The other providers were checked 2026-12-13 on their official pricing pages:
 * - Codex (https://learn.chatgpt.com/docs/pricing, https://openai.com/business/chatgpt-pricing/): Go $8, Plus $20,
 *   Pro $100/$200/$500 (the plan string does not tell the tiers apart, so Pro stays at $200), Business Standard
 *   $25/user monthly. ChatGPT reports a Business workspace as `team`, its old name.
 * - Cursor, now Grok Build (https://docs.grok.com/x-subscription/pricing): Plus $8, Premium $30, Super $100,
 *   Ultra $200. The legacy Cursor Pro $20 and Pro+ $60 stay for subscribers who kept them
 *   (https://docs.grok.com/build/agents-window/account/pricing/legacy-cursor-plans).
 * - Antigravity (https://gemini.google/us/subscriptions/): Google AI Plus $4.99, Pro $19.99, Ultra 5x $99.99 and
 *   Ultra 20x $199.99. A login that reports plain "Google AI Ultra" is on the former single Ultra plan, which became
 *   the 20x tier.
 */
const PLAN_PRICES: Partial<Record<AgentProvider, Record<string, number>>> = {
  'claude-code': {
    pro: 20,
    max: 100,
    max_5x: 100,
    max_20x: 200,
    ultra: 200,
    team: 25,
    team_standard: 25,
    team_premium: 125,
  },
  codex: { go: 8, plus: 20, pro: 200, business: 25, team: 25 },
  cursor: { plus: 8, premium: 30, super: 100, ultra: 200, pro: 20, pro_plus: 60 },
  antigravity: {
    google_ai_plus: 4.99,
    google_ai_pro: 19.99,
    google_ai_ultra: 199.99,
    google_ai_ultra_5x: 99.99,
    google_ai_ultra_20x: 199.99,
  },
}

/** A plan's monthly price in US dollars, or null when it is not known. */
export function planMonthlyPrice(provider: AgentProvider, plan: string | null | undefined): number | null {
  if (!plan) return null
  return PLAN_PRICES[provider]?.[planKey(plan)] ?? null
}

/**
 * A Claude Team or ChatGPT Business login whose seat type the account did not tell is priced as a Standard seat, so
 * the plan's line says so: a Premium seat costs more.
 */
export const assumesStandardSeat = (provider: AgentProvider, plan: string | null | undefined): boolean =>
  !!plan &&
  ((provider === 'claude-code' && planKey(plan) === 'team') ||
    (provider === 'codex' && ['team', 'business'].includes(planKey(plan))))

/** One provider's share of a single day's cost and turns. */
export interface ProviderDayCost {
  provider: AgentProvider
  /** What API keys (or billed routes) were billed for this provider on this day. */
  billedUsd: number
  /** Plan work at API prices for this provider on this day (excluding billed rows, matching CostDay.estimatedUsd). */
  estimatedUsd: number
  /** Total plotted amount for this provider on this day (`billedUsd + estimatedUsd`). */
  totalUsd: number
  turns: number
}

export interface CostDay {
  day: string
  billedUsd: number
  estimatedUsd: number
  turns: number
  /** Each provider active on this day, ordered consistently with `CostSummary.providers` (largest period share first). */
  providers: ProviderDayCost[]
}

/** One provider's share across the filtered period, matching what the daily chart plots. */
export interface ProviderCost {
  provider: AgentProvider
  billedUsd: number
  /** Plan work at API prices (excluding billed rows, matching CostDay.estimatedUsd). */
  estimatedUsd: number
  /** Total plotted across the period (`billedUsd + estimatedUsd`). */
  totalUsd: number
  turns: number
  tokens: number
}

/** Distinct chart colors per provider for dark and light surfaces, keeping status amber and error red clear. */
const PROVIDER_CHART_COLORS: Record<AgentProvider, readonly [dark: string, light: string]> = {
  'claude-code': ['#d97757', '#c8613f'],
  codex: ['#3eb88a', '#1f8a63'],
  opencode: ['#a48bff', '#7358db'],
  cursor: ['#9a9aa6', '#6e6e7a'],
  antigravity: ['#5b9bff', '#2b6fe0'],
}
const PROVIDER_ORDER = Object.keys(PROVIDER_CHART_COLORS) as AgentProvider[]

/** Chart color for a provider on dark or light surfaces, with a neutral fallback for unfamiliar providers. */
export function providerChartColor(provider: AgentProvider, dark: boolean): string {
  const pair = PROVIDER_CHART_COLORS[provider]
  return pair ? pair[dark ? 0 : 1] : dark ? '#8a8a96' : '#666670'
}

/** The latest day with any activity, falling back to the last day in the range so the readout starts with real data. */
export function defaultSelectedDay(days: readonly CostDay[]): number {
  for (let index = days.length - 1; index >= 0; index--) {
    const day = days[index]!
    if (day.turns > 0 || day.billedUsd + day.estimatedUsd > 0) return index
  }
  return Math.max(0, days.length - 1)
}

export interface PlanValue {
  provider: AgentProvider
  accountId: string
  plan: string
  name?: string
  /** The first and last local day the plan is counted for, YYYY-MM-DD: from its first work in the period to its end. */
  from: string
  to: string
  /** The plan's price for those days, from its monthly price. */
  planUsd: number
  monthlyUsd: number
  /** The login's work at API prices in the period. */
  valueUsd: number
  /** Value minus the plan's price; negative when it has not paid for itself. */
  savedUsd: number
}

/** A subscription login whose plan has no known price, so its work counts in the value but in no plan's saving. */
export interface UnpricedPlan {
  provider: AgentProvider
  accountId: string
  /** The plan as the provider reports it (`team`, `free`); null when it did not say. */
  plan: string | null
  name?: string
  /** The login's work at API prices in the period. */
  valueUsd: number
}

export interface ModelCost {
  provider: AgentProvider
  model: string
  turns: number
  tokens: number
  estimatedUsd: number
  billedUsd: number
  /** Turns whose cost could not be estimated. */
  unpriced: number
  /** The kinds of login the model ran on. */
  logins: { billed: boolean; plan: string | null }[]
}

/** A share of the work: its calls, tokens and value at API prices. */
export interface WorkCost {
  turns: number
  tokens: number
  estimatedUsd: number
}

export interface CostSummary {
  days: CostDay[]
  /** Each provider active in the filtered period, largest total first. */
  providers: ProviderCost[]
  /** All work at API prices. */
  estimatedUsd: number
  /** What API keys were billed. */
  billedUsd: number
  /** What the subscriptions with a known price cost for the period. */
  plansUsd: number
  /** Subscription work at API prices minus what those plans cost, for plans with a known price. */
  savedUsd: number
  plans: PlanValue[]
  /** Subscription work that no plan with a known price covers, the most valuable first. */
  unpricedPlans: UnpricedPlan[]
  models: ModelCost[]
  /**
   * `input` is new input, neither read from nor written to the cache; `unsplit` is the whole input of turns saved before
   * their cache share was recorded, which is mostly cache reads but cannot be told apart.
   */
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; unsplit: number }
  turns: number
  /** Turns no price or reported cost could value. */
  unpriced: number
  untokened: number
  /** Agents' turns. */
  agents: WorkCost
  /** Calls Ramu made for its own work, with each purpose's share, the costliest first. */
  own: WorkCost & { purposes: (WorkCost & { purpose: OwnWorkPurpose })[] }
}

const loginKey = (provider: string, accountId: string) => `${provider}:${accountId}`

/**
 * Which login a host's account is, across hosts: the same e-mail signed in on several hosts is one login with one plan,
 * though each host gave it its own id. Without an e-mail the host's id stands.
 */
function loginIdentity(login: { accountId: string; name?: string } | undefined, accountId: string): string {
  const email = login?.name?.includes('@') ? login.name.trim().toLowerCase() : null
  return email ? `@${email}` : accountId
}

/** Each of a report's logins by the id it has on its host, keyed to the login it is across hosts. */
function identities(report: CostReport): Map<string, string> {
  const byHostId = new Map(report.logins.map((login) => [loginKey(login.provider, login.accountId), login]))
  const out = new Map<string, string>()
  const add = (provider: AgentProvider, accountId: string) => {
    const key = loginKey(provider, accountId)
    if (!out.has(key)) out.set(key, loginIdentity(byHostId.get(key), accountId))
  }
  for (const login of report.logins) add(login.provider, login.accountId)
  for (const row of report.rows) add(row.provider, row.accountId)
  return out
}

/** Every local day from `since` for `days` days, so a quiet day shows as zero rather than missing. */
function dayList(since: number, days: number): string[] {
  const out: string[] = []
  const at = new Date(since)
  for (let i = 0; i < days; i++) {
    out.push(
      `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`,
    )
    at.setDate(at.getDate() + 1)
  }
  return out
}

/** The page's figures from one or more hosts' reports over the same period. */
export function costSummary(reports: readonly CostReport[]): CostSummary {
  const first = reports[0]
  const days = new Map<string, CostDay>(
    (first ? dayList(first.since, first.days) : []).map((day) => [
      day,
      { day, billedUsd: 0, estimatedUsd: 0, turns: 0, providers: [] },
    ]),
  )
  const dayProviders = new Map<string, Map<AgentProvider, ProviderDayCost>>()
  const providers = new Map<AgentProvider, ProviderCost>()
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, unsplit: 0 }
  const models = new Map<string, ModelCost>()
  const loginValue = new Map<string, { provider: AgentProvider; accountId: string; usd: number }>()
  /** Each plan login's first day of work in the period. */
  const loginStart = new Map<string, string>()
  const logins = new Map<string, CostLogin>()
  const agents: WorkCost = { turns: 0, tokens: 0, estimatedUsd: 0 }
  const own: WorkCost = { turns: 0, tokens: 0, estimatedUsd: 0 }
  const purposes = new Map<OwnWorkPurpose, WorkCost & { purpose: OwnWorkPurpose }>()
  let estimatedUsd = 0,
    billedUsd = 0,
    turns = 0,
    unpriced = 0,
    untokened = 0
  for (const report of reports) {
    const identity = identities(report)
    const accountOf = (provider: AgentProvider, accountId: string) =>
      identity.get(loginKey(provider, accountId)) ?? accountId
    for (const login of report.logins) {
      const accountId = accountOf(login.provider, login.accountId)
      const key = loginKey(login.provider, accountId)
      const held = logins.get(key)
      // A host that knows the plan or name fills in what another host left out.
      logins.set(key, {
        ...login,
        accountId,
        plan: login.plan ?? held?.plan ?? null,
        ...((login.name ?? held?.name) ? { name: login.name ?? held?.name } : {}),
      })
    }
    for (const row of report.rows) {
      const accountId = accountOf(row.provider, row.accountId)
      const billed = row.billed ? (row.reportedUsd ?? row.estimatedUsd ?? 0) : 0
      const estimate = row.estimatedUsd ?? 0
      const planEstimate = row.billed ? 0 : estimate
      const plotted = billed + planEstimate
      const day = days.get(row.day) ?? { day: row.day, billedUsd: 0, estimatedUsd: 0, turns: 0, providers: [] }
      day.billedUsd += billed
      // Billed work is shown as billed; only plan work is the lighter estimate above it.
      day.estimatedUsd += planEstimate
      day.turns += row.turns
      days.set(row.day, day)
      let byProvider = dayProviders.get(row.day)
      if (!byProvider) {
        byProvider = new Map()
        dayProviders.set(row.day, byProvider)
      }
      const providerDay = byProvider.get(row.provider) ?? {
        provider: row.provider,
        billedUsd: 0,
        estimatedUsd: 0,
        totalUsd: 0,
        turns: 0,
      }
      providerDay.billedUsd += billed
      providerDay.estimatedUsd += planEstimate
      providerDay.totalUsd += plotted
      providerDay.turns += row.turns
      byProvider.set(row.provider, providerDay)
      const providerTotal = providers.get(row.provider) ?? {
        provider: row.provider,
        billedUsd: 0,
        estimatedUsd: 0,
        totalUsd: 0,
        turns: 0,
        tokens: 0,
      }
      providerTotal.billedUsd += billed
      providerTotal.estimatedUsd += planEstimate
      providerTotal.totalUsd += plotted
      providerTotal.turns += row.turns
      providerTotal.tokens += row.input + row.output
      providers.set(row.provider, providerTotal)
      estimatedUsd += estimate
      billedUsd += billed
      turns += row.turns
      untokened += row.untokened
      if (row.estimatedUsd === null) unpriced += row.turns
      if (row.unsplit) tokens.unsplit += row.input
      else tokens.input += Math.max(0, row.input - row.cacheRead - row.cacheWrite)
      tokens.output += row.output
      tokens.cacheRead += row.cacheRead
      tokens.cacheWrite += row.cacheWrite
      if (!row.billed) {
        const key = loginKey(row.provider, accountId)
        const value = loginValue.get(key) ?? { provider: row.provider, accountId, usd: 0 }
        loginValue.set(key, { ...value, usd: value.usd + estimate })
        const start = loginStart.get(key)
        if (!start || row.day < start) loginStart.set(key, row.day)
      }
      const modelKey = `${row.provider}:${row.model}`
      const model = models.get(modelKey) ?? {
        provider: row.provider,
        model: row.model,
        turns: 0,
        tokens: 0,
        estimatedUsd: 0,
        billedUsd: 0,
        unpriced: 0,
        logins: [],
      }
      model.turns += row.turns
      model.tokens += row.input + row.output
      model.estimatedUsd += estimate
      model.billedUsd += billed
      if (row.estimatedUsd === null) model.unpriced += row.turns
      const plan = row.billed ? null : (logins.get(loginKey(row.provider, accountId))?.plan ?? null)
      if (!model.logins.some((login) => login.billed === row.billed && login.plan === plan))
        model.logins.push({ billed: row.billed, plan })
      models.set(modelKey, model)
      const share = (work: WorkCost) => {
        work.turns += row.turns
        work.tokens += row.input + row.output
        work.estimatedUsd += estimate
      }
      if (row.purpose) {
        const purpose = ownWorkPurpose(row.purpose)
        const entry = purposes.get(purpose) ?? { purpose, turns: 0, tokens: 0, estimatedUsd: 0 }
        share(own)
        share(entry)
        purposes.set(purpose, entry)
      } else share(agents)
    }
  }
  const periodDays = first ? dayList(first.since, first.days) : []
  const periodEnd = periodDays.at(-1) ?? ''
  const plans: PlanValue[] = []
  const unpricedPlans: UnpricedPlan[] = []
  for (const [key, { provider, accountId, usd: valueUsd }] of loginValue) {
    const login = logins.get(key)
    if (login?.billed) continue
    const monthlyUsd = planMonthlyPrice(provider, login?.plan)
    if (!login?.plan || monthlyUsd === null) {
      // Without a price the work cannot be weighed against its plan, but it is still part of the value shown.
      if (valueUsd > 0)
        unpricedPlans.push({
          provider,
          accountId,
          plan: login?.plan ?? null,
          ...(login?.name ? { name: login.name } : {}),
          valueUsd,
        })
      continue
    }
    // A plan first used partway through the period is counted from that day, not for days before it was in use.
    const from = loginStart.get(key) ?? periodDays[0] ?? ''
    const days = Math.max(1, periodDays.filter((day) => day >= from).length)
    const planUsd = (monthlyUsd * days) / 30
    plans.push({
      provider: login.provider,
      accountId: login.accountId,
      plan: login.plan,
      ...(login.name ? { name: login.name } : {}),
      from,
      to: periodEnd || from,
      planUsd,
      monthlyUsd,
      valueUsd,
      savedUsd: valueUsd - planUsd,
    })
  }
  plans.sort((a, b) => b.valueUsd - a.valueUsd)
  unpricedPlans.sort((a, b) => b.valueUsd - a.valueUsd)
  const providerOrder = (provider: AgentProvider) => {
    const index = PROVIDER_ORDER.indexOf(provider)
    return index === -1 ? PROVIDER_ORDER.length : index
  }
  const sortedProviders = [...providers.values()]
    .filter((entry) => entry.totalUsd > 0 || entry.turns > 0)
    .sort(
      (a, b) => b.totalUsd - a.totalUsd || b.turns - a.turns || providerOrder(a.provider) - providerOrder(b.provider),
    )
  const providerRank = new Map(sortedProviders.map((entry, index) => [entry.provider, index]))
  const sortedDays = [...days.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((day) => ({
      ...day,
      providers: [...(dayProviders.get(day.day)?.values() ?? [])]
        .filter((entry) => entry.totalUsd > 0 || entry.turns > 0)
        .sort(
          (a, b) =>
            (providerRank.get(a.provider) ?? sortedProviders.length) -
            (providerRank.get(b.provider) ?? sortedProviders.length),
        ),
    }))
  const plansUsd = plans.reduce((sum, plan) => sum + plan.planUsd, 0)
  return {
    days: sortedDays,
    providers: sortedProviders,
    estimatedUsd,
    billedUsd,
    plansUsd,
    savedUsd: plans.reduce((sum, plan) => sum + plan.valueUsd, 0) - plansUsd,
    plans,
    unpricedPlans,
    models: [...models.values()].sort((a, b) => b.estimatedUsd - a.estimatedUsd || b.tokens - a.tokens),
    tokens,
    turns,
    unpriced,
    untokened,
    agents,
    own: {
      ...own,
      purposes: [...purposes.values()].sort((a, b) => b.estimatedUsd - a.estimatedUsd || b.tokens - a.tokens),
    },
  }
}

/** Two local days, YYYY-MM-DD, as a short range such as "Nov 28 – Dec 4"; one day when they are the same. */
export function dayRange(from: string, to: string, locale: string): string {
  const format = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  const date = (day: string) => {
    const [year, month, date] = day.split('-').map(Number)
    return format.format(new Date(year!, (month ?? 1) - 1, date ?? 1))
  }
  return from === to ? date(from) : `${date(from)} – ${date(to)}`
}

/** Which work the page counts: everything, one provider's logins, or one login. */
export interface CostFilter {
  provider: AgentProvider | null
  /** One login of `provider`, as costAccounts names it across hosts; null counts all of its logins. */
  accountId: string | null
}

export const ALL_COSTS: CostFilter = { provider: null, accountId: null }

/** The reports narrowed to a provider or one of its logins, so totals, plans and tokens add up only that work. */
export function filterCostReports(reports: readonly CostReport[], filter: CostFilter): CostReport[] {
  if (!filter.provider) return [...reports]
  return reports.map((report) => {
    const identity = identities(report)
    const keep = (entry: { provider: AgentProvider; accountId: string }) =>
      entry.provider === filter.provider &&
      (filter.accountId === null ||
        (identity.get(loginKey(entry.provider, entry.accountId)) ?? entry.accountId) === filter.accountId)
    return { ...report, rows: report.rows.filter(keep), logins: report.logins.filter(keep) }
  })
}

/** A login that did work in the period, with how many turns, for choosing which work to show. */
export interface CostAccount extends CostLogin {
  turns: number
}

/**
 * Every login that did work in the reports, once each across hosts (the same e-mail on several hosts is one): by
 * provider, then the busiest first. Its accountId is what a CostFilter names it by.
 */
export function costAccounts(reports: readonly CostReport[]): CostAccount[] {
  const accounts = new Map<string, CostAccount>()
  for (const report of reports) {
    const identity = identities(report)
    const accountOf = (provider: AgentProvider, accountId: string) =>
      identity.get(loginKey(provider, accountId)) ?? accountId
    for (const login of report.logins) {
      const accountId = accountOf(login.provider, login.accountId)
      const key = loginKey(login.provider, accountId)
      const held = accounts.get(key)
      accounts.set(key, {
        ...held,
        ...login,
        accountId,
        plan: login.plan ?? held?.plan ?? null,
        name: login.name ?? held?.name,
        turns: held?.turns ?? 0,
      })
    }
    for (const row of report.rows) {
      const accountId = accountOf(row.provider, row.accountId)
      const key = loginKey(row.provider, accountId)
      const held = accounts.get(key) ?? {
        provider: row.provider,
        accountId,
        billed: row.billed,
        plan: null,
        turns: 0,
      }
      accounts.set(key, { ...held, turns: held.turns + row.turns })
    }
  }
  return [...accounts.values()]
    .filter((account) => account.turns > 0)
    .sort((a, b) => a.provider.localeCompare(b.provider) || b.turns - a.turns)
}

/**
 * A model id as a readable name when no catalog names it: `claude-opus-5-5` reads "Claude Opus 5.5", `gpt-6-mini`
 * "GPT-6 Mini", and a route in front (`anthropic/…`) is dropped.
 */
export function modelTitle(id: string): string {
  const parts = id
    .replace(/^.*\//, '')
    .replace(/\[[^\]]*\]$/, '')
    .split(/[-_\s]+/)
    .filter(Boolean)
  let out = ''
  parts.forEach((part, index) => {
    const number = /^\d+$/.test(part)
    const previous = parts[index - 1] ?? ''
    const word = /^gpt$/i.test(part) ? 'GPT' : number ? part : part.charAt(0).toUpperCase() + part.slice(1)
    if (!index) out = word
    else if (number && /^\d+$/.test(previous)) out += `.${word}`
    else if (number && /^gpt$/i.test(previous)) out += `-${word}`
    else out += ` ${word}`
  })
  return out || id
}

/** What one US dollar is worth in each currency on a day, by ISO code; USD itself is 1. */
export interface ExchangeRates {
  date: string
  rates: Record<string, number>
}

/** The currency most places use, by region code, for the default; anything else starts in US dollars. */
const REGION_CURRENCY: Record<string, string> = {
  ID: 'IDR',
  US: 'USD',
  GB: 'GBP',
  JP: 'JPY',
  SG: 'SGD',
  MY: 'MYR',
  AU: 'AUD',
  NZ: 'NZD',
  IN: 'INR',
  CN: 'CNY',
  HK: 'HKD',
  KR: 'KRW',
  TH: 'THB',
  PH: 'PHP',
  BR: 'BRL',
  CA: 'CAD',
  MX: 'MXN',
  CH: 'CHF',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  PL: 'PLN',
  CZ: 'CZK',
  HU: 'HUF',
  TR: 'TRY',
  ZA: 'ZAR',
  IL: 'ILS',
  RO: 'RON',
}
const EURO = [
  'AT',
  'BE',
  'CY',
  'DE',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PT',
  'SI',
  'SK',
]

/**
 * The currency to show beside US dollars for a locale such as `id-ID` or `en-GB`: its region's, or Rupiah for
 * Indonesian without a region, else US dollars (which shows no second figure).
 */
export function localCurrency(locale: string): string {
  const parts = locale.replace('_', '-').split('-')
  const region = parts
    .slice(1)
    .find((part) => /^[A-Za-z]{2}$/.test(part))
    ?.toUpperCase()
  if (region) return EURO.includes(region) ? 'EUR' : (REGION_CURRENCY[region] ?? 'USD')
  return parts[0]?.toLowerCase() === 'id' ? 'IDR' : 'USD'
}

/** A dollar amount in another currency, or null when there is no rate for it. */
export function convertUsd(usd: number, currency: string, rates: ExchangeRates | null): number | null {
  if (currency === 'USD') return usd
  const rate = rates?.rates[currency]
  return rate ? usd * rate : null
}

/** Where each device keeps the currency it shows costs in; none kept means the region's. */
export const CURRENCY_KEY = 'cost-currency'

/** Where each device keeps whether threads show what they cost; nothing kept means they do. */
export const THREAD_COST_KEY = 'thread-cost'

/** The stored value of a device that hid the cost line on threads. */
export const THREAD_COST_HIDDEN = 'hidden'

/** Reads a saved choice: threads show their cost unless this device hid it. The Cost page shows costs either way. */
export const threadCostShown = (saved: string | null | undefined): boolean => saved !== THREAD_COST_HIDDEN

/** Every currency a region can default to, US dollars first, for a choice that need not wait for a host's rates. */
export const CURRENCY_CODES: readonly string[] = [
  'USD',
  ...[...new Set([...Object.values(REGION_CURRENCY), 'EUR'])].filter((code) => code !== 'USD').sort(),
]

/** The currency a device shows: the one chosen on it, else its region's. */
export const chosenCurrency = (stored: string | null | undefined, locale: string): string =>
  stored && /^[A-Z]{3}$/.test(stored) ? stored : localCurrency(locale)

/**
 * Money in a currency: rupiah, yen and the like without cents worth showing, and large amounts short; dollars keep
 * their cents below a thousand, or always when `small`.
 */
export const formatMoney = (value: number, currency: string, locale: string, small = false): string =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: currency !== 'USD' || (!small && Math.abs(value) >= 1000) ? 0 : 2,
    ...(currency !== 'USD' && Math.abs(value) >= 100_000 ? { notation: 'compact' as const } : {}),
  }).format(value)

/** A dollar amount in the device's currency, or null when that is dollars or has no rate today. */
export function localMoney(usd: number, currency: string, rates: ExchangeRates | null, locale: string): string | null {
  if (currency === 'USD') return null
  const value = convertUsd(usd, currency, rates)
  return value === null ? null : formatMoney(value, currency, locale)
}
