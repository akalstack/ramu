import type { AgentProvider, ModelStep, ProviderCatalog, UsageReading } from '../types'
import { usageHit } from '@ramu/shared/usage/limits'
import type { CompatibilityResult } from './compatibility'

export const AGENT_PROVIDERS = ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'] as const
export const providerName = (provider: AgentProvider): string =>
  ({ 'claude-code': 'Claude', codex: 'Codex', opencode: 'OpenCode', cursor: 'Grok Build', antigravity: 'Antigravity' })[
    provider
  ]
/** What a search for this provider matches: its name, and its id, which people also type (`cursor` for Grok Build). */
export const providerSearchText = (provider: AgentProvider): string => `${providerName(provider)} ${provider}`
export const isAcpProvider = (provider: AgentProvider): provider is 'cursor' | 'antigravity' | 'opencode' =>
  provider === 'cursor' || provider === 'antigravity' || provider === 'opencode'

export interface ProviderAccount {
  id: string
  /** Optional label; without one the account is named by its sign-in email. */
  name?: string
  /** Off hides the account from pickers and stops new chats from using it. Absent means on. */ enabled?: boolean
}
export interface ProviderSignIn {
  signedIn: boolean
  detail?: string
  /** The login's email when the CLI reports it; names the account when it has no label. */
  email?: string
  /**
   * The provider's own id for the person signed in (Claude's account UUID, the ChatGPT user id), when it keeps one: the
   * same on every host, so one login is recognised across hosts even where a CLI reports no email.
   */
  accountKey?: string
  /** The plan the login is on as the provider reports it now (`pro`, `max`, `plus`, a tier name), read at every check. */
  plan?: string
  /**
   * This login's plan runs only the provider's automatic model in Ramu. The provider does not say which plan that is, so
   * none is named.
   */
  autoModelOnly?: boolean
  /** The other way this login connects, when it does not use the provider's usual one. */
  method?: LoginMethod
  /** Where the provider offers a bigger plan, when it says. */
  upgradeUrl?: string
  /** The login uses an API key (billed per use) rather than a subscription. */
  apiKey?: boolean
}
export type ProviderConfiguration = Partial<
  Record<
    AgentProvider,
    {
      binary: string
      accounts?: ProviderAccount[]
      accountId?: string
      /** Account IDs, `default` included, in the order the person arranged: new threads start on the first enabled one. */
      accountOrder?: string[]
      /** Off stops the default (system) login from being used. At least one login stays on. Absent means on. */
      defaultAccountEnabled?: boolean
      /** The default login was taken off the list; it is off as well, and is listed again when the person adds it back. */
      defaultAccountRemoved?: boolean
      /** The name the person gave the default login. Added logins keep theirs in `accounts[].name`. */
      defaultAccountName?: string
      autoUpdate?: boolean
      /** Off hides the provider everywhere and stops Ramu from starting it. Absent means on. */ enabled?: boolean
    }
  >
>
export const providerEnabled = (config: ProviderConfiguration | undefined, provider: AgentProvider): boolean =>
  config?.[provider]?.enabled !== false
/** Only expose isolated account profiles for CLIs with a supported credential directory. */
export const supportsProviderAccounts = (_provider: AgentProvider) => true
export interface ProviderStatus {
  /** Adapter integration support; runtime MCP negotiation and desktop readiness are checked separately. */
  browser?: import('../browser').ProviderBrowserCapability
  provider: AgentProvider
  /** Empty for a provider whose runtime ships inside Ramu. */
  binary: string
  installed: boolean
  /** The runtime ships inside Ramu: there is nothing to install, update or point at, only a sign-in. */
  bundled?: true
  version: string | null
  latestVersion: string | null
  updateAvailable: boolean
  /** A newer release still inside its waiting period, and when it will be offered; `latestVersion` is what is offered. */
  waitingVersion?: string
  waitingUntil?: string
  checkedAt: string | null
  error?: string
  versionError?: string
  docsUrl: string
  installCommand: string | null
  updateCommand: string | null
  setupCommand: string | null
  setupNote: string
  downloadUrl?: string
  loginCommand?: string | null
  accountsSupported?: boolean
  updating?: boolean
  updateError?: string
  enabled: boolean
  /** Whether the CLI already has a login, per account ID ('default' is the system profile). Absent when it was not checked. */
  signIn?: Record<string, ProviderSignIn>
  /** Runtime compatibility for this host, apart from install, sign-in and update state. */
  compatibility?: CompatibilityResult
  /** The newer release's compatibility under the same policy, present only when an update is available and a rule covers it. */
  updateCompatibility?: CompatibilityResult
}

