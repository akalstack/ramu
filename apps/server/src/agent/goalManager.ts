import type { Db } from '../db'
import { randomUUID } from 'node:crypto'
import {
  type AppPreferences,
  type AgentEvent,
  type AgentProvider,
  type ProviderCatalog,
  DEFAULT_GOAL_PREFERENCES,
  type ChatGoal,
  type GoalEvidence,
  type GoalWait,
} from '@ramu/shared/types'
import { isOver, peakFor } from '@ramu/shared/providers/routing'
import { goalContinues, goalReason, goalWait, isLimitHold, isUserPaused } from '@ramu/shared/chat/goalHold'
import { goalStart, nativeObjective, openGoal } from './goals'
import type { AdmissionClass } from '../background/admission'
import { isConversationThread } from '../workspace/channelThreads'
import type { NativeGoalControl, NativeGoalReport } from './agentRunner'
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

/** How often a goal that waits for other threads' reports is looked at again. */
const AWAIT_REPORTS_MS = 5000

/** What an agent is told when it would leave its goal waiting for nothing, which would never end. */
const NOTHING_TO_WAIT_FOR =
  'The goal does not wait: nothing Ramu follows is still running here, neither checks of a pull request of this thread, nor a command you said you wait on, nor a thread you started. If what you waited for has finished, read its result and carry on. For a command you started earlier, call background_wait with its id first. For something Ramu cannot follow (a run elsewhere, a deploy), pass minutes to look again after that long. Use blocked only for something the person must give or do.'

/** What a chat is told when it or the person asks it for a goal. */
export const CHAT_GOAL_REFUSAL =
  'A project takes no goal: goals belong to threads. Start a thread for the work with thread_start and give it the goal there, its report wakes you.'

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
    Pick<MessageDispatcher, 'resumeQueue' | 'steering' | 'updateQueue' | 'workspaceBusy'>,
    Pick<ProviderWaits, 'providerWait' | 'scheduleProvider'>,
    Pick<SessionRecorder, 'record'>,
    Pick<SessionRegistry, 'finalizing' | 'revisions' | 'transitioning'>,
    Pick<UserRequests, 'hasBlockingQuestions'>,
    Pick<FallbackRouter, 'policyOf'>,
    Pick<SessionStarter, 'send'>,
    Pick<SessionStore, 'get' | 'hasRunningTasks' | 'isRecoveryPending' | 'queuePaused' | 'queued' | 'threadDone'> {
  catalog(refresh?: boolean): Promise<ProviderCatalog[]>
  /** Whether a report the thread waits for is still to come; see ThreadService.awaitsReports. */
  awaitsReports(taskId: string): boolean
  /** Whether commands the session said it waits on still run, or Ramu holds a merge for the thread until checks pass. */
  awaitsChecks(id: string): boolean
  /** What the session's goal could wait for now: work Ramu follows that ends by itself. */
  goalWait(id: string): GoalWait | null
  /** Reads what `goalWait` says of checks again now. */
  lookAtWaits(id: string): Promise<void>
  /** Counts the commands the session launched this turn, and which still run, as ones it waits on. */
  holdCommands(id: string): void
  preferences(): AppPreferences | undefined
  shutdown(): AgentService['shutdown']
  usage(): AgentService['usage']
  /**
   * Whether a turn nobody started just now may begin; otherwise it waits for room and `wake` is called on its turn.
   * `kind` is `unattended` unless the turn carries on work already asked for.
   */
  admitStart(taskId: string, wake: () => void, valid: () => boolean, kind?: AdmissionClass): boolean
  /** A paused chat holds the session's thread. */
  pauseHeld?(id: string): boolean
  /** The person acted in a held thread, so it runs; false for the paused chat itself. */
  pauseExempt?(id: string): void
  /** Whether a paused project takes the person's own messages, while everything else there waits for Resume. */
  pauseAnswers?(id: string): boolean
  /** The provider's own /goal loop for the session's running process, when the provider and its runtime have one. */
  goalDriver(id: string): GoalDriver | null
}

