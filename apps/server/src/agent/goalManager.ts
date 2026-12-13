import type { Db } from '../db'
import { createHash, randomUUID } from 'node:crypto'
import {
  type AppPreferences,
  type AgentEvent,
  type AgentProvider,
  type ProviderCatalog,
  DEFAULT_GOAL_PREFERENCES,
  goalTurnLimit,
  type ChatGoal,
  type GoalCheck,
  type GoalEvidence,
  type GoalFiles,
} from '@ramu/shared/types'
import { isOver, peakFor } from '@ramu/shared/providers/routing'
import { STALL_REASON } from '@ramu/shared/chat/goalHistory'
import { goalChecksPassed, goalContinues, goalReason, isLimitHold, isUserPaused } from '@ramu/shared/chat/goalHold'
import { goalContinuation, nativeObjective, openGoal } from './goals'
import { isConversationThread } from '../workspace/channelThreads'
import type { NativeGoalControl, NativeGoalReport } from './agentRunner'
import { changedSince, evidenceProblem, fingerprintOf, turnActivity, unlistedChanges } from './goalEvidence'
import type { GoalProbes, WorkspaceSnapshot } from './goalProbes'
import { redactSecrets } from '@ramu/shared/secrets'
import { providerName } from '@ramu/shared/providers/providers'
import { WRITING_STATES } from './constants'
import { errorMessage } from './util'
import type { MessageDispatcher } from './messageDispatcher'
import type { ProviderWaits } from './providerWait'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { UserRequests } from './userRequests'
import type { FallbackRouter } from './fallbackRouter'
import type { SessionStarter } from './sessionStarter'
import type { SessionStore } from './sessionStore'
import type { AgentService } from '../agent'

/** Whether a session works with goals: main threads do, helpers do not. */
export function takesGoals(session: { parentId?: string | null }): boolean {
  return !session.parentId
}

/** What a chat is told when it or the person asks it for a goal. */
export const CHAT_GOAL_REFUSAL =
  'A chat takes no goal: goals belong to threads. Start a thread for the work with thread_start and give it the goal there, then call follow_up to be woken when it reports.'

/** A provider's own /goal loop in one running process, as GoalManager drives it. */
export interface GoalDriver {
  provider: AgentProvider
  /** The runner or query the loop lives in: a goal handed to a process that has since ended is handed over again. */
  process: object
  control: Pick<NativeGoalControl, 'set' | 'clear'>
  /** Ends a round the loop is running now, for a loop whose rounds all run inside one turn (Claude Code). */
  stop?(): Promise<void>
}

/** What GoalManager needs from the rest of the service. */
export interface GoalManagerHost
  extends
    Pick<MessageDispatcher, 'steering' | 'updateQueue' | 'workspaceBusy'>,
    Pick<ProviderWaits, 'providerWait' | 'scheduleProvider'>,
    Pick<SessionRecorder, 'record'>,
    Pick<SessionRegistry, 'finalizing' | 'revisions' | 'transitioning'>,
    Pick<UserRequests, 'hasBlockingQuestions'>,
    Pick<FallbackRouter, 'policyOf'>,
    Pick<SessionStarter, 'send'>,
    Pick<SessionStore, 'get' | 'hasRunningTasks' | 'isRecoveryPending' | 'queuePaused' | 'queued' | 'threadDone'> {
  catalog(refresh?: boolean): Promise<ProviderCatalog[]>
  goalProbes(): GoalProbes
  preferences(): AppPreferences | undefined
  shutdown(): AgentService['shutdown']
  usage(): AgentService['usage']
  /** Whether a turn nobody started just now may begin; otherwise it waits for room and `wake` is called on its turn. */
  admitStart(taskId: string, wake: () => void, valid: () => boolean): boolean
  /** Whether the host is under heavy load, so optional work such as a quick check is left out. */
  heavyLoad(): boolean
  /** The provider's own /goal loop for the session's running process, when settings and the runtime allow it. */
  goalDriver(id: string): GoalDriver | null
  /** The thread's project's quick check as committed on its default branch, or null when it names none. */
  quickCheckCommand(taskId: string): Promise<string | null>
}

/** Continuations in a row that leave the workspace and the tool trail unchanged before the goal is blocked. */
const STALL_LIMIT = 2
const CHECK_OUTPUT = 4000
const clipTail = (text: string, max: number) => (text.length <= max ? text : `…${text.slice(-max)}`)
/** A quick check is meant to be cheap; one that runs longer is ended and reported as timed out. */
export const QUICK_CHECK_TIMEOUT_MS = 3 * 60_000
const QUICK_OUTPUT = 3000

/** What a turn left behind: the commit checked out and every uncommitted change, so a commit counts as a change too. */
function workspaceFingerprint(snapshot: WorkspaceSnapshot): string {
  return createHash('sha256')
    .update(
      JSON.stringify([snapshot.head ?? '', Object.entries(snapshot.files).sort(([a], [b]) => a.localeCompare(b))]),
    )
    .digest('hex')
}

/** Whether a provider's goal is the copy Ramu handed it of this goal: its objective begins with the goal's own words. */
const ownCopy = (goal: ChatGoal, objective: string) =>
  objective.startsWith(goal.objective.replace(/\s+/g, ' ').trim().slice(0, 200))

/** Chat goals: the durable goal record, its commands, and the timer that continues an active goal turn by turn. */
export class GoalManager {
  constructor(
    private readonly host: GoalManagerHost,
    private readonly db: Db,
  ) {}

  private readonly goalTimers = new Map<string, NodeJS.Timeout>()

  private readonly goalDispatching = new Set<string>()

  /** Verification commands in flight, so Stop, pause, clear and shutdown can end them. */
  private readonly verifying = new Map<string, AbortController>()

  /** Quick checks in flight, one per thread: a newer turn, Stop, pause, clear and shutdown end them. */
  private readonly quickRuns = new Map<string, { controller: AbortController; done: Promise<void> }>()

  /**
   * The loop each session's goal was handed to. Kept whole, so the goal can be taken back from it after Settings stop
   * offering it, and a goal handed to a process that has since ended is handed over again.
   */
  private readonly armedIn = new Map<string, GoalDriver>()

  /** Processes whose goal loop refused a goal (an old build, the feature off): Ramu's own loop drives the goal there. */
  private readonly nativeRefused = new WeakSet<object>()

  /** The latest goal of each session, read once from the transcript and kept current by `saveGoal`, so list reads stay cheap. */
  private readonly latestGoals = new Map<string, ChatGoal | null>()

  /** A list row's view of a session's goal, without reading its transcript each time. */
  goalOf(id: string): ChatGoal | null {
    if (!this.latestGoals.has(id)) this.latestGoals.set(id, this.getGoal(id))
    return this.latestGoals.get(id) ?? null
  }

  /** Forget what was cached for a session whose events were removed, such as a rewind. */
  forgetGoal(id: string) {
    this.latestGoals.delete(id)
  }