/** Providers whose runtime ships inside Ramu, for screens that draw before the host's `bundled` answer is in. */
export const providerShipsWithRamu = (provider: AgentProvider) => provider === 'cursor'

/** Agents installed, turned on and not known to be signed out: the ones a new thread can start on. */
export const connectedCount = (
  statuses: readonly Pick<ProviderStatus, 'enabled' | 'installed' | 'bundled' | 'signIn'>[],
) =>
  // A bundled runtime is always installed, so on its own that says nothing about whether the person uses it.
  statuses.filter(
    (status) => status.enabled && status.installed && (status.signIn?.default?.signedIn ?? !status.bundled),
  ).length

/**
 * The enabled logins of a provider, in order. The order the person arranged (`accountOrder`) decides; logins missing from
 * it follow in the order they were added, with the default login ahead of them. Without an arrangement the selected
 * account goes first. The order alone moves nothing at a limit: see `nextAccount`.
 */
export function providerAccountOrder(config: ProviderConfiguration | undefined, provider: AgentProvider): string[] {
  const entry = config?.[provider]
  const primary = entry?.accountId || 'default'
  if (!supportsProviderAccounts(provider)) return [primary]
  const enabled = (entry?.accounts ?? []).filter((account) => account.enabled !== false).map((account) => account.id)
  const arranged = entry?.accountOrder ?? []
  const all = arranged.length ? [...arranged, 'default', ...enabled] : [primary, 'default', ...enabled]
  const usable = [...new Set(all)].filter((id) =>
    id === 'default' ? defaultAccountEnabled(config, provider) : enabled.includes(id),
  )
  return usable.length ? usable : ['default']
}

/**
 * The login a thread on `accountId` should run on now: that login while it is on, else the first login still on, so
 * turning off or removing a login moves its threads instead of stopping them. Null when no login is on.
 */
export function usableAccountId(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  accountId: string | undefined,
): string | null {
  const current = accountId || 'default'
  const entry = config?.[provider]
  const on = (id: string) =>
    id === 'default'
      ? defaultAccountEnabled(config, provider)
      : !!entry?.accounts?.some((account) => account.id === id && account.enabled !== false)
  if (on(current)) return current
  return providerAccountOrder(config, provider).find(on) ?? null
}

/**
 * The login a new thread starts on: the one its settings name while it is on, else the provider's selected login,
 * which need not be the first in the order. A started thread records any login but the default one, so its settings
 * name none only when it runs on the default login.
 */
export function startingAccountId(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  accountId: string | undefined,
): string {
  return usableAccountId(config, provider, accountId ?? config?.[provider]?.accountId) ?? 'default'
}

export const defaultAccountEnabled = (config: ProviderConfiguration | undefined, provider: AgentProvider): boolean =>
  config?.[provider]?.defaultAccountEnabled !== false

/**
 * Plan usage worth showing: readings of logins that are on and not known to be signed out. A turned-off provider or
 * login, a removed one, or a login that is signed out can fetch no fresh usage, so its readings would only look stale.
 * `signedOut` holds `provider:account` keys.
 */
