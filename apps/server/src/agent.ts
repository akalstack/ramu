import type { WorkingCounts } from '@ramu/shared/api'
// Structured agent service: the façade over the collaborators in ./agent/. Each owns one slice of the state (sessions,
// queue, goals, routing, sub-agents, ...); this class builds them, wires their hosts and exposes the public API.
import { randomUUID } from 'node:crypto'
import type { GoalWait, MessageOrigin } from '@ramu/shared/types'
import { answersWhilePaused, exemptFromPause, heldByPause } from './workspace/chatPause'
import { recordOwnWork, storedCostRows, type OwnWorkUse, type StoredCostRow } from './agent/costReport'
import type { ReadJob } from './agent/readQueries'
import { commandOutput } from './agent/commandOutput'
import { mcpRequest, mcpServerDetails } from './agent/mcpStatus'
import { agentModelList } from '@ramu/shared/chat/modelChoice'
import { agentProviderLogins, providerAccountOrder, type AccountLogin } from '@ramu/shared/providers/providers'
import type { ActivityRow } from '@ramu/shared/usageAcrossHosts'
import { PermissionApprovals } from './agent/permissionApprovals'
import {
  applyInlineUi,
  inlineUiActionMessage,
  latestSurfaces,
  type InlineUiActionEvent,
  type InlineUiResult,
} from '@ramu/shared/chat/inlineUi'
import { claudeExecutable, identityConfiguration } from './providers/providerBinaries'
import { DEFAULT_RUNNERS, sameRunnerForAll } from './providers/runners'
import { providerAdapter } from './providers/adapters'
import type { AgentRunnerFactory, ConnectorTools, ProviderRunners } from './agent/agentRunner'
import type { Db } from './db'
import type {
  ContextUsage,
  AgentMcpStatus,
  McpSignIn,
  AppPreferences,
  AgentEvent,
  AgentScope,
  AgentSessionInfo,
  AgentSettings,
  Attachment,
  PausedMessages,
  AgentProvider,
  ProviderCatalog,
  McpConnection,
  SetupOmission,
  Routine,
  ReportRequest,
  StartedThread,
  ThreadHelperSummary,
  ThreadHold,
  QueuedMessage,
} from '@ramu/shared/types'
import type { UsageService } from './providers/usage'
import type { MemoryGuidance } from './memory/memory'
import { loadHelperHistory, type HelperHistoryLoader } from './agent/helperHistory'
import { realGoalProbes, type GoalProbes } from './agent/goalProbes'
import type { PrewarmFn, QueryFn } from './agent/types'
import { z } from 'zod'
import { SessionStore } from './agent/sessionStore'
import { readHelperSummaries } from './agent/helperSummaries'
import { SessionRegistry } from './agent/sessionRegistry'
import { SessionRecorder } from './agent/sessionRecorder'
import { TurnPauses } from './agent/turnPauses'
import { workClock, type WorkClock } from '@ramu/shared/chat/turnPauses'
import { MessageDispatcher } from './agent/messageDispatcher'
import { GoalManager } from './agent/goalManager'
import { nativeGoalDriver } from './agent/nativeFeatures'
import { ProviderWaits } from './agent/providerWait'
import { STOP_MARK, WRITING_STATES, type StopMark } from './agent/constants'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import { hasOpenRequest } from './agent/idleAgents'
import { UserRequests } from './agent/userRequests'
import { CatalogService } from './agent/catalogService'
import { FallbackRouter } from './agent/fallbackRouter'
import { BackgroundAnalysis } from './agent/backgroundAnalysis'
import { AdvisorService } from './agent/advisorService'
import { NativeSubagents } from './agent/nativeSubagents'
import { AgentTasks } from './agent/agentTasks'
import { SessionProcess } from './agent/sessionProcess'
import { ClaudeStreamPump } from './agent/claudeStreamPump'
import { SessionStarter } from './agent/sessionStarter'
import { RestartRecovery } from './agent/restartRecovery'
import { CommandWakes, withHeld } from './agent/commandWakes'
import { IdleCompaction } from './agent/idleCompaction'
import { CONTINUATION_EXCHANGES, continuationSummary, freshContinuationDue } from './agent/freshContinuation'
import { bodiesOf } from './agent/eventBodies'
import { deleteConversation } from './agent/historyTrim'
import { carrySavedSessions, followSessionsToFolder } from './agent/folderFollow'
import { answersAsker, isConversationThread } from './workspace/channelThreads'
import type { SubagentHold } from '@ramu/shared/subagents'
import { messageAsksForSubagents } from '@ramu/shared/subagentRequests'
import type { RunningSubagent } from './agent/sessionStore'
import { isQuietReply } from '@ramu/shared/chat/quietReply'
import type { CommandQueue } from './background/commandQueue'
import type { AskedCommand } from './background/heavyRecognition'
import type { HeavyKind } from '@ramu/shared/heavyCommands'
import { actsForOthers } from './agent/readOnlyThreads'
import type { SubagentGate } from './background/subagentGate'
import { ContextUsageTracker } from './agent/contextUsage'
import type { AgentHost, Collaborators } from './agent/hosts'
import { reportedStop } from '@ramu/shared/chat/turnResult'

export type { QueryFn } from './agent/types'
export { stripRouterLine, cleanTitle, splitBranchLine } from './agent/text'
export { serverToolUse, serverToolResult } from './agent/toolSummaries'
export { conversationHandoff } from './agent/handoff'
export { claudeDefaultEffort, sameSettings } from './agent/settings'
export { isUsageLimit } from './agent/usageLimit'

/** No model signals yet; one object, so the catalog's classified result is reused. */
const NO_SIGNALS = {}
/**
 * Claude Code's MCP sign-in. The SDK's query runs it, though its declarations leave it out, so it is checked for before use.
 */
interface ClaudeMcpAuth {
  mcpAuthenticate(serverName: string): Promise<unknown>
  mcpSubmitOAuthCallbackUrl(serverName: string, callbackUrl: string): Promise<unknown>
}
function claudeMcpAuth(query: unknown): ClaudeMcpAuth | null {
  const candidate = query as Partial<ClaudeMcpAuth> | null | undefined
  return typeof candidate?.mcpAuthenticate === 'function' && typeof candidate.mcpSubmitOAuthCallbackUrl === 'function'
    ? (candidate as ClaudeMcpAuth)
    : null
}
const claudeSignIn = z
  .object({
    authUrl: z.string().url().optional(),
    callbackExpected: z.boolean().optional(),
    redirectScheme: z.string().optional(),
  })
  .passthrough()

/** How long a started MCP sign-in is followed for its page to return, and how often its status is read meanwhile. */
const MCP_SIGN_IN_WATCH_MS = 10 * 60_000
const MCP_SIGN_IN_POLL_MS = 2_000

/** How long a branch switch waits for the threads in its checkout before giving up. */
const WRITERS_WAIT_MS = 30 * 60_000

export class AgentService {
  /** The collaborators that own the service's state; this class wires them together and exposes their public methods. */
  private readonly parts: Collaborators
  /** Compacts large idle Claude threads shortly before their prompt cache expires. */
  private readonly idleCompaction: IdleCompaction
  private shutdown = false
  helperHistory: HelperHistoryLoader = loadHelperHistory
  /** Receives a title a provider supplied for a top-level session; set by the server once thread titles exist. */
  providerTitle: ((sessionId: string, title: string) => void) | undefined
  /** Tells every client a thread's MCP status changed, such as when a sign-in finished; set by the server. */
  onMcpChanged: ((sessionId: string) => void) | undefined
  /** How goals read git, and how Ramu runs a command; replaceable so tests need no processes. */
  goalProbes: GoalProbes = realGoalProbes
  reviewHooks:
    | {
        begin(taskId: string, scope: AgentScope): Promise<string>
        bind(id: string, sessionId: string): void
        abandon(id: string, error: unknown): void
        followup(sessionId: string): Promise<void>
        complete?(sessionId: string): Promise<void>
        validateFeedback?(reviewId: string): Promise<void>
        /** Every tool call of a chat or its sub-agents, to tell apart threads writing in one checkout. */
        observe?(sessionId: string, event: AgentEvent): void
      }
    | undefined
  toolConnection: ((session: AgentSessionInfo) => McpConnection) | undefined
  /** Shared-memory protocol and index for a session, the same for every provider. */
  memoryInstructions: ((session: AgentSessionInfo) => MemoryGuidance) | undefined
  /** The user's always-on rules for a session's project and provider, labelled as the user's own. */
  rulesInstructions: ((session: AgentSessionInfo) => string | undefined) | undefined
  /** The project's finished work setting as an instruction, supplied by the host. */
  /** Whether a project other than this session writes in the checkout at `cwd`, which is not its own folder. */
  writesElsewhere?: (id: string, cwd: string) => boolean
  finishedWorkInstructions: ((session: AgentSessionInfo) => string | undefined) | undefined
  /** MCP connector connections a login cannot use yet for a chat's project, checked when a chat moves onto it. */
  mcpDestination:
    | ((
        session: AgentSessionInfo,
        settings: AgentSessionInfo['settings'],
      ) => Promise<NonNullable<Extract<AgentEvent, { kind: 'settings' }>['mcpAttention']>>)
    | undefined
  /** What a destination provider login lacks from the thread's setup, for the settings event of a switch or fallback. */
  setupOmissions: ((session: AgentSessionInfo, settings: AgentSettings) => SetupOmission[]) | undefined
  /** Guidance on recalling past threads and on review chats. */
  learningInstructions: ((session: AgentSessionInfo) => string) | undefined
  /** Plan usage per provider. Without it (tests) nothing switches early. */
  usage: (Pick<UsageService, 'list' | 'update'> & Partial<Pick<UsageService, 'all'>>) | undefined
  /** The saved app preferences: fallback chains, threshold and sub-agent routing. */
  preferences: (() => AppPreferences) | undefined
  /** Release and retirement dates from public model catalogs; set by the host, absent in tests. */
  modelSignals: (() => import('./providers/modelSignals').ModelSignals) | undefined
  /** New-model notices and tags; set by the host, absent in tests. */
  modelNews: import('./providers/modelNews').ModelNews | undefined
  /** Told when a chat's transcript is cut back, so clients drop the events from `seq` on. */
  onRewound: ((id: string, seq: number) => void) | undefined
  /** The thread's scratchpad, made now if it is not there yet; set by the host, absent in tests. */
  scratchpad: ((taskId: string) => string) | undefined
  /** Whether a folder of the thread's own worktrees is not on disk; set by the host, absent in tests. */
  worktreeMissing: ((taskId: string) => boolean) | undefined
  /**
   * Makes the missing folders of a thread's own worktrees again, saying which, or throws with why it cannot; set by the
   * host, absent in tests.
   */
  restoreFolder: ((taskId: string) => Promise<import('./workspace/worktreeRestore').RestoredWorktree[]>) | undefined
  /** What the agent is told once the thread's scratchpad is at its cap, or null while it has room. */
  scratchpadFull: ((taskId: string) => Promise<string | null>) | undefined
  /** Names of saved Claude tokens to tell the person about, once. */
  takeHeldClaudeTokens: (() => string[]) | undefined
  /** Whether a tool call loads a skill Ramu learned, null with Skill learning off; set by the host, absent in tests. */
  loadsLearned: import('./agent/skillReminder').LoadsLearned | undefined
  /** A note added to each message a chat's agent gets, such as the open work it started; set by the host. */
  turnNote: ((session: AgentSessionInfo) => string | null) | undefined
  /** A person's command the host handles instead of the agent, such as `/clear`; set by the host, absent in tests. */
  threadCommand: ((id: string, text: string) => boolean) | undefined
  /** Told whenever a chat's context window usage changes. */
  onContext: ((id: string, context: ContextUsage) => void) | undefined
  /** Called before choosing another login, so its usage is current. */
  refreshAccountUsage: ((provider: AgentProvider) => Promise<void>) | undefined
  /** Logins known to run on an API key, as `provider:account`; set by the host, absent in tests. */
  apiKeyLogins: (() => ReadonlySet<string>) | undefined
  signedOutLogins: (() => ReadonlySet<string>) | undefined
  signedInLogins: (() => ReadonlySet<string>) | undefined
  /** Sign-in email and API key flags per provider login; set by the host, absent in tests. */
  accountLogins: (() => Promise<Record<string, Record<string, AccountLogin>>>) | undefined
  /**
   * Starts a thread that continues a provider's own sub-agent's task on other settings, reporting back to the thread
   * the sub-agent ran in; set by the host, absent in tests.
   */
  continueNativeTask:
    ((sessionId: string, work: { title: string; prompt: string }, settings: AgentSettings) => Promise<void>) | undefined