  /**
   * Why an agent's reason for `set_goal` cannot stand, or null. A reason that cites /goal in a thread where the person
   * sent none claims an explicit request that never happened; Ramu records a /goal as "Work toward this Ramu goal".
   */
  continuationProblem(id: string, reason: string): string | null {
    // A goal given with the thread (by the thread that started it, or a /goal) stands until a message asks for a change:
    // the agent setting its own from the same brief only replaced it with a second wording.
    const current = this.getGoal(id)
    if (current && current.status !== 'completed') {
      const set = this.db
        .prepare(
          "SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'goal'",
        )
        .get(id) as { seq: number | null }
      const since = this.db
        .prepare(
          "SELECT 1 FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'user' LIMIT 1",
        )
        .get(id, set.seq ?? 0)
      if (!since)
        return 'This thread already has its goal. Work toward it and record progress with update_goal; call set_goal only when a later message adds, removes or changes a requirement.'
    }
    if (!/(^|[^\w/])\/goal\b/i.test(reason)) return null
    const sent = this.db
      .prepare(
        "SELECT 1 FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.agentId') IS NULL AND (json_extract(event, '$.text') LIKE '%/goal%' OR json_extract(event, '$.text') LIKE 'Work toward this Ramu goal%') LIMIT 1",
      )
      .get(id)
    return sent
      ? null
      : 'The person sent no /goal in this thread. Quote their exact words only if they asked for a goal; otherwise do the task directly without one.'
  }

  /**
   * Whether the session is offered goals: main threads are, and a chat (in the app or a chat app's conversation) is
   * not, since it hands work to threads and their goals. A chat keeps a goal it already has until that is completed or
   * cleared.
   */
  offersGoals(id: string): boolean {
    const session = this.host.get(id)
    if (!takesGoals(session)) return false
    return !isConversationThread(this.db, session.taskId) || !!openGoal(this.getGoal(id))
  }

  getGoal(id: string): ChatGoal | null {
    if (!takesGoals(this.host.get(id))) return null
    const row = this.db
      .prepare(
        "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'goal' ORDER BY seq DESC LIMIT 1",
      )
      .get(id) as { event: string } | undefined
    const goal = row ? (JSON.parse(row.event) as Extract<AgentEvent, { kind: 'goal' }>).goal : null
    return goal && { ...goal, reason: goalReason(goal.reason) }
  }

  goalPreferences() {
    return this.host.preferences()?.goals ?? DEFAULT_GOAL_PREFERENCES
  }

  saveGoal(id: string, goal: ChatGoal | null): ChatGoal | null {
    const timer = this.goalTimers.get(id)
    if (timer) clearTimeout(timer)
    this.goalTimers.delete(id)
    const before = this.getGoal(id)
    // Only an active goal runs in a provider's loop: any other state takes it back, and a new goal starts unhanded.
    if (goal?.native?.armed && (goal.status !== 'active' || goal.id !== before?.id))
      goal = { ...goal, native: { ...goal.native, armed: false } }
    if (before?.native?.armed && (!goal?.native?.armed || goal.id !== before.id)) this.releaseNative(id)
    this.host.record(id, { kind: 'goal', goal })
    this.latestGoals.set(id, goal)
    if (!goal || goal.status === 'completed') this.endGoalTracking(id, before?.id)
    if (goal && goalContinues(goal)) this.scheduleGoal(id)
    return goal
  }

  private baselineKey = (goalId: string) => `goal-baseline:${goalId}`

  /** What the workspace looked like when the goal began, so only changes made during the goal need to be accounted for. */
  private async captureBaseline(id: string, goalId: string): Promise<void> {
    const session = this.host.get(id)
    const snapshot = await this.host.goalProbes().snapshot(session.cwd)
    if (snapshot && this.getGoal(id)?.id === goalId) {
      this.setAppState(this.baselineKey(goalId), JSON.stringify(snapshot.files))
      this.setAppState(this.quickKey(goalId), workspaceFingerprint(snapshot))
    }
    // Named on the goal so the person sees it and can turn it off; every run reads it from the default branch again.
    const command = await this.host.quickCheckCommand(session.taskId).catch(() => null)
    const current = this.getGoal(id)
    if (command && current?.id === goalId && current.quickCommand !== command)
      this.saveGoal(id, { ...current, quickCommand: command })
  }

  /** What the workspace looked like when the quick check last ran, so a turn that changed nothing runs none. */
  private quickKey = (goalId: string) => `goal-quick:${goalId}`

  private appState(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value ?? null
  }

  private setAppState(key: string, value: string): void {
    this.db.prepare('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)').run(key, value)
  }

  private baseline(goalId: string): Record<string, string> | null {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(this.baselineKey(goalId)) as
      { value: string } | undefined
    return row ? (JSON.parse(row.value) as Record<string, string>) : null
  }

  private endGoalTracking(id: string, goalId?: string): void {
    this.verifying.get(id)?.abort()
    this.cancelQuickCheck(id)
    if (goalId)
      this.db.prepare('DELETE FROM app_state WHERE key IN (?, ?)').run(this.baselineKey(goalId), this.quickKey(goalId))
  }

  /** `verify` is a command only the user may set: Ramu runs it itself, which would otherwise sidestep the access mode. */
  setGoal(id: string, objective: string, fromUser = false, verify?: string): ChatGoal {
    const session = this.host.get(id),
      current = this.getGoal(id),
      prefs = this.goalPreferences()
    if (!takesGoals(session)) throw new Error('Goals belong to main threads.')
    if (!this.offersGoals(id)) throw new Error(CHAT_GOAL_REFUSAL)
    if (!fromUser && prefs.mode === 'manual' && !current)
      throw new Error('Manual mode requires the user to start a goal with /goal.')
    if (!fromUser && current && ['paused', 'turn-limit'].includes(current.status))
      throw new Error('Only the user can resume this goal.')
    if (!objective.trim() || objective.length > 8000) throw new Error('Enter a goal of at most 8000 characters.')
    const reuse = current && !['completed'].includes(current.status)
    const goal: ChatGoal = {
      id: reuse ? current.id : randomUUID(),
      objective: objective.trim(),
      status: 'active',
      turns: reuse ? current.turns : 0,
      reason: reuse ? current.reason : '',
      updatedAt: Date.now(),
      ...(reuse ? { verify: current.verify } : {}),
      ...(reuse && current.quickCommand ? { quickCommand: current.quickCommand } : {}),
      ...(reuse && current.quickCheck === false ? { quickCheck: false } : {}),
      ...(reuse && current.quick ? { quick: current.quick } : {}),
      ...(reuse && current.maxTurns !== undefined ? { maxTurns: current.maxTurns } : {}),
    }
    if (fromUser && verify !== undefined) goal.verify = this.cleanCommand(verify)
    if (!goal.verify) delete goal.verify
    this.verifying.get(id)?.abort()
    // A goal set again is taken back from the provider's loop (its copy has the old wording) and handed over afresh.
    const saved = this.saveGoal(id, goal)!
    if (!reuse) void this.captureBaseline(id, saved.id).catch(() => {})
    // The provider holds a new goal paused while Ramu's own first turn runs with the thread's model and access; Ramu
    // sets it active after that turn.
    const driver = this.driver(id)
    if (driver && !reuse)
      void driver.control
        .set({ objective: nativeObjective(saved, driver.provider, null), active: false, tokenBudget: null })
        .catch(() => {})
    return saved
  }