/** Fields of goals stored by releases where Ramu ran checks itself; no client should show or act on them. */
const RETIRED_FIELDS = ['verify', 'check', 'claim', 'quick', 'quickCommand', 'quickCheck']
/** Whether a provider's goal is the copy Ramu handed it of this goal: its objective begins with the goal's own words. */
const ownCopy = (goal: ChatGoal, objective: string) =>
  objective.startsWith(goal.objective.replace(/\s+/g, ' ').trim().slice(0, 200))

/** When the person's hold on this goal began: now, unless they already hold it. */
const heldSince = (goal: ChatGoal) => (isUserPaused(goal) && goal.pausedAt ? goal.pausedAt : Date.now())

/**
 * Chat goals: the durable goal record, its commands, and handing an active goal to the provider's own goal loop. The
 * provider's loop starts the follow-up turns and says when the goal is met; Ramu starts none of its own.
 */
export class GoalManager {
  constructor(
    private readonly host: GoalManagerHost,
    private readonly db: Db,
  ) {}

  private readonly goalTimers = new Map<string, NodeJS.Timeout>()

  private readonly goalDispatching = new Set<string>()

  /**
   * The loop each session's goal was handed to. Kept whole, so the goal can be taken back from it after Settings stop
   * offering it, and a goal handed to a process that has since ended is handed over again.
   */
  private readonly armedIn = new Map<string, GoalDriver>()

