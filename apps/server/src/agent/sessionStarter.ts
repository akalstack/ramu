import { taskAccountId } from '../providers/providerBinaries'
import { supportsProviderAccounts } from '@ramu/shared/providers/providers'
import { randomUUID } from 'node:crypto'
import {
  DEFAULT_AGENT_SETTINGS,
  type AgentScope,
  type AgentSessionInfo,
  type AgentSettings,
  type Attachment,
  type MessageOrigin,
} from '@ramu/shared/types'
import { stepKey } from '@ramu/shared/providers/routing'
import { goalInstructions, goalState, openGoal } from './goals'
import { WRITING_STATES } from './constants'
import { RECORDED_ACCOUNT_PROVIDERS } from './settings'
import type { MessageDispatcher } from './messageDispatcher'
import type { GoalManager } from './goalManager'
import type { SessionProcess } from './sessionProcess'
import type { ProviderWaits } from './providerWait'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { UserRequests } from './userRequests'
import type { FallbackRouter } from './fallbackRouter'
import type { SessionStore } from './sessionStore'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import { answersAsker } from '../workspace/channelThreads'

/** What SessionStarter needs from the rest of the service. */
export interface SessionStarterHost
  extends
    Pick<
      MessageDispatcher,
      | 'capturing'
      | 'goalCommand'
      | 'recordSent'
      | 'nameSent'
      | 'sentId'
      | 'waitingNote'
      | 'updateQueue'
      | 'wakeWorkspaceQueue'
      | 'workspaceBusy'
      | 'workspaceQueue'
      | 'workspaceReservations'
    >,
    Pick<GoalManager, 'controlGoal' | 'getGoal' | 'goalPreferences' | 'turnStarting'>,
    Pick<
      SessionProcess,
      | 'fail'
      | 'goalPolicySent'
      | 'guidanceUpdate'
      | 'launch'
      | 'bringFolderBack'
      | 'folderMissing'
      | 'refreshProviderTools'
      | 'restoredGuidance'
      | 'finishedWorkUpdate'
      | 'rulesUpdate'
    >,
    Pick<ProviderWaits, 'providerWait' | 'scheduleProvider'>,
    Pick<SessionRecorder, 'record' | 'setState'>,
    Pick<SessionRegistry, 'draining' | 'finalizing' | 'live' | 'revisions' | 'runners' | 'transitioning'>,
    Pick<UserRequests, 'hasBlockingQuestions'>,
    Pick<import('./catalogService').CatalogService, 'validateLaunch' | 'validateSettings'>,
    Pick<
      FallbackRouter,
      | 'attempted'
      | 'attemptedAccounts'
      | 'lowConfidenceRetried'
      | 'noteRoute'
      | 'route'
      | 'switchBeforeSend'
      | 'withStep'
    >,
    Pick<
      SessionStore,
      'createSession' | 'eventCount' | 'get' | 'hasRunningTasks' | 'isRecoveryPending' | 'queuePaused' | 'queued'
    > {
  reviewHooks(): AgentService['reviewHooks']
  shutdown(): AgentService['shutdown']
  toolConnection(): AgentService['toolConnection']
  setupOmissions(): AgentService['setupOmissions']
  /** Moves a main thread that has compacted many times to a fresh provider session before its next turn. */
  continueFreshIfDue(id: string, request: string, attachments: Attachment[]): Promise<void>
  rulesInstructions(): AgentService['rulesInstructions']
  finishedWorkInstructions(): AgentService['finishedWorkInstructions']
  turnNote(): AgentService['turnNote']
  preferences(): import('@ramu/shared/types').AppPreferences | undefined
}

/**
 * A fork's start on the provider's own session: Claude Code resumes `providerSessionId` as a new session cut at the
 * message `at`, so the fork has the whole conversation to that reply (tool results included) without a brief.
 */
export interface NativeFork {
  provider: 'claude-code'
  accountId: string
  providerSessionId: string
  /** The provider's id of the reply's message, where the new session ends. */
  at: string
  /** The first message for the forked session, which needs no transcript of its own. */
  prompt: string
}