  /** The provider's own goal loop for the session's running process, unless that process refused a goal before. */
  private driver(id: string): GoalDriver | null {
    const driver = this.host.goalDriver(id)
    return driver && !this.nativeRefused.has(driver.process) ? driver : null
  }

  /** Takes the goal back from the provider's loop: it starts no more turns. The provider's own copy is cleared. */
  private releaseNative(id: string, stop = false): void {
    const driver = this.armedIn.get(id)
    this.armedIn.delete(id)
    if (!driver) return
    if (stop) void driver.stop?.().catch(() => {})
    void driver.control.clear().catch(() => {})
  }

  /**
   * The session's process is ending (Stop, a provider switch, a crash, shutdown): the goal it was running there is
   * cleared at the provider first, so no copy keeps working on its own. Ramu's goal keeps its state and is handed to
   * whichever process runs the thread next.
   */
  async processEnding(id: string, process: object): Promise<void> {
    const driver = this.armedIn.get(id)
    if (driver?.process !== process) return
    this.armedIn.delete(id)
    await Promise.race([driver.control.clear().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 2000))])
  }

  /** Hands an active goal to the provider's own loop, which starts working at once; Ramu's loop drives if it refuses. */
  private async armNative(id: string, goal: ChatGoal, driver: GoalDriver): Promise<void> {
    const cap = goalTurnLimit(goal, this.goalPreferences())
    this.armedIn.set(id, driver)
    const armed = this.saveGoal(id, {
      ...goal,
      native: {
        provider: driver.provider,
        armed: true,
        ...(goal.native?.provider === driver.provider && goal.native.retried ? { retried: true } : {}),
      },
      updatedAt: Date.now(),
    })!
    try {
      await driver.control.set({
        objective: nativeObjective(armed, driver.provider, cap === null ? null : Math.max(1, cap - armed.turns)),
        active: true,
        tokenBudget: null,
      })
    } catch {
      this.nativeRefused.add(driver.process)
      const latest = this.getGoal(id)
      if (latest?.id === goal.id && latest.native) this.saveGoal(id, { ...latest, native: undefined })
    }
  }

  /**
   * The provider did not take the goal it was given (a release whose /goal Ramu cannot read): Ramu's own loop drives
   * the goal from here, for as long as that process runs.
   */
  nativeUnavailable(id: string, process: object): void {
    this.nativeRefused.add(process)
    if (this.armedIn.get(id)?.process !== process) return
    this.armedIn.delete(id)
    const goal = this.getGoal(id)
    if (goal?.native) this.saveGoal(id, { ...goal, native: undefined })
  }

  /** Whether the provider's own loop drives this goal now, in the process that runs the thread. */
  private nativeDriving(id: string, goal: ChatGoal): boolean {
    const process = this.armedIn.get(id)?.process
    return !!goal.native?.armed && !!process && this.driver(id)?.process === process
  }

  /**
   * What a provider's own goal loop reported. Ramu's goal stays the record: the provider's counts and reason are kept
   * on it, its "met" starts Ramu's own checks, and a goal Ramu did not give it is cleared.
   */
  nativeReport(id: string, process: object, report: NativeGoalReport | null): void {
    if (this.host.shutdown()) return
    const armed = this.armedIn.get(id)
    const driver = armed?.process === process ? armed : this.host.goalDriver(id)
    if (!driver || driver.process !== process) return
    const goal = this.getGoal(id)
    // A goal with other wording in the same process is not ours: the provider replaced it (its own goal tool).
    const ours =
      !!goal &&
      goal.status === 'active' &&
      this.armedIn.get(id)?.process === process &&
      !!goal.native?.armed &&
      (!report || ownCopy(goal, report.objective))
    if (!report) {
      // The provider dropped a goal it was driving, without saying it was met.
      if (ours) {
        this.armedIn.delete(id)
        this.saveGoal(id, {
          ...goal!,
          status: 'blocked',
          native: { ...goal!.native!, armed: false },
          reason: `${providerName(driver.provider)} ended its own goal before Ramu's checks passed. Send a message or resume the goal to continue.`,
          updatedAt: Date.now(),
        })
      }
      return
    }
    if (!ours) return this.strayNative(id, goal, report, driver)
    const native = {
      ...goal!.native!,
      ...(report.rounds !== undefined ? { rounds: report.rounds } : {}),
      ...(report.tokens !== undefined ? { tokens: report.tokens } : {}),
      ...(report.seconds !== undefined ? { seconds: report.seconds } : {}),
      ...(report.reason ? { reason: report.reason } : {}),
    }
    const current = goal!
    if (report.status === 'active') {
      // Claude Code runs every round inside one turn, so its rounds are counted here rather than when a turn ends.
      const rounds = Math.max(0, (report.rounds ?? 0) - (current.native?.rounds ?? 0))
      if (driver.provider === 'claude-code' && rounds > 0) return this.countRounds(id, { ...current, native }, rounds)
      if (JSON.stringify(native) !== JSON.stringify(current.native)) this.saveGoal(id, { ...current, native })
      return
    }
    this.armedIn.delete(id)
    if (report.status === 'complete') {
      this.saveGoal(id, { ...current, native: { ...native, armed: false, done: true }, updatedAt: Date.now() })
      return
    }
    if (report.status === 'usage') {
      // A usage limit: Ramu's own limit handling waits for the reset, then hands the goal back.
      this.saveGoal(id, { ...current, native: { ...native, armed: false } })
      return
    }
    this.saveGoal(id, {
      ...current,
      status: report.status === 'limited' ? 'turn-limit' : 'blocked',
      native: { ...native, armed: false },
      reason:
        report.status === 'limited'
          ? `${providerName(driver.provider)} reached its token budget for this goal. Resume to allow more, or raise this goal's limit.`
          : report.status === 'blocked'
            ? `${providerName(driver.provider)} says the goal is blocked${report.reason ? `: ${report.reason}` : '.'} Reply with what it needs to continue.`
            : `${providerName(driver.provider)} paused its own goal${report.reason ? `: ${report.reason}` : '.'} Reply or resume the goal to continue.`,
      updatedAt: Date.now(),
    })
  }

  /**
   * A goal at the provider that Ramu is not running there. A copy of this thread's own goal (left by an ended process
   * or the provider before a switch) is cleared quietly, and Ramu hands its goal over again. Any other is cleared and,
   * when it runs while Ramu's goal is active, pauses that goal so nothing works toward an objective nobody set here.
   */
  private strayNative(id: string, goal: ChatGoal | null, report: NativeGoalReport, driver: GoalDriver): void {
    const own = !!goal && goalContinues(goal) && ownCopy(goal, report.objective)
    // Held paused for Ramu's own first turn, or met and over: it starts no turns, and the next hand-over replaces it.
    if (own && report.status !== 'active') return
    // A loop that goes on after it said the goal was met is running away.
    if (own && goal.native?.done) {
      this.armedIn.set(id, driver)
      return this.haltRunaway(id, goal, `${providerName(driver.provider)} kept working after it said the goal was met.`)
    }
    void driver.control.clear().catch(() => {})
    if (own || report.status !== 'active' || !goal || goal.status !== 'active') return
    // Blocked rather than paused: the person did not stop it, so it waits in Needs you until they reply or resume it.
    this.saveGoal(id, {
      ...goal,
      status: 'blocked',
      pausedBy: undefined,
      reason: `${providerName(driver.provider)} started a goal of its own that Ramu did not set. Ramu cleared it and stopped this goal; reply or resume it to continue.`,
      updatedAt: Date.now(),
    })
  }

  /** Pauses a goal whose provider loop misbehaves and takes it back, ending the round under way. */
  private haltRunaway(id: string, goal: ChatGoal, reason: string): void {
    this.releaseNative(id, true)
    this.saveGoal(id, {
      ...goal,
      status: 'blocked',
      pausedBy: undefined,
      reason: `${reason} Ramu stopped it; reply or resume the goal to continue.`,
      updatedAt: Date.now(),
    })
  }

  /** Rounds the provider's loop ran: they count against the goal's turn limit like Ramu's own continuations. */
  private countRounds(id: string, goal: ChatGoal, rounds: number): void {
    const turns = goal.turns + rounds
    const cap = goalTurnLimit(goal, this.goalPreferences())
    if (cap !== null && turns >= cap) {
      this.releaseNative(id, true)
      this.saveGoal(id, {
        ...goal,
        turns,
        status: 'turn-limit',
        reason: `Reached ${cap} automatic continuation turns. Resume to allow another batch, or raise this goal's limit.`,
        updatedAt: Date.now(),
      })
      return
    }
    this.saveGoal(id, { ...goal, turns, updatedAt: Date.now() })
  }

  /**
   * A turn of the provider's own loop ended. It counts as a continuation, and a loop going round in circles (the same
   * tool calls, no file changes) is stopped as Ramu's own would be.
   */
  private async nativeRoundEnded(id: string, goal: ChatGoal): Promise<void> {
    const session = this.host.get(id)
    const assessed = await this.assessStall(id, goal, session.cwd)
    const latest = this.getGoal(id)
    if (!latest || latest.id !== goal.id || !this.nativeDriving(id, latest)) return
    if (assessed.stalled) {
      this.releaseNative(id, true)
      this.saveGoal(id, {
        ...latest,
        status: 'blocked',
        reason: `${STALL_REASON}: the last ${STALL_LIMIT} rounds of ${providerName(latest.native!.provider)}'s own goal loop changed no files and repeated the same tool calls with the same results. Give new instructions or resume to try again.`,
        stall: assessed.stall,
        updatedAt: Date.now(),
      })
      return
    }
    // The provider's loop decides its own next round, so a round without tool calls never leaves the goal idle here.
    const { idle: _idle, ...stall } = assessed.stall
    this.countRounds(id, { ...latest, stall }, 1)
  }

  /**
   * The provider's loop said the goal is met, and the agent made no completion report (a report goes through
   * `verifyClaim`, or completed the goal already). Ramu does not take the loop's word for it: the goal goes back to the
   * loop once with the reason, and a second time blocks it.
   */
  private nativeDone(id: string, goal: ChatGoal): void {
    const quick = goal.quick && !goal.quick.ok && !goal.quick.skipped ? goal.quick : null
    const why = quick
      ? `${providerName(goal.native!.provider)}'s own goal loop said the goal is met, but the quick check \`${quick.command}\` failed after the last turn. Fix what it reports.`
      : `${providerName(goal.native!.provider)}'s own goal loop said the goal is met, but you have not reported it completed. Check every requirement; if it is done, call update_goal with completed and evidence (the checks you ran with their results, and the files you changed).`
    this.nativeRejected(id, goal, why)
  }

  /** Ramu did not accept the provider's "met": the goal goes back to its loop once with the reason, then blocks. */
  private nativeRejected(id: string, goal: ChatGoal, why: string): void {
    if (goal.native?.retried) {
      this.saveGoal(id, {
        ...goal,
        status: 'blocked',
        native: { ...goal.native, done: false, handBack: undefined },
        reason: `${why} This happened twice, so Ramu stopped the goal. Send a message or resume it to continue.`,
        updatedAt: Date.now(),
      })
      return
    }
    this.saveGoal(id, {
      ...goal,
      native: { ...goal.native!, done: false, retried: true, handBack: why },
      reason: `${providerName(goal.native!.provider)} said the goal is met, but Ramu's checks did not pass. The agent gets the reason, then the goal goes back to ${providerName(goal.native!.provider)} once.`,
      updatedAt: Date.now(),
    })
  }

  private cleanCommand(command: string | null): string | undefined {
    const value = command?.trim()
    if (value && value.length > 2000) throw new Error('A verification command can be at most 2000 characters.')
    return value || undefined
  }

  /** The user sets, changes or removes the goal's verification command (`/goal verify: <command>`, `/goal verify: off`). */
  setVerify(id: string, command: string | null): ChatGoal {
    const goal = this.getGoal(id)
    if (!goal) throw new Error('This thread has no goal. Start one with /goal first.')
    if (goal.status === 'completed') throw new Error('This goal is already complete. Start a new goal.')
    const verify = this.cleanCommand(command)
    // A pending claim waits for the old command, so a change starts the claim over.
    const next: ChatGoal = { ...goal, claim: undefined, check: undefined, updatedAt: Date.now() }
    if (verify) next.verify = verify
    else delete next.verify
    this.verifying.get(id)?.abort()
    return this.saveGoal(id, next)!
  }

  /** The person turns the goal's quick check after each turn on or off; the thread's starter may turn it off. */
  setQuickCheck(id: string, on: boolean): ChatGoal {
    const goal = this.getGoal(id)
    if (!goal) throw new Error('This thread has no goal. Start one with /goal first.')
    if (goal.status === 'completed') throw new Error('This goal is already complete. Start a new goal.')
    const next: ChatGoal = { ...goal, updatedAt: Date.now() }
    if (on) delete next.quickCheck
    else {
      next.quickCheck = false
      this.cancelQuickCheck(id)
    }
    return this.saveGoal(id, next)!
  }

  /**
   * After a turn ends with the goal still going, and only when the turn changed files (a new commit or a different
   * uncommitted diff): runs the project's quick check in the background. The next continuation waits for it, so its
   * result reaches the agent with that turn; a pass adds nothing to the transcript. Left out while the host is under
   * heavy load, and on a goal whose completion claim is about to be verified in full.
   */
  turnEnded(id: string): void {
    const goal = this.getGoal(id)
    // A round of a provider loop that runs each round as its own turn; Claude Code's rounds are counted as it reports them.
    if (goal?.status === 'active' && goal.native?.provider !== 'claude-code' && this.nativeDriving(id, goal))
      void this.nativeRoundEnded(id, goal).catch(() => {})
    if (this.host.shutdown() || !goal || !goalContinues(goal) || goal.claim || goal.quickCheck === false) return
    this.cancelQuickCheck(id)
    const controller = new AbortController()
    const done = this.runQuickCheck(id, goal.id, controller.signal)
      .catch(() => {})
      .finally(() => {
        if (this.quickRuns.get(id)?.controller === controller) this.quickRuns.delete(id)
      })
    this.quickRuns.set(id, { controller, done })
  }

  /** A newer turn (the person's own or another), Stop, pause or clear makes a running quick check stale. */
  cancelQuickCheck(id: string): void {
    this.quickRuns.get(id)?.controller.abort()
    this.quickRuns.delete(id)
  }

  private async runQuickCheck(id: string, goalId: string, signal: AbortSignal): Promise<void> {
    // The turn's changes are captured first, so the check never competes with the review snapshot.
    await this.host.finalizing.get(id)
    if (signal.aborted) return
    const session = this.host.get(id)
    const snapshot = await this.host.goalProbes().snapshot(session.cwd)
    if (!snapshot || signal.aborted) return
    const fingerprint = workspaceFingerprint(snapshot)
    if (fingerprint === this.appState(this.quickKey(goalId))) return
    const command = await this.host.quickCheckCommand(session.taskId)
    if (!command || signal.aborted) return
    const save = (quick: GoalCheck) => {
      const current = this.getGoal(id)
      if (signal.aborted || this.host.shutdown() || current?.id !== goalId || !goalContinues(current)) return
      this.saveGoal(id, { ...current, quickCommand: command, quick })
    }
    // The workspace is not marked as checked, so the next turn that ends runs it once there is room.
    if (this.host.heavyLoad()) return save({ command, ok: false, skipped: true, output: '', at: Date.now() })
    const result = await this.host.goalProbes().verify(session.cwd, command, signal, QUICK_CHECK_TIMEOUT_MS)
    if (signal.aborted) return
    this.setAppState(this.quickKey(goalId), fingerprint)
    const how = result.timedOut
      ? 'timed out'
      : result.code === null
        ? 'could not run'
        : `exited with code ${result.code}`
    save({
      command,
      ok: result.ok,
      code: result.code,
      ...(result.timedOut ? { timedOut: true } : {}),
      output: result.ok ? '' : clipTail(redactSecrets(`Command ${how}.\n${result.output}`.trim()), QUICK_OUTPUT),
      at: Date.now(),
    })
  }

  /**
   * The person sets this goal's own limit on automatic turns: a number, null for none, or `default` to follow Settings.
   * A goal held at its limit carries on at once when the new limit leaves it room.
   */
  setTurnLimit(id: string, limit: number | null | 'default'): ChatGoal {
    const goal = this.getGoal(id)
    if (!goal) throw new Error('This thread has no goal. Start one with /goal first.')
    if (goal.status === 'completed') throw new Error('This goal is already complete. Start a new goal.')
    const next: ChatGoal = { ...goal, updatedAt: Date.now() }
    if (limit === 'default') delete next.maxTurns
    else next.maxTurns = limit
    const cap = goalTurnLimit(next, this.goalPreferences())
    if (next.status === 'turn-limit' && (cap === null || next.turns < cap)) {
      next.status = 'active'
      next.reason = 'Continuation limit increased.'
    }
    return this.saveGoal(id, next)!
  }

  /** Question drafts/answers update in place, so a sequence alone is not an input revision. */
  private inputState(id: string): string {
    const rows = this.db
      .prepare(
        "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') IN ('user', 'queue', 'question', 'question-state', 'permission-request', 'elicitation', 'request-resolved') ORDER BY seq",
      )
      .iterate(id) as Iterable<{ seq: number; event: string }>
    const hash = createHash('sha256')
    for (const row of rows) hash.update(JSON.stringify([row.seq, row.event]))
    return hash.digest('hex')
  }

  private goalSeq(id: string): number {
    return (
      this.db
        .prepare(
          "SELECT COALESCE(MAX(seq), 0) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'goal'",
        )
        .get(id) as { seq: number }
    ).seq
  }

  private completionState(id: string): string {
    return JSON.stringify([
      this.goalSeq(id),
      this.inputState(id),
      this.host.revisions.get(id) ?? 0,
      this.host.get(id).cwd,
    ])
  }

  private completionPending(id: string): boolean {
    return !!this.pendingCompletion(id)
  }

  /** What has to settle before the agent may declare the goal done, in words it can act on; null when nothing does. */
  private pendingCompletion(id: string): string | null {
    if (this.host.hasBlockingQuestions(id)) return 'A question or approval is still open: wait for its answer.'
    if (this.host.hasRunningTasks(id)) return 'A helper or background task is still running: wait for it to finish.'
    const queued = this.host.queued(id)[0]
    if (!queued) return null
    const words = queued.text.split('<ramu-context>')[0]!.trim().replace(/\s+/g, ' ')
    const first = words.length > 120 ? `${words.slice(0, 119)}…` : words
    return `A message has not reached you yet${first ? ` ("${first}")` : ''}: end this turn to read it, then complete.`
  }

  async updateGoal(
    id: string,
    status: 'active' | 'completed' | 'blocked',
    reason: string,
    evidence?: GoalEvidence,
  ): Promise<ChatGoal> {
    const goal = this.getGoal(id)
    if (!goal || !['active', 'blocked'].includes(goal.status))
      throw new Error('No active goal. Only the user can resume a paused goal.')
    if (!reason.trim() || reason.length > 8000)
      throw new Error('Include unfinished work, completion evidence, or the blocker.')
    if (status !== 'completed') {
      this.verifying.get(id)?.abort()
      return this.saveGoal(id, { ...goal, status, reason: reason.trim(), claim: undefined, updatedAt: Date.now() })!
    }
    const pending = this.pendingCompletion(id)
    if (pending) throw new Error(pending)
    const state = this.completionState(id)
    const session = this.host.get(id)
    const snapshot = await this.host.goalProbes().snapshot(session.cwd)
    const baseline = snapshot ? this.baseline(goal.id) : null
    const problem = evidenceProblem(evidence)
    if (problem) throw new Error(problem)
    const unlisted = unlistedChanges(
      evidence!,
      snapshot && baseline ? { snapshot, changed: changedSince(baseline, snapshot), cwd: session.cwd } : null,
    )
    // Only the files are kept: the checks were read just now to accept the claim, and are not history to show.
    const { checks: _checks, ...files } = evidence!
    const kept: GoalFiles = unlisted.length ? { ...files, unlisted } : files
    const current = this.getGoal(id)
    if (
      !current ||
      this.host.shutdown() ||
      this.completionState(id) !== state ||
      this.completionPending(id) ||
      !['active', 'blocked'].includes(current.status)
    )
      throw new Error('The goal changed while its evidence was checked. Review it and report again.')
    this.verifying.get(id)?.abort()
    const text = reason.trim()
    // With a verification command, completion waits until the agent's turn is over and the command has passed.
    if (current.verify)
      return this.saveGoal(id, {
        ...current,
        status: 'active',
        reason: `Completion reported; waiting for \`${current.verify}\` to pass.`,
        claim: { reason: text, evidence: kept, at: Date.now(), inputState: this.inputState(id) },
        updatedAt: Date.now(),
      })!
    return this.saveGoal(id, {
      ...current,
      status: 'completed',
      reason: text,
      evidence: kept,
      claim: undefined,
      updatedAt: Date.now(),
    })!
  }

  controlGoal(id: string, action: 'pause' | 'resume' | 'clear'): ChatGoal | null {
    const goal = this.getGoal(id)
    if (action === 'clear') return this.saveGoal(id, null)
    if (!goal) throw new Error('This thread has no goal.')
    if (action === 'pause') {
      this.verifying.get(id)?.abort()
      this.cancelQuickCheck(id)
    }
    if (action === 'resume' && goal.status === 'completed')
      throw new Error('This goal is already complete. Start a new goal.')
    if (action === 'resume') this.host.updateQueue(id, this.host.queued(id), false)
    return this.saveGoal(id, {
      ...goal,
      status: action === 'pause' ? 'paused' : 'active',
      // The user's pause replaces a limit hold, and a resume clears either: only the user's pause never resumes by itself.
      pausedBy: action === 'pause' ? 'user' : undefined,
      turns: action === 'resume' && goal.status === 'turn-limit' ? 0 : goal.turns,
      retryAt: undefined,
      retryDelay: undefined,
      // A resume, or a user message that unblocks a goal, starts stall counting and any pending claim over.
      ...(action === 'resume' ? { stall: undefined, claim: undefined, closed: undefined } : {}),
      // A resumed goal goes to the provider's loop afresh, with no earlier verdict held against it.
      ...(action === 'resume' && goal.native
        ? { native: { ...goal.native, armed: false, done: undefined, retried: undefined, handBack: undefined } }
        : {}),
      updatedAt: Date.now(),
    })
  }

  /**
   * The thread was handed to Deliver, which waits for its turn to end. A goal still working would keep that turn going
   * (the provider's stop hook sends the agent back to work) or start the next one (Ramu's continuation, which would also
   * read as new input and drop the delivery), so it is paused here. Landing closes it with the thread.
   */
  holdForDelivery(id: string): ChatGoal | null {
    const goal = this.getGoal(id)
    if (!goal || goal.status === 'completed' || goal.closed || isUserPaused(goal)) return goal
    this.verifying.get(id)?.abort()
    this.cancelQuickCheck(id)
    return this.saveGoal(id, {
      ...goal,
      status: 'paused',
      pausedBy: 'user',
      retryAt: undefined,
      retryDelay: undefined,
      reason: 'Paused for Deliver, so the turn ends and the delivery starts. Resume the goal to keep working on it.',
      updatedAt: Date.now(),
    })
  }

  /**
   * The thread was marked done, so its goal ends with it: its timer, quick check and verification stop, and it is
   * recorded completed only when the checks Ramu ran passed; otherwise closed without verification, held as the
   * person's pause so it never continues or claims unchecked work. A goal already completed is left as it is.
   */
  closeForDone(id: string): ChatGoal | null {
    const goal = this.getGoal(id)
    if (!goal || goal.status === 'completed' || goal.closed) return goal
    this.verifying.get(id)?.abort()
    this.cancelQuickCheck(id)
    const verified = goalChecksPassed(goal)
    return this.saveGoal(id, {
      ...goal,
      status: verified ? 'completed' : 'paused',
      pausedBy: verified ? undefined : 'user',
      retryAt: undefined,
      retryDelay: undefined,
      claim: undefined,
      closed: { at: Date.now(), verified },
      reason: verified
        ? 'Closed when the thread was marked done; the last check Ramu ran passed.'
        : 'Closed without verification when the thread was marked done.',
      updatedAt: Date.now(),
    })
  }

  /** The thread was reopened: a goal closed with it comes back paused, for the person to resume. */
  reopenAfterDone(id: string): ChatGoal | null {
    const goal = this.getGoal(id)
    if (!goal?.closed) return goal
    return this.saveGoal(id, {
      ...goal,
      status: 'paused',
      pausedBy: 'user',
      closed: undefined,
      reason: 'The thread was reopened. Resume the goal to continue.',
      updatedAt: Date.now(),
    })
  }

  /** Re-arm durable goals after startup or settings changes; no inference happens here. */
  goalsSettingsChanged(): void {
    for (const timer of this.goalTimers.values()) clearTimeout(timer)
    this.goalTimers.clear()
    if (this.host.shutdown()) return
    for (const { id } of this.db.prepare('SELECT id FROM agent_sessions WHERE parent_session_id IS NULL').all() as {
      id: string
    }[]) {
      if (this.host.providerWait(id)) this.host.scheduleProvider(id)
      const goal = this.getGoal(id)
      const cap = goal ? goalTurnLimit(goal, this.goalPreferences()) : null
      if (goal?.status === 'turn-limit' && (cap === null || goal.turns < cap)) {
        this.saveGoal(id, { ...goal, status: 'active', reason: 'Continuation limit increased.', updatedAt: Date.now() })
        continue
      }
      if (goal && goalContinues(goal)) this.scheduleGoal(id)
    }
  }

  /** Sessions whose goal's next turn is about to start by itself. */
  continuing(): string[] {
    return [...this.goalTimers.keys()]
  }

  scheduleGoal(id: string, delay = 1000): void {
    if (this.host.shutdown() || this.goalTimers.has(id)) return
    const timer = setTimeout(() => {
      this.goalTimers.delete(id)
      void this.continueGoal(id).catch((error) => {
        if (this.host.shutdown()) return
        const goal = this.getGoal(id)
        if (goal?.status === 'active')
          this.saveGoal(id, {
            ...goal,
            status: 'blocked',
            reason: `Could not continue: ${errorMessage(error)}`,
            updatedAt: Date.now(),
          })
      })
    }, delay).unref()
    this.goalTimers.set(id, timer)
  }

  private async continueGoal(id: string): Promise<void> {
    let goal = this.getGoal(id)
    if (this.host.shutdown() || this.host.providerWait(id) || !goal || !goalContinues(goal)) return
    // Reopening a done thread does not resume its goal by itself; the person resumes it.
    if (this.host.threadDone(id)) return
    if (this.goalDispatching.has(id)) return
    const session = this.host.get(id)
    if (WRITING_STATES.includes(session.state)) return // The next terminal state re-arms the goal.
    // A thread that left itself a follow-up waits for the threads it named: the report that completes the set wakes it,
    // and that turn's end re-arms the goal, so a continuation meanwhile would only spend a turn checking on them.
    if (this.db.prepare('SELECT 1 FROM chat_follow_ups WHERE task_id = ? LIMIT 1').get(session.taskId)) return
    // A continuation that made no tool calls left the goal waiting: only new input since then starts another turn.
    if (goal.stall?.idle && !this.inputSince(id, goal.stall.seq)) return
    if (
      this.host.queuePaused(id) ||
      this.host.queued(id).length ||
      this.host.steering.has(id) ||
      this.host.transitioning.has(id) ||
      this.host.isRecoveryPending(id) ||
      this.host.hasBlockingQuestions(id) ||
      this.host.hasRunningTasks(id) ||
      this.host.workspaceBusy(session.covers)
    ) {
      this.scheduleGoal(id, 1000)
      return
    }
    // The quick check of the turn that just ended is short and bounded: its result goes with the next continuation.
    const quick = this.quickRuns.get(id)
    if (quick) {
      void quick.done.then(() => this.scheduleGoal(id, 0))
      return
    }
    // A completion claim is settled before any further turn is spent: run the command, then complete or go on.
    if (goal.claim && goal.status === 'active') {
      await this.verifyClaim(id, goal, session.cwd)
      return
    }
    if (goal.native?.armed) {
      // The provider's own loop drives this goal; Ramu acts on what it reports.
      if (this.nativeDriving(id, goal)) return
      // It was handed to a process that has since ended: it is handed over again below.
      goal = this.saveGoal(id, { ...goal, native: { ...goal.native, armed: false } })!
    }
    if (goal.native?.done && goal.status === 'active') return this.nativeDone(id, goal)
    const cap = goalTurnLimit(goal, this.goalPreferences())
    if (!isLimitHold(goal) && cap !== null && goal.turns >= cap) {
      this.saveGoal(id, {
        ...goal,
        status: 'turn-limit',
        reason: `Reached ${cap} automatic continuation turns. Resume to allow another batch, or raise this goal's limit.`,
        updatedAt: Date.now(),
      })
      return
    }
    const readings = this.host.usage()?.list({ [session.provider]: session.settings.accountId ?? 'default' }) ?? []
    let freshAvailability =
      readings.some(
        (r) =>
          r.provider === session.provider &&
          (r.updatedAt > goal!.updatedAt || (r.resetsAt && r.resetsAt > goal!.updatedAt && r.resetsAt <= Date.now())),
      ) && !isOver(peakFor(readings, session.provider, session.settings.model), null)
    if (isLimitHold(goal) && session.settings.autoFallback && !freshAvailability && readings.length) {
      const order = this.host.policyOf(await this.host.catalog(), this.host.preferences()).order
      freshAvailability = order.some(
        (step) =>
          readings.some(
            (r) =>
              r.provider === step.provider &&
              (r.updatedAt > goal!.updatedAt ||
                (r.resetsAt && r.resetsAt > goal!.updatedAt && r.resetsAt <= Date.now())),
          ) &&
          !isOver(peakFor(readings, step.provider, step.model), this.host.preferences()?.fallback.switchAt ?? null),
      )
    }
    if (isLimitHold(goal) && !freshAvailability && (goal.retryAt ?? 0) > Date.now()) {
      this.scheduleGoal(id, Math.min(60_000, goal.retryAt! - Date.now()))
      return
    }
    // Another timer may have started a dispatch while this one awaited the catalog.
    if (this.goalDispatching.has(id) || this.host.shutdown()) return
    // A continuation is a turn nobody started just now: while the host is under pressure it waits for room in line.
    const wanted = () => {
      try {
        const latest = this.getGoal(id)
        // A turn running meanwhile (the person's own, or an answer it waits for) re-arms the goal when it ends.
        return (
          !!latest &&
          goalContinues(latest) &&
          !this.host.threadDone(id) &&
          !this.host.queuePaused(id) &&
          !WRITING_STATES.includes(this.host.get(id).state)
        )
      } catch {
        return false
      }
    }
    if (!this.host.admitStart(session.taskId, () => this.scheduleGoal(id, 0), wanted)) return
    this.goalDispatching.add(id)
    const revision = this.host.revisions.get(id) ?? 0
    try {
      await this.host.finalizing.get(id)
      goal = this.getGoal(id)
      if (
        this.host.shutdown() ||
        !goal ||
        !goalContinues(goal) ||
        revision !== (this.host.revisions.get(id) ?? 0) ||
        this.host.queued(id).length ||
        this.host.queuePaused(id) ||
        this.host.workspaceBusy(session.covers)
      ) {
        this.scheduleGoal(id)
        return
      }
      // The provider's own loop takes the goal from here, unless Ramu owes the agent a failure first: its own turn
      // carries that, and the goal is handed over when the turn ends.
      const driver = this.driver(id)
      const owed = (goal.check && !goal.check.ok && !goal.check.delivered) || !!goal.native?.handBack
      if (driver && !owed) {
        await this.armNative(id, { ...goal, status: 'active', pausedBy: undefined, retryAt: undefined }, driver)
        return
      }
      const retry = isLimitHold(goal)
      // A retry after a usage limit repeats the turn that was cut off, so it is not a continuation and never a stall.
      let stall = goal.stall
      if (!retry) {
        const goalRevision = this.goalSeq(id)
        const assessed = await this.assessStall(id, goal, session.cwd)
        const latest = this.getGoal(id)
        if (
          !latest ||
          this.goalSeq(id) !== goalRevision ||
          latest.status !== 'active' ||
          revision !== (this.host.revisions.get(id) ?? 0)
        ) {
          this.scheduleGoal(id)
          return
        }
        if (assessed.stalled) {
          this.saveGoal(id, {
            ...latest,
            status: 'blocked',
            reason: `${STALL_REASON}: the last ${STALL_LIMIT} continuations changed no files and repeated the same tool calls with the same results. Give new instructions or resume to try again.`,
            stall: assessed.stall,
            updatedAt: Date.now(),
          })
          return
        }
        if (assessed.stall.idle) {
          if (!latest.stall?.idle) this.saveGoal(id, { ...latest, stall: assessed.stall, updatedAt: Date.now() })
          return
        }
        stall = assessed.stall
        goal = latest
      }
      const next: ChatGoal = {
        ...goal,
        status: 'active' as const,
        pausedBy: undefined,
        turns: goal.turns + (retry ? 0 : 1),
        retryAt: undefined,
        stall,
        // The failed verification output travels once, with the continuation built from the goal as it is now.
        ...(goal.check && !goal.check.ok && !goal.check.delivered ? { check: { ...goal.check, delivered: true } } : {}),
        ...(goal.quick && !goal.quick.ok && !goal.quick.skipped && !goal.quick.delivered
          ? { quick: { ...goal.quick, delivered: true } }
          : {}),
        ...(goal.native?.handBack ? { native: { ...goal.native, handBack: undefined } } : {}),
        updatedAt: Date.now(),
      }
      this.saveGoal(id, next)
      await this.host.send(
        id,
        goalContinuation(next, goal.check, goal.quick, goal.native?.handBack),
        [],
        undefined,
        false,
        {
          revision,
          goalId: goal.id,
        },
      )
    } finally {
      this.goalDispatching.delete(id)
    }
  }

  /** Runs the user's verification command for a pending completion claim, then completes the goal or hands the failure back. */
  private async verifyClaim(id: string, goal: ChatGoal, cwd: string): Promise<void> {
    const claim = goal.claim!
    const state = this.completionState(id)
    // Instructions received after a durable claim require fresh evidence, including after restart.
    if (claim.inputState !== this.inputState(id)) {
      this.saveGoal(id, {
        ...goal,
        claim: undefined,
        reason: 'Instructions changed after completion was reported. Review them and report again.',
        updatedAt: Date.now(),
      })
      return
    }
    const stillCurrent = () => this.completionState(id) === state && !this.completionPending(id)
    if (!goal.verify) {
      // The command was removed while the claim waited: the evidence checks already passed.
      this.saveGoal(id, {
        ...goal,
        status: 'completed',
        reason: claim.reason,
        evidence: claim.evidence,
        claim: undefined,
        updatedAt: Date.now(),
      })
      return
    }
    const controller = new AbortController()
    this.goalDispatching.add(id)
    this.verifying.set(id, controller)
    try {
      await this.host.finalizing.get(id)
      if (!stillCurrent() || controller.signal.aborted || this.host.shutdown()) return
      const result = await this.host.goalProbes().verify(cwd, goal.verify, controller.signal)
      if (controller.signal.aborted || this.host.shutdown()) return
      const current = this.getGoal(id)
      if (!current || !stillCurrent() || current.status !== 'active' || !current.claim) return
      const how = result.timedOut
        ? 'timed out'
        : result.code === null
          ? 'could not run'
          : `exited with code ${result.code}`
      const check = {
        command: goal.verify,
        ok: result.ok,
        code: result.code,
        ...(result.timedOut ? { timedOut: true } : {}),
        output: clipTail(redactSecrets(`${result.ok ? '' : `Command ${how}.\n`}${result.output}`.trim()), CHECK_OUTPUT),
        at: Date.now(),
      }
      if (result.ok)
        this.saveGoal(id, {
          ...current,
          status: 'completed',
          reason: `${claim.reason}\n\nVerified: \`${goal.verify}\` passed.`,
          evidence: claim.evidence,
          claim: undefined,
          check,
          updatedAt: Date.now(),
        })
      else if (current.native?.done && current.native.retried)
        this.saveGoal(id, {
          ...current,
          status: 'blocked',
          claim: undefined,
          check: { ...check, delivered: true },
          native: { ...current.native, done: false },
          reason: `Verification failed again after ${providerName(current.native.provider)}'s own goal loop said the goal is met: \`${goal.verify}\` ${how}. Send a message or resume the goal to continue.`,
          updatedAt: Date.now(),
        })
      else
        this.saveGoal(id, {
          ...current,
          claim: undefined,
          check,
          // The provider's loop gets the goal back once, after Ramu's own turn has carried the failure.
          ...(current.native?.done ? { native: { ...current.native, done: false, retried: true } } : {}),
          reason: `Verification failed: \`${goal.verify}\` ${how}. Its output goes to the agent with the next continuation.`,
          updatedAt: Date.now(),
        })
    } finally {
      if (this.verifying.get(id) === controller) this.verifying.delete(id)
      this.goalDispatching.delete(id)
      if (!this.host.shutdown() && this.getGoal(id)?.status === 'active') this.scheduleGoal(id)
    }
  }

  /** Whether new input (a message, a report, a finished command, an answer, a resume after restart) arrived after `seq`. */
  private inputSince(id: string, seq: number): boolean {
    return !!this.db
      .prepare(
        "SELECT 1 FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') IN ('user', 'recovery') AND json_extract(event, '$.agentId') IS NULL LIMIT 1",
      )
      .get(id, seq)
  }

  /**
   * Compares what the turn since the last continuation left behind (files changed since the goal began, tool calls and their
   * results) with the continuation before it. Two in a row that match mean the agent is going round in circles. A
   * continuation that made no tool calls at all, with no new input since, leaves the goal idle: it did nothing a further
   * paid turn would build on, so the goal waits for something new instead.
   */
  private async assessStall(
    id: string,
    goal: ChatGoal,
    cwd: string,
  ): Promise<{ stalled: boolean; stall: NonNullable<ChatGoal['stall']> }> {
    const snapshot: WorkspaceSnapshot | null = await this.host.goalProbes().snapshot(cwd)
    const baseline = snapshot ? this.baseline(goal.id) : null
    const changed = snapshot ? (baseline ? changedSince(baseline, snapshot) : snapshot.files) : null
    const previous = goal.stall
    const rows = this.db
      .prepare(
        "SELECT seq, event FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') IN ('tool-use', 'tool-result', 'user', 'recovery') ORDER BY seq",
      )
      .all(id, previous?.seq ?? 0) as { seq: number; event: string }[]
    const last =
      (
        this.db.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?').get(id) as {
          seq: number | null
        }
      ).seq ?? 0
    const activity = turnActivity(rows.map((row) => JSON.parse(row.event) as AgentEvent))
    const fingerprint = fingerprintOf(changed, activity.tools)
    // The first continuation has nothing before it to match, and a user message changes the task.
    const unchanged = !previous || activity.user || previous.fingerprint !== fingerprint ? 0 : previous.unchanged + 1
    // Only a turn Ramu continued can go idle: the turn before the first continuation is the person's own.
    const idle = !!previous && !activity.user && activity.calls === 0
    return {
      stalled: !idle && unchanged >= STALL_LIMIT,
      stall: { fingerprint, unchanged, seq: last, ...(idle ? { idle: true as const } : {}) },
    }
  }

  /** Drops every pending continuation timer, as on shutdown. */
  clearGoalTimers(): void {
    for (const controller of this.verifying.values()) controller.abort()
    for (const run of this.quickRuns.values()) run.controller.abort()
    this.quickRuns.clear()
    for (const timer of this.goalTimers.values()) clearTimeout(timer)
    this.goalTimers.clear()
  }
}
