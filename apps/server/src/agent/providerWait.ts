import type {
  AgentEvent,
  AgentSessionInfo,
  AgentProvider,
  AgentSettings,
  AppPreferences,
  ProviderCatalog,
} from '@ramu/shared/types'
import { providerAccountOrder } from '@ramu/shared/providers/providers'
import { effectiveAutoResume, type LimitRetryResult } from '@ramu/shared/chat/providerWait'
import { goalContinues, isLimitHold, isUserPaused } from '@ramu/shared/chat/goalHold'
import { resolveStep, isOver, peakFor } from '@ramu/shared/providers/routing'
import { WRITING_STATES } from './constants'
import type { MessageDispatcher } from './messageDispatcher'
import type { GoalManager, GoalManagerHost } from './goalManager'
import type { SessionProcess } from './sessionProcess'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { UserRequests } from './userRequests'
import type { FallbackRouter } from './fallbackRouter'
import type { SessionStarter } from './sessionStarter'
import type { SessionStore } from './sessionStore'
import type { AgentService } from '../agent'
import type { Db } from '../db'

/** What ProviderWaits needs from the rest of the service. */
export interface ProviderWaitsHost
  extends
    Pick<GoalManagerHost, 'admitStart' | 'pauseHeld' | 'pauseExempt' | 'pauseAnswers'>,
    Pick<MessageDispatcher, 'dispatchQueued' | 'startingSends' | 'workspaceBusy'>,
    Pick<GoalManager, 'getGoal' | 'saveGoal'>,
    Pick<SessionProcess, 'fail' | 'halt'>,
    Pick<SessionRecorder, 'ownRetry' | 'record' | 'setState'>,
    Pick<SessionRegistry, 'finalizing' | 'transitioning'>,
    Pick<UserRequests, 'hasBlockingQuestions'>,
    Pick<FallbackRouter, 'orderOf' | 'policyOf' | 'routing' | 'startRoute'>,
    Pick<SessionStarter, 'send'>,
    Pick<SessionProcess, 'unsent'>,
    Pick<SessionStore, 'emit' | 'events' | 'get' | 'hasRunningTasks' | 'latestEvent' | 'queuePaused' | 'queued'> {
  catalog(refresh?: boolean): Promise<ProviderCatalog[]>
  preferences(): AppPreferences | undefined
  refreshAccountUsage(): AgentService['refreshAccountUsage']
  shutdown(): AgentService['shutdown']
}

/** The prompt that picks a chat up again after a limit when nothing was queued. */
export const LIMIT_CONTINUATION =
  'Continue the unfinished request. Inspect current files and tool results first to avoid repeating completed work.'

/** Random spread applied when several threads resume from one shared limit, so they do not all trip it at once. */
export interface WaitSpread {
  /** The most a thread is held back, however many share the limit. */
  maxMs: number
  /** How much each extra thread widens the window. */
  perThreadMs: number
  random: () => number
}

type ProviderWaitEvent = Extract<AgentEvent, { kind: 'provider-wait' }>

/** Threads waiting on one provider login share a timer and one availability pass. */
interface WaitGroup {
  timer: NodeJS.Timeout
  dueAt: number
  ids: Set<string>
}

const MAX_TIMEOUT = 2 ** 31 - 1

/**
 * A chat that hit a usage limit with nothing to fall back to waits durably and retries when the provider has room again.
 * Waits are keyed by provider login: threads on the same limit share one timer, check availability once and resume with a
 * small random spread. Whether a wait resumes on its own is the thread's `autoResume`, else the global default, read each
 * time a timer is scheduled or fires; with it off the wait is recorded for display and only a reset notice is scheduled.
 */
/** How long early tries are remembered: a limit met again within this time counts toward the same back-off. */
const EARLY_TRY_MEMORY_MS = 6 * 60 * 60_000
/** How soon a wait whose model list could not be read looks again. */
const CATALOG_RETRY_MS = 60_000