  /** A bare factory serves every provider except Claude Code, which keeps the SDK loop. */
  private readonly runners: ProviderRunners
  /** Receives a title a provider session supplied on its own; set by the thread-title scheduler. */
  onProviderTitle?: (sessionId: string, title: string) => void
  /** Where turns nobody started just now (goal continuations) wait while the host is under pressure. */
  admission?: Pick<import('./background/admission').AdmissionQueue, 'enter'>
  /** Whether a thread has started threads; set by the host once threads exist. */
  waitsOnOthers?: (taskId: string) => boolean
  /** Makes the folder change that waits for a thread's turn to end; null when none does. Set once threads exist. */
  folderDue?: (sessionId: string) => Promise<void> | null
  /** Whether a report a thread waits for is still to come; set by the host once threads exist. */
  awaitsReports?: (taskId: string) => boolean
  /** Set by the server: whether Ramu holds a merge for the thread until its checks pass. */
  awaitsMerge?: (taskId: string) => boolean
  /** Set by the server: a pull request this session follows still has checks running. */
  awaitsWatchedChecks?: (sessionId: string) => boolean
  /** Set by the server: the pull request whose check results are still to reach this session, listed yet or not. */
  checksToWaitFor?: (sessionId: string) => { number?: number } | null
  /** Set by the server: reads this session's pull requests now, so `checksToWaitFor` is not a poll old. */
  readWatchedChecks?: (sessionId: string) => Promise<void>
  /** Set by the host once threads exist: a thread whose report this one waits for. */
  awaitedThread?: (taskId: string) => { threadId: string; title?: string } | null
  /** Set by the server: this session follows an open pull request whose checks Ramu delivers to it. */
  deliversWatchedChecks?: (sessionId: string) => boolean
  /** Set by the server: queued pull request feedback that no longer applies. */
  feedbackStale?: (message: import('@ramu/shared/types').QueuedMessage) => Promise<boolean>
  /** Set by the server: whether a folder is the thread's own worktree. */
  ownsCheckout?: (sessionId: string, cwd: string) => boolean
  /** Ramu's own commands a turn said it waits on, which hold the thread and wake it when they end; set by the host. */
  commandWakes?: CommandWakes
  /** Decides which subagents and helpers may start; set by the host. */
  subagents?: SubagentGate
  /** What a session's agent and its MCP server tools have to tell each other; see `ConnectorTools`. */
  connectorCalls?: (sessionId: string) => ConnectorTools
  /** Told when a native subagent ended, so a start waiting for room is looked at again. */
  subagentFreed?: () => void
  /** Where agents' heavy commands (installs, test suites, builds) wait for room on the host; set by the host. */
  commandQueue?: CommandQueue
  /** Says which commands are heavy; set by the host together with the queue. */
  heavyKind?: (asked: AskedCommand) => HeavyKind | null

  /**
   * Starts a parked Claude Code process (the SDK's `prewarm`), so the next helper skips the start-up; set by the host,
   * absent in tests and the fake-agent mode, where helpers start cold.
   */
  prewarm: PrewarmFn | undefined

  private providerQuery: QueryFn = (args) =>
    this.queryFn({ ...args, options: { ...args.options, pathToClaudeCodeExecutable: claudeExecutable() } })

  constructor(
    private readonly db: Db,
    private readonly onEvent: (sessionId: string, event: AgentEvent, seq?: number, revision?: number) => void,
    private readonly queryFn: QueryFn,
    runners: ProviderRunners | AgentRunnerFactory = DEFAULT_RUNNERS,
  ) {
    this.runners = typeof runners === 'function' ? sameRunnerForAll(runners) : runners
    // Collaborators reach each other (and the settings above) only through this one object.
    const parts = {} as Collaborators
    const host: AgentHost = {
      get activeTools() {
        return parts.recorder.activeTools
      },
      claudeAdvisorModel: (...a) => parts.advisor.claudeAdvisorModel(...a),
      advisorStep: (...a) => parts.advisor.advisorStep(...a),
      get agentCalls() {
        return parts.pump.agentCalls
      },
      analyze: (...a) => this.analyze(...a),
      recordOwnWork: (...a) => this.recordOwnWork(...a),
      applyWaiting: (...a) => parts.router.applyWaiting(...a),
      alreadyAllowed: (...a) => parts.requests.alreadyAllowed(...a),
      applySavedPermission: (...a) => parts.requests.applySavedPermission(...a),
      get attempted() {
        return parts.router.attempted
      },
      get attemptedAccounts() {
        return parts.router.attemptedAccounts
      },
      canSteer: (...a) => parts.dispatcher.canSteer(...a),
      cancelWaiters: (...a) => parts.requests.cancelWaiters(...a),
      holdsDetached: (...a) => parts.requests.holdsDetached(...a),
      requestPermission: (...a) => parts.requests.requestPermission(...a),
      get capturing() {
        return parts.dispatcher.capturing
      },
      catalog: (...a) => this.catalog(...a),
      modelSignals: () => this.modelSignals?.() ?? NO_SIGNALS,
      modelNews: () => this.modelNews,
      // A chat app conversation is the person talking with Ramu, which the limit never counts, so it never waits.
      admitStart: (taskId, wake, valid, kind) =>
        isConversationThread(this.db, taskId) || (this.admission?.enter(taskId, wake, valid, kind) ?? true),
      goalDriver: (id) =>
        nativeGoalDriver(this.get(id), parts.registry.runners.get(id), () => parts.pump.goalDriver(id)),
      nativeReport: (...a) => parts.goals.nativeReport(...a),
      nativeUnavailable: (...a) => parts.goals.nativeUnavailable(...a),
      processEnding: (...a) => parts.goals.processEnding(...a),
      clearProviderWait: (...a) => parts.providerWaits.clearProviderWait(...a),
      continueNative: (...a) => parts.native.continueNative(...a),
      continueNativeTask: () => this.continueNativeTask,
      controlGoal: (...a) => parts.goals.controlGoal(...a),
      createSession: (...a) => this.createSession(...a),
      dispatchQueued: (...a) => parts.dispatcher.dispatchQueued(...a),
      dispatchSteering: (...a) => parts.dispatcher.dispatchSteering(...a),
      get draining() {
        return parts.registry.draining
      },
      emit: (...a) => parts.store.emit(...a),
      events: (...a) => this.events(...a),
      readPooled: (job) => parts.store.readPooled(job),
      eventsOfKinds: (...a) => parts.store.eventsOfKinds(...a),
      outline: (...a) => parts.store.outline(...a),
      helperRows: (...a) => parts.store.helperRows(...a),
      requestEvents: (...a) => parts.store.requestEvents(...a),
      eventCount: (...a) => parts.store.eventCount(...a),
      eventsUpTo: (...a) => parts.store.eventsUpTo(...a),
      lastSeq: (...a) => parts.store.lastSeq(...a),
      rowsOfKinds: (...a) => parts.store.rowsOfKinds(...a),
      latestEvent: (...a) => parts.store.latestEvent(...a),
      fail: (...a) => parts.process.fail(...a),
      fallback: (...a) => parts.router.fallback(...a),
      finalize: (...a) => parts.recorder.finalize(...a),
      get finalizing() {
        return parts.registry.finalizing
      },
      get: (...a) => this.get(...a),
      getGoal: (...a) => parts.goals.getGoal(...a),
      goalCommand: (...a) => parts.dispatcher.goalCommand(...a),
      goalPreferences: (...a) => parts.goals.goalPreferences(...a),
      get goalPolicySent() {
        return parts.process.goalPolicySent
      },
      halt: (...a) => parts.process.halt(...a),
      has: (...a) => parts.store.has(...a),
      hasBlockingQuestions: (...a) => parts.requests.hasBlockingQuestions(...a),
      hasRunningTasks: (...a) => parts.store.hasRunningTasks(...a),
      hasRunningEditors: (...a) => parts.store.hasRunningEditors(...a),
      hasNativeWork: (...a) => parts.store.hasNativeWork(...a),
      helperSummary: (id) => this.sessionHelperSummary(id),
      turnPauses: () => parts.pauses,
      helperHistory: () => this.helperHistory,
      isRecoveryPending: (...a) => parts.store.isRecoveryPending(...a),
      launch: (...a) => parts.process.launch(...a),
      learningInstructions: () => this.learningInstructions,
      list: (...a) => parts.store.list(...a),
      get live() {
        return parts.registry.live
      },
      memoryInstructions: () => this.memoryInstructions,
      rulesInstructions: () => this.rulesInstructions,
      finishedWorkInstructions: () => this.finishedWorkInstructions,
      mcpDestination: () => this.mcpDestination,
      setupOmissions: () => this.setupOmissions,
      noteRoute: (...a) => parts.router.noteRoute(...a),
      notifyWaiters: (...a) => parts.requests.notifyWaiters(...a),
      endActions: (...a) => parts.requests.endActions(...a),
      onContext: () => (id, context) => {
        this.idleCompaction.contextRead(id, context)
        this.onContext?.(id, context)
      },
      onEvent: (...a) => this.onEvent(...a),
      orderOf: (...a) => parts.router.orderOf(...a),
      otherAccount: (...a) => parts.router.otherAccount(...a),
      loginsOf: (...a) => parts.router.loginsOf(...a),
      freshAccountUsage: (...a) => parts.router.freshAccountUsage(...a),
      pauseQueue: (...a) => parts.dispatcher.pauseQueue(...a),
      waitingNote: (...a) => parts.dispatcher.waitingNote(...a),
      planSwitch: (...a) => parts.process.planSwitch(...a),
      unsent: (...a) => parts.process.unsent(...a),
      startRoute: (...a) => parts.router.startRoute(...a),
      knownCatalogs: () => parts.catalogs.knownCatalogs(),
      crowdsOutHandoff: (...a) => parts.process.crowdsOutHandoff(...a),
      planTransition: (...a) => parts.process.planTransition(...a),
      pendingEditors: (...a) => parts.registry.pendingEditors(...a),
      policyOf: (...a) => parts.router.policyOf(...a),
      launchSettings: (...a) => parts.process.launchSettings(...a),
      preferences: () => this.preferences?.(),
      preferencesSource: () => this.preferences,
      waitsOnOthers: (taskId) => this.waitsOnOthers?.(taskId) ?? false,
      awaitsReports: (taskId) => this.awaitsReports?.(taskId) ?? false,
      deliversWatchedChecks: (id) => this.deliversWatchedChecks?.(id) ?? false,
      feedbackStale: async (message) => (await this.feedbackStale?.(message)) ?? false,
      ownsCheckout: (id, cwd) => this.ownsCheckout?.(id, cwd) ?? false,
      checkoutBusy: (id, cwd) =>
        (this.writesElsewhere?.(id, cwd) ?? false) ||
        this.all().some(
          (session) => session.id !== id && WRITING_STATES.includes(session.state) && session.covers.includes(cwd),
        ),
      goalWait: (id) => this.goalWait(id),
      lookAtWaits: async (id) => {
        await this.readWatchedChecks?.(id)
      },
      holdCommands: (id) => {
        parts.tasks.holdAnnouncedWaits(id, true)
        this.commandWakes?.turnEnded(id, this.get(id).taskId, true)
      },
      awaitsChecks: (id) => {
        // A provider loop never lets the turn end, so what the agent says it waits on is held while the turn runs.
        const taskId = this.get(id).taskId
        if (parts.tasks.announcedWait(id)) this.commandWakes?.turnEnded(id, taskId, true)
        return (
          !!this.commandWakes?.summary({ sessionId: id }) ||
          !!this.awaitsMerge?.(taskId) ||
          !!this.awaitsWatchedChecks?.(id)
        )
      },
      providerQuery: (args) => this.providerQuery(args),
      providerPrewarm: () => {
        const prewarm = this.prewarm
        return prewarm && ((options) => prewarm({ ...options, pathToClaudeCodeExecutable: claudeExecutable() }))
      },
      providerWait: (...a) => parts.providerWaits.providerWait(...a),
      retryLimitNow: (...a) => parts.providerWaits.retryLimitNow(...a),
      pump: (...a) => parts.pump.pump(...a),
      questionStatus: (...a) => parts.requests.questionStatus(...a),
      queuePaused: (...a) => parts.store.queuePaused(...a),
      stoppedByPerson: (id: string) => this.stoppedByPerson(id),
      stopMark: (id: string) => this.stopMark(id),
      folderDue: (id: string) => this.folderDue?.(id) ?? null,
      asksOnly: (id: string) => answersAsker(this.db, this.get(id).taskId),
      switchBack: (...a) => parts.router.switchBack(...a),
      pauseHeld: (id: string) => !!heldByPause(this.db, this.get(id).taskId),
      pauseExempt: (id: string) => exemptFromPause(this.db, this.get(id).taskId),
      pauseAnswers: (id: string) => answersWhilePaused(this.db, this.get(id).taskId),
      markStop: (id: string, mark: StopMark | null) => this.markStop(id, mark),
      threadArchived: (...a) => parts.store.threadArchived(...a),
      queued: (...a) => parts.store.queued(...a),
      threadDone: (...a) => parts.store.threadDone(...a),
      record: (...a) => parts.recorder.record(...a),
      ownRetry: (...a) => parts.recorder.ownRetry(...a),
      recordSent: (...a) => parts.dispatcher.recordSent(...a),
      nameSent: (...a) => parts.dispatcher.nameSent(...a),
      sentId: (...a) => parts.dispatcher.sentId(...a),
      refreshAccountUsage: () => this.refreshAccountUsage,
      apiKeyLogins: () => this.apiKeyLogins?.() ?? new Set<string>(),
      signedOutLogins: () => this.signedOutLogins?.() ?? new Set<string>(),
      refreshContext: (...a) => parts.contexts.refreshContext(...a),
      rememberSession: (...a) => parts.process.rememberSession(...a),
      refreshProviderTools: (...a) => parts.process.refreshProviderTools(...a),
      restoredGuidance: (...a) => parts.process.restoredGuidance(...a),
      finishedWorkUpdate: (...a) => parts.process.finishedWorkUpdate(...a),
      guidanceUpdate: (...a) => parts.process.guidanceUpdate(...a),
      rulesUpdate: (...a) => parts.process.rulesUpdate(...a),
      retryQuietly: (...a) => parts.router.retryQuietly(...a),
      get lowConfidenceRetried() {
        return parts.router.lowConfidenceRetried
      },
      reviewHooks: () => this.reviewHooks,
      get revisions() {
        return parts.registry.revisions
      },
      rootOf: (...a) => parts.store.rootOf(...a),
      route: (...a) => parts.router.route(...a),
      routing: (...a) => parts.router.routing(...a),
      runnerFactory: (provider) => this.runnerFactory(provider),
      usesRunner: (provider) => this.usesRunner(provider),
      get runners() {
        return parts.registry.runners
      },
      saveGoal: (...a) => parts.goals.saveGoal(...a),
      turnStarting: (...a) => parts.goals.turnStarting(...a),
      scheduleGoal: (...a) => parts.goals.scheduleGoal(...a),
      turnEnded: (...a) => parts.goals.turnEnded(...a),
      scheduleProvider: (...a) => parts.providerWaits.scheduleProvider(...a),
      send: (...a) => this.send(...a),
      context: (...a) => parts.contexts.context(...a),
      modelContextWindow: (...a) => parts.contexts.modelContextWindow(...a),
      rememberModelContext: (...a) => parts.contexts.rememberModelContext(...a),
      clearContext: (...a) => parts.contexts.clearContext(...a),
      noteRequest: (...a) => parts.contexts.noteRequest(...a),
      setContext: (...a) => parts.contexts.setContext(...a),
      offersGoals: (...a) => parts.goals.offersGoals(...a),
      setGoal: (...a) => parts.goals.setGoal(...a),
      setState: (...a) => parts.recorder.setState(...a),
      requestStop: (...a) => parts.recorder.requestStop(...a),
      turnResult: (...a) => parts.recorder.turnResult(...a),
      dropQuietReply: (id) => this.dropQuietReply(id),
      turnNote: () => this.turnNote,
      loadsLearned: () => this.loadsLearned,
      scratchpad: () => this.scratchpad,
      restoreFolder: () => this.restoreFolder,
      worktreeMissing: () => this.worktreeMissing,
      folderMissing: (id) => parts.process.folderMissing(id),
      bringFolderBack: (id) => parts.process.bringFolderBack(id),
      scratchpadFull: () => this.scratchpadFull,
      takeHeldClaudeTokens: () => this.takeHeldClaudeTokens?.() ?? [],
      settleTasks: (...a) => parts.tasks.settleTasks(...a),
      subagentGate: () => this.subagents,
      connectorCalls: (id) => this.connectorCalls?.(id),
      commandQueue: () => this.commandQueue,
      heavyKind: (asked) => this.heavyKind?.(asked) ?? null,
      backgroundCommandEnded: (id, agentId, toolUseId) => this.commandQueue?.taskEnded(id, agentId, toolUseId),
      subagentEnded: (callId) => {
        this.subagents?.gone(callId)
        this.subagentFreed?.()
      },
      shutdown: () => this.shutdown,
      threadCommand: (id, text) => this.threadCommand?.(id, text) ?? false,
      get startingSends() {
        return parts.dispatcher.startingSends
      },
      get steering() {
        return parts.dispatcher.steering
      },
      stopAwaiting: (id) => {
        parts.tasks.stopAwaiting(id)
        this.commandWakes?.release(id)
      },
      holdAnnouncedWaits: (id) => {
        const held = parts.tasks.holdAnnouncedWaits(id)
        this.commandWakes?.turnEnded(id, parts.store.get(id).taskId, parts.tasks.announcedWait(id))
        return held
      },
      submit: (...a) => parts.dispatcher.submit(...a),
      switchBeforeSend: (...a) => parts.router.switchBeforeSend(...a),
      continueFreshIfDue: (...a) => this.continueFreshIfDue(...a),
      continuationSummary: (id, budget) =>
        continuationSummary(this.db, {
          taskId: parts.store.get(id).taskId,
          goal: parts.goals.getGoal(id),
          events: parts.store.outline(id),
          budget,
        }),
      syncTaskStatus: (...a) => parts.recorder.syncTaskStatus(...a),
      task: (...a) => parts.store.task(...a),
      taskOfCall: (...a) => parts.store.taskOfCall(...a),
      titleContext: (...a) => parts.store.titleContext(...a),
      toolConnection: () => this.toolConnection,
      trackDrain: (...a) => parts.registry.trackDrain(...a),
      get transitioning() {
        return parts.registry.transitioning
      },
      updateQueue: (...a) => parts.dispatcher.updateQueue(...a),
      resumeQueue: (...a) => parts.dispatcher.resumeQueue(...a),
      updateTask: (...a) => parts.tasks.updateTask(...a),
      usage: () => this.usage,
      providerTitle: () => this.providerTitle,
      get usageReader() {
        return parts.contexts.usageReader
      },
      // Through the service's own methods, so every boundary uses the one check a caller or test may replace.
      validateSettings: (...a) => this.validateSettings(...a),
      validateLaunch: (...a) => this.validateLaunch(...a),
      waitForGoalProvider: (...a) => parts.providerWaits.waitForGoalProvider(...a),
      wakeWorkspaceQueue: (...a) => parts.dispatcher.wakeWorkspaceQueue(...a),
      withStep: (...a) => parts.router.withStep(...a),
      workspaceBusy: (...a) => parts.dispatcher.workspaceBusy(...a),
      get workspaceQueue() {
        return parts.dispatcher.workspaceQueue
      },
      get workspaceReservations() {
        return parts.dispatcher.workspaceReservations
      },
    }
    parts.store = new SessionStore(host, this.db)
    parts.registry = new SessionRegistry(host)
    parts.recorder = new SessionRecorder(host, this.db)
    parts.dispatcher = new MessageDispatcher(host)
    parts.goals = new GoalManager(host, this.db)
    parts.providerWaits = new ProviderWaits(host, this.db)
    parts.requests = new UserRequests(host, this.db)
    parts.catalogs = new CatalogService(host)
    parts.router = new FallbackRouter(host, this.db)
    parts.analysis = new BackgroundAnalysis(host)
    parts.advisor = new AdvisorService(host, this.db)
    parts.native = new NativeSubagents(host)
    parts.tasks = new AgentTasks(host, this.db)
    parts.process = new SessionProcess(host, this.db)
    parts.pump = new ClaudeStreamPump(host, this.db)
    parts.starter = new SessionStarter(host, this.db)
    parts.recovery = new RestartRecovery(host, this.db)
    parts.contexts = new ContextUsageTracker(host, this.db)
    parts.pauses = new TurnPauses(host, this.db)
    this.parts = parts
    this.idleCompaction = new IdleCompaction({
      eventsOfKinds: (...a) => parts.store.eventsOfKinds(...a),
      get: (...a) => this.get(...a),
      hasNativeWork: (...a) => parts.store.hasNativeWork(...a),
      isRecoveryPending: (...a) => parts.store.isRecoveryPending(...a),
      latestEvent: (...a) => parts.store.latestEvent(...a),
      queued: (...a) => parts.store.queued(...a),
      requestEvents: (...a) => parts.store.requestEvents(...a),
      threadDone: (...a) => parts.store.threadDone(...a),
      continuing: () => parts.goals.continuing(),
      getGoal: (...a) => parts.goals.getGoal(...a),
      providerWait: (...a) => parts.providerWaits.providerWait(...a),
      submit: (...a) => this.submit(...a),
      workspaceBusy: (...a) => parts.dispatcher.workspaceBusy(...a),
      context: (id) => parts.contexts.context(id),
      heldCommands: (id) => !!this.commandWakes?.summary({ sessionId: id }),
      shutdown: () => this.shutdown,
    })
  }