/** Starting a chat and sending it follow-ups. */
export class SessionStarter {
  constructor(
    private readonly host: SessionStarterHost,
    private readonly db: Db,
  ) {}

  /** Native forks waiting for their thread's first start, by thread. */
  private readonly forks = new Map<string, NativeFork>()

  /**
   * The next start in `taskId` forks the provider's session when it runs on that provider and login; any other start
   * (a fallback model, a busy checkout that queues the message) goes ahead with its own prompt, which carries a brief.
   */
  forkOnStart(taskId: string, fork: NativeFork | null): void {
    if (fork) this.forks.set(taskId, fork)
    else this.forks.delete(taskId)
  }

  async startReviewed(
    taskId: string,
    scope: AgentScope,
    prompt: string,
    settings: AgentSettings = DEFAULT_AGENT_SETTINGS,
    attachments: Attachment[] = [],
    from?: MessageOrigin,
    messageId?: string,
  ): Promise<AgentSessionInfo> {
    if (this.host.shutdown()) throw new Error('Application is shutting down')
    if (supportsProviderAccounts(settings.provider)) {
      // The login comes from the project's identity, looked up now: its own, or one for every identity. A login that is
      // turned off or gone gives way to the next one that is on.
      const accountId = taskAccountId(settings.provider, taskId, settings.accountId)
      if (
        settings.accountId !== undefined
          ? accountId !== settings.accountId
          : RECORDED_ACCOUNT_PROVIDERS.has(settings.provider) || accountId !== 'default'
      )
        settings = { ...settings, accountId }
    }
    // Keep the requested model unless its usage requires falling back.
    const route = await this.host.route(settings, taskId)
    const requested = settings
    if (route) settings = this.host.withStep(settings, route.step)
    // Every new thread passes the same check, whoever starts it: the composer, a routine, an agent or another host.
    await this.host.validateSettings(settings)
    const started = await this.startRouted(taskId, scope, prompt, settings, attachments, from, messageId)
    if (route) this.host.noteRoute(started.id, requested, settings, route)
    return started
  }

  private async startRouted(
    taskId: string,
    scope: AgentScope,
    prompt: string,
    settings: AgentSettings,
    attachments: Attachment[],
    from?: MessageOrigin,
    messageId?: string,
  ): Promise<AgentSessionInfo> {
    if (this.host.workspaceBusy(scope.covers)) {
      const session = this.host.createSession(taskId, scope, settings, 'idle')
      this.host.updateQueue(
        session.id,
        [
          {
            id: messageId ?? randomUUID(),
            text: prompt,
            mode: 'queue',
            ...(attachments.length ? { attachments } : {}),
            ...(from ? { from } : {}),
          },
        ],
        false,
      )
      this.host.workspaceQueue.add(session.id)
      return this.host.get(session.id)
    }
    scope.covers.forEach((cwd) => this.host.capturing.add(cwd))
    try {
      const reviewId = await this.host.reviewHooks()?.begin(taskId, scope)
      try {
        const session = this.start(taskId, scope, prompt, settings, attachments, from, messageId)
        if (reviewId) this.host.reviewHooks()?.bind(reviewId, session.id)
        return session
      } catch (error) {
        if (reviewId) this.host.reviewHooks()?.abandon(reviewId, error)
        throw error
      }
    } finally {
      scope.covers.forEach((cwd) => this.host.capturing.delete(cwd))
      this.host.wakeWorkspaceQueue()
    }
  }