/** Wait before another early try, after `count` of them: 5, 10, 20, 40, then 60 minutes. */
export const earlyTryBackoff = (count: number) => Math.min(60, 5 * 2 ** (count - 1)) * 60_000

export class ProviderWaits {
  constructor(
    private readonly host: ProviderWaitsHost,
    private readonly db: Db,
  ) {}

  /** Tests may tighten this; a single waiter is never delayed. */
  spread: WaitSpread = { maxMs: 15_000, perThreadMs: 1_000, random: Math.random }

  private readonly groups = new Map<string, WaitGroup>()

  private readonly groupOf = new Map<string, string>()

  private readonly resumeTimers = new Map<string, NodeJS.Timeout>()
  /** One wake a session, so asking again while in line for room adds no callers. */
  private readonly roomWakes = new Map<string, () => void>()

  private roomWake(id: string): () => void {
    const known = this.roomWakes.get(id)
    if (known) return known
    const wake = () => void this.resume(id).catch((error) => this.giveUp(id, error))
    this.roomWakes.set(id, wake)
    return wake
  }

  private readonly noticeTimers = new Map<string, NodeJS.Timeout>()

  private readonly providerDispatching = new Set<string>()
  /**
   * Early tries per thread: a usage reading can show room the provider does not grant (a weekly or per-model limit the
   * reading leaves out, or room on another login), and each try that meets the limit again leaves a failed turn. So an
   * early try backs off, doubling from five minutes, and the reset time the provider stated stays the plan.
   */
  private readonly earlyTries = new Map<string, { count: number; at: number }>()

  providerWait(id: string): ProviderWaitEvent | null {
    const event = this.host.latestEvent(id, 'provider-wait')
    return event && event.retryAt !== null ? event : null
  }

  /** Whether a thread at a limit continues by itself: its own choice, else its parent's, else the live global default. */
  autoResumeOf(id: string): boolean {
    const session = this.host.get(id)
    const parent = session.parentId ? this.host.get(session.parentId) : undefined
    return effectiveAutoResume(session.settings, this.host.preferences()?.fallback, parent?.settings).value
  }

  private keyOf(session: Pick<AgentSessionInfo, 'provider' | 'settings'>): string {
    return `${session.provider}:${session.settings.accountId ?? 'default'}`
  }

  /** Queues the thread's retry on its login's shared timer. With auto-resume off nothing is retried, only the reset is announced. */
  scheduleProvider(id: string, delay = 1000): void {
    if (this.host.shutdown()) return
    if (this.providerWait(id)?.cause !== 'network' && !this.autoResumeOf(id)) {
      this.unschedule(id)
      this.scheduleNotice(id)
      return
    }
    const key = this.keyOf(this.host.get(id))
    const previous = this.groupOf.get(id)
    if (previous && previous !== key) this.leave(id)
    const due = Date.now() + delay
    const existing = this.groups.get(key)
    if (existing) {
      existing.ids.add(id)
      this.groupOf.set(id, key)
      // A thread that is due sooner pulls the shared timer forward; later ones ride along.
      if (due >= existing.dueAt) return
      clearTimeout(existing.timer)
      existing.dueAt = due
      existing.timer = this.arm(key, delay)
      return
    }
    this.groups.set(key, { timer: this.arm(key, delay), dueAt: due, ids: new Set([id]) })
    this.groupOf.set(id, key)
  }

  private arm(key: string, delay: number): NodeJS.Timeout {
    return setTimeout(() => void this.fireGroup(key), delay).unref()
  }

  private leave(id: string): void {
    const key = this.groupOf.get(id)
    this.groupOf.delete(id)
    const group = key ? this.groups.get(key) : undefined
    if (!group) return
    group.ids.delete(id)
    if (!group.ids.size) {
      clearTimeout(group.timer)
      this.groups.delete(key!)
    }
  }

  /** Drops every pending retry and notice for one thread, without touching the recorded wait. */
  private unschedule(id: string): void {
    this.leave(id)
    clearTimeout(this.resumeTimers.get(id))
    this.resumeTimers.delete(id)
    clearTimeout(this.noticeTimers.get(id))
    this.noticeTimers.delete(id)
  }