  /** Model catalogs come from the installed providers, including their supported effort levels. */
  catalog(refresh = false): Promise<ProviderCatalog[]> {
    // Providers the user turned off disappear from pickers, routing and fallback.
    return this.discoverCatalog(refresh).then((catalogs) =>
      catalogs
        .filter((entry) => !this.parts.catalogs.providerOff(entry.provider))
        .map((entry) => (this.signedOut(entry) ? { ...entry, signedOut: true as const } : entry)),
    )
  }

  /** Whether a provider lists nothing because every login it has is signed out, not because it failed to answer. */
  private signedOut({ provider, models }: ProviderCatalog): boolean {
    if (models.length) return false
    const out = this.signedOutLogins?.()
    const logins = providerAccountOrder(this.preferences?.()?.providerBinaries, provider)
    return !!out && logins.every((id) => out.has(`${provider}:${id}`))
  }

  private runnerFactory(provider: AgentProvider): AgentRunnerFactory {
    const factory = this.runners[provider]
    if (!factory) throw new Error(`${provider} has no thread runner`)
    return factory
  }

  /** Whether chats on this provider run through a runner instead of the Claude Agent SDK. */
  private usesRunner(provider: AgentProvider): boolean {
    return !!this.runners[provider]
  }

  async withWorkspaceReservation<T>(covers: string[], action: () => Promise<T>): Promise<T> {
    return this.parts.dispatcher.withWorkspaceReservation(covers, action)
  }

  /**
   * Lets the turns working in these checkouts finish while new ones wait, then runs `action` with the checkouts to
   * itself: for what rewrites a whole checkout, such as switching its branch.
   */
  async whenWritersFinish<T>(covers: string[], action: () => Promise<T>, limitMs = WRITERS_WAIT_MS): Promise<T> {
    const reservations = this.parts.dispatcher.workspaceReservations
    if (covers.some((cwd) => reservations.has(cwd))) throw new Error('Wait for the workspace operation to finish')
    covers.forEach((cwd) => reservations.add(cwd))
    try {
      const until = Date.now() + limitMs
      while (this.activeWriter(covers)) {
        if (Date.now() > until)
          throw new Error('The threads in this checkout are still working. Try again when they finish.')
        await new Promise((resolve) => setTimeout(resolve, 1_000))
      }
      return await action()
    } finally {
      covers.forEach((cwd) => reservations.delete(cwd))
      this.parts.dispatcher.wakeWorkspaceQueue()
    }
  }

  interactivePublished(sessionId: string, reference: import('@ramu/shared/interactive').InteractiveReference): void {
    if (
      this.eventsOfKinds(sessionId, ['interactive']).some(
        (event) =>
          event.kind === 'interactive' &&
          event.reference.id === reference.id &&
          event.reference.version === reference.version,
      )
    )
      return
    this.record(sessionId, { kind: 'interactive', reference })
  }

  /** A drafted theme appears in the thread as a card; the person alone previews and keeps it. */
  themeProposed(
    sessionId: string,
    theme: import('@ramu/shared/theme').RamuTheme,
    assets?: import('@ramu/shared/theme').ThemeAssetSources,
  ): void {
    this.record(sessionId, { kind: 'theme', theme, ...(assets && Object.keys(assets).length && { assets }) })
  }

  /** Applies an agent's A2UI messages to the thread's inline cards, recording each changed card whole. */
  showInlineUi(sessionId: string, messages: unknown): InlineUiResult {
    const result = applyInlineUi(latestSurfaces(this.parts.store.eventsOfKind(sessionId, 'inline-ui')), messages)
    if (result.ok) for (const surface of result.surfaces) this.record(sessionId, { kind: 'inline-ui', surface })
    return result
  }

  /**
   * A button or item row the person pressed on an inline card. The action must name a live card and one of its pressable
   * parts, so a device can only send what the agent offered; it reaches the agent as the person's message, like any
   * other turn.
   */
  async inlineUiAction(sessionId: string, action: InlineUiActionEvent): Promise<void> {
    const surface = latestSurfaces(this.parts.store.eventsOfKind(sessionId, 'inline-ui')).get(action.surfaceId)
    if (!surface || surface.deleted) throw new Error('This card is no longer shown.')
    const pressed = surface.components.find((c) => c.id === action.sourceComponentId)
    const offered = pressed?.component === 'Button' || pressed?.component === 'Item' ? pressed.action : undefined
    if (!offered || !('event' in offered) || offered.event.name !== action.name)
      throw new Error('This card no longer offers that action.')
    if (action.dataModel && !surface.sendDataModel) throw new Error('This card does not send its values.')
    await this.submit(sessionId, inlineUiActionMessage(action), 'steer', [], undefined, true)
  }

  routineSaved(sessionId: string, routine: Routine): void {
    this.record(sessionId, { kind: 'routine', routine })
  }

  /** A finished recording, shown with its video where it ended. */
  recordingFinished(sessionId: string, recording: import('@ramu/shared/recording').ThreadRecording): void {
    this.record(sessionId, { kind: 'recording', recording })
  }

  /** A card of pull request writes, shown where the agent asked for them. */
  pullRequestWritesShown(sessionId: string, cardId: string): void {
    this.record(sessionId, { kind: 'pull-request-writes', cardId })
  }

  /** A card that opens the pull request the agent drafted a review or replies for. */
  reviewDrafted(
    sessionId: string,
    draft: { url: string; number: number; repoId: string; drafts: 'review' | 'replies' },
  ): void {
    this.record(sessionId, { kind: 'review-draft', ...draft })
  }

  /** A card of settings changes, shown where the agent asked for them. */
  settingsChangeShown(sessionId: string, cardId: string): void {
    this.record(sessionId, { kind: 'settings-change', cardId })
  }