  /** Starts a session at task scope; the caller takes the scope from ready bindings. */
  start(
    taskId: string,
    scope: AgentScope,
    prompt: string,
    settings: AgentSettings = DEFAULT_AGENT_SETTINGS,
    attachments: Attachment[] = [],
    from?: MessageOrigin,
    messageId?: string,
  ): AgentSessionInfo {
    if (scope.covers.some((cwd) => this.host.workspaceReservations.has(cwd)))
      throw new Error('Files are being updated. Try again when the workspace operation finishes.')
    if (this.host.shutdown()) throw new Error('Application is shutting down')
    const session = this.host.createSession(taskId, scope, settings, 'starting')
    this.host.attempted.set(session.id, new Set([stepKey(settings)]))
    this.host.attemptedAccounts.delete(session.id)
    this.host.lowConfidenceRetried.delete(session.id)
    const pending = this.forks.get(taskId)
    this.forks.delete(taskId)
    const fork =
      pending && settings.provider === pending.provider && (settings.accountId ?? 'default') === pending.accountId
        ? pending
        : null
    this.host.nameSent(session.id, fork ? fork.prompt : prompt, messageId)
    if (fork) this.host.launch(session.id, fork.prompt, fork.providerSessionId, true, attachments, from, fork.at)
    else this.host.launch(session.id, prompt, null, true, attachments, from)
    return this.host.get(session.id)
  }

