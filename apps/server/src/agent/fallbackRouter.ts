import { isRetry } from '@ramu/shared/chat/visibleMessage'
import { identityConfiguration, providerAccountId } from '../providers/providerBinaries'
import { launchCompatibility } from '../providers/launchCompatibility'
import {
  AGENT_PROVIDERS,
  providerEnabled,
  providerName,
  supportsProviderAccounts,
  providerAccountOrder,
  usableAccountId,
} from '@ramu/shared/providers/providers'
import {
  DEFAULT_FALLBACK_PREFERENCES,
  type SwitchThreshold,
  type UsageReading,
  type FallbackStep,
  type AppPreferences,
  type AgentSessionInfo,
  type AgentSettings,
  type AgentProvider,
  type ProviderCatalog,
  type NextMessageRoute,
  type SetupOmission,
  type AgentEvent,
  Attachment,
} from '@ramu/shared/types'
import {
  defaultOrder,
  resolveStep,
  settingsKey,
  isOver,
  limitReason,
  nextStep,
  fallbackRowState,
  noFallbackOf,
  nextAccount,
  limitChoice,
  namesLogins,
  triedKeys,
  rowKey,
  accountKey,
  keepLogins,
  peakFor,
  planRoute,
  readingCounts,
  stepKey,
  type NoFallbackReason,
  type RouteDecision,
  type RouteContext,
  type ThreadLogins,
} from '@ramu/shared/providers/routing'
import { RESUME_ON_CHOICE, WAIT_ON_CHOICE, sameRoute } from '@ramu/shared/chat/settingsChanges'
import { connectionsUsed } from '../connectors/mcp/sessionTools'
import { WRITING_STATES } from './constants'
import { LIMIT_CONTINUATION } from './providerWait'
import { sameSettings } from './settings'
import { startedByAgent } from './unstarted'
import { allowedProviders, providerAllowed } from '@ramu/shared/startedThreads'
import { effectiveAutoResume } from '@ramu/shared/chat/providerWait'
import { bulkModelChoiceFromSettings } from '@ramu/shared/chat/bulkModelChange'
import type { StartLimit, StartMove } from '@ramu/shared/chat/startLimit'
import type { CatalogService } from './catalogService'
import type { SessionProcess } from './sessionProcess'
import type { ProviderWaits } from './providerWait'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { SessionStarter } from './sessionStarter'
import type { SessionStore } from './sessionStore'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import { answersAsker } from '../workspace/channelThreads'
import { ASKER_PROVIDERS, ASKER_STAYS, SWITCH_BACK } from '@ramu/shared/providers/askers'

/** What FallbackRouter needs from the rest of the service. */
export interface FallbackRouterHost
  extends
    Pick<CatalogService, 'knownCatalogs' | 'validateLaunch' | 'validateSettings'>,
    Pick<
      SessionProcess,
      'crowdsOutHandoff' | 'fail' | 'halt' | 'launch' | 'planSwitch' | 'planTransition' | 'rememberSession' | 'unsent'
    >,
    Pick<ProviderWaits, 'providerWait' | 'retryLimitNow' | 'waitForGoalProvider'>,
    Pick<SessionRecorder, 'record' | 'setState'>,
    Pick<SessionRegistry, 'draining' | 'revisions' | 'transitioning'>,
    Pick<SessionStarter, 'send'>,
    Pick<SessionStore, 'get' | 'eventsOfKinds' | 'hasNativeWork' | 'latestEvent'> {
  catalog(refresh?: boolean): Promise<ProviderCatalog[]>
  mcpDestination(): AgentService['mcpDestination']
  preferences(): AppPreferences | undefined
  preferencesSource(): (() => AppPreferences) | undefined
  refreshAccountUsage(): AgentService['refreshAccountUsage']
  /** Logins known to run on an API key, as `provider:account`: the only ones a limit moves a thread to on its own. */
  apiKeyLogins(): ReadonlySet<string>
  /** Logins last found signed out, as `provider:account`; a fallback row naming one is skipped. */
  signedOutLogins(): ReadonlySet<string>
  shutdown(): AgentService['shutdown']
  usage(): AgentService['usage']
  setupOmissions(): AgentService['setupOmissions']
}

/** How a settings change the thread could not take reads in its transcript. */
const settingsFailure = (error: unknown) =>
  `The model change could not be applied: ${error instanceof Error ? error.message : String(error)}`

/** A change refused for a reason the person can act on; a switch already under way or cancelled is not one. */
const refusedChange = (error: unknown) =>
  !(error instanceof Error && /^Provider switch (cancelled|already in progress)$/.test(error.message))

/** Whether the last request in the conversation has no answer: only presses of Retry and failures follow it. */
const unanswered = (events: readonly AgentEvent[]): boolean => {
  const own = events.filter((event) => !event.agentId)
  const asked = own.findLastIndex((event) => event.kind === 'user' && !isRetry(event.text))
  return asked >= 0 && !own.slice(asked).some((event) => event.kind === 'result' && !event.isError)
}

const startMoveKey = (taskId: string) => `start-move:${taskId}`
const loginsKey = (sessionId: string) => `thread-logins:${sessionId}`

type SettingsEvent = Extract<AgentEvent, { kind: 'settings' }>

/** Usage-limit fallback and account/model routing: where a chat or sub-agent should run, and moving it there. */
export class FallbackRouter {
  constructor(
    private readonly host: FallbackRouterHost,
    private readonly db: Db,
  ) {}

  // Set from the composer's provider chip. The pre-emptive switch (see docs/guide/working-with-agents.md) must honour it; 'message' clears after one send.
  private readonly holds = new Map<string, 'message' | 'chat'>()

  /** Steps (`provider:model`) a chat has already been through while falling back. */
  readonly attempted = new Map<string, Set<string>>()

  /** Logins of the chat's provider already tried since its last message, as `provider:account`. */
  readonly attemptedAccounts = new Map<string, Set<string>>()

  /** Chats that already had their one quiet retry of a low-confidence limit match since their last message. */
  readonly lowConfidenceRetried = new Set<string>()

  /**
   * The subscription login this thread uses on each provider, for fallback to return to. A provider it has not used
   * takes the login of the thread that started it, so a helper or started thread reaches no second subscription either.
   */
  loginsOf(id: string): ThreadLogins {
    return this.sessionLogins(id, new Set())
  }

  /** `loginsOf` for a thread that may not have a session yet. */
  private taskLogins(taskId: string | undefined): ThreadLogins {
    if (!taskId) return {}
    const main = this.db
      .prepare(
        'SELECT id FROM agent_sessions WHERE task_id = ? AND parent_session_id IS NULL ORDER BY created_at DESC LIMIT 1',
      )
      .get(taskId) as { id: string } | undefined
    return main ? this.loginsOf(main.id) : this.starterLogins(taskId, new Set())
  }

  private sessionLogins(id: string, seen: Set<string>): ThreadLogins {
    const row = this.db.prepare('SELECT task_id, parent_session_id FROM agent_sessions WHERE id = ?').get(id) as
      { task_id: string; parent_session_id: string | null } | undefined
    if (!row || seen.has(id)) return {}
    seen.add(id)
    const inherited = row.parent_session_id
      ? this.sessionLogins(row.parent_session_id, seen)
      : this.starterLogins(row.task_id, seen)
    const { settings } = this.host.get(id)
    return { ...inherited, ...keepLogins(this.keptLogins(id), { settings }, this.host.apiKeyLogins()) }
  }