  /** A repository, thread or project renamed for the person, with Undo where the agent did it. */
  repositoryRenamed(
    sessionId: string,
    renamed: Omit<Extract<AgentEvent, { kind: 'repository-rename' }>, 'kind'>,
  ): void {
    this.record(sessionId, { kind: 'repository-rename', ...renamed })
  }

  /** A tool suggested from what the thread did, shown where it was noticed. */
  toolSuggestionShown(sessionId: string, cardId: string): void {
    this.record(sessionId, { kind: 'tool-suggestion', cardId })
  }

  /** A started thread's question, or its end, shown in the thread that started it; it wakes nobody. */
  threadQuestionShown(sessionId: string, event: Omit<Extract<AgentEvent, { kind: 'thread-question' }>, 'kind'>): void {
    this.record(sessionId, { kind: 'thread-question', ...event })
  }

  /** A thread this one started waited for room and has now started by itself: one line, which wakes nobody. */
  threadStartedLater(sessionId: string, thread: { taskId: string; title: string }): void {
    this.record(sessionId, { kind: 'thread-room-started', ...thread })
  }

  /** The line saying why another subagent did not start; see `SubagentGate`. */
  subagentHeld(sessionId: string, why: SubagentHold): void {
    this.record(sessionId, { kind: 'subagent-held', why })
  }

  /** Every thread's native subagents at work, left out once the process they ran in is gone. */
  runningSubagents(): RunningSubagent[] {
    return this.parts.store
      .runningSubagents()
      .filter(({ sessionId }) => this.parts.registry.live.has(sessionId) || this.parts.registry.runners.has(sessionId))
  }

  /** Whether the person asked for subagents in this session, or a brief passed that on: the latest word on it wins. */
  askedForSubagents(sessionId: string): boolean {
    for (const event of this.eventsOfKinds(sessionId, ['user']).reverse()) {
      const asked = event.kind === 'user' ? messageAsksForSubagents(event.text, event.from) : null
      if (asked !== null) return asked
    }
    return false
  }

  /**
   * The host slept from `from` to `to`: each thread that was working, had an active goal or waited to try again gets
   * the gap on its record, and goal and wait timers are re-armed so whatever fell due while asleep goes now.
   */
  hostSlept(from: number, to: number): string[] {
    if (this.shutdown) return []
    const touched: string[] = []
    for (const { id } of this.db.prepare('SELECT id FROM agent_sessions WHERE parent_session_id IS NULL').all() as {
      id: string
    }[]) {
      let session: AgentSessionInfo
      try {
        session = this.get(id)
      } catch {
        continue
      }
      const goal = this.getGoal(id)
      if (!WRITING_STATES.includes(session.state) && !(goal && goalContinues(goal)) && !this.providerWait(id)) continue
      this.record(id, { kind: 'host-slept', from, to })
      touched.push(id)
    }
    this.goalsSettingsChanged()
    return touched
  }

  /** Threads this thread's agent started appear in it as one card that opens each of them. */
  threadsStarted(sessionId: string, threads: StartedThread[], request?: ReportRequest): void {
    this.record(sessionId, { kind: 'threads-started', threads, ...(request ? { request } : {}) })
  }

  /**
   * A chat's session before its first message, so cards moved into it and notes about it have somewhere to show; its
   * first message starts the provider.
   */
  openIdle(taskId: string, scope: AgentScope, settings: AgentSettings): AgentSessionInfo {
    return this.createSession(taskId, scope, settings, 'idle')
  }

  /** A thread Ramu archived once it reported, as a card with Undo where it was asked. */
  threadArchived(sessionId: string, note: Omit<Extract<AgentEvent, { kind: 'thread-archived' }>, 'kind'>): void {
    this.record(sessionId, { kind: 'thread-archived', ...note })
  }

  /** Closes a goal without verification for a thread that is being marked done, so nothing continues it. */
  closeGoalForDone(sessionId: string): void {
    this.parts.goals.closeForDone(sessionId)
  }

  /** A thread an agent marked done, as a card with Undo where it was asked. */
  threadDone(sessionId: string, note: Omit<Extract<AgentEvent, { kind: 'thread-done' }>, 'kind'>): void {
    this.record(sessionId, { kind: 'thread-done', ...note })
  }

  /** A request split across projects appears where it was asked as one card, read from the host by id. */
  workSplitShown(sessionId: string, splitId: string): void {
    this.record(sessionId, { kind: 'work-split', splitId })
  }

  /** Preserve a person's stop in the conversation without sending a new request or waking the agent. */
  recordBackgroundTerminalStop(taskId: string, terminalId: string, command: string): void {
    for (const session of this.list(taskId)) {
      if (
        this.eventsOfKinds(session.id, ['background-terminal-stop']).some(
          (event) => event.kind === 'background-terminal-stop' && event.terminalId === terminalId,
        )
      )
        continue
      this.record(session.id, { kind: 'background-terminal-stop', terminalId, command })
    }
  }

  /** Labels a thread's latest session; the original stays as it is and links to the thread on the other host. */
  recordContinued(taskId: string, event: Omit<Extract<AgentEvent, { kind: 'continued' }>, 'kind'>): void {
    const session = this.all()
      .filter((entry) => entry.taskId === taskId && !entry.parentId)
      .at(-1)
    if (!session) throw new Error('That thread has no agent.')
    this.record(session.id, { kind: 'continued', ...event })
  }

  recordProjectContext(id: string, event: Extract<AgentEvent, { kind: 'project-context' }>): void {
    this.record(id, event)
  }

  /** Projects Choose for me just made, by task, whose conversation opens with these repositories. */
  private readonly chosenFor = new Map<string, { id: string; name: string }[]>()

  /** Opens a project's conversation with why it was started: now, or once its first message makes one. */
  recordProjectChosen(taskId: string, repositories: { id: string; name: string }[]): void {
    this.chosenFor.set(taskId, repositories)
    const session = this.all().find((entry) => entry.taskId === taskId && !entry.parentId)
    if (session) this.openWithChosen(session)
  }

  private openWithChosen(session: AgentSessionInfo): AgentSessionInfo {
    const repositories = this.chosenFor.get(session.taskId)
    if (repositories && !session.parentId) {
      this.chosenFor.delete(session.taskId)
      this.record(session.id, { kind: 'project-chosen', repositories })
    }
    return session
  }

  projectStarted(id: string, event: Omit<Extract<AgentEvent, { kind: 'project-started' }>, 'kind'>): void {
    this.record(id, { kind: 'project-started', ...event })
  }

  filesSent(id: string, event: Omit<Extract<AgentEvent, { kind: 'files-sent' }>, 'kind'>): void {
    this.record(id, { kind: 'files-sent', ...event })
  }

  recordFileRestore(id: string, userSeq: number, fileCount: number): void {
    this.record(id, { kind: 'file-restore', userSeq, fileCount })
  }

  recordCheckoutClash(id: string, path: string, taskId: string): void {
    this.record(id, { kind: 'checkout-clash', path, taskId })
  }

  /**
   * The service is going down: from now on a provider process that ends is the shutdown stopping it, not a failure,
   * so its run keeps its state for restart recovery instead of reading as failed with its goal blocked.
   */
  beginShutdown(): void {
    this.shutdown = true
    this.parts.recovery.keepWaiting(this.commandWakes?.sessions() ?? [])
  }

  stopAll(preserveRecovery = false): void {
    if (!preserveRecovery) this.db.prepare('DELETE FROM agent_recovery').run()
    this.shutdown = true
    this.parts.process.releaseSpares()
    this.parts.providerWaits.clearProviderTimers()
    this.parts.goals.clearGoalTimers()
    this.parts.analysis.cancelAnalyses()
    const { registry, dispatcher, process, recovery } = this.parts
    const writing = this.all().filter((session) => WRITING_STATES.includes(session.state))
    for (const id of new Set([...registry.live.keys(), ...registry.runners.keys()])) process.stop(id)
    // Stopped on purpose, nothing resumes them at the next start: they were interrupted, not stopped by the person, and
    // what waited behind their turn is held for the person.
    if (!preserveRecovery) {
      for (const session of writing) dispatcher.pauseQueue(session.id)
      recovery.markInterrupted(writing.map((session) => session.id))
    }
  }

  /** Independently running helpers per thread for list views, from one query. */
  helperSummaries(taskId?: string) {
    const summaries = readHelperSummaries(this.db, taskId)
    for (const held of this.commandWakes?.tasks() ?? []) {
      if (taskId !== undefined && held !== taskId) continue
      const merged = withHeld(summaries.get(held) ?? null, this.commandWakes!.summary({ taskId: held }))
      if (merged) summaries.set(held, merged)
    }
    return summaries
  }

  /** One session's running helpers, with the commands it waits on. */
  sessionHelperSummary(id: string): ThreadHelperSummary {
    const base = this.parts.store.helperSummary(id)
    return withHeld(base, this.commandWakes?.summary({ sessionId: id }) ?? null) ?? base
  }

  /**
   * What a session could leave its goal waiting for: work Ramu follows that ends by itself, and on whose end the thread
   * hears of it. A command counts only once the agent said it waits on it, so a development server holds no goal.
   */
  private goalWait(id: string): GoalWait | null {
    const { taskId } = this.get(id)
    const checks = this.checksToWaitFor?.(id)
    if (checks) return { on: 'checks', ...(checks.number ? { pullRequest: checks.number } : {}) }
    if (this.awaitsMerge?.(taskId)) return { on: 'checks' }
    const { active, commands = 0 } = this.sessionHelperSummary(id)
    if (commands) return { on: 'command', ...(commands > 1 ? { count: commands } : {}) }
    if (this.awaitsReports?.(taskId)) return { on: 'thread', ...(this.awaitedThread?.(taskId) ?? {}) }
    return active ? { on: 'other' } : null
  }

  /** The latest goal of a session for list views; cheap to call for every thread. */
  goalOf(...args: Parameters<GoalManager['goalOf']>) {
    return this.parts.goals.goalOf(...args)
  }

  offersGoals(...args: Parameters<GoalManager['offersGoals']>) {
    return this.parts.goals.offersGoals(...args)
  }

  getGoal(...args: Parameters<GoalManager['getGoal']>) {
    return this.parts.goals.getGoal(...args)
  }

  /** The host’s goal settings, such as whether agents set goals themselves. */
  goalPreferences() {
    return this.parts.goals.goalPreferences()
  }

  setGoal(...args: Parameters<GoalManager['setGoal']>) {
    return this.parts.goals.setGoal(...args)
  }

  goalContinuationProblem(...args: Parameters<GoalManager['continuationProblem']>) {
    return this.parts.goals.continuationProblem(...args)
  }

  setGoalTurnLimit(...args: Parameters<GoalManager['setTurnLimit']>) {
    return this.parts.goals.setTurnLimit(...args)
  }

  updateGoal(...args: Parameters<GoalManager['updateGoal']>) {
    return this.parts.goals.updateGoal(...args)
  }

  controlGoal(...args: Parameters<GoalManager['controlGoal']>) {
    // The user resuming a goal that sits at a usage limit means "try now", also when auto-resume is off.
    if (args[1] === 'resume' && this.parts.providerWaits.providerWait(args[0]))
      this.parts.providerWaits.clearProviderWait(args[0])
    return this.parts.goals.controlGoal(...args)
  }

  /**
   * Re-arms what survives a restart or a settings change: goal timers, and every open usage-limit wait (retry timers turn
   * on or off with the effective auto-resume). Called at startup and from the settings-saved hook.
   */
  goalsSettingsChanged(...args: Parameters<GoalManager['goalsSettingsChanged']>) {
    this.parts.goals.goalsSettingsChanged(...args)
    this.parts.providerWaits.settingsChanged()
  }

  /** The open usage-limit wait of a thread, or null when it is not held at a limit. */
  providerWait(...args: Parameters<ProviderWaits['providerWait']>) {
    return this.parts.providerWaits.providerWait(...args)
  }

  /** Whether a thread at a usage limit continues by itself (its own choice, its parent's, else the global default). */
  autoResumeOf(...args: Parameters<ProviderWaits['autoResumeOf']>) {
    return this.parts.providerWaits.autoResumeOf(...args)
  }

  /** "Try again" for a thread at a usage limit; see `agent.retryLimitNow`. */
  async retryLimitNow(id: string): ReturnType<ProviderWaits['retryLimitNow']> {
    if (!(await this.parts.router.switchBack(id))) return this.parts.providerWaits.retryLimitNow(id)
    const wait = this.providerWait(id)
    return { resumed: !wait, retryAt: wait?.retryAt ?? null, guessed: !!wait?.guessed }
  }

  /** This thread's own auto-resume choice (null follows the global default); see `agent.setAutoResume`. */
  setAutoResume(...args: Parameters<ProviderWaits['setAutoResume']>) {
    return this.parts.providerWaits.setAutoResume(...args)
  }

  /** Shared timer spread for threads waiting on one limit; tests tighten it. */
  get waitSpread() {
    return this.parts.providerWaits.spread
  }

  /** The question and goal settings a chat's running process was launched with. */
  launchSettings(...args: Parameters<SessionProcess['launchSettings']>) {
    return this.parts.process.launchSettings(...args)
  }

  questionStatus(...args: Parameters<UserRequests['questionStatus']>) {
    return this.parts.requests.questionStatus(...args)
  }

