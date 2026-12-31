import type { AntigravitySignIn } from '@ramu/shared/providers/environment'
import type { ActivityService } from '../background/activity'
import { execFile } from 'node:child_process'
import { basename, delimiter } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import {
  AGENT_PROVIDERS,
  providerEnabled,
  providerName,
  supportsProviderAccounts,
  type AccountLogin,
  type ProviderConfiguration,
  type LoginMethod,
  type ProviderSignIn,
  type ProviderStatus,
} from '@ramu/shared/providers/providers'
import type { AgentProvider, AppPreferences } from '@ramu/shared/types'
import { acpPlan, acpSignIn } from './acp'
import { parseProviderVersion, type PendingSignIn } from './adapter'
import { providerAdapter } from './adapters'
import {
  configureProviderBinaries,
  findExecutable,
  prepareProviderAccount,
  providerAccountClearedEnv,
  providerAccountEnv,
  providerAccountHome,
  providerRuntimeHome,
  providerApiKey,
  grokExecutable,
  providerBinary,
  setGrokCommand,
  providerEnvironment,
} from './providerBinaries'
import type { ProviderApiKeyStore } from './apiKeyStore'
import { supportsApiKey } from '@ramu/shared/providers/apiKeys'
import { automaticallyInstallable } from '@ramu/shared/providers/compatibility'
import { offeredVersion, recordSeen, settlesAt, type SeenVersions } from '@ramu/shared/updates'

type Release = { version: string; checkedAt: string; downloadUrl?: string }
type Cache = Partial<Record<AgentProvider, Release>>
type Seen = Partial<Record<AgentProvider, SeenVersions>>
export { parseProviderVersion }
import { newerVersion } from '@ramu/shared/version'
import { launchCompatibility } from './launchCompatibility'
import { installAntigravity } from './antigravityInstall'
export { newerVersion }
/**
 * Why an updater failed, in its own words where it gave any: the last non-empty lines it printed, without ANSI colour
 * and bounded, so the card says "permission denied" or "network unreachable" instead of a guess.
 */
export function updateFailure(
  command: string,
  error: { code?: string | number | null; killed?: boolean },
  stderr: string,
  stdout: string,
): string {
  if (error.code === 'ENOENT') return `CLI update failed: ${basename(command)} was not found.`
  if (error.killed) return 'CLI update failed: it took longer than 5 minutes and was stopped.'
  const said = stripVTControlCharacters(stderr.trim() ? stderr : stdout)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-3)
    .join(' ')
    .slice(-400)
  // The usual causes, said plainly with what to do; the tool's own last words follow, since they are the most exact.
  const cause = /EACCES|EPERM|permission denied/i.test(said)
    ? 'Ramu could not write where this CLI is installed. Run the update command in a terminal, or reinstall the CLI in a folder you own.'
    : /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|getaddrinfo|network|fetch failed/i.test(said)
      ? 'The download server could not be reached. Check your connection, then try again.'
      : /ENOSPC|no space left/i.test(said)
        ? 'There is not enough free disk space for the update.'
        : /EBUSY|ETXTBSY|text file busy|resource busy/i.test(said)
          ? 'The CLI is in use. Try again once its running threads finish.'
          : null
  if (cause) return `CLI update failed: ${cause} (${said})`
  return said
    ? `CLI update failed: ${said}`
    : 'CLI update failed. Check permissions, network access, and how this CLI was installed.'
}
/** Whether a provider can run here: its program is found, or its runtime ships inside Ramu. */
const available = (provider: AgentProvider, binary: string) =>
  !!providerAdapter(provider).bundledVersion || !!findExecutable(binary)