  /** The goal each session was sent one message for, to start its process; see `handOver`. */
  private readonly startedFor = new Map<string, string>()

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
   * Whether the session is offered goals: main threads are, and a chat (in the app
   * or a chat app's conversation) is not, since it hands work to threads and their goals. A goal the thread already has
   * stays in reach until it is completed or cleared.
   */
  offersGoals(id: string): boolean {
    const session = this.host.get(id)
    if (!takesGoals(session)) return false
    if (openGoal(this.getGoal(id))) return true
    return !isConversationThread(this.db, session.taskId)
  }

  getGoal(id: string): ChatGoal | null {
    if (!takesGoals(this.host.get(id))) return null
    const row = this.db
      .prepare(
        "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'goal' ORDER BY seq DESC LIMIT 1",
      )
      .get(id) as { event: string } | undefined
    const goal = row ? (JSON.parse(row.event) as Extract<AgentEvent, { kind: 'goal' }>).goal : null
    for (const field of RETIRED_FIELDS) if (goal) delete (goal as unknown as Record<string, unknown>)[field]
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
    // Only an active goal waits; one that is held or over is not also waiting.
    if (goal?.waiting && goal.status !== 'active') goal = { ...goal, waiting: undefined }
    if (before?.native?.armed && (!goal?.native?.armed || goal.id !== before.id)) this.releaseNative(id)
    this.host.record(id, { kind: 'goal', goal })
    this.latestGoals.set(id, goal)
    if (goal && goalContinues(goal)) this.scheduleGoal(id)
    return goal
  }

  setGoal(id: string, objective: string, fromUser = false): ChatGoal {
    const session = this.host.get(id),
      current = this.getGoal(id),
      prefs = this.goalPreferences()
    if (!takesGoals(session)) throw new Error('Goals belong to main threads.')
    if (isConversationThread(this.db, session.taskId) && !openGoal(current)) throw new Error(CHAT_GOAL_REFUSAL)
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
      turns: 0,
      reason: reuse ? current.reason : '',
      updatedAt: Date.now(),
    }
    this.startedFor.delete(id)
    // A goal set again is taken back from the provider's loop (its copy has the old wording) and handed over afresh.
    const saved = this.saveGoal(id, goal)!
    // The provider holds a new goal paused while the turn that set it runs with the thread's model and access; Ramu sets
    // it active after that turn.
    const driver = this.host.goalDriver(id)
    if (driver && !reuse)
      void driver.control
        .set({ objective: nativeObjective(saved, driver.provider), active: false, tokenBudget: null })
        .catch(() => {})
    return saved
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

  /** Hands an active goal to the provider's own loop, which starts working at once. */
  private async armNative(id: string, goal: ChatGoal, driver: GoalDriver): Promise<void> {
    this.armedIn.set(id, driver)
    this.startedFor.delete(id)
    const armed = this.saveGoal(id, {
      ...goal,
      native: { provider: driver.provider, armed: true },
      updatedAt: Date.now(),
    })!
    try {
      await driver.control.set({
        objective: nativeObjective(armed, driver.provider),
        active: true,
        tokenBudget: null,
      })
    } catch {
      this.refused(id, driver.process)
    }
  }

  /**
   * The provider did not take the goal it was given (an old release, or its goal feature is off): nothing else drives a
   * goal, so it waits for the person.
   */
  nativeUnavailable(id: string, process: object): void {
    if (this.armedIn.get(id)?.process !== process) return
    this.refused(id, process)
  }

  private refused(id: string, process: object): void {
    if (this.armedIn.get(id)?.process === process) this.armedIn.delete(id)
    const goal = this.getGoal(id)
    if (goal?.status !== 'active') return
    const name = providerName(this.host.get(id).provider)
    this.block(id, goal, `${name} would not take this goal. Update ${name}, then resume the goal.`)
  }

  /** Stops a goal that needs the person, saying why. */
  private block(id: string, goal: ChatGoal, reason: string): void {
    this.saveGoal(id, {
      ...goal,
      status: 'blocked',
      pausedBy: undefined,
      retryAt: undefined,
      ...(goal.native ? { native: { ...goal.native, armed: false } } : {}),
      reason,
      updatedAt: Date.now(),
    })
  }

  /** Whether the provider's own loop drives this goal now, in the process that runs the thread. */
  private nativeDriving(id: string, goal: ChatGoal): boolean {
    const process = this.armedIn.get(id)?.process
    return !!goal.native?.armed && !!process && this.host.goalDriver(id)?.process === process
  }

  /**
   * What a provider's own goal loop reported. Ramu's goal is the record of it: the provider's counts, reason and verdict
   * are kept on it, and a goal Ramu did not give it is cleared.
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
        this.block(
          id,
          goal!,
          `${providerName(driver.provider)} ended its goal without saying it was met. Resume the goal to continue.`,
        )
      }
      return
    }
    if (!ours) return this.strayNative(id, goal, report, driver)
    const native = {
      ...goal!.native!,
      ...(report.rounds !== undefined ? { rounds: report.rounds } : {}),
      ...(report.tokens !== undefined ? { tokens: report.tokens } : {}),
      ...(report.seconds !== undefined ? { seconds: report.seconds } : {}),
      ...(report.reason && report.reason !== goal!.native?.reason
        ? { reason: report.reason, reasonAt: Date.now() }
        : {}),
    }
    const current = goal!
    if (report.status === 'active') {
      // Claude Code runs every round inside one turn, so a wait is seen here rather than when a turn ends.
      const round = (report.rounds ?? 0) > (current.native?.rounds ?? 0)
      if (driver.provider === 'claude-code' && round && this.mustWait(id))
        return this.takeBack(id, { ...current, native }, true)
      if (JSON.stringify(native) !== JSON.stringify(current.native)) this.saveGoal(id, { ...current, native })
      return
    }
    this.armedIn.delete(id)
    if (report.status === 'complete') {
      this.saveGoal(id, {
        ...current,
        status: 'completed',
        native: { ...native, armed: false },
        reason: report.reason ?? current.reason,
        updatedAt: Date.now(),
      })
      return
    }
    if (report.status === 'usage') {
      // A usage limit: Ramu's own limit handling waits for the reset, then hands the goal back.
      this.saveGoal(id, { ...current, native: { ...native, armed: false } })
      return
    }
    const name = providerName(driver.provider)
    const why = report.reason ? `: ${report.reason}` : '.'
    this.block(
      id,
      { ...current, native },
      report.status === 'limited'
        ? `${name} reached its token budget for this goal. Resume to allow more.`
        : report.status === 'blocked'
          ? `${name} says the goal is blocked${why} Reply with what it needs to continue.`
          : `${name} paused its goal${why} Reply or resume the goal to continue.`,
    )
  }

  /**
   * A goal at the provider that Ramu is not running there. A copy of this thread's own goal (left by an ended process
   * or the provider before a switch) is cleared quietly; one still looping after its goal was held, or during a wait,
   * has its round ended too. Any other goal is cleared and, when it runs while Ramu's goal is active, stops that goal
   * so nothing works toward an objective nobody set here.
   */
  private strayNative(id: string, goal: ChatGoal | null, report: NativeGoalReport, driver: GoalDriver): void {
    const own = !!goal && ownCopy(goal, report.objective)
    // Held paused for the turn that set it, or met and over: it starts no turns, and the next hand-over replaces it.
    if (own && report.status !== 'active') return
    if (own && (goal.status !== 'active' || goal.waiting || this.mustWait(id))) void driver.stop?.().catch(() => {})
    void driver.control.clear().catch(() => {})
    if (own || report.status !== 'active' || !goal || goal.status !== 'active') return
    // Blocked rather than paused: the person did not stop it, so it waits in Needs you until they reply or resume it.
    this.block(
      id,
      goal,
      `${providerName(driver.provider)} started a goal of its own that Ramu did not set. Ramu cleared it and stopped this goal; reply or resume it to continue.`,
    )
  }

  /**
   * Whether a queued message is about to go out. Feedback waiting on its checkout is not: the goal's own work may be
   * what clears it, and holding the goal for it left the thread reading as running with no agent at work.
   */
  private queuedToGo(id: string): boolean {
    return this.host.queued(id).some((message) => !message.waits || message.waits.reason === 'turn')
  }

  /**
   * Whether the next turn has nothing to do but wait: for another thread's report, for checks, for a background task, or
   * for a message that only the end of the turn delivers.
   */
  private mustWait(id: string): boolean {
    return (
      this.queuedToGo(id) ||
      this.host.hasRunningTasks(id) ||
      this.host.awaitsChecks(id) ||
      this.host.awaitsReports(this.host.get(id).taskId)
    )
  }

  /**
   * A provider's loop cannot wait: it sends the agent straight back to work, round after empty round. Ramu takes the
   * goal back and hands it over again once the wait ends.
   */
  private takeBack(id: string, goal: ChatGoal, stop = false): void {
    this.releaseNative(id, stop)
    const waiting = this.host.goalWait(id) ?? undefined
    this.saveGoal(id, { ...goal, waiting, native: { ...goal.native!, armed: false }, updatedAt: Date.now() })
  }

  /** Whether what a goal was left waiting for is still to come. */
  private stillWaits(id: string, wait: GoalWait): boolean {
    return wait.on === 'time' ? (wait.until ?? 0) > Date.now() : !!this.host.goalWait(id)
  }

  /**
   * A message starts a turn in a thread whose goal waits: the goal is active again when what it waited for has come. A
   * wait for a time ends with any message, since the agent looks again now.
   */
  turnStarting(id: string): void {
    const goal = this.getGoal(id)
    const wait = goalWait(goal)
    if (wait && (wait.on === 'time' || !this.stillWaits(id, wait)))
      this.saveGoal(id, { ...goal!, waiting: undefined, updatedAt: Date.now() })
  }

  /** A turn ended: a provider loop that runs each round as its own turn is taken back here when the thread waits. */
  turnEnded(id: string): void {
    const goal = this.getGoal(id)
    // Claude Code's wait is seen as it reports its rounds.
    if (goal?.status !== 'active' || goal.native?.provider === 'claude-code' || !this.nativeDriving(id, goal)) return
    if (this.mustWait(id)) this.takeBack(id, goal)
  }

  /** Goals take no turn limit; kept so an older app's request still answers with the goal. */
  setTurnLimit(id: string, _limit: number | null | 'default'): ChatGoal {
    const goal = this.getGoal(id)
    if (!goal) throw new Error('This thread has no goal. Start one with /goal first.')
    return goal
  }

  /**
   * What the agent says about its goal. Progress and a completion claim are kept on the goal; only the provider's own
   * loop says the goal is met. A wait keeps the goal active without turns until what it waits for has come; it is
   * refused when nothing Ramu follows would end it. A blocker stops the goal for the person, unless its checks or the
   * commands it waits on still run: those end by themselves, so it waits for them.
   */
  async updateGoal(
    id: string,
    status: 'active' | 'completed' | 'blocked' | 'waiting',
    reason: string,
    evidence?: GoalEvidence,
    minutes?: number,
  ): Promise<ChatGoal> {
    const open = () => {
      const goal = this.getGoal(id)
      return goal && ['active', 'blocked'].includes(goal.status) ? goal : null
    }
    if (!open()) throw new Error('No active goal. Only the user can resume a paused goal.')
    if (!reason.trim() || reason.length > 8000)
      throw new Error('Include unfinished work, completion evidence, or the blocker.')
    const waiting = await this.waitFor(id, status, minutes)
    // Read again: the person may have paused or cleared it while the checks were read.
    const goal = open()
    if (!goal) throw new Error('The goal was paused or cleared meanwhile. Only the user can resume it.')
    // Only the files are kept: the checks are the provider loop's to read in the conversation.
    const { checks: _checks, ...files } = evidence ?? { checks: [], changedFiles: [] }
    return this.saveGoal(id, {
      ...goal,
      status: status === 'blocked' && !waiting ? 'blocked' : 'active',
      waiting,
      // Its loop starts no turn while the goal waits.
      ...(waiting && goal.native ? { native: { ...goal.native, armed: false } } : {}),
      reason: reason.trim(),
      ...(evidence ? { evidence: files } : {}),
      updatedAt: Date.now(),
    })!
  }

  /** What an agent's word about its goal leaves it waiting for; throws for a wait nothing would end. */
  private async waitFor(id: string, status: string, minutes?: number): Promise<GoalWait | undefined> {
    if (status !== 'waiting' && status !== 'blocked') return undefined
    if (status === 'waiting' && minutes) return { on: 'time', until: Date.now() + minutes * 60_000 }
    await this.host.lookAtWaits(id)
    const found = this.host.goalWait(id)
    if (status === 'blocked') return found?.on === 'checks' || found?.on === 'command' ? found : undefined
    if (found) return found
    // Its result is already in the queue and goes out as this turn ends.
    if (this.queuedToGo(id)) return { on: 'other' }
    this.host.holdCommands(id)
    const held = this.host.goalWait(id)
    if (held) return held
    throw new Error(NOTHING_TO_WAIT_FOR)
  }

  controlGoal(id: string, action: 'pause' | 'resume' | 'clear', by?: ChatGoal['resumedBy']): ChatGoal | null {
    this.startedFor.delete(id)
    const goal = this.getGoal(id)
    if (action === 'clear') return this.saveGoal(id, null)
    if (!goal) throw new Error('This thread has no goal.')
    if (action === 'resume' && goal.status === 'completed')
      throw new Error('This goal is already complete. Start a new goal.')
    // Sent, not only unpaused: a goal takes no turn while messages wait, such as reports held since a Stop.
    if (action === 'resume' && this.host.queued(id).length) this.host.resumeQueue(id)
    return this.saveGoal(id, {
      ...goal,
      status: action === 'pause' ? 'paused' : 'active',
      // The user's pause replaces a limit hold, and a resume clears either: only the user's pause never resumes by itself.
      pausedBy: action === 'pause' ? 'user' : undefined,
      pausedAt: action === 'pause' ? heldSince(goal) : undefined,
      resumedBy: action === 'resume' ? by : undefined,
      waiting: undefined,
      turns: action === 'resume' ? 0 : goal.turns,
      retryAt: undefined,
      retryDelay: undefined,
      // What releases that continued goals themselves kept about their turns ends with a resume.
      ...(action === 'resume' ? { stall: undefined, closed: undefined } : {}),
      // A resumed goal goes to the provider's loop afresh.
      ...(action === 'resume' && goal.native ? { native: { provider: goal.native.provider, armed: false } } : {}),
      updatedAt: Date.now(),
    })
  }

  /**
   * The thread was marked done, so its goal ends with it: it is closed without verification, held as the person's pause
   * so it never continues or claims unchecked work. A goal already completed is left as it is.
   */
  closeForDone(id: string): ChatGoal | null {
    const goal = this.getGoal(id)
    if (!goal || goal.status === 'completed' || goal.closed) return goal
    return this.saveGoal(id, {
      ...goal,
      status: 'paused',
      pausedBy: 'user',
      pausedAt: heldSince(goal),
      resumedBy: undefined,
      retryAt: undefined,
      retryDelay: undefined,
      closed: { at: Date.now(), verified: false },
      reason: 'Closed without verification when the thread was marked done.',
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
      if (goal && goalContinues(goal)) this.scheduleGoal(id)
    }
  }

  /** Sessions whose goal is about to be handed to their provider's loop. */
  continuing(): string[] {
    return [...this.goalTimers.keys()]
  }

  scheduleGoal(id: string, delay = 1000): void {
    if (this.host.shutdown() || this.goalTimers.has(id)) return
    const timer = setTimeout(() => {
      this.goalTimers.delete(id)
      void this.handOver(id).catch((error) => {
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

  /**
   * Gives an active goal to the provider's loop, once the thread is free and has something to do. A thread whose process
   * is not running is sent one message first, which starts it; the goal follows when that turn ends.
   */
  private async handOver(id: string): Promise<void> {
    let goal = this.getGoal(id)
    if (this.host.shutdown() || this.host.providerWait(id) || !goal || !goalContinues(goal)) return
    // Reopening a done thread does not resume its goal by itself; the person resumes it.
    if (this.host.threadDone(id) || this.host.pauseHeld?.(id)) return
    if (this.goalDispatching.has(id)) return
    const session = this.host.get(id)
    if (WRITING_STATES.includes(session.state)) return // The next terminal state re-arms the goal.
    if (
      this.host.queuePaused(id) ||
      this.queuedToGo(id) ||
      this.host.steering.has(id) ||
      this.host.transitioning.has(id) ||
      this.host.isRecoveryPending(id) ||
      this.host.hasBlockingQuestions(id) ||
      this.host.workspaceBusy(session.covers)
    ) {
      this.scheduleGoal(id, 1000)
      return
    }
    if (goal.waiting) {
      if (this.stillWaits(id, goal.waiting)) {
        const left = goal.waiting.until ? goal.waiting.until - Date.now() : AWAIT_REPORTS_MS
        // At most a minute at a time: a computer that slept through the time notices soon after it wakes.
        this.scheduleGoal(id, Math.min(60_000, Math.max(0, left)))
        return
      }
      goal = this.saveGoal(id, { ...goal, waiting: undefined, updatedAt: Date.now() })!
    }
    // Looked at again rather than left to what it waits for: a thread the person stops or takes over sends no report.
    if (this.mustWait(id)) {
      this.scheduleGoal(id, AWAIT_REPORTS_MS)
      return
    }
    if (goal.native?.armed) {
      if (this.nativeDriving(id, goal)) return
      // It was handed to a process that has since ended: it is handed over again below.
      goal = this.saveGoal(id, { ...goal, native: { ...goal.native, armed: false } })!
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
    // Handing a goal over starts a turn nobody started just now: while the host is under pressure it waits for room in line.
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
        this.queuedToGo(id) ||
        this.host.queuePaused(id) ||
        this.host.workspaceBusy(session.covers)
      ) {
        this.scheduleGoal(id)
        return
      }
      const next: ChatGoal = { ...goal, status: 'active', pausedBy: undefined, retryAt: undefined }
      const driver = this.host.goalDriver(id)
      if (driver) return await this.armNative(id, next, driver)
      if (this.startedFor.get(id) === goal.id) {
        this.refused(id, {})
        return
      }
      this.startedFor.set(id, goal.id)
      this.saveGoal(id, { ...next, updatedAt: Date.now() })
      await this.host.send(id, goalStart(next), [], undefined, false, { revision, goalId: goal.id })
    } finally {
      this.goalDispatching.delete(id)
    }
  }

  /** Drops every pending continuation timer, as on shutdown. */
  clearGoalTimers(): void {
    for (const timer of this.goalTimers.values()) clearTimeout(timer)
    this.goalTimers.clear()
  }
}