  askQuestion(...args: Parameters<UserRequests['askQuestion']>) {
    return this.parts.requests.askQuestion(...args)
  }
  deliverUpdate(...args: Parameters<UserRequests['deliverUpdate']>) {
    return this.parts.requests.deliverUpdate(...args)
  }
  requestPermission(...args: Parameters<UserRequests['requestPermission']>) {
    return this.parts.requests.requestPermission(...args)
  }
  /**
   * Whether the thread does what it is asked without Ramu asking first: Full access, except for a thread that answers
   * someone else (a read-only one) or that another host's agent started, here or further up.
   */
  actsFreely(id: string): boolean {
    const session = this.get(id)
    return session.settings.access === 'full' && !actsForOthers(this.db, session.taskId)
  }
  /** Asks the person unless the thread acts freely. */
  askUnlessFree(...args: Parameters<UserRequests['requestPermission']>): Promise<boolean> {
    return this.actsFreely(args[0]) ? Promise.resolve(true) : this.requestPermission(...args)
  }
  /** The thread is being deleted: its cards expire, even those that outlive a process. */
  expireRequests(id: string): void {
    this.parts.requests.expireAll(id)
  }

  askRoutineApproval(...args: Parameters<UserRequests['askRoutineApproval']>) {
    return this.parts.requests.askRoutineApproval(...args)
  }

  createProjectIn(...args: Parameters<UserRequests['createProjectIn']>) {
    return this.parts.requests.createProjectIn(...args)
  }

  requestSecret(...args: Parameters<UserRequests['requestSecret']>) {
    return this.parts.requests.requestSecret(...args)
  }

  pendingSecret(...args: Parameters<UserRequests['pendingSecret']>) {
    return this.parts.requests.pendingSecret(...args)
  }

  answerSecret(...args: Parameters<UserRequests['answerSecret']>) {
    return this.parts.requests.answerSecret(...args)
  }

  writeSecrets(...args: Parameters<UserRequests['writeSecrets']>) {
    return this.parts.requests.writeSecrets(...args)
  }

  /** Where answered secrets are written for the agents' commands. */
  set secretFiles(files: import('./agent/secretFiles').SecretFiles) {
    this.parts.requests.secretFiles = files
  }

  approveProductionDeploy(...args: Parameters<UserRequests['approveProductionDeploy']>) {
    return this.parts.requests.approveProductionDeploy(...args)
  }

  waitForAnswer(...args: Parameters<UserRequests['waitForAnswer']>) {
    return this.parts.requests.waitForAnswer(...args)
  }

  saveQuestionDraft(...args: Parameters<UserRequests['saveQuestionDraft']>) {
    return this.parts.requests.saveQuestionDraft(...args)
  }

  closeQuestion(...args: Parameters<UserRequests['closeQuestion']>) {
    return this.parts.requests.closeQuestion(...args)
  }

  context(...args: Parameters<ContextUsageTracker['context']>) {
    return this.parts.contexts.context(...args)
  }

  claudeAccountUsage(...args: Parameters<ContextUsageTracker['claudeAccountUsage']>) {
    return this.parts.contexts.claudeAccountUsage(...args)
  }

  invalidateCatalog(...args: Parameters<CatalogService['invalidateCatalog']>) {
    return this.parts.catalogs.invalidateCatalog(...args)
  }

  markRestoredOnBoot(...args: Parameters<RestartRecovery['markRestoredOnBoot']>) {
    return this.parts.recovery.markRestoredOnBoot(...args)
  }

  prepareForRestart(...args: Parameters<RestartRecovery['prepareForRestart']>) {
    return this.parts.recovery.prepareForRestart(...args)
  }

  isRecoveryPending(...args: Parameters<SessionStore['isRecoveryPending']>) {
    return this.parts.store.isRecoveryPending(...args)
  }

  /** Startup: restore helper transcripts, resume interrupted chats, then re-arm goals and limit waits. `index.ts` calls only this. */
  async recoverOnBoot(): Promise<void> {
    await this.restoreHelperTranscripts()
    await this.resumeInterruptedChats()
    this.parts.dispatcher.wakeWaitingMessages(
      this.all()
        .filter((session) => !session.parentId)
        .map((session) => session.id),
    )
    this.goalsSettingsChanged()
  }

  restoreHelperTranscripts(...args: Parameters<RestartRecovery['restoreHelperTranscripts']>) {
    return this.parts.recovery.restoreHelperTranscripts(...args)
  }

  resumeInterruptedChats(...args: Parameters<RestartRecovery['resumeInterruptedChats']>) {
    return this.parts.recovery.resumeInterruptedChats(...args)
  }

  /**
   * Threads at work and threads waiting on the person, for the Live Activity; `held` of those at work stand still on
   * room on the host or a usage limit. A thread whose turn ended while its
   * sub-agents or the commands it waits on still run is at work: it continues by itself when they finish, so the
   * Lock Screen does not say the work is done between its turns. So is one whose goal's next turn is about to start.
   */
  /** Threads at work and waiting on the person; a `quiet` thread (a chat) counts only while it waits on the person. */
  counts(quiet?: (taskId: string) => boolean): Required<WorkingCounts> {
    const base = this.parts.store.counts(quiet, (id) => this.parts.pauses.held(id))
    const { live, runners } = this.parts.registry
    const helping = new Set(this.commandWakes?.tasks() ?? [])
    const continuing = new Set(this.parts.goals.continuing())
    for (const id of new Set([...live.keys(), ...runners.keys(), ...continuing]))
      try {
        if (continuing.has(id) || this.sessionHelperSummary(id).active > 0) helping.add(this.parts.store.get(id).taskId)
      } catch {}
    const counted: readonly string[] = ['starting', 'running', 'needs-input']
    let waiting = 0
    for (const taskId of helping)
      if (!quiet?.(taskId) && !this.parts.store.list(taskId).some((session) => counted.includes(session.state)))
        waiting++
    return { ...base, running: base.running + waiting }
  }

  /** The turn clocks of the threads at work, for the Live Activity's time; a `quiet` thread (a chat) has none there. */
  workClocks(quiet?: (taskId: string) => boolean): WorkClock[] {
    return this.parts.store.working().flatMap(({ id, taskId }) => {
      const from = quiet?.(taskId) ? null : this.turnStartedAt(id)
      return from === null ? [] : [workClock(from, this.turnPaused(id, from))]
    })
  }

  list(...args: Parameters<SessionStore['list']>) {
    return this.parts.store.list(...args)
  }

  checkTrail(...args: Parameters<SessionStore['checkTrail']>) {
    return this.parts.store.checkTrail(...args)
  }

  hasMain(...args: Parameters<SessionStore['hasMain']>) {
    return this.parts.store.hasMain(...args)
  }

  atWork(...args: Parameters<SessionStore['atWork']>) {
    return this.parts.store.atWork(...args)
  }

  all() {
    const sessions = this.parts.store.all()
    const byId = new Map(sessions.map((session) => [session.id, session]))
    const rows: AgentSessionInfo[] = []
    for (const { parentId, task } of [...this.parts.store.helpersBySession()].flatMap(([parentId, tasks]) =>
      tasks.map((task) => ({ parentId, task })),
    )) {
      const parent = byId.get(parentId)
      if (
        !parent ||
        parent.parentId ||
        // A helper Ramu ran as a session of its own is listed with the sessions already.
        byId.get(task.agentId)?.parentId ||
        task.taskType === 'local_bash'
      )
        continue
      const live = this.parts.registry.live.has(parent.id) || this.parts.registry.runners.has(parent.id)
      const running =
        task.status === 'running' &&
        !task.recovered &&
        (['running', 'starting', 'needs-input'].includes(parent.state) ||
          (parent.state === 'idle' && task.background && live))
      rows.push({
        ...parent,
        id: `native:${parent.id}:${task.agentId}`,
        parentId: parent.id,
        title: task.name,
        provider: task.provider ?? parent.provider,
        settings: { ...parent.settings, model: task.model ?? parent.settings.model },
        state: running
          ? 'running'
          : task.status === 'failed'
            ? 'failed'
            : task.status === 'stopped'
              ? 'stopped'
              : 'idle',
        pendingInput: false,
        inputSummary: null,
        waitingUntil: null,
        nativeTask: task,
      })
    }
    return [...sessions, ...rows]
  }

  get(...args: Parameters<SessionStore['get']>) {
    return this.parts.store.get(...args)
  }
  /** A repository the task's project gained inside a folder its threads already work in joins what they cover. */
  coverRepository(taskId: string, root: string): void {
    this.parts.store.cover(taskId, root)
  }
  /** A thread's copy of a repository was removed: its sessions stop reaching for it. */
  uncoverRepository(taskId: string, root: string): void {
    this.parts.store.uncover(taskId, root)
  }

  searchMessages(...args: Parameters<SessionStore['searchMessages']>) {
    return this.parts.store.searchMessages(...args)
  }
  searchMessagesPage(...args: Parameters<SessionStore['searchMessagesPage']>) {
    return this.parts.store.searchMessagesPage(...args)
  }

  /** Whether the session rests after a turn the person stopped, which the thread lists show as stopped, not finished. */
  private stopMark(sessionId: string): StopMark | null {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(`${STOP_MARK}${sessionId}`) as
      { value: string } | undefined
    return row ? (JSON.parse(row.value) as StopMark) : null
  }

  private markStop(sessionId: string, mark: StopMark | null): void {
    if (mark)
      this.db
        .prepare('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)')
        .run(`${STOP_MARK}${sessionId}`, JSON.stringify(mark))
    else this.db.prepare('DELETE FROM app_state WHERE key = ?').run(`${STOP_MARK}${sessionId}`)
  }

  /**
   * A thread's paused messages and why, or null when nothing of its is held. A list that has just read how far the
   * transcript is passes that as `revision`.
   */
  pausedMessages(sessionId: string, revision?: number): PausedMessages | null {
    const queue = this.parts.store.lastQueue(sessionId, revision)
    if (!queue?.paused || !queue.messages.length) return null
    const messages = queue.messages.length
    if (this.parts.store.threadDone(sessionId)) return { messages, why: 'done' }
    const stoppedAt = queue.stoppedAt ?? (this.stoppedByPerson(sessionId) ? 0 : undefined)
    return stoppedAt === undefined ? { messages, why: 'held' } : { messages, why: 'stopped', stoppedAt }
  }

  /** Queues the line that tells a thread a paused chat stopped mid-turn to go on, ahead of what waited meanwhile. */
  queueContinuation(sessionId: string, text: string, from: MessageOrigin): void {
    this.parts.dispatcher.updateQueue(sessionId, [
      { id: randomUUID(), text, mode: 'queue', from },
      ...this.parts.store.queued(sessionId),
    ])
  }

  /**
   * Lets a session a pause held go on: its queued messages, usage-limit wait and goal take their turns again, each
   * waiting for room like other work nobody started just now. One the person stopped stays as they left it.
   */
  releaseHeld(sessionId: string): void {
    if (this.stoppedByPerson(sessionId)) return
    this.markStop(sessionId, { at: 0, resumed: true, room: true })
    if (this.parts.providerWaits.providerWait(sessionId)) this.parts.providerWaits.scheduleProvider(sessionId)
    else {
      void this.parts.dispatcher.dispatchQueued(sessionId, true)
      this.parts.goals.scheduleGoal(sessionId, 0)
    }
  }

  stoppedByPerson(sessionId: string): boolean {
    const mark = this.stopMark(sessionId)
    if (mark) return !mark.resumed
    // A Stop that closed the agent's process leaves no result saying so, only the state.
    const result = this.parts.store.latestEvent(sessionId, 'result')
    return this.get(sessionId).state === 'stopped' || (!!result && reportedStop(result))
  }

  currentStep(...args: Parameters<SessionStore['currentStep']>) {
    return this.parts.store.currentStep(...args)
  }

  failureReason(...args: Parameters<SessionStore['failureReason']>) {
    return this.parts.store.failureReason(...args)
  }
  /** When the turn {@link failureReason} is about ended. */
  failedAt(id: string): number {
    return this.parts.store.latestEvent(id, 'result', 'error')?.at ?? 0
  }
  lastMessagePreview(...args: Parameters<SessionStore['lastMessagePreview']>) {
    return this.parts.store.lastMessagePreview(...args)
  }

  tail(...args: Parameters<SessionStore['tail']>) {
    return this.parts.store.tail(...args)
  }

  providerUses() {
    return this.parts.store.providerUses()
  }

  listByTask(taskId?: string) {
    return this.parts.store.listByTask(taskId)
  }

  /**
   * A thread marked done takes no automatic next turn: its queued messages pause, and its goal is closed with it
   * (completed only when its checks passed), so nothing continues until the person reopens the thread.
   */
  holdThread(taskId: string): void {
    for (const session of this.listByTask(taskId).get(taskId) ?? []) {
      // A done thread waits on nothing: a usage-limit wait would resume it at the reset, and keeps its tray showing.
      this.parts.providerWaits.clearProviderWait(session.id)
      this.parts.dispatcher.pauseQueue(session.id)
      if (!session.parentId) this.parts.goals.closeForDone(session.id)
    }
  }