export function providerSetup(
  provider: AgentProvider,
  version: string | null,
): Pick<ProviderStatus, 'docsUrl' | 'installCommand' | 'updateCommand' | 'setupCommand' | 'setupNote'> {
  return providerAdapter(provider).setup(version)
}
/** A small answer from a release source; anything large or slow is refused. */
export async function officialText(url: string): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    headers: { 'User-Agent': 'Ramu-provider-updates', Accept: 'application/json, text/plain' },
  })
  if (!response.ok) throw new Error(`Release source returned HTTP ${response.status}`)
  const text = await response.text()
  if (text.length > 1_000_000) throw new Error('Release response too large')
  return text
}
export async function latestProviderRelease(provider: AgentProvider, current: string | null): Promise<Release> {
  const { version, downloadUrl } = await providerAdapter(provider).latestRelease(current, officialText)
  if (!version || !parseProviderVersion(version))
    throw new Error('Release source did not provide a recognizable version')
  return { version, checkedAt: new Date().toISOString(), ...(downloadUrl ? { downloadUrl } : {}) }
}
/** Asks the CLI itself whether it holds a login, without starting a chat. Details are shown only to the user who owns the login. */
export const signInState = (provider: AgentProvider, binary: string, env: NodeJS.ProcessEnv): Promise<ProviderSignIn> =>
  providerAdapter(provider).signInState(binary, env)

/** Who a login was last seen signed in as, when it was asked (`at`) and when it last answered signed in (`seenAt`). */
type KnownLogin = { at: number; seenAt?: number } & AccountLogin
/** How long an answer about a login stands before its CLI is asked again. */
const LOGIN_FRESH_MS = 10 * 60_000
/** How soon it is asked again after an answer that named nobody. */
const LOGIN_RETRY_MS = 30_000
/** How long the person last seen there is still named after answers that named nobody. */
const LOGIN_KEPT_MS = 60 * 60_000