  /** The shared timer fired: one catalog read, one availability pass per thread, then resumes with a random spread. */
  private async fireGroup(key: string): Promise<void> {
    const group = this.groups.get(key)
    if (!group) return
    this.groups.delete(key)
    const ids = [...group.ids]
    for (const id of ids) this.groupOf.delete(id)
    if (this.host.shutdown()) return
    let catalogs: ProviderCatalog[]
    try {
      catalogs = await this.host.catalog()
    } catch {
      // Reading the models failed, most often because the network is not back yet after a wake: the wait is kept and
      // looked at again in a minute rather than failing every thread in it.
      for (const id of ids) if (this.providerWait(id)) this.scheduleProvider(id, CATALOG_RETRY_MS)
      return
    }
    const ready: string[] = []
    for (const id of ids) {
      try {
        const verdict = this.check(id, catalogs)
        if (verdict === 'go') ready.push(id)
        else if (verdict !== 'drop') this.scheduleProvider(id, verdict)
      } catch (error) {
        this.giveUp(id, error)
      }
    }
    // The first thread goes at once; the rest are spread over a window that grows with their number.
    const window = Math.min(this.spread.maxMs, this.spread.perThreadMs * Math.max(0, ready.length - 1))
    ready.forEach((id, index) => {
      const delay = index === 0 ? 0 : Math.floor(this.spread.random() * window)
      if (delay <= 0) {
        void this.resume(id).catch((error) => this.giveUp(id, error))
        return
      }
      this.resumeTimers.set(
        id,
        setTimeout(() => {
          this.resumeTimers.delete(id)
          void this.resume(id).catch((error) => this.giveUp(id, error))
        }, delay).unref(),
      )
    })
  }

  private giveUp(id: string, error: unknown): void {
    if (this.host.shutdown()) return
    this.clearProviderWait(id)
    this.host.fail(id, error)
  }

  clearProviderWait(id: string): void {
    this.unschedule(id)
    if (this.providerWait(id)) this.host.record(id, { kind: 'provider-wait', retryAt: null, updatedAt: Date.now() })
  }

  /** Reasons a held thread cannot be continued yet. */
  private busy(id: string, session: AgentSessionInfo, manual = false): boolean {
    // A paused queue only protects messages waiting in it; an empty one must not strand the unfinished request.
    const held = !manual && this.host.queuePaused(id) && this.host.queued(id).length > 0
    return (
      held ||
      WRITING_STATES.includes(session.state) ||
      this.host.transitioning.has(id) ||
      this.host.startingSends.has(id) ||
      this.host.workspaceBusy(session.covers) ||
      this.host.hasBlockingQuestions(id) ||
      this.host.hasRunningTasks(id)
    )
  }

  /** The models a held thread could continue on: its own, and the fallback order when it may switch. */
  private candidates(
    session: AgentSessionInfo,
    catalogs: ProviderCatalog[],
  ): Pick<AgentSettings, 'provider' | 'model' | 'accountId'>[] {
    const prefs = this.host.preferences()
    const steps = [
      session.settings,
      ...(session.settings.autoFallback ? this.host.policyOf(catalogs, prefs).order : []),
    ]
    return steps.flatMap((step) => {
      const model = resolveStep({ ...step, id: 'retry', effort: null }, catalogs)?.model ?? step.model
      const own =
        step.provider === session.provider
          ? (session.settings.accountId ?? 'default')
          : (providerAccountOrder(prefs?.providerBinaries, step.provider)[0] ?? 'default')
      const accounts = session.settings.autoFallback
        ? [...new Set([own, ...providerAccountOrder(prefs?.providerBinaries, step.provider)])]
        : [own]
      return accounts.map((accountId) => ({ provider: step.provider, model, accountId }))
    })
  }