  /**
   * A done thread's resting agent holds memory for nothing, so its process is closed; the thread's next message starts
   * it again on the same conversation. A turn or helper still running, or a message about to go out, keeps it.
   */
  releaseIdle(taskId: string): void {
    for (const session of this.listByTask(taskId).get(taskId) ?? [])
      if (
        !session.parentId &&
        session.state === 'idle' &&
        !this.parts.store.hasRunningTasks(session.id) &&
        !(this.parts.store.queued(session.id).length && !this.parts.store.queuePaused(session.id))
      )
        this.parts.process.stop(session.id)
  }

  /**
   * Closes the processes of the resting agents `rested` names, which answer again from their saved session with the
   * thread's next message, so an open thread nobody writes to holds no memory. Nothing reads as stopped: the state,
   * goal and queue stay as they are. Returns how many closed.
   */
  closeRested(rested: (session: AgentSessionInfo) => boolean): number {
    const { store, process, registry, dispatcher } = this.parts
    let closed = 0
    for (const id of new Set([...registry.live.keys(), ...registry.runners.keys()])) {
      const session = this.get(id)
      if (session.state !== 'idle' || !session.providerSessionId || !rested(session)) continue
      const holds =
        this.restarting(id) ||
        dispatcher.steering.has(id) ||
        store.isRecoveryPending(id) ||
        (store.queued(id).length > 0 && !store.queuePaused(id)) ||
        goalContinues(this.getGoal(id)) ||
        // What runs or waits inside the process itself would end with it.
        store.hasNativeWork(id) ||
        hasOpenRequest(store.requestEvents(id)) ||
        store.wakesItself(id)
      if (holds) continue
      process.halt(id)
      closed += 1
    }
    return closed
  }

  /** A reopened thread gets the goal closed with it back, paused: it never restarts by itself. */
  reopenThread(taskId: string): void {
    for (const session of this.listByTask(taskId).get(taskId) ?? [])
      if (!session.parentId) this.parts.goals.reopenAfterDone(session.id)
  }

  changes(...args: Parameters<SessionStore['changes']>) {
    return this.parts.store.changes(...args)
  }

  newestRows(sessionId: string) {
    return this.parts.store.newestRows(sessionId)
  }
  readAside(...args: Parameters<SessionStore['readAside']>) {
    return this.parts.store.readAside(...args)
  }

  /** Runs long reads on worker threads from here on. */
  useReadPool(reads: SessionStore['reads']) {
    this.parts.store.reads = reads
  }

  readPooled<J extends ReadJob>(job: J) {
    return this.parts.store.readPooled(job)
  }

  /** What a background command of this thread has printed. */
  commandOutput(sessionId: string, commandId: string) {
    return commandOutput(this.db, sessionId, commandId)
  }

  rowsOfKinds(...args: Parameters<SessionStore['rowsOfKinds']>) {
    return this.parts.store.rowsOfKinds(...args)
  }

  sourceCalls(taskId: string) {
    return this.parts.store.sourceCalls(taskId)
  }

  sourceDetail(sessionId: string, toolUseId: string) {
    return this.parts.store.sourceDetail(sessionId, toolUseId)
  }

  toolsUsed(taskId: string) {
    return this.parts.store.toolsUsed(taskId)
  }

  eventsOfKinds(...args: Parameters<SessionStore['eventsOfKinds']>) {
    return this.parts.store.eventsOfKinds(...args)
  }

  userMessageSeqs(...args: Parameters<SessionStore['userMessageSeqs']>) {
    return this.parts.store.userMessageSeqs(...args)
  }

  personMessageThisTurn(...args: Parameters<SessionStore['personMessageThisTurn']>) {
    return this.parts.store.personMessageThisTurn(...args)
  }

  eventsStamp(...args: Parameters<SessionStore['eventsStamp']>) {
    return this.parts.store.eventsStamp(...args)
  }

  lastSeq(...args: Parameters<SessionStore['lastSeq']>) {
    return this.parts.store.lastSeq(...args)
  }

  eventCount(...args: Parameters<SessionStore['eventCount']>) {
    return this.parts.store.eventCount(...args)
  }

  turnStartedAt(...args: Parameters<SessionStore['turnStartedAt']>) {
    return this.parts.store.turnStartedAt(...args)
  }

  /** What the turn that began at `from` has waited out, which its clock leaves out. */
  turnPaused(id: string, from: number) {
    return this.parts.pauses.of(id, from)
  }

  /** What each thread waits for on its host, which also stops a turn's clock. */
  set threadHold(hold: (taskId: string) => ThreadHold | null) {
    this.parts.pauses.hold = hold
  }

  /** What threads wait for on their host changed. */
  holdsChanged() {
    this.parts.pauses.holdsChanged()
  }

  events(...args: Parameters<SessionStore['events']>) {
    return this.parts.store.events(...args)
  }

  activeWriter(...args: Parameters<SessionRegistry['activeWriter']>) {
    return this.parts.registry.activeWriter(...args)
  }

  writing(...args: Parameters<SessionRegistry['writing']>) {
    return this.parts.registry.writing(...args)
  }

  rootOf(...args: Parameters<SessionStore['rootOf']>) {
    return this.parts.store.rootOf(...args)
  }

  startReviewed(...args: Parameters<SessionStarter['startReviewed']>) {
    return this.parts.starter.startReviewed(...args)
  }

  start(...args: Parameters<SessionStarter['start']>) {
    return this.parts.starter.start(...args)
  }

  forkOnStart(...args: Parameters<SessionStarter['forkOnStart']>) {
    return this.parts.starter.forkOnStart(...args)
  }

  send(...args: Parameters<SessionStarter['send']>) {
    return this.parts.starter.send(...args)
  }

  /** Whether its agent takes a message into the running turn, rather than after stopping it. */
  takesMessages(id: string): boolean {
    return this.parts.dispatcher.canSteer(this.get(id))
  }

  /** Shows in a thread that something Ramu was to do for it went wrong. */
  reportProblem(id: string, message: string): void {
    this.record(id, { kind: 'error', message })
  }

  queued(...args: Parameters<SessionStore['queued']>) {
    return this.parts.store.queued(...args)
  }

  queuePaused(...args: Parameters<SessionStore['queuePaused']>) {
    return this.parts.store.queuePaused(...args)
  }

  removeQueued(...args: Parameters<MessageDispatcher['removeQueued']>) {
    return this.parts.dispatcher.removeQueued(...args)
  }
  deferQueued(...args: Parameters<MessageDispatcher['deferQueued']>) {
    return this.parts.dispatcher.deferQueued(...args)
  }

  holdQueued(...args: Parameters<MessageDispatcher['holdQueued']>) {
    return this.parts.dispatcher.holdQueued(...args)
  }

  editQueued(...args: Parameters<MessageDispatcher['editQueued']>) {
    return this.parts.dispatcher.editQueued(...args)
  }

  reorderQueued(...args: Parameters<MessageDispatcher['reorderQueued']>) {
    return this.parts.dispatcher.reorderQueued(...args)
  }

  /** Whether Ramu is restarting its turn, or stopping it only so a message can start the next one. */
  restarting(id: string) {
    return this.parts.registry.transitioning.has(id) || this.parts.dispatcher.redirecting.has(id)
  }

  /** Stops an agent for Ramu's own reasons, such as freeing memory: its thread reads as interrupted. */
  async stopForResources(id: string): Promise<void> {
    const goal = this.getGoal(id)
    if (WRITING_STATES.includes(this.get(id).state)) {
      // Marked before anything is awaited, so it is never read as a stop by the person.
      this.parts.process.stop(id)
      this.parts.recorder.setState(id, 'restored')
      this.parts.recovery.markInterrupted([id])
    }
    await this.stopAndWait(id)
    // Ramu's stop, not the person's: the goal waits for a message instead of reading as paused by them.
    if (goal && goalContinues(goal))
      this.parts.goals.saveGoal(id, {
        ...goal,
        status: 'blocked',
        pausedBy: undefined,
        reason: 'Ramu stopped this agent to free resources. Reply to continue.',
        updatedAt: Date.now(),
      })
  }

  sendQueuedNow(...args: Parameters<MessageDispatcher['sendQueuedNow']>) {
    return this.parts.dispatcher.sendQueuedNow(...args)
  }

  sendAllQueuedNow(...args: Parameters<MessageDispatcher['sendAllQueuedNow']>) {
    return this.parts.dispatcher.sendAllQueuedNow(...args)
  }

  sendForAgent(...args: Parameters<MessageDispatcher['sendForAgent']>) {
    return this.parts.dispatcher.sendForAgent(...args)
  }

  heldFromAgents(...args: Parameters<MessageDispatcher['heldFromAgents']>) {
    return this.parts.dispatcher.heldFromAgents(...args)
  }

  rewriteQueued(...args: Parameters<MessageDispatcher['rewriteQueued']>) {
    return this.parts.dispatcher.rewriteQueued(...args)
  }

  steerAllQueued(...args: Parameters<MessageDispatcher['steerAllQueued']>) {
    return this.parts.dispatcher.steerAllQueued(...args)
  }

  resumeQueue(...args: Parameters<MessageDispatcher['resumeQueue']>) {
    return this.parts.dispatcher.resumeQueue(...args)
  }

  submit(...args: Parameters<MessageDispatcher['submit']>) {
    return this.parts.dispatcher.submit(...args)
  }

  submitGathered(...args: Parameters<MessageDispatcher['submitGathered']>) {
    return this.parts.dispatcher.submitGathered(...args)
  }

  gatherReports(...args: Parameters<MessageDispatcher['gather']>) {
    return this.parts.dispatcher.gather(...args)
  }

  enqueueBackground(...args: Parameters<MessageDispatcher['enqueueBackground']>) {
    return this.parts.dispatcher.enqueueBackground(...args)
  }

  markWaits(...args: Parameters<MessageDispatcher['markWaits']>) {
    return this.parts.dispatcher.markWaits(...args)
  }

  dropQueued(...args: Parameters<MessageDispatcher['dropQueued']>) {
    return this.parts.dispatcher.dropQueued(...args)
  }

  wakeBackground(...args: Parameters<MessageDispatcher['wakeBackground']>) {
    return this.parts.dispatcher.wakeBackground(...args)
  }

  validateSettings(...args: Parameters<CatalogService['validateSettings']>) {
    return this.parts.catalogs.validateSettings(...args)
  }

  validateLaunch(...args: Parameters<CatalogService['validateLaunch']>) {
    return this.parts.catalogs.validateLaunch(...args)
  }

  configure(...args: Parameters<FallbackRouter['configure']>) {
    return this.parts.router.configure(...args)
  }

  waitingSettings(...args: Parameters<FallbackRouter['waitingSettings']>) {
    return this.parts.router.waitingSettings(...args)
  }

  configureForBulk(...args: Parameters<FallbackRouter['configureForBulk']>) {
    return this.parts.router.configureForBulk(...args)
  }

  draftCommit(...args: Parameters<BackgroundAnalysis['draftCommit']>) {
    return this.parts.analysis.draftCommit(...args)
  }

  draftPullRequest(...args: Parameters<BackgroundAnalysis['draftPullRequest']>) {
    return this.parts.analysis.draftPullRequest(...args)
  }

  continuationPrompt(...args: Parameters<BackgroundAnalysis['continuationPrompt']>) {
    return this.parts.analysis.continuationPrompt(...args)
  }

  /** Live provider state, or the last startup snapshot when the thread has no active Claude process. */
  async mcpStatus(id: string): Promise<AgentMcpStatus> {
    this.get(id)
    const runner = this.parts.registry.runners.get(id)
    if (runner?.mcpStatus) {
      const status = await mcpRequest(runner.mcpStatus())
      if (this.parts.registry.runners.get(id) !== runner) throw new Error('The provider changed. Refresh MCP status.')
      return { ...status, servers: mcpServerDetails(status.servers) }
    }
    const query = this.parts.registry.live.get(id)?.query
    if (query?.mcpServerStatus) {
      const servers = mcpServerDetails(await mcpRequest(query.mcpServerStatus()))
      if (this.parts.registry.live.get(id)?.query !== query)
        throw new Error('The provider changed. Refresh MCP status.')
      return {
        supported: true,
        live: true,
        source: 'live',
        canReconnect: true,
        canAuthenticate: !!claudeMcpAuth(query),
        servers,
      }
    }
    const init = this.parts.store.latestEvent(id, 'init')
    return {
      supported: true,
      live: false,
      source: 'snapshot',
      servers: init?.kind === 'init' ? (init.mcpServers ?? []) : [],
    }
  }

  async reconnectMcp(id: string, name: string): Promise<void> {
    const session = this.get(id)
    const runner = this.parts.registry.runners.get(id)
    if (runner?.reconnectMcp) {
      const status = await mcpRequest(runner.mcpStatus!())
      if (this.parts.registry.runners.get(id) !== runner) throw new Error('The provider changed. Refresh MCP status.')
      if (!status.canReconnect || !status.servers.some((server) => server.name === name))
        throw new Error('Unknown or unsupported MCP server')
      await mcpRequest(runner.reconnectMcp(name), 70_000)
      return
    }
    const query = this.parts.registry.live.get(id)?.query
    if (session.provider !== 'claude-code' || !query?.reconnectMcpServer)
      throw new Error('Reconnect is available while a Claude session is active. Send a message to start it.')
    const servers = await mcpRequest(query.mcpServerStatus())
    if (this.parts.registry.live.get(id)?.query !== query) throw new Error('The provider changed. Refresh MCP status.')
    if (!servers.some((server) => server.name === name)) throw new Error('Unknown MCP server')
    await mcpRequest(query.reconnectMcpServer(name), 70_000)
  }