export function shownPlanReadings<T extends { provider: AgentProvider; accountId?: string | undefined }>(
  readings: readonly T[],
  config: ProviderConfiguration | undefined,
  signedOut: ReadonlySet<string> = new Set(),
): T[] {
  return readings.filter((reading) => {
    const id = reading.accountId ?? 'default'
    return (
      providerEnabled(config, reading.provider) &&
      providerAccountRows(config, reading.provider).includes(id) &&
      isLoginEnabled(config, reading.provider, id) &&
      !signedOut.has(`${reading.provider}:${id}`)
    )
  })
}

/** Every login in the order they are tried, disabled ones included, for the arrangement list. */
export function providerAccountRows(config: ProviderConfiguration | undefined, provider: AgentProvider): string[] {
  const entry = config?.[provider]
  const known = [
    // Removed only while another login is there to use; a provider is never left with an empty list.
    ...(entry?.defaultAccountRemoved && entry.defaultAccountEnabled === false && entry.accounts?.length
      ? []
      : ['default']),
    ...(entry?.accounts ?? []).map((account) => account.id),
  ]
  return [...new Set([...(entry?.accountOrder ?? []), ...providerAccountOrder(config, provider), ...known])].filter(
    (id) => known.includes(id),
  )
}

/** One change to a provider's logins, as the desktop and the phone make it. */
export type LoginChange =
  | { kind: 'add'; id: string }
  | { kind: 'toggle'; id: string; enabled: boolean }
  | { kind: 'remove'; id: string }
  | { kind: 'move'; id: string; by: -1 | 1 }
  | { kind: 'order'; order: string[] }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'restore-default' }

/**
 * A provider's logins after one change: their list, the order they are tried in, the default login's state, and the
 * first one on as the login new threads use. The default login is the CLI's own and cannot be deleted, so removing it
 * turns it off and takes it off the list until it is added back.
 */
export function changeLogins(config: ProviderConfiguration | undefined, provider: AgentProvider, change: LoginChange) {
  const entry = config?.[provider]
  let order = providerAccountRows(config, provider)
  let accounts = entry?.accounts ?? []
  let defaultOn = entry?.defaultAccountEnabled !== false
  let defaultRemoved = !defaultOn && !!entry?.defaultAccountRemoved
  let defaultName = accountCustomName(config, provider, 'default')
  if (change.kind === 'add') {
    // A new login goes last, so the one in use now stays first.
    if (!accounts.some((account) => account.id === change.id)) {
      accounts = [...accounts, { id: change.id }]
      order = [...order, change.id]
    }
  } else if (change.kind === 'toggle') {
    if (change.id === 'default') defaultOn = change.enabled
    else
      accounts = accounts.map((account) =>
        account.id === change.id ? { ...account, enabled: change.enabled } : account,
      )
  } else if (change.kind === 'remove') {
    order = order.filter((id) => id !== change.id)
    if (change.id === 'default') [defaultOn, defaultRemoved] = [false, true]
    else accounts = accounts.filter((account) => account.id !== change.id)
  } else if (change.kind === 'move') {
    const from = order.indexOf(change.id)
    const to = from + change.by
    if (from >= 0 && to >= 0 && to < order.length) {
      order = [...order]
      ;[order[from], order[to]] = [order[to]!, order[from]!]
    }
  } else if (change.kind === 'order') {
    // Only logins the list holds, each once; one left out keeps its place at the end.
    const known = new Set(order)
    const given = [...new Set(change.order)].filter((id) => known.has(id))
    order = [...given, ...order.filter((id) => !given.includes(id))]
  } else if (change.kind === 'rename') {
    const name = cleanAccountName(change.name)
    if (change.id === 'default') defaultName = name || undefined
    accounts = accounts.map((account) => {
      if (account.id !== change.id) return account
      const { name: _old, ...rest } = account
      return name ? { ...rest, name } : rest
    })
  } else {
    order = [...order.filter((id) => id !== 'default'), 'default']
    ;[defaultOn, defaultRemoved] = [true, false]
  }
  return {
    accounts,
    accountOrder: order,
    defaultAccountEnabled: defaultOn,
    defaultAccountRemoved: defaultRemoved,
    defaultAccountName: defaultName,
    accountId:
      order.find((id) => (id === 'default' ? defaultOn : accounts.some((a) => a.id === id && a.enabled !== false))) ??
      'default',
  }
}