  /** Whether a candidate login gained room since the wait began. */
  private roomSince(session: AgentSessionInfo, catalogs: ProviderCatalog[], wait: ProviderWaitEvent): boolean {
    const all = this.host.routing(session.settings)?.all ?? []
    return this.candidates(session, catalogs).some((step) => {
      const readings = all.filter((reading) => (reading.accountId ?? 'default') === step.accountId)
      return (
        !!resolveStep({ ...step, id: 'retry', effort: null }, catalogs) &&
        readings.some(
          (r) =>
            r.provider === step.provider &&
            (r.updatedAt > wait.updatedAt || (!!r.resetsAt && r.resetsAt > wait.updatedAt && r.resetsAt <= Date.now())),
        ) &&
        !isOver(peakFor(readings, step.provider, step.model), null)
      )
    })
  }

  /** What the timer does for one thread: retry now, drop it, or look again after a delay. */
  private check(id: string, catalogs: ProviderCatalog[]): 'go' | 'drop' | number {
    const wait = this.providerWait(id)
    if (this.host.shutdown() || !wait || this.providerDispatching.has(id)) return 'drop'
    if (wait.cause !== 'network' && !this.autoResumeOf(id)) {
      this.scheduleNotice(id)
      return 'drop'
    }
    const session = this.host.get(id)
    if (this.busy(id, session)) return 1000
    const now = Date.now()
    if (wait.retryAt! <= now) return 'go'
    // A limit that said when it resets is tried again then and not before; Try anyway is there for anyone who wants to
    // go sooner. Only a wait that had to guess its reset looks early, once a login shows room again.
    // One that has not begun has nothing to lose by going elsewhere, so it goes once a model it may move to has room.
    const elsewhere = () =>
      wait.cause !== 'network' && !!this.host.unsent(id) && !!this.host.startRoute(session.settings, session.taskId, id)
    if (!(wait.guessed && this.roomSince(session, catalogs, wait)) && !elsewhere())
      return Math.min(60_000, wait.retryAt! - now)
    const tried = this.earlyTries.get(id)
    const count = tried && now - tried.at < EARLY_TRY_MEMORY_MS ? tried.count : 0
    const due = tried && count ? tried.at + earlyTryBackoff(count) : now
    if (due > now) return Math.min(60_000, due - now)
    this.earlyTries.set(id, { count: count + 1, at: now })
    return 'go'
  }

  /** Continues a held thread: sends its queued messages, or the unfinished request. False when it could not go yet. */
  private async resume(id: string, manual = false): Promise<boolean> {
    const wait = this.providerWait(id)
    if (this.host.shutdown() || !wait || this.providerDispatching.has(id)) return false
    if (!manual && wait.cause !== 'network' && !this.autoResumeOf(id)) {
      this.scheduleNotice(id)
      return false
    }
    const session = this.host.get(id)
    // Try anyway is the person acting in the thread; a timer waits for Resume.
    if (manual) this.host.pauseExempt?.(id)
    if (this.host.pauseHeld?.(id) && !this.host.pauseAnswers?.(id)) return false
    if (this.busy(id, session, manual)) {
      if (!manual) this.scheduleProvider(id)
      return false
    }
    this.providerDispatching.add(id)
    try {
      await this.host.finalizing.get(id)
      if (this.host.shutdown() || this.providerWait(id)?.updatedAt !== wait.updatedAt) return false
      if (!manual && this.host.queuePaused(id) && this.host.queued(id).length) {
        this.scheduleProvider(id)
        return false
      }
      // Every held thread comes back when the limit resets, so they wait for room like other work nobody started now;
      // the person's own queued messages and Try anyway go at once.
      if (
        !manual &&
        !this.host.queued(id).some((message) => !message.from) &&
        !this.host.admitStart(session.taskId, this.roomWake(id), () => !!this.providerWait(id), 'delegated')
      )
        return false
      this.clearProviderWait(id)
      // Trying again on a timer is Ramu's doing; "Try again" is the person's, and its outcome is theirs to see.
      this.host.ownRetry(id, !manual)
      const goal = this.host.getGoal(id)
      if (isLimitHold(goal))
        this.host.saveGoal(id, {
          ...goal!,
          status: 'active',
          pausedBy: undefined,
          retryAt: undefined,
          updatedAt: Date.now(),
        })
      // A goal the user paused while the thread was at the limit stays paused: only their queued messages go out.
      if (this.host.queued(id).length) await this.host.dispatchQueued(id, true)
      else if (!isUserPaused(goal)) await this.host.send(id, LIMIT_CONTINUATION, [], undefined, false, undefined, true)
      return true
    } finally {
      this.providerDispatching.delete(id)
    }
  }