  /** Sends a follow-up. A session without a live process is natively resumed by provider session id. */
  async send(
    id: string,
    text: string,
    attachments: Attachment[] = [],
    reviewId?: string,
    recordUser = true,
    internalGoal?: { revision: number; goalId: string },
    providerRetry = false,
    from?: MessageOrigin,
    goalCommands = true,
  ): Promise<void> {
    if (goalCommands && recordUser && !from && this.host.goalCommand(id, text, attachments, reviewId)) return
    if (this.host.providerWait(id) && recordUser) {
      this.host.updateQueue(
        id,
        [
          ...this.host.queued(id),
          {
            id: this.host.sentId(id, text) ?? randomUUID(),
            text,
            mode: 'queue',
            ...(attachments.length ? { attachments } : {}),
            ...(reviewId ? { reviewId } : {}),
            ...(from ? { from } : {}),
          },
        ],
        false,
      )
      this.host.scheduleProvider(id)
      return
    }
    await this.host.finalizing.get(id)
    if (this.host.transitioning.has(id)) throw new Error('Provider switch in progress. Try again in a moment.')
    let s = this.host.get(id)
    if (s.covers.some((cwd) => this.host.workspaceReservations.has(cwd)))
      throw new Error('Files are being updated. Try again when the workspace operation finishes.')
    if (WRITING_STATES.includes(s.state)) throw new Error('Wait for the current turn to finish, or interrupt it first.')
    // A provider at its limit would only fail this message; continue with the next fallback instead.
    if (await this.host.switchBeforeSend(id, text, attachments)) {
      await this.host.finalizing.get(id)
    }
    await this.host.continueFreshIfDue(id, text, attachments)
    await this.host.refreshProviderTools(id, text, from)
    s = this.host.get(id)
    // A person continuing a thread Ramu restored after a restart gets the same report as an automatic resume.
    if (recordUser && s.state === 'restored' && !s.parentId) {
      try {
        const setupOmissions = this.host.setupOmissions()?.(s, s.settings) ?? []
        if (setupOmissions.length) this.host.record(id, { kind: 'recovery', state: 'resumed', setupOmissions })
      } catch {
        // Unreadable MCP connector configuration is reported in Settings; it must not stop a message.
      }
    }
    this.host.transitioning.add(id)
    try {
      if (reviewId) await this.host.reviewHooks()?.validateFeedback?.(reviewId)
      if (!s.parentId) await this.host.reviewHooks()?.followup(id)
    } finally {
      this.host.transitioning.delete(id)
    }
    if (
      internalGoal &&
      (this.host.shutdown() ||
        internalGoal.revision !== (this.host.revisions.get(id) ?? 0) ||
        this.host.getGoal(id)?.id !== internalGoal.goalId ||
        this.host.getGoal(id)?.status !== 'active' ||
        this.host.queued(id).length ||
        this.host.queuePaused(id) ||
        WRITING_STATES.includes(this.host.get(id).state) ||
        this.host.hasBlockingQuestions(id) ||
        this.host.hasRunningTasks(id))
    )
      return
    if (!recordUser && !this.host.isRecoveryPending(id) && !internalGoal && !providerRetry) return
    if (recordUser) this.db.prepare('DELETE FROM agent_recovery WHERE session_id = ?').run(id)
    if (recordUser && this.host.getGoal(id)?.status === 'blocked') this.host.controlGoal(id, 'resume')
    if (recordUser) this.host.turnStarting(id)
    // Follow-ups carry only the changing goal state, plus the policy once if the launch instructions left it out.
    const goal = !s.parentId ? openGoal(this.host.getGoal(id)) : null
    const sendPolicy = !!goal && !this.host.goalPolicySent.has(id)
    if (sendPolicy) this.host.goalPolicySent.add(id)
    const goalText =
      goal && (sendPolicy ? goalInstructions(this.host.goalPreferences(), goal, s.provider) : goalState(goal))
    const withGoal = goalText ? `${text}\n\n<ramu-goals>\n${goalText}\n</ramu-goals>` : text
    // A slash command keeps its message to itself, so the note waits for the next one.
    // Someone who may only ask is answered without the owner's notes and rules (see askerLimit.ts).
    const asker = answersAsker(this.db, s.taskId)
    const note = !asker && !s.parentId && !text.trimStart().startsWith('/') ? this.host.turnNote()?.(s) : null
    const waiting = this.host.waitingNote(id, text)
    const withNote = [withGoal, note, waiting?.note].filter(Boolean).join('\n\n')
    // A running session keeps the rules it started with; a runtime without a system slot is handed the changed set here.
    let rulesText: string | undefined
    try {
      rulesText = asker ? undefined : this.host.rulesInstructions()?.(s)
    } catch {
      // An oversize set blocks a launch; a running session just keeps what it has.
    }
    const running = !!this.host.runners.get(id) || !!this.host.live.get(id)
    const rulesUpdate = running ? (this.host.rulesUpdate(id, s.provider, rulesText, true) ?? '') : ''
    // Restored instructions already hold the current rules, so a changed set is not repeated beside them.
    const restored = running ? this.host.restoredGuidance(id, text, rulesText) : null
    // A chat's standing instructions changed under its running session: the new set, once.
    const refreshed = running ? this.host.guidanceUpdate(id) : ''
    const finished = running ? this.host.finishedWorkUpdate(id, this.host.finishedWorkInstructions()?.(s)) : ''
    const actualText = `${finished}${restored ?? `${refreshed}${rulesUpdate}`}${withNote}`
    this.host.attempted.set(id, new Set([stepKey(s.settings)]))
    this.host.attemptedAccounts.delete(id)
    this.host.lowConfidenceRetried.delete(id)
    // A process still open from the last turn would fail in its provider's own words.
    let historyEnd: number | undefined
    if (this.host.folderMissing(id)) {
      historyEnd = recordUser ? this.host.eventCount(id) : undefined
      if (recordUser) this.host.recordSent(id, text, attachments, from)
      recordUser = false
      if (!(await this.host.bringFolderBack(id))) return
    }
    const codex = this.host.runners.get(id)
    if (codex) {
      if (recordUser) this.host.recordSent(id, text, attachments, from)
      this.host.setState(id, 'running')
      try {
        waiting?.told()
        await codex.send(actualText, attachments)
      } catch (e) {
        this.host.fail(id, e)
      }
      return
    }
    const live = this.host.live.get(id)
    if (live) {
      if (recordUser) this.host.recordSent(id, text, attachments, from)
      live.input.push(actualText, attachments)
      waiting?.told()
      this.host.setState(id, 'running')
      return
    }
    await this.host.draining.get(id)
    // A new process for a thread: its provider or login may have been turned off since it last ran.
    await this.host.validateLaunch(s.settings)
    this.host.launch(id, text, s.providerSessionId, recordUser, attachments, from, undefined, historyEnd)
  }
}