/** Whether a login is the only one on, so it can be neither turned off nor removed: a provider keeps one login on. */
export function onlyLoginOn(config: ProviderConfiguration | undefined, provider: AgentProvider, id: string) {
  const entry = config?.[provider]
  const on = (login: string) =>
    login === 'default'
      ? entry?.defaultAccountEnabled !== false
      : !!entry?.accounts?.some((account) => account.id === login && account.enabled !== false)
  const rows = providerAccountRows(config, provider)
  return on(id) && rows.filter(on).length <= 1
}

/** The longest name a login can be given. */
export const ACCOUNT_NAME_MAX = 40

/** A name as typed, ready to store: one line, trimmed, no longer than the limit. Empty clears the name. */
export const cleanAccountName = (name: string) =>
  [...name.replace(/\s+/g, ' ').trim()].slice(0, ACCOUNT_NAME_MAX).join('').trim()

/** The name the person gave a login, if any. It is only how Ramu shows the login; the sign-in is unchanged. */
export function accountCustomName(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  id: string,
): string | undefined {
  const entry = config?.[provider]
  const name = id === 'default' ? entry?.defaultAccountName : entry?.accounts?.find((a) => a.id === id)?.name
  return name?.trim() || undefined
}

/** The label if one was given, else the login's email, else a position-based name. */
export function accountDisplayName(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  id: string,
  email?: string,
): { name: string; fallback?: 'default' | 'numbered'; number?: number } {
  const label = accountCustomName(config, provider, id)
  if (label) return { name: label }
  if (id === 'default') return { name: email ?? '', ...(email ? {} : { fallback: 'default' as const }) }
  const accounts = config?.[provider]?.accounts ?? []
  if (email) return { name: email }
  return { name: '', fallback: 'numbered', number: accounts.findIndex((account) => account.id === id) + 2 }
}

/** Another way to connect than the provider's usual one: Grok Build through its `grok` command instead of its SDK. */
export type LoginMethod = 'grok-command'
/** What a login reports about itself for naming it: its sign-in email, and whether it runs on an API key. */
export interface AccountLogin {
  email?: string
  /** The provider's own id for the person signed in, the same on every host (see ProviderSignIn.accountKey). */
  accountKey?: string
  apiKey?: boolean
  /** A check last found it signed out. Hosts that do not say leave it out. */
  signedOut?: true
}

/**
 * An email with all but its first letters hidden, `a•••@g•••.com`: enough to tell two logins apart on a shared screen
 * without showing whose they are.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at <= 0) return `${email.charAt(0)}•••`
  const domain = email.slice(at + 1)
  const dot = domain.lastIndexOf('.')
  const host = dot > 0 ? domain.slice(0, dot) : domain
  return `${email.charAt(0)}•••@${host.charAt(0)}•••${dot > 0 ? domain.slice(dot) : ''}`
}

/**
 * A login with no label or email to go by: the CLI's own sign-in is the main login, added ones are numbered after it,
 * and one that runs on an API key is called that.
 */
export function unnamedLogin(
  shown: { fallback?: 'default' | 'numbered'; number?: number },
  say: (text: string, values?: Record<string, string | number>) => string,
  apiKey = false,
): string {
  return shown.fallback === 'numbered'
    ? say(apiKey ? 'API key {0}' : 'Login {0}', { '0': shown.number ?? 0 })
    : say(apiKey ? 'API key' : 'Main login')
}