export class ProviderService {
  private timer: NodeJS.Timeout | undefined
  private closed = false
  private automaticRunning = false
  private generation = 0
  private statusCache?: { key: string; at: number; result: Promise<ProviderStatus[]> }
  private statusConfiguration = ''
  private releases: Cache
  /** When each provider's releases were first seen, which is when their waiting period starts. */
  private seen: Seen
  private dismissed: Record<string, boolean>
  private updating = new Map<AgentProvider, Promise<ProviderStatus>>()
  private updateErrors = new Map<AgentProvider, string>()
  constructor(
    private preferences: () => Pick<AppPreferences, 'providerBinaries' | 'providerUpdateChecks'> &
      Partial<Pick<AppPreferences, 'updateWait'>>,
    private read: <T>(key: string, fallback: T) => T,
    private write: (key: string, value: unknown) => void,
    private emit: (statuses: ProviderStatus[]) => void,
    private activity?: ActivityService,
  ) {
    this.releases = read<Cache>('provider-releases', {})
    this.seen = read<Seen>('provider-versions-seen', {})
    this.dismissed = read<Record<string, boolean>>('provider-updates-dismissed', {})
    this.settingsChanged()
  }
  settingsChanged() {
    const config = this.preferences().providerBinaries ?? {}
    const key = JSON.stringify(config)
    if (key !== this.statusConfiguration) {
      this.statusCache = undefined
      launchCompatibility.invalidate()
    }
    this.statusConfiguration = key
    configureProviderBinaries(config)
    this.generation++
    clearTimeout(this.timer)
    if (this.shouldCheck() && !this.closed) {
      this.timer = setTimeout(() => void this.automatic(), 30_000)
      this.timer.unref()
    } else this.emit([])
  }
  private async automatic() {
    if (this.closed || !this.shouldCheck()) return
    if (!this.automaticRunning) {
      this.automaticRunning = true
      const generation = this.generation
      try {
        let statuses = await this.status(undefined, true, false)
        if (!this.closed && generation === this.generation) {
          for (const status of statuses)
            if (
              status.updateAvailable &&
              automaticallyInstallable(status.updateCompatibility) &&
              this.preferences().providerBinaries[status.provider]?.autoUpdate
            )
              await this.update(status.provider).catch(() => {})
          if (statuses.some((status) => this.preferences().providerBinaries[status.provider]?.autoUpdate))
            statuses = await this.status()
          if (!this.closed && generation === this.generation && this.preferences().providerUpdateChecks)
            this.emit(this.notices(statuses))
        }
      } catch {
      } finally {
        this.automaticRunning = false
      }
    }
    if (!this.closed && this.shouldCheck()) {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.automatic(), 6 * 60 * 60 * 1000)
      this.timer.unref()
    }
  }
  private shouldCheck() {
    return (
      this.preferences().providerUpdateChecks ||
      Object.values(this.preferences().providerBinaries).some((config) => config?.autoUpdate)
    )
  }
  loginCommand(
    provider: AgentProvider,
    config = this.preferences().providerBinaries,
    remote = false,
    method?: LoginMethod,
  ): string | null {
    const adapter = providerAdapter(provider)
    const grok = provider === 'cursor' && method === 'grok-command'
    const args = grok
      ? ['login', ...(remote ? ['--device-auth'] : [])]
      : (remote && adapter.remoteLoginArgs) || adapter.loginArgs
    if (!args) return null
    const id = config[provider]?.accountId || 'default'
    const binary = grok ? grokExecutable(config) : providerBinary(provider, config)
    // It connects that way once the command is signed in; until then the login stays as it is.
    if (grok) setGrokCommand(id, true)
    const env = providerEnvironment(provider, config, id)
    if (id !== 'default') {
      const root = providerAccountHome(provider, id)
      prepareProviderAccount(provider, root)
    }
    const quote = (value: string) => `'${value.replaceAll("'", process.platform === 'win32' ? "''" : "'\"'\"'")}'`
    const keys = Object.keys(providerAccountEnv(provider, providerAccountHome(provider, id === 'default' ? 'x' : id)))
    const assignments =
      id === 'default'
        ? ''
        : keys
            .map((key) =>
              process.platform === 'win32' ? `$env:${key}=${quote(env[key]!)}; ` : `${key}=${quote(env[key]!)}`,
            )
            .join(process.platform === 'win32' ? '' : ' ') + ' '
    const cleared = providerAccountClearedEnv(provider)
    const clean =
      id === 'default' || !cleared.length
        ? ''
        : process.platform === 'win32'
          ? `Remove-Item ${cleared.map((key) => `Env:${key}`).join(',')} -ErrorAction SilentlyContinue; `
          : `env ${cleared.map((key) => `-u ${key}`).join(' ')} `
    return `${clean}${assignments}${process.platform === 'win32' ? '& ' : ''}${quote(binary)} ${args.join(' ')}`
  }
  /** The plan each login was last seen on, so an upgrade or downgrade is noticed when it happens. */
  private plans = new Map<string, string>()
  /** Told when a login's plan changed, so its models and usage are read again. */
  onPlanChange?: (provider: AgentProvider, accountId: string) => void
  /** A login's identity may have changed: another account signed in, or a key was set or removed. */
  onLoginChange?: (provider: AgentProvider, accountId: string) => void
  private notePlan(provider: AgentProvider, accountId: string, plan: string | undefined) {
    if (!plan) return
    const key = `${provider}:${accountId}`,
      before = this.plans.get(key)
    this.plans.set(key, plan)
    if (before && before !== plan) this.onPlanChange?.(provider, accountId)
  }
  /** Who each login was last seen signed in as, so a sign-in made in a terminal is noticed like one made in Ramu. */
  private seenLogins = new Map<string, string>()
  /**
   * `claude auth login`, `codex login` and the like run in a terminal and tell Ramu nothing. When a check finds another
   * account behind a login, or finds it signed out or back in, what was kept for the old account is dropped: the cached
   * status, its email and its usage. Otherwise the row would go back to the old account on the next cached read.
   */
  private noteLogin(provider: AgentProvider, accountId: string, state: ProviderSignIn) {
    const key = `${provider}:${accountId}`,
      who = state.signedIn ? `in:${state.accountKey ?? state.email ?? ''}:${state.apiKey ? 'key' : ''}` : 'out',
      before = this.seenLogins.get(key)
    this.seenLogins.set(key, who)
    if (before !== undefined && before !== who) this.signedIn(provider, accountId)
    // The check Settings just made names the login too, so Plan usage does not wait for a probe of its own.
    if (state.signedIn) this.keepLogin(key, state)
  }
  private logins = new Map<string, KnownLogin>()
  /**
   * Records who a login is from a probe of its CLI. A CLI too busy to answer in time reads as signed out, which on a
   * host with many agents running happened often enough to turn every login into "Default CLI account" for ten
   * minutes at a time. So an answer without a sign-in keeps who was last seen there for a while and asks again soon;
   * a sign-out made in Ramu drops the record at once (`signedIn`).
   */
  private keepLogin(
    key: string,
    state: ProviderSignIn | undefined,
    previous?: KnownLogin,
    now = Date.now(),
  ): KnownLogin {
    const [provider, id] = key.split(':') as [AgentProvider, string]
    const soon = now - LOGIN_FRESH_MS + LOGIN_RETRY_MS
    const known: KnownLogin = state?.signedIn
      ? {
          at: now,
          seenAt: now,
          ...(state.email ? { email: state.email } : {}),
          ...(state.accountKey ? { accountKey: state.accountKey } : {}),
          ...(state.apiKey || providerApiKey(provider, id) ? { apiKey: true } : {}),
        }
      : previous?.seenAt && now - previous.seenAt < LOGIN_KEPT_MS
        ? { ...previous, at: soon }
        : { at: soon, ...(state ? { signedOut: true as const } : {}) }
    this.logins.set(key, known)
    return known
  }
  /**
   * Each login's sign-in email and whether it runs on an API key, read at most every ten minutes, for naming logins
   * that have no label. A login with neither is named by its position.
   */
  async accountLogins(): Promise<Record<string, Record<string, AccountLogin>>> {
    const config = this.preferences().providerBinaries ?? {}
    const result: Record<string, Record<string, AccountLogin>> = {}
    await Promise.all(
      AGENT_PROVIDERS.map(async (provider) => {
        const binary = providerBinary(provider, config)
        if (!providerEnabled(config, provider) || !available(provider, binary)) return
        const ids = ['default', ...(config[provider]?.accounts ?? []).map((account) => account.id)]
        await Promise.all(
          ids.map(async (id) => {
            const key = `${provider}:${id}`
            let hit = this.logins.get(key)
            if (!hit || Date.now() - hit.at > LOGIN_FRESH_MS) {
              const state = await signInState(provider, binary, providerEnvironment(provider, config, id)).catch(
                () => undefined,
              )
              hit = this.keepLogin(key, state, hit)
            }
            if (hit.email || hit.accountKey || hit.apiKey || hit.signedOut)
              (result[provider] ??= {})[id] = {
                ...(hit.email ? { email: hit.email } : {}),
                ...(hit.accountKey ? { accountKey: hit.accountKey } : {}),
                ...(hit.apiKey ? { apiKey: true } : {}),
                ...(hit.signedOut ? { signedOut: true as const } : {}),
              }
          }),
        )
      }),
    )
    return result
  }
  /** Logins known to run on an API key, as `provider:account`: keys saved in Ramu, and logins last read as using one. */
  apiKeyLogins(): Set<string> {
    const config = this.preferences().providerBinaries ?? {}
    const keys = new Set([...this.logins].flatMap(([key, login]) => (login.apiKey ? [key] : [])))
    for (const provider of AGENT_PROVIDERS)
      for (const id of ['default', ...(config[provider]?.accounts ?? []).map((account) => account.id)])
        if (providerApiKey(provider, id)) keys.add(`${provider}:${id}`)
    return keys
  }
  /**
   * Logins a check last found signed out, as `provider:account`. A CLI too busy to answer reads as signed out too, so
   * one seen signed in within the last hour (see `keepLogin`) is not listed.
   */
  signedOutLogins(): Set<string> {
    return new Set(
      [...this.seenLogins].flatMap(([key, who]) => (who === 'out' && !this.logins.get(key)?.seenAt ? [key] : [])),
    )
  }
  /** Logins last seen signed in, as `provider:account`. */
  signedInLogins(): Set<string> {
    return new Set([...this.logins].flatMap(([key, login]) => (login.seenAt && !login.signedOut ? [key] : [])))
  }
  /**
   * Reads every login again, as when a person refreshes Providers after signing one in from a terminal: a login now on
   * another account is reported like a sign-in through Ramu.
   */
  private async relogin(): Promise<void> {
    const before = new Map([...this.logins].map(([key, login]) => [key, `${login.email ?? ''}:${!!login.apiKey}`]))
    this.logins.clear()
    await this.accountLogins().catch(() => undefined)
    for (const [key, login] of this.logins) {
      const previous = before.get(key)
      if (previous === undefined || previous === `${login.email ?? ''}:${!!login.apiKey}`) continue
      const [provider, accountId] = key.split(':') as [AgentProvider, string]
      this.onLoginChange?.(provider, accountId)
    }
  }
  /** The sign-in email of each login that reports one, for naming accounts without a label. */
  async accountEmails(): Promise<Record<string, Record<string, string>>> {
    const logins = await this.accountLogins()
    return Object.fromEntries(
      Object.entries(logins).map(([provider, byId]) => [
        provider,
        Object.fromEntries(Object.entries(byId).flatMap(([id, login]) => (login.email ? [[id, login.email]] : []))),
      ]),
    )
  }

  /** Browser sign-ins waiting for the code from the provider's page, by provider and login. */
  private pendingSignIns = new Map<string, PendingSignIn>()
  /**
   * Signs a login in. A browser sign-in that finishes with a pasted code resolves with the page to open; `completeSignIn`
   * then finishes it, on whichever device the page was opened.
   */
  async signIn(
    provider: AgentProvider,
    accountId = 'default',
    method?: AntigravitySignIn,
  ): Promise<{ url: string } | void> {
    const adapter = providerAdapter(provider)
    if (!adapter.signIn) throw new Error('Use the Login command for this provider.')
    const key = `${provider}:${accountId}`
    this.pendingSignIns.get(key)?.cancel()
    this.pendingSignIns.delete(key)
    this.statusCache = undefined
    const config = this.preferences().providerBinaries
    const binary = providerBinary(provider, config)
    const pending = await adapter.signIn({
      installed: available(provider, binary),
      binary,
      accountId,
      env: providerEnvironment(provider, config, accountId),
      acpSignIn,
      method,
    })
    if (pending) {
      this.pendingSignIns.set(key, pending)
      return { url: pending.url }
    }
    if (provider === 'cursor') setGrokCommand(accountId, false)
    this.signedIn(provider, accountId)
  }
  /** Finishes a browser sign-in with the code its page showed; `code` null abandons it. */
  async completeSignIn(provider: AgentProvider, accountId: string, code: string | null): Promise<void> {
    const key = `${provider}:${accountId}`
    const pending = this.pendingSignIns.get(key)
    if (code === null) {
      pending?.cancel()
      this.pendingSignIns.delete(key)
      return
    }
    if (!pending) throw new Error('This sign-in has ended. Start it again.')
    this.pendingSignIns.delete(key)
    await pending.complete(code)
    this.signedIn(provider, accountId)
  }
  private signedIn(provider: AgentProvider, accountId: string) {
    this.statusCache = undefined
    // Signing in may put a different account behind this login: its cached email and usage are no longer its own.
    this.logins.delete(`${provider}:${accountId}`)
    this.onLoginChange?.(provider, accountId)
  }
  /**
   * Signs one login in with an API key, or with `key` null removes it so the login falls back to its subscription.
   * CLIs that keep keys in their own login file get it there; for the rest Ramu keeps it in the host credential store.
   */
  async setApiKey(
    provider: AgentProvider,
    accountId: string,
    variable: string,
    key: string | null,
    keys: ProviderApiKeyStore,
  ): Promise<void> {
    if (!supportsApiKey(provider)) throw new Error('This provider signs in another way')
    const config = this.preferences().providerBinaries
    if (accountId !== 'default' && !config?.[provider]?.accounts?.some((account) => account.id === accountId))
      throw new Error('The selected provider account no longer exists')
    const adapter = providerAdapter(provider)
    this.statusCache = undefined
    if (adapter.storeApiKey) {
      const binary = providerBinary(provider, config)
      if (!findExecutable(binary)) throw new Error('Install the provider first.')
      await adapter.storeApiKey({ binary, env: providerEnvironment(provider, config, accountId), key })
    } else await keys.set(provider, accountId, variable, key)
    if (provider === 'cursor' && key) setGrokCommand(accountId, false)
    this.logins.delete(`${provider}:${accountId}`)
    this.statusCache = undefined
    this.onLoginChange?.(provider, accountId)
  }
  private noteRelease(provider: AgentProvider, release: Release) {
    this.seen[provider] = recordSeen(this.seen[provider] ?? {}, release.version)
  }
  /** The release offered now: the newest, or with waiting on, the newest that has been out a day. */
  private offered(provider: AgentProvider, latest: string) {
    return offeredVersion(this.seen[provider] ?? {}, latest, {
      wait: this.preferences().updateWait !== false,
      pins: this.pinsVersion(provider),
    })
  }
  /**
   * Shell-free updater, shared by manual actions and the detached service timer. It installs the release that has
   * waited; a CLI that can only update to its newest release is held while that one is still waiting, checked again
   * just before it runs. `now` installs the newest release at once, for a fix that cannot wait.
   */
  update(provider: AgentProvider, now = false): Promise<ProviderStatus> {
    const pending = this.updating.get(provider)
    if (pending) return pending
    if (providerAdapter(provider).bundledVersion)
      return Promise.reject(new Error(`${providerName(provider)} is part of Ramu and updates with it.`))
    // The wait keeps a bad release off a working install; with nothing installed yet there is nothing to protect.
    const installed = !!findExecutable(providerBinary(provider, this.preferences().providerBinaries))
    const waiting = this.preferences().updateWait !== false && !now && installed
    const pins = this.pinsVersion(provider)
    // Never install a release this policy already knows cannot work; the card explains the manual path instead.
    const known =
      (waiting ? this.offered(provider, this.releases[provider]?.version ?? '') : null) ??
      this.releases[provider]?.version
    const target = launchCompatibility.target(provider, known ?? null)
    if (target?.status === 'incompatible')
      return Promise.reject(
        new Error(
          `The latest ${provider} release (${known}) is not compatible with this Ramu release. Install a compatible version manually${target.recommend ? ` (${target.recommend})` : ''}.`,
        ),
      )
    const controller = new AbortController()
    const update = async () => {
      const config = this.preferences().providerBinaries
      let version: string | undefined
      if (waiting) {
        // Read the newest release again: one published since the last check must not slip in through the updater.
        const current = this.releases[provider]?.version
        const fresh = await latestProviderRelease(provider, current ?? null).catch(() => this.releases[provider])
        if (fresh) {
          this.releases[provider] = { ...fresh }
          this.noteRelease(provider, fresh)
          this.write('provider-releases', this.releases)
          this.write('provider-versions-seen', this.seen)
        }
        const offered = fresh ? this.offered(provider, fresh.version) : null
        // Nothing has waited its day yet, or only an older release has and this CLI installs only its newest: there is
        // nothing to install now. The status says which release waits and until when; that is not a failure.
        if (!offered || (!pins && offered !== fresh?.version)) {
          this.statusCache = undefined
          return (await this.status()).find((status) => status.provider === provider)!
        }
        if (pins) version = offered
      }
      const plan = providerAdapter(provider).updatePlan({
        version,
        config,
        binary: providerBinary(provider, config),
        installedVersion: launchCompatibility.peek(provider, config)?.observedVersion ?? null,
        findExecutable,
        runtimeHome: providerRuntimeHome(provider),
        installRuntime: async () => {
          await installAntigravity({ signal: controller.signal })
        },
      })
      this.updateErrors.delete(provider)
      if ('install' in plan) await plan.install()
      else {
        const env = providerEnvironment(provider, config)
        if (plan.pathDirs?.length) env.PATH = [...plan.pathDirs, env.PATH].filter(Boolean).join(delimiter)
        await new Promise<void>((resolve, reject) =>
          execFile(
            plan.command,
            plan.args,
            { timeout: 5 * 60_000, maxBuffer: 1024 * 1024, windowsHide: true, env },
            (error, stdout, stderr) =>
              error ? reject(new Error(updateFailure(plan.command, error, stderr, stdout))) : resolve(),
          ),
        )
      }
      this.statusCache = undefined
      launchCompatibility.invalidate(provider)
      return (await this.status()).find((status) => status.provider === provider)!
    }
    const work = (
      this.activity
        ? this.activity.run(
            'Updating CLI',
            provider,
            update,
            provider === 'antigravity' ? () => controller.abort() : undefined,
          )
        : update()
    )
      .catch((error) => {
        if (controller.signal.aborted) throw new Error('CLI update cancelled.')
        this.updateErrors.set(provider, (error as Error).message)
        throw error
      })
      .finally(() => {
        this.updating.delete(provider)
        this.statusCache = undefined
      })
    this.updating.set(provider, work)
    return work
  }
  private pinsVersion(provider: AgentProvider): boolean {
    const pins = providerAdapter(provider).pinsVersion
    return typeof pins === 'function'
      ? pins(providerBinary(provider, this.preferences().providerBinaries), providerRuntimeHome(provider))
      : !!pins
  }
  private key(s: ProviderStatus) {
    return `${s.provider}:${s.binary}:${s.latestVersion}`
  }
  /** Updates to offer, and releases still waiting out their day so devices can say when they come (or install now). */
  notices(statuses: ProviderStatus[]) {
    return statuses.filter((s) => (s.updateAvailable || s.waitingVersion) && !this.dismissed[this.key(s)])
  }
  dismiss(status: ProviderStatus) {
    this.dismissed[this.key(status)] = true
    this.write('provider-updates-dismissed', this.dismissed)
  }
  async updates() {
    return this.preferences().providerUpdateChecks ? this.notices(await this.status()) : []
  }
  status(
    overrides?: ProviderConfiguration,
    checkLatest = false,
    force = true,
    refresh = false,
  ): Promise<ProviderStatus[]> {
    const key = JSON.stringify(overrides ?? this.preferences().providerBinaries ?? {})
    if (refresh) void this.relogin()
    // Automatic release checks omit login probes, so they must not replace the full settings result.
    if (!refresh && !checkLatest && force && this.statusCache?.key === key && Date.now() - this.statusCache.at < 60_000)
      return this.statusCache.result
    const work = () => this.readStatus(overrides, checkLatest, force)
    const result = checkLatest && this.activity ? this.activity.run('Checking CLI updates', undefined, work) : work()
    if (force) {
      const entry = { key, at: Date.now(), result }
      this.statusCache = entry
      void result.then(
        () => {
          entry.at = Date.now()
        },
        () => {
          if (this.statusCache === entry) this.statusCache = undefined
        },
      )
    }
    return result
  }
  /**
   * One provider's status with its logins, for Settings after a change to that provider alone (a login added, renamed
   * or signed in), so every other provider keeps its result instead of being probed again.
   */
  async statusOf(provider: AgentProvider, overrides?: ProviderConfiguration): Promise<ProviderStatus> {
    const [status] = await this.readStatus(overrides, false, true, [provider])
    return status!
  }
  private async readStatus(
    overrides?: ProviderConfiguration,
    checkLatest = false,
    force = true,
    only: readonly AgentProvider[] = AGENT_PROVIDERS,
  ): Promise<ProviderStatus[]> {
    const config = overrides ?? this.preferences().providerBinaries ?? {}
    const statuses = await Promise.all(
      only.map(async (provider): Promise<ProviderStatus> => {
        const binary = providerBinary(provider, config),
          bundled = providerAdapter(provider).bundledVersion,
          installed = available(provider, binary)
        let version: string | null = null,
          error: string | undefined,
          versionError: string | undefined
        if (bundled) version = bundled()
        else if (installed) {
          try {
            version = await providerAdapter(provider).probeVersion(binary, providerEnvironment(provider, config))
            if (!version) versionError = 'The binary did not report a recognizable version.'
          } catch (reason) {
            versionError = String((reason as Error).message)
          }
        }
        // Its updates come with Ramu's own, so a release remembered from when it had a CLI says nothing.
        let release = bundled ? undefined : this.releases[provider]
        if (
          !bundled &&
          checkLatest &&
          (force || !release || Date.now() - Date.parse(release.checkedAt) > 24 * 60 * 60 * 1000) &&
          (installed || force)
        ) {
          try {
            release = await latestProviderRelease(provider, version)
            this.releases[provider] = release
            this.noteRelease(provider, release)
          } catch (reason) {
            error = `Latest version check failed: ${(reason as Error).message}`
          }
        }
        let signIn: Record<string, ProviderSignIn> | undefined
        if (force && installed) {
          signIn = {}
          const ids = [
            'default',
            ...(supportsProviderAccounts(provider)
              ? (config[provider]?.accounts ?? []).map((account) => account.id)
              : []),
          ]
          await Promise.all(
            ids.map(async (accountId) => {
              try {
                const state = await signInState(provider, binary, providerEnvironment(provider, config, accountId))
                // Antigravity says its plan only when a session opens; the last one it named stands in.
                const acp = provider === 'antigravity' && state.signedIn ? acpPlan(provider, accountId) : undefined
                signIn![accountId] = {
                  ...(acp && !state.plan ? { ...state, ...acp } : state),
                  ...(state.signedIn && providerApiKey(provider, accountId) ? { apiKey: true } : {}),
                }
                this.notePlan(provider, accountId, signIn![accountId]!.plan)
                this.noteLogin(provider, accountId, signIn![accountId]!)
              } catch {
                signIn![accountId] = { signedIn: false }
              }
            }),
          )
        }
        // What is offered is the release that has waited; a newer one still waiting is reported beside it.
        const offered = release ? this.offered(provider, release.version) : null
        const firstSeen = release ? this.seen[provider]?.[release.version] : undefined
        const waitingVersion =
          release && version && offered !== release.version && newerVersion(release.version, version)
            ? release.version
            : undefined
        const compatibility = installed ? launchCompatibility.observe(provider, binary, version) : null
        const updateCompatibility =
          installed && version && offered && newerVersion(offered, version)
            ? launchCompatibility.target(provider, offered)
            : null
        const setup = providerSetup(provider, version)
        const quoted =
          process.platform === 'win32'
            ? `& '${binary.replaceAll("'", "''")}'`
            : `'${binary.replaceAll("'", "'\"'\"'")}'`
        const useBinary = (command: string | null) =>
          command?.replace(/^(claude|codex|opencode)(?= |$)/, () => quoted) ?? null
        setup.setupCommand = useBinary(setup.setupCommand)
        setup.updateCommand = useBinary(setup.updateCommand)
        return {
          provider,
          browser: providerAdapter(provider).browser,
          binary: bundled ? '' : binary,
          installed,
          ...(bundled ? { bundled: true as const } : {}),
          version,
          enabled: providerEnabled(config, provider),
          ...(signIn ? { signIn } : {}),
          ...(compatibility ? { compatibility } : {}),
          ...(updateCompatibility ? { updateCompatibility } : {}),
          accountsSupported: supportsProviderAccounts(provider),
          updating: this.updating.has(provider),
          ...(this.updateErrors.has(provider) ? { updateError: this.updateErrors.get(provider) } : {}),
          latestVersion: offered ?? (waitingVersion ? version : (release?.version ?? null)),
          checkedAt: release?.checkedAt ?? null,
          updateAvailable: !!(installed && version && offered && newerVersion(offered, version)),
          ...(waitingVersion ? { waitingVersion, ...(firstSeen ? { waitingUntil: settlesAt(firstSeen) } : {}) } : {}),
          ...(error ? { error } : {}),
          ...(versionError ? { versionError } : {}),
          ...(release?.downloadUrl ? { downloadUrl: release.downloadUrl } : {}),
          ...setup,
        }
      }),
    )
    if (checkLatest && !this.closed) {
      this.write('provider-releases', this.releases)
      this.write('provider-versions-seen', this.seen)
    }
    return statuses
  }
  close() {
    this.closed = true
    clearTimeout(this.timer)
    for (const pending of this.pendingSignIns.values()) pending.cancel()
    this.pendingSignIns.clear()
  }
}