  async signInMcp(id: string, name: string): Promise<McpSignIn> {
    const session = this.get(id)
    const runner = this.parts.registry.runners.get(id)
    if (runner?.signInMcp) {
      const started = await mcpRequest(runner.signInMcp(name), 70_000)
      if (started.authUrl) this.watchMcpSignIn(id, name)
      else this.onMcpChanged?.(id)
      return started
    }
    const query = this.parts.registry.live.get(id)?.query
    const auth = session.provider === 'claude-code' ? claudeMcpAuth(query) : null
    if (!auth) throw new Error('Signing in is available while the thread is running. Send a message to start it.')
    const answer = claudeSignIn.safeParse(await mcpRequest(auth.mcpAuthenticate(name), 70_000))
    if (!answer.success) throw new Error('The provider answered the sign-in in a shape Ramu does not know.')
    const { authUrl, callbackExpected, redirectScheme } = answer.data
    if (authUrl) this.watchMcpSignIn(id, name)
    else this.onMcpChanged?.(id)
    return { ...(authUrl ? { authUrl } : {}), returnsToHost: !!callbackExpected && redirectScheme === 'localhost' }
  }

  async finishMcpSignIn(id: string, name: string, callbackUrl: string): Promise<void> {
    const session = this.get(id)
    const runner = this.parts.registry.runners.get(id)
    try {
      if (runner?.finishMcpSignIn) return await mcpRequest(runner.finishMcpSignIn(name, callbackUrl), 30_000)
      const query = this.parts.registry.live.get(id)?.query
      const auth = session.provider === 'claude-code' ? claudeMcpAuth(query) : null
      if (!auth) throw new Error('This provider finishes the sign-in by itself.')
      // This answers once the token is saved. For an address handed over this way Claude Code leaves connecting to the
      // caller, so without a reconnect the server keeps saying it needs signing in until the next sign-in attempt.
      await mcpRequest(auth.mcpSubmitOAuthCallbackUrl(name, callbackUrl), 70_000)
      if (query?.reconnectMcpServer && this.parts.registry.live.get(id)?.query === query)
        await mcpRequest(query.reconnectMcpServer(name), 70_000)
    } finally {
      this.mcpSignIns.get(`${id}\0${name}`)?.()
      this.onMcpChanged?.(id)
    }
  }

  /** Sign-ins under way, by thread and server, each with how to stop watching it. */
  private readonly mcpSignIns = new Map<string, () => void>()

  /**
   * Follows a sign-in whose page returns to the host by itself: once the server stops waiting on it, every client is
   * told to read the thread's MCP status again, so no screen keeps showing it signed out.
   */
  private watchMcpSignIn(id: string, name: string): void {
    const key = `${id}\0${name}`
    this.mcpSignIns.get(key)?.()
    const deadline = Date.now() + MCP_SIGN_IN_WATCH_MS
    let timer: NodeJS.Timeout | undefined
    const stop = () => {
      clearTimeout(timer)
      if (this.mcpSignIns.get(key) === stop) this.mcpSignIns.delete(key)
    }
    const look = async () => {
      if (this.mcpSignIns.get(key) !== stop) return
      if (this.shutdown || Date.now() > deadline) return stop()
      let server: { status: string } | undefined
      try {
        server = (await this.mcpStatus(id)).servers.find((entry) => entry.name === name)
      } catch {
        return stop()
      }
      if (this.mcpSignIns.get(key) !== stop) return
      if (!server || (server.status !== 'needs-auth' && server.status !== 'pending')) {
        stop()
        this.onMcpChanged?.(id)
        return
      }
      timer = setTimeout(() => void look(), MCP_SIGN_IN_POLL_MS)
      timer.unref?.()
    }
    this.mcpSignIns.set(key, stop)
    timer = setTimeout(() => void look(), MCP_SIGN_IN_POLL_MS)
    timer.unref?.()
  }

  claudePluginsChanged(accountId: string): void {
    this.parts.process.claudePluginsChanged(accountId)
  }

  async reloadMcp(id: string): Promise<void> {
    this.get(id)
    const runner = this.parts.registry.runners.get(id)
    if (!runner?.reloadMcp) throw new Error('This provider does not support reloading MCP servers in an active thread.')
    await mcpRequest(runner.reloadMcp(), 70_000)
  }

  holdProvider(...args: Parameters<FallbackRouter['holdProvider']>) {
    return this.parts.router.holdProvider(...args)
  }

  nextRoute(...args: Parameters<FallbackRouter['nextRoute']>) {
    return this.parts.router.nextRoute(...args)
  }

  providerHold(...args: Parameters<FallbackRouter['providerHold']>) {
    return this.parts.router.providerHold(...args)
  }

  forkAnswer(...args: Parameters<BackgroundAnalysis['forkAnswer']>) {
    return this.parts.analysis.forkAnswer(...args)
  }

  asideContext(...args: Parameters<BackgroundAnalysis['asideContext']>) {
    return this.parts.analysis.asideContext(...args)
  }

  advisorStep(...args: Parameters<AdvisorService['advisorStep']>) {
    return this.parts.advisor.advisorStep(...args)
  }

  draftTitle(...args: Parameters<BackgroundAnalysis['draftTitle']>) {
    return this.parts.analysis.draftTitle(...args)
  }

  draftTitleResult(...args: Parameters<BackgroundAnalysis['draftTitleResult']>) {
    return this.parts.analysis.draftTitleResult(...args)
  }

  analyze(...args: Parameters<BackgroundAnalysis['analyze']>) {
    return this.parts.analysis.analyze(...args)
  }

  withStep(...args: Parameters<FallbackRouter['withStep']>) {
    return this.parts.router.withStep(...args)
  }

  route(...args: Parameters<FallbackRouter['route']>) {
    return this.parts.router.route(...args)
  }

  /** Finished turns per local day and provider since `since`, with cost and tokens where the provider reported them. */
  activity(since: number): Promise<ActivityRow[]> {
    return this.readPooled({ kind: 'activity', since })
  }

  /** Counts a model call Ramu made for its own work (a title, a review) in the cost report. */
  recordOwnWork(use: OwnWorkUse): void {
    recordOwnWork(this.db, use)
  }

  /** Finished turns since `since` by day, provider, model and login, with their tokens and any reported cost. */
  costRows(since: number, sessions?: readonly string[]): StoredCostRow[] {
    return storedCostRows(this.db, since, sessions)
  }

  /**
   * agent_models: the host's providers, their current models, and their enabled logins with usage room, marking the one
   * the asking thread is on (`own`).
   */
  async agentModels(query?: string, taskId?: string, own?: Pick<AgentSettings, 'provider' | 'accountId'>) {
    const [catalogs, logins] = await Promise.all([
      this.catalog(),
      this.accountLogins?.().catch(() => undefined) ?? Promise.resolve(undefined),
    ])
    const rawBinaries = this.preferences?.()?.providerBinaries
    const binaries = rawBinaries && taskId ? identityConfiguration(rawBinaries, taskId) : rawBinaries
    const readings = this.usage?.all?.() ?? []
    const apiKeyLogins = this.apiKeyLogins?.()
    return {
      providers: agentModelList(
        catalogs,
        query,
        8,
        (provider, modelId) => providerAdapter(provider).native?.subagentModel?.(modelId) ?? null,
      ).map((entry) => ({
        ...entry,
        logins: agentProviderLogins(entry.provider, binaries, readings, {
          logins,
          apiKeyLogins,
          ...(own?.provider === entry.provider ? { current: own.accountId ?? 'default' } : {}),
        }),
      })),
    }
  }

  /** What a usage limit does to a thread whose agent has done nothing yet; see `FallbackRouter.startLimit`. */
  startLimit(...args: Parameters<FallbackRouter['startLimit']>) {
    return this.parts.router.startLimit(...args)
  }

  /** Where a usage limit moved a thread before its agent did anything, while it still runs there. */
  startMove(...args: Parameters<FallbackRouter['startMove']>) {
    return this.parts.router.startMove(...args)
  }

  /** The first message of a thread a usage limit stopped before its agent did anything. */
  unsent(...args: Parameters<SessionProcess['unsent']>) {
    return this.parts.process.unsent(...args)
  }

  /** Whether the session still has a helper or a background command running, after its turn ended. */
  hasRunningTasks(...args: Parameters<SessionStore['hasRunningTasks']>) {
    return !!this.parts.store.hasRunningTasks(...args)
  }

  task(...args: Parameters<SessionStore['task']>) {
    return this.parts.store.task(...args)
  }

  backgroundTool(...args: Parameters<AgentTasks['backgroundTool']>) {
    return this.parts.tasks.backgroundTool(...args)
  }

  /** background_wait, for the provider's own background commands and those the thread launched through Ramu. */
  awaitCommands(...[id, taskIds, waiting]: Parameters<AgentTasks['awaitCommands']>) {
    const own = this.parts.tasks.awaitCommands(id, taskIds, waiting)
    const launched = this.commandWakes?.wait(id, this.get(id).taskId, own.unmatched, waiting) ?? []
    return {
      matched: [...own.matched, ...launched],
      unmatched: own.unmatched.filter((taskId) => !launched.includes(taskId)),
    }
  }

  stopTask(...args: Parameters<AgentTasks['stopTask']>) {
    return this.parts.tasks.stopTask(...args)
  }

  messageTask(...args: Parameters<AgentTasks['messageTask']>) {
    return this.parts.tasks.messageTask(...args)
  }

  /** The person writes to a helper. */
  async messageFromPerson(sessionId: string, agentId: string, text: string) {
    await this.parts.tasks.messageTask(sessionId, agentId, text)
  }

  interrupt(...args: Parameters<SessionProcess['interrupt']>) {
    return this.parts.process.interrupt(...args)
  }

  stop(...args: Parameters<SessionProcess['stop']>) {
    return this.parts.process.stop(...args)
  }