  /**
   * Try anyway for a held thread: it always tries, since the person may have switched login, upgraded the plan or seen
   * the provider lift the limit before its readings say so. Usage is read first, so a limit met again keeps the thread
   * waiting with the newest reset time. Only a thread busy with something else is not sent.
   */
  async retryLimitNow(id: string): Promise<LimitRetryResult> {
    const wait = this.providerWait(id)
    if (!wait || this.host.shutdown()) return { resumed: false, retryAt: null, guessed: false }
    const still = (current: ProviderWaitEvent | null): LimitRetryResult => ({
      resumed: false,
      retryAt: current?.retryAt ?? null,
      guessed: !!current?.guessed,
    })
    const session = this.host.get(id)
    if (this.providerDispatching.has(id) || this.busy(id, session, true)) return still(wait)
    await this.refreshUsage(session.provider)
    if (this.host.shutdown() || this.providerWait(id)?.updatedAt !== wait.updatedAt) return still(this.providerWait(id))
    const resumed = await this.resume(id, true)
    // Not sent (the thread was busy): it is still held, so report the wait it is in.
    return resumed ? { resumed, retryAt: null, guessed: false } : still(this.providerWait(id))
  }

  /** Waits briefly for a current reading of the provider's usage; a slow read never holds up the user. */
  private async refreshUsage(provider: AgentProvider): Promise<void> {
    const refresh = this.host.refreshAccountUsage()
    if (!refresh) return
    await Promise.race([
      refresh(provider).catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 8_000).unref()),
    ])
  }

  /**
   * A quota failure keeps the chat durable instead of failing it: with fallback off the chat resumes on the same provider
   * once the limit resets, and a goal waits the same way. Known resets schedule a retry; unknown resets back off. This
   * covers sub-agents too, so a helper at a limit waits with its login instead of failing. Returns false only at shutdown.
   */
  waitForGoalProvider(id: string, reason?: string, cause?: 'network'): boolean {
    if (this.host.shutdown()) return false
    const goal = this.host.getGoal(id)
    const session = this.host.get(id)
    const now = Date.now(),
      previous = this.providerWait(id)
    const routing = this.host.routing(session.settings)
    const readings = routing?.usage ?? []
    const all = routing?.all ?? []
    const order = session.settings.autoFallback ? this.host.orderOf([], this.host.preferences()) : []
    const resets = [session.settings, ...order]
      .map((step) => {
        // A row of the fallback order that names its login waits on that login's readings.
        const own = 'accountId' in step && step.accountId ? step.accountId : undefined
        const applicable = (own ? all : readings).filter(
          (r) =>
            r.provider === step.provider &&
            (!own || (r.accountId ?? 'default') === own) &&
            peakFor([r], step.provider, step.model, now) &&
            isOver(r, null),
        )
        return applicable.length && applicable.every((r) => r.resetsAt)
          ? Math.max(...applicable.map((r) => r.resetsAt!))
          : 0
      })
      .filter((reset) => reset > now && cause !== 'network')
    const retryDelay = Math.min(15 * 60_000, Math.max(60_000, (previous?.retryDelay ?? goal?.retryDelay ?? 30_000) * 2))
    const retryAt = resets.length ? Math.min(...resets) + 1000 : now + retryDelay
    // The failed attempt is over; the next one says for itself whose it is.
    this.host.ownRetry(id, false)
    this.host.record(id, {
      kind: 'provider-wait',
      retryAt,
      retryDelay,
      updatedAt: now,
      guessed: !resets.length,
      provider: session.provider,
      accountId: session.settings.accountId ?? 'default',
      ...(reason ? { reason } : {}),
      ...(cause ? { cause } : {}),
    })
    // Only an active goal, or one already held by a limit, becomes a limit hold: a goal the user paused stays theirs.
    // Its reason is kept: that is the progress the next continuation starts from.
    if (goal && goalContinues(goal))
      this.host.saveGoal(id, {
        ...goal,
        status: 'paused',
        pausedBy: 'provider-limit',
        retryAt,
        retryDelay,
        updatedAt: now,
      })
    this.scheduleProvider(id)
    this.host.halt(id)
    this.host.setState(id, 'idle')
    return true
  }

  /** Sets or clears this thread's own auto-resume choice, then re-arms its wait and its helpers' waits at once. */
  setAutoResume(id: string, value: boolean | null): AgentSessionInfo {
    const session = this.host.get(id)
    const { autoResume: _previous, ...rest } = session.settings
    const settings: AgentSettings = value === null ? rest : { ...rest, autoResume: value }
    this.db.prepare('UPDATE agent_sessions SET settings = ? WHERE id = ?').run(JSON.stringify(settings), id)
    const children = this.db.prepare('SELECT id FROM agent_sessions WHERE parent_session_id = ?').all(id) as {
      id: string
    }[]
    for (const target of [id, ...children.map((child) => child.id)]) this.rearm(target)
    const updated = this.host.get(id)
    // Other windows read the session again on a state event; the state itself does not change.
    this.host.emit(id, { kind: 'state', state: updated.state })
    return updated
  }

  private rearm(id: string): void {
    if (!this.providerWait(id)) return
    this.unschedule(id)
    this.scheduleProvider(id)
  }

  /** Re-arms every open wait after startup or a settings change: turned on schedules, turned off drops the retry. */
  settingsChanged(): void {
    if (this.host.shutdown()) return
    const rows = this.db
      .prepare(
        `SELECT s.id FROM agent_sessions s WHERE (SELECT json_extract(e.event, '$.retryAt') FROM agent_events e WHERE e.session_id = s.id AND json_extract(e.event, '$.kind') = 'provider-wait' ORDER BY e.seq DESC LIMIT 1) IS NOT NULL`,
      )
      .all() as { id: string }[]
    for (const { id } of rows) this.rearm(id)
  }

  /** With auto-resume off, the user is told once when a known reset passes, since nothing will continue the thread. */
  private scheduleNotice(id: string): void {
    clearTimeout(this.noticeTimers.get(id))
    this.noticeTimers.delete(id)
    const wait = this.providerWait(id)
    if (!wait || wait.guessed || wait.resetNotifiedAt !== undefined || this.host.shutdown()) return
    const delay = Math.min(Math.max(0, wait.retryAt! - Date.now()) + 1000, MAX_TIMEOUT)
    this.noticeTimers.set(
      id,
      setTimeout(() => {
        this.noticeTimers.delete(id)
        const current = this.providerWait(id)
        if (this.host.shutdown() || !current || current.updatedAt !== wait.updatedAt || this.autoResumeOf(id)) return
        if (current.retryAt! > Date.now()) {
          this.scheduleNotice(id)
          return
        }
        const { at: _at, ...fields } = current
        this.host.record(id, { ...fields, resetNotifiedAt: Date.now() })
      }, delay).unref(),
    )
  }

  /** Drops every pending retry timer, as on shutdown. */
  clearProviderTimers(): void {
    for (const group of this.groups.values()) clearTimeout(group.timer)
    this.groups.clear()
    this.groupOf.clear()
    for (const timer of [...this.resumeTimers.values(), ...this.noticeTimers.values()]) clearTimeout(timer)
    this.resumeTimers.clear()
    this.noticeTimers.clear()
  }
}