/**
 * A login as people read it: the label given to it, else its sign-in email, else "Main login" or "Login N", with
 * "API key" added for a login that runs on one. `reveal` false masks emails, for views that may be on a shared screen;
 * a name the person gave still shows, since they chose it to tell logins apart there. `say` is the app's translator.
 */
export function accountName(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  id: string,
  login: AccountLogin | undefined,
  say: (text: string, values?: Record<string, string | number>) => string,
  reveal = true,
): string {
  const number = (config?.[provider]?.accounts ?? []).findIndex((account) => account.id === id) + 2
  const shown =
    reveal || accountCustomName(config, provider, id)
      ? accountDisplayName(config, provider, id, login?.email)
      : login?.email
        ? { name: maskEmail(login.email) }
        : id === 'default'
          ? { name: '', fallback: 'default' as const }
          : { name: '', fallback: 'numbered' as const, number }
  if (!shown.name) return unnamedLogin(shown, say, login?.apiKey)
  return login?.apiKey ? `${shown.name} · ${say('API key')}` : shown.name
}

/**
 * Claude's plans by the names Anthropic sells them under: Max 5x is Max, Max 20x is now called Ultra, and a Team or
 * Enterprise login is named by its seat type. A bare `team` stays Team: Codex reports it for ChatGPT Business too.
 */
const PLAN_NAMES: Record<string, string> = {
  max_5x: 'Max',
  max_20x: 'Ultra',
  team_standard: 'Team Standard',
  team_premium: 'Team Premium',
  enterprise_standard: 'Enterprise Standard',
  enterprise_premium: 'Enterprise Premium',
}

/** A plan as people read it: the CLIs report `pro` or `max_20x`; tier names such as Antigravity's come titled already. */
export const planName = (plan: string) =>
  PLAN_NAMES[plan.trim().toLowerCase()] ??
  plan
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => (/^[a-z]/.test(word) ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ')

/** An effort level as people read it, in English: the same name in every picker. */
export const effortName = (effort: string | null | undefined): string =>
  effort === 'xhigh' ? 'Extra High' : effort ? effort.charAt(0).toUpperCase() + effort.slice(1) : ''

/** A model step as a picker lists it: the catalog's model name (or the provider's default) and its effort. */
export function modelStepLabel(
  step: Pick<ModelStep, 'provider' | 'model' | 'effort'> & { name?: string },
  catalogs: readonly ProviderCatalog[],
): string {
  const model = catalogs
    .flatMap((catalog) => catalog.models)
    .find((entry) => entry.provider === step.provider && (entry.id === step.model || (!step.model && entry.isDefault)))
  // A step keeps the name it was saved with, its effort included, while its model is not on the list.
  if (!model && step.model && step.name) return step.name
  const name = model?.name ?? (step.model || `${providerName(step.provider)} default`)
  return `${name} ${effortName(step.effort ?? model?.defaultEffort)}`.trim()
}

/**
 * Whose terms cover a provider's subscription sign-in, and where to read them. A login each for personal and work is
 * ordinary; stacking one person's own subscriptions to get around their limits is what these terms bar.
 */
export const SUBSCRIPTION_TERMS: Partial<Record<AgentProvider, { owner: string; url: string }>> = {
  'claude-code': { owner: 'Anthropic', url: 'https://www.anthropic.com/legal/consumer-terms' },
  codex: { owner: 'OpenAI', url: 'https://openai.com/policies/terms-of-use/' },
  cursor: { owner: 'Grok Build', url: 'https://cursor.com/terms-of-service' },
}

const englishLoginText = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''))

export const isLoginEnabled = (
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  id: string,
): boolean => {
  const entry = config?.[provider]
  return id === 'default'
    ? entry?.defaultAccountEnabled !== false
    : !!entry?.accounts?.some((account) => account.id === id && account.enabled !== false)
}