  /**
   * Rewinds a chat to just before one of your messages, as if it was never sent: the chat stops, that message and
   * everything after it are removed, and the provider's saved session is dropped. The next message starts a fresh
   * provider session that is handed the remaining conversation, the same way a provider switch carries it over, so
   * this works for every provider. Files are left alone; restoring them is a separate step.
   */
  async rewind(id: string, userSeq: number): Promise<void> {
    const s = this.get(id)
    if (s.parentId) throw new Error('Helper threads cannot be rewound. Edit a message in the main thread.')
    const row = this.db.prepare('SELECT event FROM agent_events WHERE session_id = ? AND seq = ?').get(id, userSeq) as
      { event: string } | undefined
    const event = row ? (JSON.parse(row.event) as AgentEvent) : null
    if (event?.kind !== 'user' || event.agentId) throw new Error('That message is no longer in this thread.')
    await this.stopAndWait(id)
    this.parts.router.keepLoginRecord(id)
    this.db.exec('BEGIN')
    try {
      this.parts.store.rowsRemoved(id)
      this.db.prepare('DELETE FROM agent_events WHERE session_id = ? AND seq >= ?').run(id, userSeq)
      this.parts.pauses.forget(id)
      this.parts.goals.forgetGoal(id)
      this.db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ?').run(id)
      // Native sessions of other providers still remember the removed turns, so none of them may be resumed.
      this.db.prepare('DELETE FROM session_provider_sessions WHERE session_id = ?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    bodiesOf(this.db)?.drop(id, userSeq)
    this.onRewound?.(id, userSeq)
    this.record(id, {
      kind: 'settings',
      settings: s.settings,
      reason: 'Rewound to before an edited message — the next message continues from the conversation above',
      handoff: true,
      previous: s.settings,
      handoffInfo: { cause: 'rewind', mode: 'full', from: s.provider, fromSeq: 1 },
    })
  }

  /**
   * Moves a thread's main session into another working folder, as when a No project thread becomes the new project's
   * thread. A provider's saved session belongs to the folder it ran in, so none is resumed: the next message starts a
   * fresh provider session that is handed the conversation, as after a rewind, which works the same for every provider.
   */
  async relocate(id: string, scope: AgentScope, reason: string): Promise<void> {
    const s = this.get(id)
    if (s.parentId) throw new Error('Helper threads work in their parent thread’s folder.')
    if (['starting', 'running', 'needs-input'].includes(s.state))
      throw new Error('Wait for the current turn to finish before moving this thread.')
    const paused = this.queuePaused(id)
    await this.stopAndWait(id)
    this.db.exec('BEGIN')
    try {
      this.db
        .prepare(
          'UPDATE agent_sessions SET cwd = ?, additional_dirs = ?, covers = ?, provider_session_id = NULL WHERE id = ?',
        )
        .run(scope.cwd, JSON.stringify(scope.additionalDirs), JSON.stringify(scope.covers), id)
      this.db.prepare('DELETE FROM session_provider_sessions WHERE session_id = ?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.record(id, {
      kind: 'settings',
      settings: s.settings,
      reason,
      handoff: true,
      previous: s.settings,
      handoffInfo: { cause: 'move', mode: 'full', from: s.provider, fromSeq: 1 },
    })
    // Stopping holds queued messages; a move is not a stop, so they go on to the new folder.
    if (!paused && this.queuePaused(id)) this.resumeQueue(id)
  }

  /**
   * Carries a thread's agents along when its folder is renamed, as when a chat's folder takes the chat's title. Returns
   * null, with nothing changed, while one of them is working, about to start, or being recovered. Otherwise each resting
   * process closes, as before a fresh continuation, leaving goals and queued messages as they were; then `move` renames
   * the folder (null when it did not) and, with nothing awaited in between, the sessions follow: their next message
   * starts in the new folder and resumes the same provider session (see {@link followSessionsToFolder}).
   */
  async followFolder<T extends { realTo: string }>(
    taskId: string,
    realFrom: string,
    move: () => T | null,
  ): Promise<T | null> {
    const { store } = this.parts
    const ids = this.sessionIds(taskId)
    const busy = () =>
      this.folderInUse(taskId) || ids.some((id) => store.queued(id).length > 0 && !store.queuePaused(id))
    if (busy()) return null
    await this.closeResting(ids)
    if (busy()) return null
    const moved = move()
    if (moved) followSessionsToFolder(this.db, taskId, realFrom, moved.realTo)
    return moved
  }

  private sessionIds(taskId: string): string[] {
    return (this.db.prepare('SELECT id FROM agent_sessions WHERE task_id = ?').all(taskId) as { id: string }[]).map(
      (row) => row.id,
    )
  }

  /** Whether an agent of the thread is working in its folder, about to, or being recovered. */
  folderInUse(taskId: string): boolean {
    const { store, dispatcher } = this.parts
    return this.sessionIds(taskId).some(
      (id) =>
        WRITING_STATES.includes(this.get(id).state) ||
        store.hasNativeWork(id) ||
        store.hasRunningTasks(id) ||
        store.isRecoveryPending(id) ||
        this.restarting(id) ||
        dispatcher.steering.has(id) ||
        dispatcher.startingSends.has(id),
    )
  }

  /** Closes the resting processes of these threads, whose next message then starts one that knows their folders' new place. */
  restThreads(taskIds: readonly string[]): Promise<void> {
    return this.closeResting(taskIds.flatMap((taskId) => this.sessionIds(taskId)))
  }

  /** Closes the processes of resting sessions, leaving their goals and queued messages as they were. */
  private async closeResting(ids: readonly string[]): Promise<void> {
    const { process, registry } = this.parts
    for (const id of ids) process.halt(id)
    for (const id of ids) {
      await registry.draining.get(id)
      await registry.finalizing.get(id)
    }
  }

  /**
   * Moves a resting thread's agent to the folder `place` gives, which the person chose. Returns false, with nothing
   * changed, while an agent of the thread is at work. The provider's own session goes along where the provider can
   * continue it in another folder, and its agent is told that the folder changed; otherwise the next message hands it
   * the conversation. Goals and queued messages stay as they were and go on in the new folder.
   */
  async changeFolder(id: string, place: () => AgentScope & { branch?: string }): Promise<boolean> {
    const { taskId, parentId } = this.get(id)
    if (parentId) throw new Error('Helper threads work in their parent thread’s folder.')
    const { store, registry } = this.parts
    if (this.folderInUse(taskId) || registry.transitioning.has(id)) return false
    registry.transitioning.add(id)
    try {
      await this.closeResting(this.sessionIds(taskId))
      // Nothing is awaited from here on, so no message can start a turn half way.
      registry.transitioning.delete(id)
      if (this.folderInUse(taskId)) return false
      const s = this.get(id)
      const scope = place()
      this.db
        .prepare('UPDATE agent_sessions SET cwd = ?, additional_dirs = ?, covers = ? WHERE id = ?')
        .run(scope.cwd, JSON.stringify(scope.additionalDirs), JSON.stringify(scope.covers), id)
      const row = this.db
        .prepare('SELECT id, provider, provider_session_id, settings FROM agent_sessions WHERE id = ?')
        .get(id) as Parameters<typeof carrySavedSessions>[1][number]
      carrySavedSessions(this.db, [row], s.cwd, scope.cwd)
      const kept = this.db.prepare('SELECT provider_session_id AS id FROM agent_sessions WHERE id = ?').get(id) as {
        id: string | null
      }
      this.record(id, {
        kind: 'settings',
        settings: s.settings,
        reason: `Moved to ${scope.cwd}`,
        movedTo: scope.cwd,
        ...(scope.branch ? { movedBranch: scope.branch } : {}),
        handoff: true,
        previous: s.settings,
        handoffInfo: kept.id
          ? { cause: 'move', mode: 'delta', from: s.provider, fromSeq: store.lastSeq(id) + 1 }
          : { cause: 'move', mode: 'full', from: s.provider, fromSeq: 1 },
      })
      return true
    } finally {
      registry.transitioning.delete(id)
      queueMicrotask(() => void this.dispatchQueued(id))
    }
  }

  /**
   * Starts a new provider session in the same thread, for a long-lived chat whose session is old or full. The
   * transcript stays; the next message reaches a session handed only the last `exchanges` exchanges, verbatim.
   */
  async startFresh(id: string, exchanges = 3): Promise<void> {
    const s = this.get(id)
    if (s.parentId) throw new Error('Helper threads follow their parent thread’s session.')
    if (['starting', 'running', 'needs-input'].includes(s.state))
      throw new Error('Wait for the current turn to finish before starting fresh.')
    const paused = this.queuePaused(id)
    await this.stopAndWait(id)
    this.db.exec('BEGIN')
    try {
      this.db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM session_provider_sessions WHERE session_id = ?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    const asked = this.userMessageSeqs(id)
    this.record(id, {
      kind: 'settings',
      settings: s.settings,
      reason: 'Started a fresh session — the last few messages carry over',
      handoff: true,
      previous: s.settings,
      handoffInfo: { cause: 'fresh', mode: 'full', from: s.provider, fromSeq: asked.at(-exchanges) ?? asked[0] ?? 1 },
    })
    if (!paused && this.queuePaused(id)) this.resumeQueue(id)
  }

  /**
   * Before a main thread's next turn: once its session has compacted `FRESH_SESSION_AFTER_COMPACTIONS` times, the idle
   * provider process closes and the turn starts a fresh session handed a summary of the record and the last few
   * exchanges, instead of the session compacting again. The thread, its transcript and its goal stay as they are; the
   * transcript shows one line saying so. Works for every provider: a launch without a native session is handed the
   * conversation the same way. When not even the shortest handoff fits beside the message, the working session stays and
   * compacts once more.
   */
  private async continueFreshIfDue(id: string, request: string, attachments: Attachment[]): Promise<void> {
    const s = this.get(id)
    if (s.parentId || WRITING_STATES.includes(s.state)) return
    const { store, process } = this.parts
    if (store.hasNativeWork(id) || store.isRecoveryPending(id)) return
    if (!freshContinuationDue(store.eventsOfKinds(id, ['compaction', 'settings']))) return
    const asked = this.userMessageSeqs(id)
    const fromSeq = asked.at(-CONTINUATION_EXCHANGES) ?? asked[0] ?? 1
    if (!process.canContinueFresh(id, fromSeq, request, attachments)) return
    process.halt(id)
    await this.parts.registry.draining.get(id)
    await this.parts.registry.finalizing.get(id)
    this.db.exec('BEGIN')
    try {
      this.db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM session_provider_sessions WHERE session_id = ?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.record(id, {
      kind: 'settings',
      settings: s.settings,
      reason: 'Continued in a fresh session',
      handoff: true,
      previous: s.settings,
      handoffInfo: {
        cause: 'continued',
        mode: 'full',
        from: s.provider,
        fromSeq,
      },
    })
  }

  /**
   * Clears a thread's conversation: a running turn stops, its whole conversation moves to `archiveId` (an empty session
   * that keeps it, so it stays findable), and the next message starts a provider session that has seen nothing. Queued
   * messages stay with the thread.
   */
  async clearInto(id: string, archiveId: string): Promise<void> {
    const s = this.get(id)
    if (s.parentId) throw new Error('Helper threads follow their parent thread’s session.')
    if (this.parts.store.eventCount(archiveId) !== 0)
      throw new Error('The cleared conversation needs an empty session.')
    const queued = this.queued(id)
    const paused = this.queuePaused(id)
    await this.stopAndWait(id)
    this.parts.router.keepLoginRecord(id)
    this.db.exec('BEGIN')
    try {
      this.parts.store.rowsRemoved(id)
      this.parts.store.rowsRemoved(archiveId)
      this.db.prepare('UPDATE agent_events SET session_id = ? WHERE session_id = ?').run(archiveId, id)
      this.db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM session_provider_sessions WHERE session_id = ?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    bodiesOf(this.db)?.move(id, archiveId)
    this.onRewound?.(id, 1)
    if (queued.length) this.updateQueue(id, queued, paused)
    // Clearing is not a Stop: it leaves no hold of its own behind.
    if (!paused) this.markStop(id, null)
  }

  /**
   * Clear chat: a running turn stops, the chat's whole conversation is deleted, and the next message starts a provider
   * session that has seen nothing. Queued messages stay. Returns the attachments only the deleted messages used.
   */
  async clearInPlace(id: string): Promise<string[]> {
    const s = this.get(id)
    if (s.parentId) throw new Error('Helper threads follow their parent thread’s session.')
    const queued = this.queued(id)
    const paused = this.queuePaused(id)
    await this.stopAndWait(id)
    this.parts.router.keepLoginRecord(id)
    this.parts.store.rowsRemoved(id)
    const unused = deleteConversation(this.db, id)
    this.db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ?').run(id)
    this.db.prepare('DELETE FROM session_provider_sessions WHERE session_id = ?').run(id)
    this.onRewound?.(id, 1)
    if (queued.length) this.updateQueue(id, queued, paused)
    return unused
  }

  keepLoginRecord(...args: Parameters<FallbackRouter['keepLoginRecord']>) {
    this.parts.router.keepLoginRecord(...args)
  }

  /** Old rows of a session were deleted or cut down (see historyTrim.ts): caches and devices read it again. */
  historyTrimmed(id: string): void {
    this.parts.store.rowsRemoved(id)
    this.onRewound?.(id, 1)
  }

  /**
   * A chat's report turn that ended with only `(quiet)`: its final message is deleted, so the chat keeps only the
   * report's card. True when there was such a message.
   */
  dropQuietReply(id: string): boolean {
    if (!isConversationThread(this.db, this.get(id).taskId)) return false
    const row = this.db
      .prepare(
        "SELECT seq, json_extract(event, '$.text') AS text FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'text' AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT 1",
      )
      .get(id) as { seq: number; text: string | null } | undefined
    if (!row || !isQuietReply(row.text ?? '')) return false
    this.parts.store.rowsRemoved(id)
    this.db.prepare('DELETE FROM agent_events WHERE session_id = ? AND seq = ?').run(id, row.seq)
    this.onRewound?.(id, row.seq)
    return true
  }

  stopAndWait(...args: Parameters<SessionProcess['stopAndWait']>) {
    return this.parts.process.stopAndWait(...args)
  }

  listPermissionApprovals() {
    return new PermissionApprovals(this.db).listSaved()
  }

  removePermissionApproval(id: string): void {
    new PermissionApprovals(this.db).removeSaved(id)
  }

  clearPermissionApprovals(removal?: import('@ramu/shared/types').PermissionRemoval): void {
    new PermissionApprovals(this.db).clear(removal, { includeBuiltins: false })
  }

  forgetPermission(...args: Parameters<UserRequests['forgetPermission']>) {
    return this.parts.requests.forgetPermission(...args)
  }

  replyPermission(...args: Parameters<UserRequests['replyPermission']>) {
    return this.parts.requests.replyPermission(...args)
  }

  saveElicitationDraft(...args: Parameters<UserRequests['saveElicitationDraft']>) {
    return this.parts.requests.saveElicitationDraft(...args)
  }

  replyElicitation(...args: Parameters<UserRequests['replyElicitation']>) {
    return this.parts.requests.replyElicitation(...args)
  }

  endActions(...args: Parameters<UserRequests['endActions']>) {
    return this.parts.requests.endActions(...args)
  }
  hasBlockingQuestions(...args: Parameters<UserRequests['hasBlockingQuestions']>) {
    return this.parts.requests.hasBlockingQuestions(...args)
  }
  openQuestions(...args: Parameters<UserRequests['openQuestions']>) {
    return this.parts.requests.openQuestions(...args)
  }

  replyQuestion(...args: Parameters<UserRequests['replyQuestion']>) {
    return this.parts.requests.replyQuestion(...args)
  }

  private record(...args: Parameters<SessionRecorder['record']>) {
    return this.parts.recorder.record(...args)
  }

  private updateQueue(...args: Parameters<MessageDispatcher['updateQueue']>) {
    return this.parts.dispatcher.updateQueue(...args)
  }

  private updateTask(...args: Parameters<AgentTasks['updateTask']>) {
    return this.parts.tasks.updateTask(...args)
  }

  private dispatchSteering(...args: Parameters<MessageDispatcher['dispatchSteering']>) {
    return this.parts.dispatcher.dispatchSteering(...args)
  }

  private dispatchQueued(...args: Parameters<MessageDispatcher['dispatchQueued']>) {
    return this.parts.dispatcher.dispatchQueued(...args)
  }

  private createSession(...args: Parameters<SessionStore['createSession']>) {
    return this.openWithChosen(this.parts.store.createSession(...args))
  }

  private discoverCatalog(...args: Parameters<CatalogService['discoverCatalog']>) {
    return this.parts.catalogs.discoverCatalog(...args)
  }
}