  private starterLogins(taskId: string, seen: Set<string>): ThreadLogins {
    const link = this.db.prepare('SELECT source_session_id FROM thread_links WHERE target_task_id = ?').get(taskId) as
      { source_session_id: string | null } | undefined
    return link?.source_session_id ? this.sessionLogins(link.source_session_id, seen) : {}
  }

  /** The thread's own record; one from before it was kept is read from the settings changes in its transcript. */
  private keptLogins(id: string): ThreadLogins {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(loginsKey(id)) as
      { value: string } | undefined
    if (row) return JSON.parse(row.value) as ThreadLogins
    const apiKeys = this.host.apiKeyLogins()
    return this.host
      .eventsOfKinds(id, ['settings'])
      .reduce<ThreadLogins>(
        (logins, event) => (event.kind === 'settings' && !event.agentId ? keepLogins(logins, event, apiKeys) : logins),
        {},
      )
  }

  private saveLogins(id: string, logins: ThreadLogins): void {
    this.db
      .prepare('INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(loginsKey(id), JSON.stringify(logins))
  }

  /** Keeps what the transcript says about logins before a rewind or a cleared conversation removes it. */
  keepLoginRecord(id: string): void {
    this.saveLogins(id, this.keptLogins(id))
  }

  /** Records a change of provider, model or login, keeping where fallback may take the thread back. */
  private recordMove(id: string, event: SettingsEvent): void {
    const logins = keepLogins(this.keptLogins(id), event, this.host.apiKeyLogins())
    this.saveLogins(id, logins)
    this.host.record(id, event)
  }

  /**
   * Providers skipped as automatic destinations: those proven incompatible on this host and, for a thread that answers
   * someone who may only ask, those that cannot hold its limit.
   */
  private async blockedProviders(taskId?: string): Promise<ReadonlySet<AgentProvider>> {
    return new Set([...(await this.brokenProviders()), ...this.barredProviders(taskId)])
  }

  private async brokenProviders(): Promise<ReadonlySet<AgentProvider>> {
    return process.env.RAMU_FAKE_AGENT === '1'
      ? new Set<AgentProvider>()
      : await launchCompatibility.blockedProviders(AGENT_PROVIDERS)
  }

  /** The providers that run here but cannot hold the limit of a thread that answers someone who may only ask. */
  private barredProviders(taskId?: string): AgentProvider[] {
    return taskId && answersAsker(this.db, taskId)
      ? AGENT_PROVIDERS.filter((provider) => !ASKER_PROVIDERS.has(provider))
      : []
  }

  /**
   * Apply user changes to model, effort or access. Changing settings restarts the provider's process, which would end
   * its own sub-agents and background commands, so while they run the change waits for them unless `now` is asked for.
   * With `when === 'next'`, a running turn also finishes before the switch takes effect.
   */
  async configure(id: string, settings: AgentSettings, when?: 'now' | 'next'): Promise<AgentSessionInfo> {
    const outcome = await this.runConfigure(id, settings, when, false)
    return outcome.session
  }

  /**
   * Same per-thread switch logic as `configure`, for bulk changes: always defers running turns (`next`), throws on
   * validation/handoff refusals without polluting the thread's transcript, and returns what changed for Undo.
   */
  async configureForBulk(
    id: string,
    settings: AgentSettings,
  ): Promise<{
    session: AgentSessionInfo
    deferred: boolean
    changed: boolean
    previous: AgentSettings
    applied: AgentSettings
  }> {
    return this.runConfigure(id, settings, 'next', true)
  }

  private async runConfigure(
    id: string,
    settings: AgentSettings,
    when: 'now' | 'next' | undefined,
    throwOnRefusal: boolean,
  ): Promise<{
    session: AgentSessionInfo
    deferred: boolean
    changed: boolean
    previous: AgentSettings
    applied: AgentSettings
  }> {
    const s = this.host.get(id)
    const current = s.settings
    const waiting = this.waitingSettings(id)
    const effectiveCurrent = waiting ?? current
    // The per-thread auto-resume choice changes only through setAutoResume, so a settings save never drops or sets it.
    const { autoResume: _ignored, ...incoming } = settings
    settings = current.autoResume === undefined ? incoming : { ...incoming, autoResume: current.autoResume }
    const accountId = this.requestedLogin(s, settings)
    // A request that names the default login keeps naming it: dropped here, it would read as naming none, and the
    // thread's current login would be filled back in.
    if (accountId && accountId !== 'default') settings = { ...settings, accountId }
    // A model or login the person picks is theirs: automatic fallback and rerouting leave it alone from then on, and at
    // a limit the thread waits for that one's reset. Turning fallback back on is a change of their own too.
    const asked = settings.autoFallback
    if (!sameRoute(current, settings)) settings = { ...settings, autoFallback: false }
    if (sameSettings(current, settings)) {
      this.dropWaiting(id)
      return {
        session: this.host.get(id),
        deferred: false,
        changed: !!waiting,
        previous: effectiveCurrent,
        applied: settings,
      }
    }
    // Changing what answers a turn restarts it, which would withdraw the question or approval it waits on. Access
    // applies at once, since a person loosens it to get past exactly that. With `next`, an active running turn also
    // finishes before the switch takes effect.
    // Refused before anything changes, whoever asks and from wherever, so the thread and its wait stay as they were.
    if (settings.provider !== s.provider && !ASKER_PROVIDERS.has(settings.provider) && answersAsker(this.db, s.taskId))
      throw new Error(ASKER_STAYS)
    const running = WRITING_STATES.includes(s.state)
    const turn =
      (when === 'next' && running) ||
      (s.state === 'needs-input' && current.access === settings.access && current.autoFallback === asked)
    if (when !== 'now' && (turn || this.host.hasNativeWork(id))) {
      if (throwOnRefusal) {
        await this.host.validateSettings(settings)
        const sameIdentity =
          settings.provider === s.provider && (settings.accountId ?? 'default') === (s.settings.accountId ?? 'default')
        const plan = this.host.planTransition(
          id,
          settings,
          !sameIdentity && settings.provider === s.provider ? 'account' : 'switch',
        )
        if (!plan.fits)
          throw new Error(
            `The conversation is too large to carry to ${providerName(settings.provider)} in one handoff. Keep this model, start a new thread from a summary, or pick a model with a larger context window.`,
          )
      }
      if (waiting && sameSettings(waiting, settings))
        return {
          session: this.host.get(id),
          deferred: true,
          changed: false,
          previous: effectiveCurrent,
          applied: settings,
        }
      this.host.record(id, {
        kind: 'settings-waiting',
        settings,
        previous: current,
        ...(turn ? { turn: true as const } : {}),
      })
      return {
        session: this.host.get(id),
        deferred: true,
        changed: true,
        previous: effectiveCurrent,
        applied: settings,
      }
    }
    // A thread held at a usage limit, or queued to try again, is waiting on the choice it had: the waiting turn goes on
    // the new model or login at once, or, when that one is at its limit too, waits for its reset instead.
    const unblocks = !!this.host.providerWait(id) && !sameRoute(current, settings)
    const limited = unblocks && this.choiceLimited(s, settings)
    let updated: AgentSessionInfo
    try {
      updated = await this.applySettings(
        id,
        settings,
        unblocks ? (limited ? WAIT_ON_CHOICE : RESUME_ON_CHOICE) : undefined,
      )
    } catch (error) {
      if (throwOnRefusal || !refusedChange(error)) throw error
      // A refused change is part of the thread's story, shown where it happened rather than beside the composer.
      this.host.record(id, { kind: 'error', message: settingsFailure(error) })
      return {
        session: this.host.get(id),
        deferred: false,
        changed: false,
        previous: effectiveCurrent,
        applied: current,
      }
    }
    this.dropWaiting(id)
    this.holds.delete(id)
    if (limited) this.host.waitForGoalProvider(id)
    else if (unblocks)
      void this.host
        .retryLimitNow(id)
        .catch((error: unknown) => this.host.record(id, { kind: 'error', message: settingsFailure(error) }))
    return {
      session: updated,
      deferred: false,
      changed: true,
      previous: effectiveCurrent,
      applied: updated.settings,
    }
  }

  /** Whether the usage readings already show the chosen model's login at its limit, so trying it would only meet it. */
  private choiceLimited(s: AgentSessionInfo, settings: AgentSettings): boolean {
    const account = this.requestedLogin(s, settings) || providerAccountId(settings.provider) || 'default'
    const own = (this.routing(settings, s.taskId)?.all ?? []).filter(
      (reading) => reading.provider === settings.provider && (reading.accountId || 'default') === account,
    )
    return isOver(peakFor(own, settings.provider, settings.model, Date.now()), null)
  }

  /**
   * Takes a thread that answers someone who may only ask back to the provider it left, with the model and login it had
   * there, and runs the request it left unanswered, once. False when the thread is not in that place. Only a person's
   * **Retry** asks for it, since staying where it is can only fail.
   */
  switchBack(id: string): Promise<boolean> {
    // Pressed twice, or on two devices: the second joins the first.
    const under = this.goingBack.get(id) ?? this.goBack(id).finally(() => this.goingBack.delete(id))
    this.goingBack.set(id, under)
    return under
  }

  private readonly goingBack = new Map<string, Promise<boolean>>()

  private async goBack(id: string): Promise<boolean> {
    const s = this.host.get(id)
    if (ASKER_PROVIDERS.has(s.provider) || !answersAsker(this.db, s.taskId)) return false
    const before = this.host
      .eventsOfKinds(id, ['settings'])
      .flatMap((event) => (event.kind === 'settings' && !event.agentId ? [event.previous, event.settings] : []))
      .findLast((settings) => settings && ASKER_PROVIDERS.has(settings.provider))
    const { accountId: _login, ...rest } = s.settings
    const settings: AgentSettings = before ?? {
      ...rest,
      provider: [...ASKER_PROVIDERS][0]!,
      model: '',
      effort: null,
      serviceTier: 'standard',
    }
    const waits = !!this.host.providerWait(id)
    const open = waits || unanswered(this.host.eventsOfKinds(id, ['user', 'result']))
    await this.applySettings(id, settings, SWITCH_BACK)
    this.dropWaiting(id)
    this.holds.delete(id)
    if (waits) await this.host.retryLimitNow(id)
    else if (open) await this.host.send(id, LIMIT_CONTINUATION, [], undefined, false, undefined, true)
    return true
  }

  /** A settings change waiting for the turn, or the provider's own sub-agents and background commands, to finish. */
  waitingSettings(id: string): AgentSettings | null {
    return this.host.latestEvent(id, 'settings-waiting')?.settings ?? null
  }

  private dropWaiting(id: string): void {
    if (this.waitingSettings(id)) this.host.record(id, { kind: 'settings-waiting', settings: null })
  }

  /** Applies a change that waited for the turn or provider's own work, once that work has ended. */
  async applyWaiting(id: string): Promise<void> {
    const settings = this.waitingSettings(id)
    if (!settings || this.host.hasNativeWork(id) || this.host.transitioning.has(id)) return
    const state = this.host.get(id).state
    if (state === 'needs-input' || WRITING_STATES.includes(state)) return
    try {
      await this.configure(id, settings)
    } catch (error) {
      this.dropWaiting(id)
      this.host.record(id, { kind: 'error', message: settingsFailure(error) })
    }
  }

  /**
   * A thread whose login was turned off or removed since it last ran moves to the next login that is on, as if the
   * person had picked it, instead of failing at launch. Nothing happens while its login is on or when no other is.
   */
  private async leaveLoginTurnedOff(id: string): Promise<boolean> {
    const s = this.host.get(id)
    const config = this.host.preferences()?.providerBinaries
    if (!config) return false
    // What this thread's identity may use, from the same preferences the launch check reads.
    const next = usableAccountId(identityConfiguration(config, s.taskId), s.provider, s.settings.accountId)
    // No login is on: the launch check says so.
    if (!next || next === (s.settings.accountId || 'default')) return false
    await this.applySettings(
      id,
      { ...s.settings, accountId: next },
      `${providerName(s.provider)} login turned off — continuing on ${this.loginWord(s.provider, false)}`,
    )
    return true
  }

  /**
   * The login a settings change runs on. One the person picked is kept, so a login that is off is refused rather than
   * swapped. A login carried over (the thread's own, or the provider's selected one) that is off since gives way to the
   * first login still on, so choosing a model never fails on a default login that was turned off.
   */
  private requestedLogin(s: AgentSessionInfo, settings: AgentSettings): string | undefined {
    const carried = settings.provider === s.provider ? s.settings.accountId : providerAccountId(settings.provider)
    const picked =
      settings.accountId !== undefined &&
      (settings.provider !== s.provider || (settings.accountId || 'default') !== (s.settings.accountId || 'default'))
    if (picked) return settings.accountId
    const wanted = settings.accountId ?? carried
    const config = this.host.preferences()?.providerBinaries
    if (!config) return wanted
    return usableAccountId(identityConfiguration(config, s.taskId), settings.provider, wanted) ?? wanted
  }

  /** Moves a chat to other settings (any provider): ends the old process, keeps or hands over the conversation, relaunches if it was mid-request. */
  private async applySettings(
    id: string,
    settings: AgentSettings,
    reason?: string,
    limitMove = false,
  ): Promise<AgentSessionInfo> {
    if (this.host.transitioning.has(id)) throw new Error('Provider switch already in progress')
    const s = this.host.get(id)
    const accountId = this.requestedLogin(s, settings)
    if (accountId && accountId !== 'default') settings = { ...settings, accountId }
    const sameIdentity =
      settings.provider === s.provider && (settings.accountId ?? 'default') === (s.settings.accountId ?? 'default')
    if (sameSettings(s.settings, settings)) return s
    const revision = this.host.revisions.get(id) ?? 0
    this.host.transitioning.add(id)
    try {
      await this.host.validateSettings(settings)
      if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0))
        throw new Error('Provider switch cancelled')
      // A login the thread used before resumes its own session and gets only what it missed; a new one gets the whole
      // conversation, and a conversation too large for it is refused here, before anything changes.
      const plan = this.host.planTransition(
        id,
        settings,
        !sameIdentity && settings.provider === s.provider ? 'account' : 'switch',
      )
      if (!plan.fits)
        throw new Error(
          `The conversation is too large to carry to ${providerName(settings.provider)} in one handoff. Keep this model, start a new thread from a summary, or pick a model with a larger context window.`,
        )
      const resume = plan.resume
      const handoffInfo = plan.info
      // MCP connector access belongs to the login a chat runs on: say what the new one still lacks, never why it was chosen.
      // Checked while the old process still runs, so a slow service never leaves the chat stopped; a model or effort
      // change on the same login says nothing.
      const mcpAttention = sameIdentity
        ? undefined
        : await this.host
            .mcpDestination()?.(s, settings)
            .catch(() => [])
      if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0))
        throw new Error('Provider switch cancelled')
      // Terminate the old process before releasing its checkout or starting another provider.
      this.host.halt(id)
      await this.host.draining.get(id)
      if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0))
        throw new Error('Provider switch cancelled')
      plan.copy?.()
      if (!sameIdentity) this.host.rememberSession(id)
      this.db
        .prepare('UPDATE agent_sessions SET provider = ?, settings = ?, provider_session_id = ? WHERE id = ?')
        .run(settings.provider, JSON.stringify(settings), resume, id)
      this.recordMove(id, {
        kind: 'settings',
        settings,
        reason:
          reason ??
          (WRITING_STATES.includes(s.state)
            ? 'Changed settings — continuing the current request'
            : 'Changed conversation settings'),
        handoff: !!handoffInfo,
        previous: s.settings,
        ...(limitMove ? { limitMove } : {}),
        ...(handoffInfo ? { handoffInfo } : {}),
        ...(mcpAttention?.length ? { mcpAttention } : {}),
        ...this.omissions(s, settings),
      })
      if (WRITING_STATES.includes(s.state)) {
        this.host.transitioning.delete(id)
        this.host.launch(
          id,
          'Continue the unfinished user request with the updated conversation settings. Check existing files and tool results before repeating any completed action.',
          resume,
          false,
        )
      } else this.host.setState(id, 'restored')
      return this.host.get(id)
    } finally {
      this.host.transitioning.delete(id)
    }
  }

  /**
   * Names of the attention items this thread has already called, so losing them would break work in progress. A
   * connection the thread never used is only noted on the settings event; it does not stop a fallback.
   */
  private requiredLost(id: string, attention: { name: string; connectionId?: string }[]): string[] {
    const ids = attention.flatMap((item) => (item.connectionId ? [item.connectionId] : []))
    if (!ids.length) return []
    const tools = this.host
      .eventsOfKinds(id, ['tool-use'])
      .flatMap((event) => (event.kind === 'tool-use' && !event.agentId ? [event.name] : []))
    const used = connectionsUsed(tools, ids)
    return attention.filter((item) => item.connectionId && used.has(item.connectionId)).map((item) => item.name)
  }

  /**
   * The next login of the provider that has room, preferring one that lacks none of the thread's MCP connector connections.
   * Bounded: at most five candidates are checked, each at most as slowly as one destination check.
   */
  private async readyAccount(
    s: AgentSessionInfo,
    routing: NonNullable<ReturnType<FallbackRouter['routing']>>,
    catalogs: ProviderCatalog[],
    switchAt: Parameters<FallbackRouter['otherAccount']>[3],
    tried: Set<string>,
  ): Promise<{ account: string; attention: Awaited<ReturnType<FallbackRouter['mcpAttention']>> } | null> {
    const skipped = new Set(tried)
    let first: { account: string; attention: Awaited<ReturnType<FallbackRouter['mcpAttention']>> } | null = null
    for (let candidate = 0; candidate < 5; candidate++) {
      const account = this.otherAccount(s.settings, routing, catalogs, switchAt, skipped)
      if (!account) break
      const attention = await this.mcpAttention(s, { ...s.settings, accountId: account })
      if (!attention.length) return { account, attention }
      first ??= { account, attention }
      skipped.add(accountKey(s.provider, account))
    }
    return first
  }

  /** MCP connector connections the destination login still lacks; empty when the login did not change. */
  private async mcpAttention(s: AgentSessionInfo, next: AgentSettings) {
    if (next.provider === s.provider && (next.accountId ?? 'default') === (s.settings.accountId ?? 'default')) return []
    return (
      (await this.host
        .mcpDestination()?.(s, next)
        .catch(() => [])) ?? []
    )
  }

  /**
   * What the destination login lacks from the thread's agent setup, resolved on this host before launch. A missing
   * approval or sign-in is reported next to the switch and never read as a usage limit; the request continues without
   * those tools rather than as though they were present.
   */
  private omissions(session: AgentSessionInfo, settings: AgentSettings): { setupOmissions?: SetupOmission[] } {
    try {
      const found = this.host.setupOmissions()?.(session, settings) ?? []
      return found.length ? { setupOmissions: found } : {}
    } catch {
      return {}
    }
  }

  /** Clear the hold to allow usage-limit fallback again. */
  holdProvider(id: string, scope: 'message' | 'chat' | null): void {
    if (scope) this.holds.set(id, scope)
    else this.holds.delete(id)
  }

  providerHold(id: string): 'message' | 'chat' | null {
    return this.holds.get(id) ?? null
  }

  /** Where the next message would run, using the routing a send applies. Reads only: it changes nothing and fetches nothing. */
  async nextRoute(id: string): Promise<NextMessageRoute> {
    const s = this.host.get(id)
    const routing = this.routing(s.settings, s.taskId)
    if (!routing) return { state: 'unknown' }
    const catalogs = await this.host.catalog()
    const next = await this.nextSend(s, routing, catalogs)
    const wait = this.host.providerWait(id)
    if (!wait || wait.cause === 'network') return next
    const tried = { attempted: this.attempted.get(id), attemptedAccounts: this.attemptedAccounts.get(id) }
    const context = { ...this.knownContext(routing, catalogs, s.taskId), ...tried, logins: this.loginsOf(id) }
    const choice = limitChoice(s.settings, this.startOrder(catalogs, routing.prefs, s.taskId), context)
    const noFallback =
      next.state === 'switch'
        ? null
        : this.noFallback(
            s.settings,
            this.limitOrder(catalogs, routing.prefs, s.taskId, !this.host.unsent(id)),
            context,
            {
              autoResume: effectiveAutoResume(s.settings, routing.prefs.fallback).value,
              refused: !!wait.reason,
              asksOnly: answersAsker(this.db, s.taskId),
            },
          )
    return { ...next, ...(choice ? { choice } : {}), ...(noFallback ? { noFallback } : {}) }
  }

  private async nextSend(
    s: AgentSessionInfo,
    routing: NonNullable<ReturnType<FallbackRouter['routing']>>,
    catalogs: ProviderCatalog[],
  ): Promise<NextMessageRoute> {
    const { id } = s
    const policy = this.policyOf(catalogs, routing.prefs)
    const decision = planRoute(s.settings, policy.order, {
      usage: routing.usage,
      accounts: routing.accounts,
      apiKeyLogins: this.host.apiKeyLogins(),
      signedOut: this.host.signedOutLogins(),
      catalogs,
      switchAt: policy.switchAt,
      now: Date.now(),
      attemptedAccounts: this.attemptedAccounts.get(id),
      blocked: await this.blockedProviders(s.taskId),
      logins: this.loginsOf(id),
    })
    if (!decision) {
      const back =
        !this.holds.has(id) && s.settings.autoFallback
          ? await this.returnStep(s, routing, catalogs, policy.switchAt, false)
          : null
      if (!back) return { state: 'stays' }
      return {
        state: 'switch',
        provider: back.settings.provider,
        model: back.settings.model,
        ...(back.settings.accountId ? { accountId: back.settings.accountId } : {}),
        reason: back.reason,
        held: null,
      }
    }
    const { provider, model, accountId } = decision.step
    return {
      state: 'switch',
      provider,
      model,
      ...(accountId ? { accountId } : {}),
      reason: decision.reason,
      held: this.holds.get(id) ?? null,
    }
  }

  /** Preferences and usage, once the app has provided them; tests run without. */
  routing(
    settings?: AgentSettings,
    taskId?: string,
  ): {
    prefs: AppPreferences
    usage: UsageReading[]
    all: UsageReading[]
    accounts: NonNullable<RouteContext['accounts']>
  } | null {
    const source = this.host.preferencesSource()
    const usage = this.host.usage()
    if (!source || !usage) return null
    // Only the logins the thread's identity may use: its own and those for every identity.
    const loaded = source()
    const prefs = taskId
      ? { ...loaded, providerBinaries: identityConfiguration(loaded.providerBinaries, taskId) }
      : loaded
    const all = usage.all?.() ?? usage.list()
    return {
      prefs,
      usage: usage.list(
        settings ? { [settings.provider]: settings.accountId ?? providerAccountId(settings.provider) } : {},
      ),
      all,
      accounts: { configuration: prefs.providerBinaries, usage: all },
    }
  }

  /** Another login of the same provider that runs on an API key and has room, when automatic fallback is on; null otherwise. */
  otherAccount(
    settings: AgentSettings,
    routing: { prefs: AppPreferences },
    catalogs: ProviderCatalog[],
    switchAt: SwitchThreshold,
    tried?: ReadonlySet<string>,
  ): string | null {
    if (!settings.autoFallback || !supportsProviderAccounts(settings.provider)) return null
    if (launchCompatibility.isBlocked(settings.provider)) return null
    if (namesLogins(routing.prefs.fallback.order ?? [], settings.provider)) return null
    const accounts = providerAccountOrder(routing.prefs.providerBinaries, settings.provider)
    if (accounts.length < 2) return null
    return nextAccount(settings, accounts, {
      usage: this.host.usage()?.all?.() ?? [],
      catalogs,
      switchAt,
      attempted: tried,
      apiKeyLogins: this.host.apiKeyLogins(),
      signedOut: this.host.signedOutLogins(),
    })
  }

  /** Waits briefly for a current reading of the provider's other logins; a slow read never holds up the chat. */
  async freshAccountUsage(provider: AgentProvider): Promise<void> {
    const refresh = this.host.refreshAccountUsage()
    if (!refresh) return
    await Promise.race([
      refresh(provider).catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 8_000).unref()),
    ])
  }

  /**
   * A login as the host's own notices name it: never by label or email. The host cannot know whether the screen that
   * shows a notice may show account names, so the transcript's settings change names the logins itself, as that
   * device's "Show account names" setting allows.
   */
  private loginWord(provider: AgentProvider, current: boolean): string {
    return current ? `this ${providerName(provider)} login` : `another ${providerName(provider)} login`
  }

  /** Fallback order and threshold for a session; a helper follows its thread's. */
  policyOf(catalogs: ProviderCatalog[], prefs?: AppPreferences): { order: FallbackStep[]; switchAt: SwitchThreshold } {
    // null is the explicit "only at the limit" policy, not a missing preference.
    return {
      order: this.orderOf(catalogs, prefs),
      switchAt: prefs ? prefs.fallback.switchAt : DEFAULT_FALLBACK_PREFERENCES.switchAt,
    }
  }

  orderOf(catalogs: ProviderCatalog[], prefs?: AppPreferences): FallbackStep[] {
    return prefs?.fallback.order ?? defaultOrder(catalogs)
  }

  withStep(settings: AgentSettings, step: FallbackStep & { accountId?: string }): AgentSettings {
    return {
      ...settings,
      accountId:
        step.accountId ??
        (step.provider === settings.provider
          ? (settings.accountId ?? providerAccountId(settings.provider))
          : providerAccountId(step.provider)),
      provider: step.provider,
      model: step.model,
      effort: step.effort,
      serviceTier: step.serviceTier ?? 'standard',
    }
  }

  /**
   * The fallback order for a thread that has not begun: one an agent starts moves only to providers the person allows
   * for started threads.
   */
  private startOrder(catalogs: ProviderCatalog[], prefs: AppPreferences | undefined, taskId?: string): FallbackStep[] {
    const order = this.orderOf(catalogs, prefs)
    if (!prefs || !taskId || !startedByAgent(this.db, taskId)) return order
    const allowed = allowedProviders(prefs)
    return order.filter((step) => providerAllowed(allowed, step.provider))
  }

  /** The rows a thread may move to at a limit, and whether the allowed providers for started threads left some out. */
  private limitOrder(catalogs: ProviderCatalog[], prefs: AppPreferences, taskId: string, begun: boolean) {
    const all = this.orderOf(catalogs, prefs)
    const rows = begun ? all : this.startOrder(catalogs, prefs, taskId)
    return { rows, narrowed: rows.length < all.length }
  }

  /** Why a thread at its limit stays there, from the checks a switch makes; null when a row can take over. */
  private noFallback(
    settings: AgentSettings,
    { rows, narrowed }: { rows: FallbackStep[]; narrowed: boolean },
    context: RouteContext & Required<Pick<RouteContext, 'accounts'>>,
    { autoResume, refused, asksOnly }: { autoResume: boolean; refused?: boolean; asksOnly?: boolean },
  ): NoFallbackReason | null {
    if (!settings.autoFallback) return autoResume ? 'wait' : 'stop'
    if (!context.catalogs.length) return null
    const { provider, model } = settings
    const accountId = settings.accountId ?? providerAccountOrder(context.accounts.configuration, provider)[0]
    const from = { provider, model, ...(accountId ? { accountId } : {}) }
    const attempted = new Set([...(context.attempted ?? []), settingsKey(settings, context.catalogs)])
    const reason = noFallbackOf(rows.map((row) => fallbackRowState(row, { ...context, attempted, from })))
    if (asksOnly && reason && reason !== 'limited') return 'asks-only'
    if (reason === 'empty' && narrowed) return 'not-allowed'
    return reason === 'limited' && refused ? 'refused' : reason
  }

  /** `route` from what is already known, for a list that cannot wait on a provider. `id` skips what it has tried. */
  startRoute(settings: AgentSettings, taskId: string, id?: string): RouteDecision | null {
    const routing = this.routing(settings, taskId)
    if (!routing) return null
    const catalogs = this.host.knownCatalogs()
    return planRoute(settings, this.startOrder(catalogs, routing.prefs, taskId), {
      ...this.knownContext(routing, catalogs, taskId),
      attempted: id ? this.attempted.get(id) : undefined,
      attemptedAccounts: id ? this.attemptedAccounts.get(id) : undefined,
      logins: id ? this.loginsOf(id) : this.taskLogins(taskId),
    })
  }

  private knownContext(
    routing: NonNullable<ReturnType<FallbackRouter['routing']>>,
    catalogs: ProviderCatalog[],
    taskId?: string,
  ): RouteContext & Required<Pick<RouteContext, 'accounts'>> {
    return {
      usage: routing.usage,
      accounts: routing.accounts,
      apiKeyLogins: this.host.apiKeyLogins(),
      signedOut: this.host.signedOutLogins(),
      catalogs,
      switchAt: routing.prefs.fallback.switchAt,
      blocked: new Set([
        ...AGENT_PROVIDERS.filter((provider) => launchCompatibility.isBlocked(provider)),
        ...this.barredProviders(taskId),
      ]),
    }
  }

  /**
   * The usage limit that keeps a thread from starting, with where the person can move it in one press and why it does
   * not move by itself. Null when its login has room, or when it moves by itself once it starts. `held` is a thread the
   * provider already refused, with when it tries again; `begun` one with work done; `prefer` is the login its starter is
   * on, offered first.
   */
  startLimit(
    settings: AgentSettings,
    taskId: string,
    {
      held,
      begun = false,
      prefer,
    }: { held?: { retryAt: number | null; refused?: boolean }; begun?: boolean; prefer?: string } = {},
  ): StartLimit | null {
    const routing = this.routing(settings, taskId)
    if (!routing) return null
    const { provider } = settings
    const configuration = routing.prefs.providerBinaries
    const own = settings.accountId ?? providerAccountOrder(configuration, provider)[0] ?? 'default'
    const catalogs = this.host.knownCatalogs()
    const model =
      resolveStep({ id: '', provider, model: settings.model, effort: null }, catalogs)?.model ?? settings.model
    const readingsOf = (accountId: string) =>
      routing.all.filter(
        (reading) =>
          reading.provider === provider &&
          (reading.accountId ?? 'default') === accountId &&
          !!peakFor([reading], provider, model),
      )
    const hit = readingsOf(own).filter((reading) => isOver(reading, null))
    if (!hit.length && !held) return null
    const soon = !!this.startRoute(settings, taskId)
    if (!held && soon) return null
    // Every window that is full holds it, so the last one to reset does.
    const last = [...hit].sort((a, b) => (b.resetsAt ?? Infinity) - (a.resetsAt ?? Infinity))[0]
    const order = this.limitOrder(catalogs, routing.prefs, taskId, begun)
    const known = { ...this.knownContext(routing, catalogs, taskId), logins: this.taskLogins(taskId) }
    const to = limitChoice(settings, order.rows, known, prefer)
    const noFallback = soon
      ? null
      : this.noFallback(settings, order, known, {
          autoResume: effectiveAutoResume(settings, routing.prefs.fallback).value,
          refused: held?.refused,
          asksOnly: answersAsker(this.db, taskId),
        })
    return {
      on: { ...bulkModelChoiceFromSettings(settings), accountId: own },
      until: last ? (last.resetsAt ?? null) : (held?.retryAt ?? null),
      ...(last ? { limit: { window: last.window, ...(last.scope ? { scope: last.scope } : {}) } } : {}),
      ...(to ? { moveTo: to } : {}),
      ...(noFallback ? { noFallback } : {}),
    }
  }

  /** Keeps where a limit moved a thread that had not begun, for its row to say. */
  private keepStartMove(taskId: string, from: AgentSettings, to: AgentSettings, peak?: UsageReading): void {
    const place = (settings: AgentSettings) => ({
      provider: settings.provider,
      accountId: settings.accountId ?? 'default',
    })
    const move: StartMove = {
      from: place(from),
      to: place(to),
      ...(peak ? { limit: { window: peak.window, ...(peak.scope ? { scope: peak.scope } : {}) } } : {}),
    }
    this.db
      .prepare('INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(startMoveKey(taskId), JSON.stringify(move))
  }

  startMove(taskId: string, settings: AgentSettings): StartMove | null {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(startMoveKey(taskId)) as
      { value: string } | undefined
    if (!row) return null
    const move = JSON.parse(row.value) as StartMove
    return move.to.provider === settings.provider && move.to.accountId === (settings.accountId ?? 'default')
      ? move
      : null
  }

  /** Route foreground and background work only when its model reaches the usage threshold. */
  async route(settings: AgentSettings, taskId?: string): Promise<RouteDecision | null> {
    let routing = this.routing(settings, taskId)
    if (!routing || !settings.autoFallback) return null
    const catalogs = await this.host.catalog()
    const model =
      resolveStep({ id: '', provider: settings.provider, model: settings.model, effort: null }, catalogs)?.model ??
      settings.model
    if (isOver(peakFor(routing.usage, settings.provider, model), routing.prefs.fallback.switchAt)) {
      await this.freshAccountUsage(settings.provider)
      routing = this.routing(settings, taskId) ?? routing
    }
    return planRoute(settings, this.startOrder(catalogs, routing.prefs, taskId), {
      usage: routing.usage,
      accounts: routing.accounts,
      apiKeyLogins: this.host.apiKeyLogins(),
      signedOut: this.host.signedOutLogins(),
      catalogs,
      switchAt: routing.prefs.fallback.switchAt,
      blocked: await this.blockedProviders(taskId),
      logins: this.taskLogins(taskId),
    })
  }

  /** Explains a switch made before a chat started. */
  noteRoute(id: string, from: AgentSettings, to: AgentSettings, { reason, peak }: RouteDecision): void {
    this.keepStartMove(this.host.get(id).taskId, from, to, peak)
    this.recordMove(id, {
      kind: 'settings',
      settings: to,
      reason: `${reason} — continuing ${from.provider === to.provider && from.accountId !== to.accountId ? `on ${this.loginWord(to.provider, false)}` : `with ${providerName(to.provider)}`}`,
      handoff: false,
      previous: from,
      limitMove: true,
    })
  }

  private async crowdsOut(id: string, settings: AgentSettings, request: string, attachments: Attachment[]) {
    // A login already at its limit would only fail the message, so there is nothing to stay for.
    const s = this.host.get(id)
    if (this.choiceLimited(s, s.settings)) return false
    // Validating is what tells the host the model's context size.
    await this.host.validateSettings(settings)
    return this.host.crowdsOutHandoff(id, settings, request, attachments)
  }

  /**
   * Before sending, fall back only at the usage threshold, respecting explicit composer holds. A move that would leave
   * no room to carry the conversation beside this message is not made: the working session takes it.
   */
  async switchBeforeSend(id: string, request: string, attachments: Attachment[]): Promise<boolean> {
    await this.applyWaiting(id)
    if (await this.leaveLoginTurnedOff(id)) return true
    const s = this.host.get(id)
    let routing = this.routing(s.settings, s.taskId)
    if (!routing) return false
    const catalogs = await this.host.catalog()
    const policy = this.policyOf(catalogs, routing.prefs)
    const model =
      resolveStep({ id: '', provider: s.provider, model: s.settings.model, effort: null }, catalogs)?.model ??
      s.settings.model
    if (
      !this.holds.has(id) &&
      s.settings.autoFallback &&
      isOver(peakFor(routing.usage, s.provider, model), policy.switchAt)
    ) {
      const tried = this.attemptedAccounts.get(id) ?? new Set<string>()
      tried.add(accountKey(s.provider, s.settings.accountId))
      this.attemptedAccounts.set(id, tried)
      await this.freshAccountUsage(s.provider)
      routing = this.routing(s.settings, s.taskId) ?? routing
    }
    const decision = planRoute(s.settings, policy.order, {
      usage: routing.usage,
      accounts: routing.accounts,
      apiKeyLogins: this.host.apiKeyLogins(),
      signedOut: this.host.signedOutLogins(),
      catalogs,
      switchAt: policy.switchAt,
      now: Date.now(),
      attemptedAccounts: this.attemptedAccounts.get(id),
      blocked: await this.blockedProviders(s.taskId),
      logins: this.loginsOf(id),
    })
    const hold = this.holds.get(id)
    if (!decision && !hold && s.settings.autoFallback) {
      const back = await this.returnStep(s, routing, catalogs, policy.switchAt, true)
      if (back && !(await this.crowdsOut(id, back.settings, request, attachments))) {
        this.attempted.delete(id)
        this.attemptedAccounts.delete(id)
        await this.applySettings(id, back.settings, back.reason)
        return true
      }
    }
    if (!decision) {
      if (hold === 'chat') this.holds.delete(id)
      return false
    }
    if (hold === 'message') {
      this.holds.delete(id)
      return false
    }
    if (hold === 'chat') return false
    if (await this.crowdsOut(id, this.withStep(s.settings, decision.step), request, attachments)) return false
    if (decision.step.accountId)
      this.attemptedAccounts.get(id)?.add(accountKey(decision.step.provider, decision.step.accountId))
    await this.applySettings(
      id,
      this.withStep(s.settings, decision.step),
      `${decision.reason} — continuing ${decision.step.provider === s.provider && decision.step.accountId !== s.settings.accountId ? `on ${this.loginWord(s.provider, false)}` : `with ${providerName(decision.step.provider)}`}`,
      true,
    )
    return true
  }

  /**
   * Where a thread that usage limits moved should go back to, once that has room again: the settings before its first
   * limit move, when no change of the person's own came after. It goes back only on fresh usage proving room, read after
   * the move, so a provider that reports no usage, or one still limited, keeps the thread where it is. `refresh` reads
   * the origin's usage when the stored reading is too old to say; a preview passes false and fetches nothing.
   */
  private async returnStep(
    s: AgentSessionInfo,
    routing: NonNullable<ReturnType<FallbackRouter['routing']>>,
    catalogs: ProviderCatalog[],
    switchAt: SwitchThreshold,
    refresh: boolean,
  ): Promise<{ settings: AgentSettings; reason: string } | null> {
    const origin = limitOrigin(this.host.eventsOfKinds(s.id, ['settings']))
    if (!origin) return null
    const target = origin.settings
    const account = target.accountId || 'default'
    const prefs = routing.prefs
    const step = resolveStep(
      { id: '', provider: target.provider, model: target.model, effort: target.effort ?? null },
      catalogs,
    )
    if (
      !step ||
      sameRoute(target, s.settings) ||
      !providerEnabled(prefs.providerBinaries, target.provider) ||
      !providerAccountOrder(prefs.providerBinaries, target.provider).includes(account) ||
      (await this.blockedProviders(s.taskId)).has(target.provider)
    )
      return null
    const now = Date.now()
    // Only a reading taken after the move, whose window has not reset since, says how much room there is now.
    const proof = (all: UsageReading[]) => {
      const own = all.filter(
        (reading) => reading.provider === target.provider && (reading.accountId || 'default') === account,
      )
      if (isOver(peakFor(own, target.provider, step.model, now), switchAt)) return 'limited'
      return own.some(
        (reading) => reading.source !== 'notice' && reading.updatedAt > origin.movedAt && readingCounts(reading, now),
      )
        ? 'room'
        : 'unknown'
    }
    let seen = proof(routing.all)
    if (seen === 'unknown' && refresh) {
      await this.freshAccountUsage(target.provider)
      seen = proof(this.routing(s.settings, s.taskId)?.all ?? routing.all)
    }
    if (seen !== 'room') return null
    const where =
      target.provider !== s.provider
        ? providerName(target.provider)
        : account !== (s.settings.accountId || 'default')
          ? `Your other ${providerName(target.provider)} login`
          : step.model
    return {
      settings: this.withStep(s.settings, { ...step, accountId: account }),
      reason: `${where} has room again — switching back`,
    }
  }

  /**
   * A low-confidence limit match (a bare "rate limit" or 429) gets one quiet retry on the same provider before the thread
   * enters the limit wait, so a misread error does not park it. False once the retry was used: the caller then waits.
   */
  retryQuietly(id: string): boolean {
    if (this.host.shutdown() || this.host.transitioning.has(id) || this.lowConfidenceRetried.has(id)) return false
    this.lowConfidenceRetried.add(id)
    const revision = this.host.revisions.get(id) ?? 0
    this.host.transitioning.add(id)
    void (async () => {
      try {
        this.host.halt(id)
        await this.host.draining.get(id)
        if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0)) return
        this.host.transitioning.delete(id)
        this.host.launch(id, LIMIT_CONTINUATION, this.host.get(id).providerSessionId, false)
      } catch (e) {
        if (!this.host.shutdown() && revision === (this.host.revisions.get(id) ?? 0)) this.host.fail(id, e)
      } finally {
        this.host.transitioning.delete(id)
      }
    })()
    return true
  }

  async fallback(id: string, confidence: 'high' | 'low' = 'high'): Promise<void> {
    const s = this.host.get(id)
    if (this.host.shutdown() || this.host.transitioning.has(id)) return
    if (confidence === 'low' && this.retryQuietly(id)) return
    if (!s.settings.autoFallback) {
      if (this.host.waitForGoalProvider(id)) return
      this.host.halt(id)
      this.host.setState(id, 'failed')
      return
    }
    const attempted = this.attempted.get(id) ?? new Set([stepKey(s.settings)])
    attempted.add(stepKey(s.settings))
    this.attempted.set(id, attempted)
    this.host.transitioning.add(id)
    const resolveAttempted = (catalogs: ProviderCatalog[]) => {
      for (const key of [...attempted]) {
        const [provider, ...rest] = key.split(':')
        attempted.add(settingsKey({ provider: provider as AgentProvider, model: rest.join(':') }, catalogs))
      }
    }
    this.host.setState(id, 'starting')
    const revision = this.host.revisions.get(id) ?? 0
    try {
      const catalogs = await this.host.catalog()
      if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0)) return
      resolveAttempted(catalogs)
      // The login that just hit its limit, so a row naming it is not tried again when no usage reading says so.
      attempted.add(
        rowKey({
          id: '',
          provider: s.provider,
          model:
            resolveStep({ id: '', provider: s.provider, model: s.settings.model, effort: null }, catalogs)?.model ??
            s.settings.model,
          effort: null,
          accountId: s.settings.accountId,
        }),
      )
      let routing = this.routing(s.settings, s.taskId)
      const configured = !!routing?.prefs.fallback.order
      const policy = this.policyOf(catalogs, routing?.prefs)
      const tried = this.attemptedAccounts.get(id) ?? new Set<string>()
      tried.add(accountKey(s.settings.provider, s.settings.accountId))
      this.attemptedAccounts.set(id, tried)
      // The limit just hit belongs to this login, so try the provider's other logins before leaving it.
      if (routing) {
        await this.freshAccountUsage(s.provider)
        routing = this.routing(s.settings, s.taskId) ?? routing
      }
      // Prefer a login that already has the thread's MCP connector access: usage decides which logins have room, and
      // connection readiness only orders them. When every candidate lacks something the first still gets the notice.
      const choice = routing ? await this.readyAccount(s, routing, catalogs, policy.switchAt, tried) : null
      const account = choice?.account ?? null
      const unsent = !!this.host.unsent(id, true)
      const accountPlan: ReturnType<SessionProcess['planTransition']> | null = !account
        ? null
        : unsent
          ? { resume: null, fits: true }
          : this.host.planSwitch(id, { provider: s.provider, accountId: account }, 'limit')
      if (account && accountPlan?.fits) {
        const accountAttention = choice!.attention
        if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0)) return
        // Never move a thread onto a login that would silently lose a connection it was already using.
        const lost = this.requiredLost(id, accountAttention)
        if (lost.length) {
          this.host.halt(id)
          await this.host.draining.get(id)
          this.host.record(id, {
            kind: 'error',
            message: `Continuing on ${this.loginWord(s.provider, false)} would leave ${lost.join(', ')} without access that this thread was using. Choose another account from the model menu, or approve ${lost.length === 1 ? 'it' : 'them'} for that login in Settings → Providers, then send again.`,
          })
          this.host.transitioning.delete(id)
          this.host.setState(id, 'failed')
          return
        }
        this.host.halt(id)
        await this.host.draining.get(id)
        if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0)) return
        tried.add(accountKey(s.provider, account))
        const accountSettings = { ...s.settings, accountId: account }
        this.host.rememberSession(id)
        if (unsent)
          this.keepStartMove(
            s.taskId,
            s.settings,
            accountSettings,
            peakFor(routing?.usage ?? [], s.provider, s.settings.model),
          )
        this.db
          .prepare('UPDATE agent_sessions SET settings = ?, provider_session_id = ? WHERE id = ?')
          .run(JSON.stringify(accountSettings), accountPlan.resume, id)
        this.recordMove(id, {
          kind: 'settings',
          settings: accountSettings,
          reason: `${providerName(s.provider)} usage limit reached on ${this.loginWord(s.provider, true)} — continuing on ${this.loginWord(s.provider, false)}`,
          handoff: !!accountPlan.info,
          previous: s.settings,
          limitMove: true,
          ...(accountPlan.info ? { handoffInfo: accountPlan.info } : {}),
          ...(accountAttention.length ? { mcpAttention: accountAttention } : {}),
          ...this.omissions(s, accountSettings),
        })
        this.host.transitioning.delete(id)
        this.host.launch(
          id,
          'Continue the unfinished request from the conversation handoff. First inspect the current files and tool results to avoid repeating completed changes.',
          accountPlan.resume,
          false,
        )
        return
      }
      this.attemptedAccounts.delete(id)
      const blocked = await this.blockedProviders(s.taskId)
      const order = unsent ? this.startOrder(catalogs, routing?.prefs, s.taskId) : policy.order
      const next = () =>
        nextStep(order, {
          usage: routing?.usage ?? [],
          accounts: routing?.accounts,
          catalogs,
          switchAt: policy.switchAt,
          attempted,
          blocked,
          apiKeyLogins: this.host.apiKeyLogins(),
          signedOut: this.host.signedOutLogins(),
          from: s.settings,
          logins: this.loginsOf(id),
        })
      // A conversation that does not fit another provider's handoff budget is never sent truncated: skip that model, and
      // if nothing else is left, hold the thread at the limit with the reason.
      let step = next()
      let plan: ReturnType<SessionProcess['planTransition']> | null = null
      let tooLarge: AgentProvider | null = null
      let rejected: string | undefined
      while (step) {
        try {
          const models = catalogs.find((catalog) => catalog.provider === step!.provider)?.models
          const model = step.model
            ? models?.find((model) => model.id === step!.model)
            : (models?.find((model) => model.isDefault) ?? models?.[0])
          const candidate = this.withStep(s.settings, step)
          // A provider or login turned off since routing read its preferences is skipped like any refused option.
          await this.host.validateLaunch(candidate)
          plan = this.host.planTransition(id, candidate, 'limit', model?.contextWindow)
          if (plan.fits) break
          tooLarge = step.provider
        } catch (error) {
          rejected = error instanceof Error ? error.message : String(error)
        }
        for (const key of triedKeys(step)) attempted.add(key)
        step = next()
      }
      if (!step) {
        this.host.halt(id)
        await this.host.draining.get(id)
        if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0)) return
        // What cannot run here is said apart from what this thread may not run on.
        const barred = new Set(this.barredProviders(s.taskId))
        const unable = [...(await this.brokenProviders())]
          .filter((provider) => !barred.has(provider))
          .map(providerName)
          .join(', ')
        const cannotRun = unable
          ? `${unable} cannot run on this host with this Ramu release. Update it or change its executable path in Settings → Providers.`
          : undefined
        const reason = tooLarge
          ? `The conversation is too large to carry to ${providerName(tooLarge)} in one handoff, so ${providerName(s.provider)} is the only option.`
          : (rejected ?? ([barred.size ? ASKER_STAYS : undefined, cannotRun].filter(Boolean).join(' ') || undefined))
        if (this.host.waitForGoalProvider(id, reason)) return
        this.host.fail(
          id,
          configured
            ? unable
              ? `Every fallback option reached a usage limit or is unavailable, and ${unable} is not compatible with this Ramu release. Update it in Settings → Providers or change models.`
              : 'Every fallback option reached a usage limit or is unavailable. Change models or try again after the limit resets.'
            : 'Both providers reached a usage limit. Change models or try again after the limit resets.',
        )
        return
      }
      for (const key of triedKeys(step)) attempted.add(key)
      const settings = this.withStep(s.settings, step)
      const same = step.provider === s.provider
      const peak = peakFor(routing?.usage ?? [], s.provider, s.settings.model)
      const resume = plan?.resume ?? null
      const fallbackAttention = await this.mcpAttention(s, settings)
      if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0)) return
      this.host.halt(id)
      await this.host.draining.get(id)
      if (this.host.shutdown() || revision !== (this.host.revisions.get(id) ?? 0)) return
      plan?.copy?.()
      if (unsent) this.keepStartMove(s.taskId, s.settings, settings, peak)
      if (!same || (settings.accountId ?? 'default') !== (s.settings.accountId ?? 'default'))
        this.host.rememberSession(id)
      this.db
        .prepare('UPDATE agent_sessions SET provider = ?, settings = ?, provider_session_id = ? WHERE id = ?')
        .run(step.provider, JSON.stringify(settings), resume, id)
      this.recordMove(id, {
        kind: 'settings',
        settings,
        reason: `${providerName(s.provider)} usage limit reached${peak ? ` (${limitReason(s.provider, peak).replace(`${providerName(s.provider)}'s `, '')})` : ''} — continuing ${same && s.settings.model === step.model ? `on ${this.loginWord(s.provider, false)}` : `with ${providerName(step.provider)}${same ? ` on ${step.model}` : ''}`}`,
        handoff: !!plan?.info,
        previous: s.settings,
        limitMove: true,
        ...(plan?.info ? { handoffInfo: plan.info } : {}),
        ...(fallbackAttention.length ? { mcpAttention: fallbackAttention } : {}),
        ...this.omissions(s, settings),
      })
      this.host.transitioning.delete(id)
      this.host.launch(
        id,
        'Continue the unfinished request from the conversation handoff. First inspect the current files and tool results to avoid repeating completed changes.',
        resume,
        false,
      )
    } catch (e) {
      if (!this.host.shutdown() && revision === (this.host.revisions.get(id) ?? 0)) this.host.fail(id, e)
    } finally {
      this.host.transitioning.delete(id)
    }
  }
}

/**
 * The settings a thread had before usage limits moved it, and when the latest of those moves happened. Null when the
 * latest change of provider, model or login was the person's own, or the thread was never moved by a limit.
 */
function limitOrigin(events: AgentEvent[]): { settings: AgentSettings; movedAt: number } | null {
  let settings: AgentSettings | null = null
  let movedAt: number | null = null
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!
    if (event.kind !== 'settings' || event.agentId || !event.previous) continue
    if (event.limitMove) {
      settings = event.previous
      movedAt ??= event.at ?? 0
    } else if (!sameRoute(event.previous, event.settings)) break
  }
  return settings ? { settings, movedAt: movedAt ?? 0 } : null
}