const loginInfoFor = (
  provider: AgentProvider,
  id: string,
  logins?: Readonly<Record<string, Record<string, AccountLogin>>>,
  apiKeyLogins?: ReadonlySet<string>,
): AccountLogin | undefined => {
  const base = logins?.[provider]?.[id]
  const apiKey = base?.apiKey || apiKeyLogins?.has(`${provider}:${id}`)
  if (!base && !apiKey) return undefined
  return { ...base, ...(apiKey ? { apiKey: true } : {}) }
}

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/

/**
 * A login as an agent reads it: the name the person gave it, else its place ("Main login", "Login 2", "API key"). Never
 * its email, masked or not, whatever the person's screens show; a name that holds an email gives way to the place.
 */
const agentLoginName = (
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  id: string,
  info: AccountLogin | undefined,
): string => {
  const custom = accountCustomName(config, provider, id)
  const login = info?.apiKey ? { apiKey: true } : undefined
  if (custom && !EMAIL.test(custom)) return accountName(config, provider, id, login, englishLoginText)
  const number = (config?.[provider]?.accounts ?? []).findIndex((account) => account.id === id) + 2
  return unnamedLogin(
    id === 'default' ? { fallback: 'default' } : { fallback: 'numbered', number },
    englishLoginText,
    info?.apiKey,
  )
}

/** An email in running text; not `git@host:path` or another address of a server, which an error is about. */
const EMAILS_IN_TEXT = /(?<![\w./+-])(?!git@)[\w.+'-]+@(?:[\w-]+\.)+[a-z]{2,}(?![\w/]|:\S)/gi

/** What a provider says of a failure ("Logged in as me@home.com"), as an agent reads it: without whose login it is. */
export const withoutEmails = (text: string): string => text.replace(EMAILS_IN_TEXT, '[email hidden]')

const matchesLogin = (
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  id: string,
  wanted: string,
  info: AccountLogin | undefined,
): boolean => {
  const custom = accountCustomName(config, provider, id)?.toLowerCase()
  if (custom === wanted) return true
  if (info?.email?.toLowerCase() === wanted) return true
  return [accountName(config, provider, id, info, englishLoginText), agentLoginName(config, provider, id, info)].some(
    (name) => name.toLowerCase() === wanted,
  )
}

/** The login `wanted` names, by its id before any name: two logins may share a name, and an enabled one comes first. */
const findLogin = (
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  wanted: string,
  options: {
    logins?: Readonly<Record<string, Record<string, AccountLogin>>>
    apiKeyLogins?: ReadonlySet<string>
  },
): string | undefined => {
  const rows = providerAccountRows(config, provider)
  const named = rows.filter((id) =>
    matchesLogin(config, provider, id, wanted, loginInfoFor(provider, id, options.logins, options.apiKeyLogins)),
  )
  return (
    rows.find((id) => id.toLowerCase() === wanted) ??
    named.find((id) => isLoginEnabled(config, provider, id)) ??
    named[0]
  )
}

export interface AgentLoginRoom {
  window: UsageReading['window']
  remainingPercent: number
  resetsAt?: string
  scope?: string
  atLimit?: true
}

export interface AgentLoginListing {
  id: string
  name: string
  /** The login the asking thread is on now. */
  current?: true
  default?: true
  apiKey?: true
  room?: AgentLoginRoom[]
}

/**
 * Enabled logins for `provider` as `agent_models` shows them: id, name (`agentLoginName`), whether it is the asking thread's
 * own (`current`), the default or an API key, and remaining usage room per current window when known.
 */
export function agentProviderLogins(
  provider: AgentProvider,
  config: ProviderConfiguration | undefined,
  readings: readonly UsageReading[] = [],
  options: {
    logins?: Readonly<Record<string, Record<string, AccountLogin>>>
    apiKeyLogins?: ReadonlySet<string>
    current?: string
    now?: number
  } = {},
): AgentLoginListing[] {
  if (!providerEnabled(config, provider)) return []
  const now = options.now ?? Date.now()
  const enabledIds = providerAccountRows(config, provider).filter((id) => isLoginEnabled(config, provider, id))
  const orderedIds = providerAccountOrder(config, provider).filter((id) => enabledIds.includes(id))
  const ids = orderedIds.length ? orderedIds : enabledIds
  const defaultId = usableAccountId(config, provider, config?.[provider]?.accountId)
  return ids.map((id) => {
    const info = loginInfoFor(provider, id, options.logins, options.apiKeyLogins)
    const name = agentLoginName(config, provider, id, info)
    const room = readings
      .filter(
        (reading) =>
          reading.provider === provider &&
          (reading.accountId ?? 'default') === id &&
          (!reading.resetsAt || reading.resetsAt > now),
      )
      .map((reading): AgentLoginRoom => ({
        window: reading.window,
        remainingPercent: Math.max(0, Math.round(100 - reading.usedPercent)),
        ...(reading.resetsAt ? { resetsAt: new Date(reading.resetsAt).toISOString() } : {}),
        ...(reading.scope ? { scope: reading.scope } : {}),
        ...(usageHit(reading, now) ? { atLimit: true as const } : {}),
      }))
    return {
      id,
      name,
      ...(id === options.current ? { current: true as const } : {}),
      ...(id === defaultId ? { default: true as const } : {}),
      ...(info?.apiKey ? { apiKey: true as const } : {}),
      ...(room.length ? { room } : {}),
    }
  })
}

/**
 * Resolves an agent's `login` choice (by display name, email, or id) for `provider`. Refuses turned-off,
 * identity-restricted, wrong-provider, or unknown logins with a clear error rather than falling back.
 */
export function resolveProviderLogin(
  wantedLogin: string,
  provider: AgentProvider,
  config: ProviderConfiguration | undefined,
  options: {
    restricted?: ProviderConfiguration
    logins?: Readonly<Record<string, Record<string, AccountLogin>>>
    apiKeyLogins?: ReadonlySet<string>
  } = {},
): { accountId: string; name: string } {
  const raw = wantedLogin.trim()
  const wanted = raw.toLowerCase()
  if (!providerEnabled(config, provider)) {
    throw new Error(`${providerName(provider)} is turned off in Settings → Providers.`)
  }
  const matchedId = findLogin(config, provider, wanted, options)
  if (matchedId !== undefined) {
    if (!isLoginEnabled(config, provider, matchedId)) {
      throw new Error(
        `Login "${raw}" for ${providerName(provider)} is turned off. Choose an enabled login from agent_models.`,
      )
    }
    if (options.restricted && !isLoginEnabled(options.restricted, provider, matchedId)) {
      throw new Error(`Login "${raw}" for ${providerName(provider)} is not allowed for this repository's identity.`)
    }
    const info = loginInfoFor(provider, matchedId, options.logins, options.apiKeyLogins)
    return { accountId: matchedId, name: agentLoginName(config, provider, matchedId, info) }
  }
  const otherProviders = AGENT_PROVIDERS.filter((other) => {
    if (other === provider || !providerEnabled(config, other)) return false
    const found = findLogin(config, other, wanted, options)
    return found !== undefined && isLoginEnabled(config, other, found)
  })
  if (otherProviders.length) {
    const names = otherProviders.map(providerName).join(' or ')
    throw new Error(
      `"${raw}" is a login for ${names}, not ${providerName(provider)}. Choose a ${providerName(provider)} login or pass a ${providerName(otherProviders[0]!)} model.`,
    )
  }
  const activeConfig = options.restricted ?? config
  const available = providerAccountRows(activeConfig, provider)
    .filter((id) => isLoginEnabled(activeConfig, provider, id))
    .map((id) => agentLoginName(config, provider, id, loginInfoFor(provider, id, options.logins, options.apiKeyLogins)))
  throw new Error(
    `"${raw}" is not an enabled ${providerName(provider)} login. Available: ${available.join(', ') || 'none'}. agent_models lists them.`,
  )
}
