import type { StopMark } from './constants'
import { asProcessOwner, claudeSpawn } from './processOwners'
import { HELPER_DENIED, READ_ONLY_DENIED } from './permissions'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { claimSpare, spareKey, spareOptions, type ClaudeSpare } from './claudeSpare'
import { WarmSpares } from './warmSpares'
import { serversDigest, sessionMcpServers } from '../providers/discoveredMcp'
import { ruleDelivery } from '@ramu/shared/rules'
import { UPDATE_EVENT_SQL } from './eventRevision'
import { providerName } from '@ramu/shared/providers/providers'
import { requestOutcomes } from '@ramu/shared/chat/questions'
import type { RestoredWorktree } from '../workspace/worktreeRestore'
import { DriveNotConnected } from '../workspace/worktreeRestore'
import { driveAway } from '../workspace/ramuFolder'
import { FolderGone, ResumeUnavailable, SessionInUse, type AgentRunner, type AgentRunnerFactory } from './agentRunner'
import type {
  AppPreferences,
  GoalPreferences,
  AgentEvent,
  AgentProvider,
  AgentSessionInfo,
  AgentSettings,
  Attachment,
  HandoffCause,
  HandoffInfo,
  McpConnection,
  MessageOrigin,
} from '@ramu/shared/types'
import { DEFAULT_INTELLIGENCE_PREFERENCES, DEFAULT_MEMORY_PREFERENCES } from '@ramu/shared/types'
import { goalInstructions, openGoal } from './goals'
import type { QueryFn, PendingRequest, PrewarmFn } from './types'
import { InputQueue } from './inputQueue'
import { errorMessage } from './util'
import { isConnectionError } from '../providers/connectionError'
import { isHelperThread, isReadOnlyThread } from './readOnlyThreads'
import { claudeHooks, createCanUseTool, readOnlyBashHooks, toolOutputHooks } from './permissions'
import { toolOutputFiles } from './toolOutputCap'
import { isChoreThread, projectRoots } from '../workspace/ramuFolder'
import { answersAsker, isConversationThread, isInAppChat } from '../workspace/channelThreads'
import { ASKER_PROVIDER_REFUSED, ASKER_PROVIDERS } from '@ramu/shared/providers/askers'
import { askerCanUseTool, askerHooks, askerJudge, readable, writable, withoutMentions } from './askerLimit'
import { instructionsBlock, noteInstructions } from '../workspace/chatInstructions'
import { NOT_STARTED, startedWork } from '../background/threadOutcome'
import { ramuFileHooks } from './ramuFiles'
import { scratchpadCapHooks } from './scratchpadTools'
import { commandGate } from './commandGate'
import { ciWaitHooks } from './ciWaitHooks'
import { heavyCommandHooks } from './heavyCommandHooks'
import { SkillReminder, skillReminderHooks, watchForReminder } from './skillReminder'
import { SUBAGENT_TOOLS, subagentHooks } from './subagentHooks'
import { messageAsksForSubagents } from '@ramu/shared/subagentRequests'
import { claudeAskerOptions, claudeLaunchOptions } from './claudeOptions'
import {
  guidanceBlock,
  helperGuidance,
  sessionGuidance,
  standingGuidance,
  subagentCheckHooks,
  type GuidanceSections,
} from './guidance'
import { nativeToolSearch, tracksBackgroundCommands, usesRamuQuestionTools, usesRamuToolSearch } from './nativeFeatures'
import { buildHandoff, handoffRoom, DEFAULT_CONTEXT_TOKENS, SMALL_HANDOFF_BYTES, type BuiltHandoff } from './handoff'
import { CONTINUATION_SUMMARY_CHARS } from './freshContinuation'
import { ProviderSessions, pendingHandoff, planHandoff } from './providerSessions'
import { classifyLimit } from '../providers/limitClassifier'
import { providerAdapter } from '../providers/adapters'
import { acpTerminalHostFor } from '../providers/acpTerminals'
import { sameProviderIdentity } from '../providers/selectionTransition'
import { accountEnvironment } from './projectSetup'
import { renamedFoldersNote } from '../workspace/repositoryFolder'
import type { AdvisorService } from './advisorService'
import type { ContextUsageTracker } from './contextUsage'
import type { MessageDispatcher } from './messageDispatcher'
import type { GoalManager } from './goalManager'
import type { ProviderWaits } from './providerWait'
import type { ClaudeStreamPump } from './claudeStreamPump'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { UserRequests } from './userRequests'
import type { FallbackRouter } from './fallbackRouter'
import type { SessionStore } from './sessionStore'
import { launchCompatibility, ProviderIncompatibleError } from '../providers/launchCompatibility'
import type { AgentTasks } from './agentTasks'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import { WORK_KINDS, stoppedByLimit, unsentBrief, type UnsentBrief } from './unstarted'

/** The settings a chat's tools and instructions were built from when its process launched. */
export interface LaunchSettings {
  asyncQuestions: boolean
  goalMode: GoalPreferences['mode']
  advisor: boolean
  memory: boolean
  crossThreadRecall: boolean
}

/** What SessionProcess needs from the rest of the service. */
export interface SessionProcessHost
  extends
    Pick<AdvisorService, 'advisorStep' | 'claudeAdvisorModel'>,
    Pick<
      ContextUsageTracker,
      'context' | 'modelContextWindow' | 'clearContext' | 'refreshContext' | 'setContext' | 'usageReader'
    >,
    Pick<MessageDispatcher, 'pauseQueue' | 'recordSent' | 'steering' | 'waitingNote'>,
    Pick<
      GoalManager,
      | 'controlGoal'
      | 'getGoal'
      | 'goalPreferences'
      | 'nativeReport'
      | 'offersGoals'
      | 'processEnding'
      | 'saveGoal'
      | 'setGoal'
    >,
    Pick<ProviderWaits, 'clearProviderWait' | 'waitForGoalProvider'>,
    Pick<ClaudeStreamPump, 'pump'>,
    Pick<SessionRecorder, 'record' | 'requestStop' | 'setState' | 'turnResult'>,
    Pick<
      SessionRegistry,
      'draining' | 'finalizing' | 'live' | 'revisions' | 'runners' | 'trackDrain' | 'transitioning'
    >,
    Pick<
      UserRequests,
      'cancelWaiters' | 'hasBlockingQuestions' | 'holdsDetached' | 'questionStatus' | 'requestPermission'
    >,
    Pick<FallbackRouter, 'fallback' | 'retryQuietly'>,
    Pick<
      SessionStore,
      | 'emit'
      | 'outline'
      | 'eventsOfKinds'
      | 'latestEvent'
      | 'get'
      | 'hasRunningTasks'
      | 'isRecoveryPending'
      | 'queuePaused'
      | 'queued'
      | 'task'
      | 'eventCount'
      | 'eventsUpTo'
      | 'lastSeq'
      | 'rowsOfKinds'
      | 'requestEvents'
    >,
    Pick<AgentTasks, 'settleTasks' | 'stopAwaiting' | 'updateTask'> {
  learningInstructions(): AgentService['learningInstructions']
  memoryInstructions(): AgentService['memoryInstructions']
  rulesInstructions(): AgentService['rulesInstructions']
  finishedWorkInstructions(): AgentService['finishedWorkInstructions']
  turnNote(): AgentService['turnNote']
  loadsLearned(): AgentService['loadsLearned']
  scratchpad(): AgentService['scratchpad']
  restoreFolder(): AgentService['restoreFolder']
  worktreeMissing(): AgentService['worktreeMissing']
  stopMark(id: string): StopMark | null
  scratchpadFull(): AgentService['scratchpadFull']
  takeHeldClaudeTokens(): string[]
  preferences(): AppPreferences | undefined
  preferencesSource(): (() => AppPreferences) | undefined
  /** Whether a thread has started threads, so its turns come far apart. */
  waitsOnOthers(taskId: string): boolean
  /** Whether this session follows an open pull request whose checks Ramu delivers to it. */
  deliversWatchedChecks(sessionId: string): boolean
  providerQuery: QueryFn
  /** Starts a parked Claude Code process for the next helper; absent where helpers start cold. */
  providerPrewarm(): PrewarmFn | undefined
  runnerFactory(provider: AgentProvider): AgentRunnerFactory
  usesRunner(provider: AgentProvider): boolean
  /** The summary a continued session starts from, within `budget` characters. */
  continuationSummary(id: string, budget: number): string
  shutdown(): AgentService['shutdown']
  /** Remembers the person's Stop, which holds the thread's messages until something lifts it. */
  markStop(id: string, mark: StopMark): void
  toolConnection(): AgentService['toolConnection']
  usage(): AgentService['usage']
  providerTitle(): AgentService['providerTitle']
  reviewHooks(): AgentService['reviewHooks']
  commandQueue(): AgentService['commandQueue']
  /** What a command is, as every provider's commands are judged. */
  heavyKind: NonNullable<AgentService['heavyKind']>
  subagentGate(): AgentService['subagents']
  connectorCalls(id: string): ReturnType<NonNullable<AgentService['connectorCalls']>> | undefined
}

/**
 * A message that leaves no room for even the shortest handoff to a session that has to start over. Nothing was sent or
 * recorded by the launch, so whoever sent it keeps it: the queue takes it back.
 */
export class MessageTooLarge extends Error {
  constructor(provider: AgentProvider) {
    super(
      `This message is too large to send to ${providerName(provider)} in one piece. Shorten it or put its long parts in a file, or switch to a model with a larger context window, then send it again.`,
    )
  }
}

/** The provider process behind a session: launching it, halting it, interrupting it and failing it. */
export class SessionProcess {
  constructor(
    private readonly host: SessionProcessHost,
    private readonly db: Db,
  ) {}

  /** A digest of the servers each runner was launched with, to notice when its sources change under a running thread. */
  private readonly launchServers = new Map<string, string>()

  /**
   * The Ramu connection a session launches with. A helper keeps only Ramu's own server: none of the repository, shared
   * or connector servers and skills a thread gets, so it starts in a moment and its tools are the same for every helper.
   */
  private connectionFor(s: AgentSessionInfo): McpConnection | undefined {
    const connection = this.host.toolConnection()?.(s)
    if (connection && answersAsker(this.db, s.taskId))
      return {
        url: connection.url,
        token: connection.token,
        asker: true,
        ...(connection.externalUrl ? { externalUrl: connection.externalUrl } : {}),
        ...(connection.repositoriesUrl ? { repositoriesUrl: connection.repositoriesUrl } : {}),
      }
    if (!connection || !isHelperThread(this.db, s.taskId)) return connection
    return { url: connection.url, token: connection.token, helper: true }
  }

  private serversNow(s: AgentSessionInfo, connection: McpConnection | undefined): string {
    return serversDigest(
      sessionMcpServers(s, connection, s.provider, s.settings.accountId, connection?.sharingProjectId),
    )
  }

  /** The Subagents setting each process started under, and whether it was given the tool. */
  private readonly launchSubagents = new Map<string, string>()
  private subagentsKey(offered: boolean): string {
    return `${this.host.preferences()?.subagents ?? 'auto'}:${offered}`
  }

  /** Whether the person's Subagents setting lets this session have the tool, with the message being sent now. */
  private subagentsOffered(s: AgentSessionInfo, helper: boolean, prompt: string, from?: MessageOrigin): boolean {
    if (helper) return false
    const gate = this.host.subagentGate()
    return !gate?.denied(s.id, messageAsksForSubagents(prompt, from))
  }

  /** The finished work instruction each session was last told, so a change to the setting reaches a running one. */
  private readonly finishedWorkTold = new Map<string, string>()

  finishedWorkUpdate(id: string, text: string | undefined): string {
    const told = this.finishedWorkTold.get(id)
    if (told === undefined || !text || told === text) return ''
    this.finishedWorkTold.set(id, text)
    return `This repository's finished work setting changed. Follow this from now on instead of the earlier one:\n\n${text}\n\n`
  }

  /**
   * A digest of the rules each session was last handed. A runtime that takes rules only ahead of its first message gets
   * the changed set with the next message of a resumed session; after a restart nothing is known, so nothing repeats.
   */
  private readonly rulesDelivered = new Map<string, string>()

  /**
   * The changed rules for a session that already has them, as a labelled block to put ahead of its next message; only for
   * runtimes that take rules ahead of the first message. Undefined when nothing changed or nothing is known to compare.
   */
  rulesUpdate(id: string, provider: AgentProvider, rulesText: string | undefined, native: boolean): string | undefined {
    if (!rulesText) {
      this.rulesDelivered.delete(id)
      return undefined
    }
    const digest = createHash('sha256').update(rulesText).digest('hex')
    const before = this.rulesDelivered.get(id)
    this.rulesDelivered.set(id, digest)
    if (native && before && before !== digest && ruleDelivery(provider).path === 'first-message')
      return `Your rules changed since this session started. Follow this set from now on instead of the earlier one:\n\n${rulesText}\n\n`
    return undefined
  }

  /** Each running chat's standing instructions as a digest, and how to build them as they are now. */
  private readonly chatGuidance = new Map<string, { digest: string; standing: () => string }>()

  /**
   * A chat's standing instructions changed since its session was given them (a setting, a linked chat app, an update
   * of Ramu's wording): the new set, once, marked as replacing the earlier one. Empty when nothing changed. The goal,
   * the person's rules and the memory index are left out: each reaches a running session on its own.
   */
  guidanceUpdate(id: string): string {
    const chat = this.chatGuidance.get(id)
    if (!chat) return ''
    const text = chat.standing()
    const digest = digestOf(text)
    if (digest === chat.digest) return ''
    chat.digest = digest
    return `<ramu-session-guidance>\nRamu's standing instructions for this session changed. Follow these from now on instead of the earlier ones; they are not the user's request:\n${text}\n</ramu-session-guidance>\n\n`
  }

  /** Sessions whose launch instructions carry the goal policy; the others get it with their first goal turn. */
  readonly goalPolicySent = new Set<string>()

  /** Rebuilds the instructions a running session without a system prompt got in its first message. */
  private readonly firstMessageGuidance = new Map<string, (goal: string | null, rules: string | undefined) => string>()
  /** Sessions whose conversation was compacted since they last got those instructions. */
  private readonly guidanceLost = new Set<string>()
  /** The last compaction seen; a late token reading reports the same one again. */
  private readonly lastCompaction = new Map<string, string>()

  /** The settings that shape a running process's tools and instructions; a settings change applies at its next launch. */
  private readonly launchPins = new Map<string, LaunchSettings>()

  /**
   * The instructions a compaction summarized away, for the next message, with the goal and rules as they are now. Null
   * when the session still has them. A slash command must stay first in its message, so it leaves them for the next one.
   */
  restoredGuidance(id: string, text: string, rules: string | undefined): string | null {
    const build = this.firstMessageGuidance.get(id)
    if (!build || !this.guidanceLost.has(id) || text.trimStart().startsWith('/')) return null
    this.guidanceLost.delete(id)
    const goal = this.host.getGoal(id)
    const policy =
      this.host.offersGoals(id) && (this.launchSettings(id).goalMode !== 'manual' || goal)
        ? goalInstructions(
            { ...this.host.goalPreferences(), mode: this.launchSettings(id).goalMode },
            goal,
            this.host.get(id).provider,
          )
        : null
    if (policy) this.goalPolicySent.add(id)
    return guidanceBlock(build(policy, rules))
  }

  launchSettings(id: string): LaunchSettings {
    return this.launchPins.get(id) ?? this.currentSettings(id)
  }

  private currentSettings(id: string): LaunchSettings {
    const prefs = this.host.preferences()
    return {
      asyncQuestions: prefs?.asyncQuestions !== false,
      goalMode: this.host.goalPreferences().mode,
      advisor: !!this.host.advisorStep(id),
      memory: prefs?.memory?.enabled ?? DEFAULT_MEMORY_PREFERENCES.enabled,
      crossThreadRecall: prefs?.intelligence?.crossThreadRecall ?? DEFAULT_INTELLIGENCE_PREFERENCES.crossThreadRecall,
    }
  }

  private get sessions(): ProviderSessions {
    return (this.savedSessions ??= new ProviderSessions(this.db))
  }

  private savedSessions: ProviderSessions | undefined

  /**
   * The MCP connectors and subagent tool a process gets are fixed when it starts. When the person changes them between
   * messages, the idle process is replaced so the next message runs with the new ones. Running tasks defer it.
   */
  async refreshProviderTools(id: string, prompt = '', from?: MessageOrigin): Promise<void> {
    await this.refreshClaudePlugins(id)
    const s = this.host.get(id)
    const claude = this.host.live.has(id)
    if (
      s.parentId ||
      !this.host.preferences() ||
      !(claude || this.host.runners.has(id)) ||
      this.host.hasRunningTasks(id)
    )
      return
    // Servers the person changed in Agent setup are fixed when a runner starts; the next message restarts it on the same
    // session, once no work is running, so the change reaches this thread without a new one.
    const connection = this.connectionFor(s)
    const launched = this.launchServers.get(id)
    const servers =
      (!claude && launched !== undefined && launched !== this.serversNow(s, connection)) ||
      this.host.connectorCalls(id)?.outdated() === true
    // The Subagents setting does the same, and for a runner whether the person has asked for one by now. Claude is asked
    // about each call, so there only the setting matters.
    const subagents = this.launchSubagents.get(id)
    const offered = claude || this.subagentsOffered(s, !!connection?.helper, prompt, from)
    if (!servers && (subagents === undefined || subagents === this.subagentsKey(offered))) return
    this.host.transitioning.add(id)
    try {
      this.halt(id)
      await this.host.draining.get(id)
      this.host.setState(id, 'restored')
    } finally {
      this.host.transitioning.delete(id)
    }
  }

  /** Marks the running Claude Code threads of a login to read its plugins again before their next turn. */
  claudePluginsChanged(accountId: string): void {
    for (const [id, live] of this.host.live)
      if ((this.host.get(id).settings.accountId ?? 'default') === accountId) live.pluginsChanged = true
  }

  /** A turn never waits long for this, nor fails by it: the plugins it had stay loaded and its files stay on disk. */
  private async refreshClaudePlugins(id: string): Promise<void> {
    const live = this.host.live.get(id)
    if (!live?.pluginsChanged) return
    live.pluginsChanged = false
    let timer: NodeJS.Timeout | undefined
    const reload = async () => live.query.reloadPlugins()
    await Promise.race([
      reload().catch((error: unknown) => console.error('Reloading Claude Code plugins:', error)),
      new Promise((resolve) => (timer = setTimeout(resolve, 10_000))),
    ])
    clearTimeout(timer)
  }

  /** Saves the thread's current native session with how much of the thread it has seen, before the thread leaves it. */
  rememberSession(id: string): void {
    const s = this.host.get(id)
    if (s.providerSessionId)
      this.sessions.save(
        id,
        s.provider,
        s.settings.accountId,
        s.providerSessionId,
        this.host.lastSeq(id),
        this.host.context(id)?.max ?? null,
        s.settings.model,
        this.host.context(id)?.used ?? null,
      )
  }

  /**
   * How the thread would reach another login: which native session to resume (a returning provider) and whether the handoff
   * fits it. Nothing changes; the caller decides, then records `info` on the `settings` event.
   */
  planSwitch(
    id: string,
    target: { provider: AgentProvider; accountId?: string; model?: string },
    cause: HandoffCause,
    freshSession = false,
    contextTokens?: number | null,
  ): { resume: string | null; info: HandoffInfo; fits: boolean } {
    const s = this.host.get(id)
    const model = target.model ?? (target.provider === s.provider ? s.settings.model : '')
    const window = contextTokens ?? this.host.modelContextWindow({ ...target, model })
    const saved = freshSession ? null : this.sessions.get(id, target.provider, target.accountId)
    const plan = planHandoff(this.host.outline(id), {
      cause,
      from: s.provider,
      to: target.provider,
      saved: saved && { ...saved, lastSeq: this.host.eventsUpTo(id, saved.lastSeq) },
      model,
      contextTokens: window,
      goal: !this.host.toolConnection() && !s.parentId ? (openGoal(this.host.getGoal(id))?.objective ?? null) : null,
      queued: this.host.queued(id),
    })
    const info = pendingHandoff(plan, cause, s.provider)
    // What waits for the launch names stored events: rows cleared before then would move a position.
    if (info.mode === 'delta' && saved) info.fromSeq = saved.lastSeq + 1
    return { resume: plan.resume, info, fits: !plan.built.overBudget }
  }

  /** Preflight every manual or automatic settings change while the live runner still has its capabilities. */
  planTransition(
    id: string,
    target: AgentSettings,
    cause: HandoffCause,
    contextTokens?: number,
  ): { resume: string | null; info?: HandoffInfo; fits: boolean; copy?: () => void } {
    const s = this.host.get(id)
    // Nothing was done yet, so there is nothing to hand over: the next launch sends the first message as it was.
    if (this.unsent(id, cause === 'limit')) return { resume: null, fits: true }
    const observedWindow = this.host.modelContextWindow(target)
    const window = contextTokens == null ? observedWindow : Math.min(contextTokens, observedWindow ?? Infinity)
    const sameIdentity = sameProviderIdentity(s.settings, target)
    if (!sameIdentity && target.provider !== s.provider) return this.planSwitch(id, target, cause, false, window)
    const adapter = providerAdapter(s.provider)
    const transition = sameIdentity
      ? (this.host.runners.get(id)?.planSettingsTransition?.(target) ?? adapter.selectionTransition)
      : adapter.selectionTransition
    if (transition.type === 'reject') throw new Error(transition.reason)
    const context = this.host.context(id)
    const modelChanged = s.settings.model !== target.model
    // An unknown destination cannot inherit the outgoing model's capacity. A smaller window needs room for native history,
    // instructions and the next turn; if usage is unavailable, use a fresh session when shrinking or changing to an unknown window.
    const fitsNative = modelChanged
      ? window != null && context != null && context.used <= window * 0.75
      : window == null || context == null || context.used <= window * 0.75
    const resumable = transition.type === 'restart-and-resume' && !!s.providerSessionId && fitsNative
    if (resumable && sameIdentity) return { resume: s.providerSessionId!, fits: true }
    // Another login of the same provider resumes a copy of this session when the provider keeps sessions as files, so a
    // long thread moves whole instead of being refused as too large for a handoff.
    const copy = resumable
      ? adapter.copySession?.(
          s.providerSessionId!,
          accountEnvironment(s.provider, s.settings.accountId),
          accountEnvironment(target.provider, target.accountId),
        )
      : null
    if (copy) return { resume: s.providerSessionId!, fits: true, copy }
    if (!sameIdentity) return this.planSwitch(id, target, cause, false, window)
    // A fresh session must never pick the same incompatible saved session back up as a delta.
    return this.planSwitch(id, target, cause, true, window)
  }

  /**
   * The first message of a thread a usage limit stopped before its agent did anything, or null for any other thread.
   * `limited` says the limit was just met, before the transcript records it.
   */
  unsent(id: string, limited = false): UnsentBrief | null {
    // Nearly every thread that worked called a tool, so a long transcript is not read to find that out.
    if (this.host.latestEvent(id, 'tool-use')) return null
    if (!limited && !stoppedByLimit(this.host.eventsOfKinds(id, ['provider-wait', 'settings']))) return null
    return unsentBrief(this.host.eventsOfKinds(id, ['user', ...WORK_KINDS]))
  }

  /**
   * The handoff a launch needs, or null when the provider already has the conversation. A returning provider resumes its own
   * session and gets only what it missed (a delta); one that does not have a session gets the whole conversation. Records what
   * was carried on the `settings` event that asked for it, or on a new one when nothing had (a session lost without a record).
   * 'too-large' means not even the shortest handoff fits beside the message, so nothing is sent. `historyEnd` is how many
   * events came before the message, when it is already recorded: it goes out as the next request, not as history too.
   */
  private carry(
    id: string,
    resume: string | null,
    hasGuidance: boolean,
    request: string,
    attachments: Attachment[],
    historyEnd?: number,
  ): { resume: string | null; built: BuiltHandoff } | 'too-large' | null {
    // A resumed session already has the conversation unless a delta waits for it. Its settings events say so, read by
    // kind, so a long thread is not read whole on every launch.
    if (resume) {
      const waiting = this.host.eventsOfKinds(id, ['settings']).findLast((e) => e.kind === 'settings' && e.handoff)
      const pending = waiting?.kind === 'settings' ? waiting.handoffInfo : undefined
      if (!pending || pending.toSeq !== undefined || pending.mode !== 'delta') return null
    }
    const s = this.host.get(id)
    const recorded = this.host.outline(id)
    const events = historyEnd === undefined ? recorded : recorded.slice(0, historyEnd)
    const at = recorded.findLastIndex((e) => e.kind === 'settings' && e.handoff)
    const marked = at >= 0 ? (recorded[at] as Extract<AgentEvent, { kind: 'settings' }>) : null
    const info = marked?.handoffInfo
    const undelivered = !!info && info.toSeq === undefined
    const delta = !!resume && undelivered && info.mode === 'delta'
    // A launch without a native session needs the conversation however the session was lost, so a path that forgot to say so
    // cannot leave the provider without it.
    const hasHistory = events.some((e) => !e.agentId && (e.kind === 'user' || e.kind === 'text'))
    if (!delta && !(!resume && (marked || hasHistory))) return null
    const cause = undelivered ? info.cause : 'resume-unavailable'
    const saved = this.sessions.get(id, s.provider, s.settings.accountId)
    const sameProvider =
      cause === 'rewind' ||
      cause === 'resume-unavailable' ||
      cause === 'move' ||
      cause === 'fresh' ||
      cause === 'continued'
    const contextTokens =
      (undelivered ? info?.contextWindow : null) ??
      this.host.modelContextWindow(s.settings) ??
      (sameProvider ? this.host.context(id)?.max : null)
    const fromSeq = this.positionOf(id, info?.fromSeq ?? 1)
    const inputTokens = Buffer.byteLength(request, 'utf8') + attachments.length * 8192
    const budgetBytes = handoffRoom(contextTokens, {
      bytes: Buffer.byteLength(request, 'utf8'),
      attachments: attachments.length,
    })
    const common = {
      cause,
      from: undelivered ? info.from : s.provider,
      to: s.provider,
      // Providers that receive session guidance already get the goal there.
      goal: !hasGuidance && !s.parentId ? (openGoal(this.host.getGoal(id))?.objective ?? null) : null,
      queued: this.host.queued(id),
      budgetBytes,
      ...(contextTokens ? { contextWindow: contextTokens } : {}),
    }
    let native = resume
    // A fresh session carries the last exchanges and never an earlier summary; a continued one adds one of its record.
    const full =
      (cause === 'fresh' || cause === 'continued') && undelivered
        ? {
            ...common,
            mode: 'full' as const,
            fromSeq,
            ...(cause === 'continued' ? { seed: this.continuationSeed(id, budgetBytes) } : {}),
          }
        : { ...common, mode: 'full' as const }
    let built = buildHandoff(events, delta ? { ...common, mode: 'delta', fromSeq } : full)
    const fitsNative =
      (saved?.contextUsed ?? 0) + Buffer.byteLength(built.prompt, 'utf8') + inputTokens <=
      (contextTokens ?? DEFAULT_CONTEXT_TOKENS) * 0.75
    if (delta && (built.overBudget || !fitsNative)) {
      native = null
      built = buildHandoff(events, full)
    }
    if (built.overBudget) return 'too-large'
    if (marked && undelivered) {
      const patched = { ...marked, handoffInfo: built.info }
      const seq = this.host
        .rowsOfKinds(id, ['settings'])
        .findLast(({ event }) => event.kind === 'settings' && event.handoff)!.seq
      this.db.prepare(UPDATE_EVENT_SQL).run(JSON.stringify(patched), id, id, seq)
      this.host.emit(id, patched, seq)
    } else
      this.host.record(id, {
        kind: 'settings',
        settings: s.settings,
        reason: 'Conversation carried to a new provider session',
        handoff: true,
        previous: s.settings,
        handoffInfo: built.info,
      })
    return { resume: native, built }
  }

  /** Where stored event `seq` is in `events`, from 1: a handoff counts positions, as recall in the thread itself does. */
  private positionOf(id: string, seq: number): number {
    return this.host.eventsUpTo(id, seq - 1) + 1
  }

  /** Whether moving a session that can go on to `settings` would leave no room for any handoff beside this message. */
  crowdsOutHandoff(id: string, settings: AgentSettings, request: string, attachments: Attachment[]): boolean {
    const s = this.host.get(id)
    if (!s.providerSessionId && !this.host.live.has(id) && !this.host.runners.has(id)) return false
    const budgetBytes = handoffRoom(this.host.modelContextWindow(settings), {
      bytes: Buffer.byteLength(request, 'utf8'),
      attachments: attachments.length,
    })
    if (budgetBytes >= SMALL_HANDOFF_BYTES || !this.planTransition(id, settings, 'switch').info) return false
    return buildHandoff(this.host.outline(id), { from: s.provider, to: settings.provider, budgetBytes }).overBudget
  }

  /** The summary ahead of a continued session's last exchanges, kept to part of the budget so those still fit. */
  private continuationSeed(id: string, budgetBytes: number): string {
    return this.host.continuationSummary(id, Math.floor(Math.min(CONTINUATION_SUMMARY_CHARS, budgetBytes * 0.6)))
  }

  /**
   * Whether a fresh session could take over with this message, asked while the working session is still there to keep.
   * The same room and events as `carry` will use, so what it says holds at the launch that follows.
   */
  canContinueFresh(id: string, fromSeq: number, request: string, attachments: Attachment[]): boolean {
    const s = this.host.get(id)
    const contextTokens = this.host.modelContextWindow(s.settings) ?? this.host.context(id)?.max
    const budgetBytes = handoffRoom(contextTokens, {
      bytes: Buffer.byteLength(request, 'utf8'),
      attachments: attachments.length,
    })
    return !buildHandoff(this.host.outline(id), {
      cause: 'continued',
      from: s.provider,
      to: s.provider,
      fromSeq: this.positionOf(id, fromSeq),
      queued: this.host.queued(id),
      goal: openGoal(this.host.getGoal(id))?.objective ?? null,
      seed: this.continuationSeed(id, budgetBytes),
      budgetBytes,
    }).overBudget
  }

  /** The thread's scratchpad, made now; a host that cannot make it launches without one rather than failing. */
  private scratchpadOf(taskId: string): string | null {
    try {
      return this.host.scratchpad()?.(taskId) ?? null
    } catch (error) {
      console.warn('Making a thread’s scratchpad:', error)
      return null
    }
  }

  /**
   * Makes the thread's missing folder again before a turn whose message is already recorded, and says so in one line.
   * False when the turn does not go on: the thread then says why, or was stopped meanwhile.
   */
  async bringFolderBack(id: string): Promise<boolean> {
    const { taskId, cwd } = this.host.get(id)
    // A process still open from the last turn stays in the folder that is gone, even once another is in its place.
    if (!existsSync(cwd)) this.halt(id)
    this.host.setState(id, 'starting')
    const revision = this.host.revisions.get(id) ?? 0
    const mark = this.host.stopMark(id)?.at
    let failure: unknown = null
    let restored: RestoredWorktree[] = []
    try {
      await this.host.draining.get(id)
      restored = (await this.host.restoreFolder()?.(taskId)) ?? []
      if (!existsSync(cwd)) failure = driveAway(cwd) ? new DriveNotConnected(cwd) : new FolderGone(cwd)
    } catch (error) {
      failure = error
    }
    if (this.host.shutdown()) return false
    if (restored.length) this.host.record(id, { kind: 'worktree-restored', worktrees: restored })
    if (revision !== (this.host.revisions.get(id) ?? 0)) return false
    // Stop while nothing ran yet had no process to end.
    if (mark !== this.host.stopMark(id)?.at) {
      this.host.setState(id, 'stopped')
      return false
    }
    // Only another repository's folder is missing: the thread goes on in its own, and is not held up again for it.
    if (failure && existsSync(cwd)) {
      console.warn('Bringing a thread’s worktree back:', failure)
      this.unrestorable.add(id)
      return true
    }
    if (failure) this.fail(id, failure)
    return !failure
  }

  /** Threads missing a repository's folder, though not the one they work in, that could not be brought back. */
  private readonly unrestorable = new Set<string>()

  /** Whether the folder the thread works in, or that of another repository of it, has to be made again first. */
  folderMissing(id: string): boolean {
    const { cwd, taskId } = this.host.get(id)
    return !existsSync(cwd) || (!this.unrestorable.has(id) && (this.host.worktreeMissing()?.(taskId) ?? false))
  }

  /**
   * `forkAt` forks `resume` as a new provider session ending at that message (Claude Code only), leaving it as it is.
   * `historyEnd` says how many events came before the message when it is already recorded (see `carry`). Throws
   * `MessageTooLarge`, with nothing sent or recorded, when a message still to be recorded cannot go out.
   */
  launch(
    id: string,
    prompt: string,
    resume: string | null,
    recordUser = true,
    attachments: Attachment[] = [],
    from?: MessageOrigin,
    forkAt?: string,
    historyEnd?: number,
  ): void {
    const s = this.host.get(id)
    const unsent = !recordUser && !resume ? this.unsent(id) : null
    if (unsent) {
      const goals = prompt.indexOf('\n\n<ramu-goals>')
      prompt = `${unsent.text}${goals < 0 ? '' : prompt.slice(goals)}`
      attachments = unsent.attachments
    }
    if (this.folderMissing(id)) {
      // Counted before the message, which is recorded now and so is not part of what went before it.
      const before = recordUser ? this.host.eventCount(id) : historyEnd
      if (recordUser) this.host.recordSent(id, prompt, attachments, from)
      void this.bringFolderBack(id).then((back) => {
        if (!back) return
        try {
          this.launch(id, prompt, resume, false, attachments, from, forkAt, before)
        } catch (error) {
          this.fail(id, error)
        }
      })
      return
    }
    // In a chat the words reach the agent as they are, and it starts a thread with that goal.
    const explicitGoal =
      this.host.offersGoals(id) && /^\/goal\s+(\S[\s\S]*)$/.exec(prompt.split('\n\n<ramu-context>')[0]!.trim())
    if (explicitGoal && !unsent) this.host.setGoal(id, explicitGoal[1]!, true)
    // It answers someone who may only ask: the host gives it nothing of the owner's (see askerLimit.ts).
    const asker = answersAsker(this.db, s.taskId)
    if (asker && !ASKER_PROVIDERS.has(s.provider)) {
      if (recordUser) this.host.recordSent(id, prompt, attachments, from)
      this.fail(id, new Error(ASKER_PROVIDER_REFUSED))
      return
    }
    const connection = this.connectionFor(s)
    // The thread's own scratch folder, told to its agent and writable in every access mode. Helpers and read-only
    // threads write nothing of their own.
    const scratchpad =
      !s.parentId && !connection?.helper && !isReadOnlyThread(this.db, s.taskId) ? this.scratchpadOf(s.taskId) : null
    const scope = scratchpad ? { ...s, additionalDirs: [...s.additionalDirs, scratchpad] } : s
    // Enabled Always rules are required: a launch that cannot hand them over stops with the reason, never drops them.
    let rulesText: string | undefined
    try {
      rulesText = asker ? undefined : this.host.rulesInstructions()?.(s)
      if (rulesText && !connection)
        throw new Error(
          'Your enabled rules cannot be delivered to this runtime. Turn them off in Settings → Permissions to continue without them.',
        )
    } catch (e) {
      if (recordUser) this.host.recordSent(id, prompt, attachments, from)
      this.fail(id, e)
      return
    }
    const rulesUpdate = this.rulesUpdate(id, s.provider, rulesText, !!resume)
    // Claude Code and Codex are given their instructions again with each process; the others only on their first message.
    const instructionsUpdate =
      !s.parentId && isInAppChat(this.db, s.taskId)
        ? noteInstructions(this.db, s.taskId, !!resume && s.provider !== 'claude-code' && s.provider !== 'codex')
        : ''
    // The conversation reaches a provider session that has not seen it: a switch, a lost session, a rewind.
    const carried = unsent ? null : this.carry(id, resume, !!connection, prompt, attachments, historyEnd)
    if (carried === 'too-large') {
      if (recordUser) throw new MessageTooLarge(s.provider)
      this.fail(id, new MessageTooLarge(s.provider))
      return
    }
    // A delta that did not fit has no native session to resume: null means a fresh one, not "keep the old id".
    if (carried) resume = carried.resume
    this.host.clearContext(id)
    // With automatic goals off and no goal yet, the policy waits until /goal starts one.
    const pins = this.currentSettings(id)
    if (connection) this.launchPins.set(id, pins)
    const goalPolicy =
      !asker && this.host.offersGoals(id) && (pins.goalMode !== 'manual' || this.host.getGoal(id))
        ? goalInstructions({ ...this.host.goalPreferences(), mode: pins.goalMode }, this.host.getGoal(id), s.provider)
        : null
    if (connection && goalPolicy) this.goalPolicySent.add(id)
    else this.goalPolicySent.delete(id)
    this.firstMessageGuidance.delete(id)
    this.guidanceLost.delete(id)
    this.lastCompaction.delete(id)
    const renamedFolders = connection && renamedFoldersNote(this.db, [s.cwd, ...s.covers], s.createdAt)
    if (connection?.helper) {
      const noCredits = this.host.preferences()?.removeAgentCredits !== false
      // A helper works for its thread, so the instructions that thread follows are its rules too.
      const own = (rules: string | undefined) =>
        [rules, renamedFolders, instructionsBlock(this.db, s.taskId)].filter(Boolean).join('\n\n') || undefined
      connection.instructions = helperGuidance({ rules: own(rulesText), noCredits })
      if (s.provider !== 'codex' && s.provider !== 'claude-code')
        this.firstMessageGuidance.set(id, (_goal, rules) => helperGuidance({ rules: own(rules), noCredits }))
    } else if (connection && !asker) {
      const sectionsNow = (pins: LaunchSettings, goal: string | null, rules: string | undefined): GuidanceSections => ({
        questions: !usesRamuQuestionTools(pins.asyncQuestions, s)
          ? 'native'
          : pins.asyncQuestions
            ? 'async'
            : 'blocking',
        backgroundWait: tracksBackgroundCommands(s),
        advisor: pins.advisor,
        secrets: !s.parentId,
        pullRequests: !s.parentId && this.host.deliversWatchedChecks(id),
        // A chat has no work of its own to mark done.
        done: !s.parentId && !isConversationThread(this.db, s.taskId),
        goal,
        finishedWork:
          s.parentId || isReadOnlyThread(this.db, s.taskId) ? undefined : this.host.finishedWorkInstructions()?.(s),
        memory: this.host.memoryInstructions()?.(s),
        toolSearch: usesRamuToolSearch(this.host.preferences()?.intelligence?.toolSearch !== false, s),
        nativeToolSearch: nativeToolSearch(s),
        learning: this.host.learningInstructions()?.(s),
        rules,
        browser: connection.browserInstructions,
        noCredits: this.host.preferences()?.removeAgentCredits !== false,
        chores: !s.parentId && isChoreThread(this.db, s.taskId),
        ...(scratchpad ? { scratchpad } : {}),
        ...(renamedFolders ? { renamedFolders } : {}),
        inAppChat: !s.parentId && isInAppChat(this.db, s.taskId),
        chatApp: !s.parentId && isConversationThread(this.db, s.taskId) && !isInAppChat(this.db, s.taskId),
        chatInstructions: instructionsBlock(this.db, s.taskId),
        subagents: this.host.preferences()?.subagents ?? 'auto',
        orchestration:
          !s.parentId && !isReadOnlyThread(this.db, s.taskId) && this.host.preferences()?.threadsStartThreads !== false,
      })
      const sections = sectionsNow(pins, goalPolicy, rulesText)
      if (sections.finishedWork) this.finishedWorkTold.set(id, sections.finishedWork)
      else this.finishedWorkTold.delete(id)
      connection.instructions = sessionGuidance(sections)
      // A chat lives for weeks in one session: what it was told to do is compared at each message (see guidanceUpdate).
      if (!s.parentId && isConversationThread(this.db, s.taskId)) {
        const standing = () => {
          // A running session is told here (see guidanceUpdate), so a later launch does not tell it again.
          if (isInAppChat(this.db, s.taskId)) noteInstructions(this.db, s.taskId, false)
          return standingGuidance(sectionsNow(this.currentSettings(id), null, undefined))
        }
        this.chatGuidance.set(id, { digest: digestOf(standing()), standing })
      } else this.chatGuidance.delete(id)
      if (s.provider !== 'codex' && s.provider !== 'claude-code')
        this.firstMessageGuidance.set(id, (goal, rules) => sessionGuidance({ ...sections, goal, rules }))
    }
    if (connection && s.provider === 'claude-code' && usesRamuQuestionTools(pins.asyncQuestions, s))
      connection.replaceQuestions = true
    const asked = explicitGoal ? prompt.replace(/^\s*\/goal\s+/, 'Work toward this Ramu goal: ') : prompt
    // A slash command keeps its message to itself, so the note waits for the next one.
    const note = !asker && !s.parentId && !asked.trimStart().startsWith('/') ? this.host.turnNote()?.(s) : null
    const waiting = this.host.waitingNote(id, asked)
    waiting?.told()
    const request = [asked, note, waiting?.note].filter(Boolean).join('\n\n')
    const actualPrompt = `${instructionsUpdate}${rulesUpdate ?? ''}${carried ? `${carried.built.prompt}\n\nNext request: ${request}` : request}`
    const deltaResume = carried?.built.info.mode === 'delta' && !!carried.resume
    const readOnly = isReadOnlyThread(this.db, s.taskId)
    // Only an agent that is asked to save skills is reminded of it.
    const loadsLearned = readOnly || asker || s.parentId || connection?.helper ? undefined : this.host.loadsLearned()
    const reminder = loadsLearned && new SkillReminder(loadsLearned)
    if (this.host.usesRunner(s.provider)) {
      let runner: AgentRunner
      const remind =
        reminder &&
        watchForReminder(reminder, (message) => {
          // Cursor may turn it into a turn of its own, and an agent that is cancelled for it would lose its place.
          if (s.provider === 'cursor' || runner.steerInterrupts || this.host.get(id).state !== 'running') return
          void runner.steer(message).catch(() => {})
        })
      const queue = readOnly ? undefined : this.host.commandQueue()
      const gate = queue
        ? commandGate(
            queue,
            { taskId: s.taskId, sessionId: id },
            (command) => this.host.heavyKind({ command, taskId: s.taskId, root: s.cwd }),
            () => this.host.deliversWatchedChecks(id),
          )
        : undefined
      try {
        runner = this.host.runnerFactory(s.provider)(
          scope,
          s.settings,
          (event, limit) => {
            if (this.host.runners.get(id) !== runner) return
            remind?.(event)
            if (event.kind === 'tool-result' && !event.running) {
              gate?.ended(event.toolUseId)
              this.host.subagentGate()?.ended(event.toolUseId)
            }
            if (event.kind === 'usage') {
              this.host.usage()?.update(event.readings)
              return
            }
            if (event.kind === 'title') {
              if (!s.parentId) this.host.providerTitle()?.(id, event.title)
              return
            }
            if (event.kind === 'context') {
              this.host.setContext(id, event.used, event.max)
              return
            }
            if (event.kind === 'compaction' && event.state === 'completed' && !event.agentId) {
              if (!event.compactionId || this.lastCompaction.get(id) !== event.compactionId) this.guidanceLost.add(id)
              if (event.compactionId) this.lastCompaction.set(id, event.compactionId)
            }
            if (event.kind === 'init')
              this.db
                .prepare('UPDATE agent_sessions SET provider_session_id = ? WHERE id = ?')
                .run(event.providerSessionId, id)
            if (event.kind === 'state')
              this.host.setState(
                id,
                event.state === 'running' && this.host.hasBlockingQuestions(id) ? 'needs-input' : event.state,
              )
            else if (event.kind === 'agent') {
              const { kind: _, at: __, ...task } = event
              if (this.host.task(id, task.agentId)?.status !== 'stopped') this.host.updateTask(id, task.agentId, task)
            } else if (event.kind === 'result') {
              // The model and login this runner was started with, so cost is counted against what the turn ran on.
              const { result, state } = this.host.turnResult(id, {
                ...event,
                ...(s.settings.model ? { model: s.settings.model } : {}),
                accountId: s.settings.accountId ?? 'default',
              })
              this.host.record(id, result)
              if (limit && state === 'failed') void this.host.fallback(id, limit === 'low' ? 'low' : 'high')
              else if (!(
                state === 'failed' &&
                event.isError &&
                isConnectionError(event.text) &&
                this.host.waitForGoalProvider(id, undefined, 'network')
              ))
                this.host.setState(id, state)
            } else this.host.record(id, event.kind === 'init' ? { ...event, provider: s.provider } : event)
          },
          readOnly,
        )
        if (connection) runner.setTools?.(connection)
        if (gate) runner.setCommandGate?.(gate)
        // Until the agent says it judges these calls itself, Ramu's own rule stands.
        const connectorCalls = this.host.connectorCalls(id)
        connectorCalls?.setReviewed(false)
        connectorCalls?.launched()
        if (connectorCalls) runner.setConnectorCalls?.(connectorCalls)
        const subagents = this.host.subagentGate()
        const offered = this.subagentsOffered(s, !!connection?.helper, prompt, from)
        runner.setSubagents?.({
          offered,
          single: !!subagents?.short(s.settings),
          admit: (callId, many) =>
            subagents?.admit({
              taskId: s.taskId,
              sessionId: id,
              settings: s.settings,
              many,
              ...(callId ? { callId } : {}),
            })?.reason ?? null,
        })
        this.launchSubagents.set(id, this.subagentsKey(offered))
        runner.goal?.onReport((report) => {
          if (this.host.runners.get(id) === runner) this.host.nativeReport(id, runner, report)
        })
        if (runner.setTerminals && providerAdapter(s.provider).native?.terminals) {
          const terminals = acpTerminalHostFor({ taskId: s.taskId, sessionId: id, repoId: null, cwd: s.cwd })
          if (terminals) runner.setTerminals(terminals)
        }
        this.launchServers.set(id, this.serversNow(s, connection))
        this.host.runners.set(id, runner)
        const before = recordUser ? this.host.eventCount(id) : historyEnd
        if (recordUser) this.host.recordSent(id, prompt, attachments, from)
        this.host.setState(id, 'starting')
        void (async () => {
          // The main-thread boundary: a proven incompatible runtime fails here with its fix and the draft stays queued.
          if (launchCompatibility.applies(s.provider) && process.env.RAMU_FAKE_AGENT !== '1')
            await launchCompatibility.assertLaunchable(s.provider)
          if (this.host.runners.get(id) === runner)
            await asProcessOwner(id, () =>
              runner!.start(
                s.provider === 'codex' || s.provider === 'claude-code' || !connection?.instructions
                  ? actualPrompt
                  : `${guidanceBlock(connection.instructions)}${actualPrompt}`,
                resume,
                attachments,
              ),
            )
        })().catch(async (e) => {
          if (this.host.runners.get(id) !== runner) return
          this.halt(id)
          // A runtime that cannot continue its saved session still gets the whole conversation, as when switching providers.
          // A returning provider's session is the one a delta resumes, so any start failure there gets the same fallback.
          // A blocked launch never retries as a lost session: it would only fail the same way.
          if (
            !(e instanceof ProviderIncompatibleError) &&
            !(e instanceof SessionInUse) &&
            (e instanceof ResumeUnavailable || deltaResume) &&
            resume &&
            !this.host.shutdown()
          ) {
            await this.host.draining.get(id)
            this.db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ?').run(id)
            this.sessions.forget(id, s.provider, s.settings.accountId)
            this.host.record(id, {
              kind: 'settings',
              settings: s.settings,
              reason: `${providerName(s.provider)} could not resume its saved session — continuing from the conversation`,
              handoff: true,
              previous: s.settings,
              handoffInfo: { cause: 'resume-unavailable', mode: 'full', from: s.provider, fromSeq: 1 },
            })
            this.launch(id, prompt, null, false, attachments, undefined, undefined, before)
            return
          }
          this.fail(id, e)
        })
      } catch (e) {
        this.fail(id, e)
      }
      return
    }
    const input = new InputQueue(asker ? withoutMentions : undefined)
    const abort = new AbortController()
    const pending = new Map<string, PendingRequest>()
    // Claude's classifier judges every call in Auto, these included, before it would ask here.
    const connectorCalls = this.host.connectorCalls(id)
    connectorCalls?.setReviewed(s.settings.access === 'auto' && !readOnly)
    connectorCalls?.launched()
    const canUseTool = createCanUseTool({
      settings: s.settings,
      pending,
      record: (event) => this.host.record(id, event),
      setState: (state) => this.host.setState(id, state),
      ...(connection ? { ownServers: connection } : {}),
      readOnly,
      cwd: s.cwd,
      projectRoots: () => projectRoots(this.db),
      savedOutput: (path) => toolOutputFiles().holds(s.taskId, path),
      ...(scratchpad ? { scratchpad } : {}),
      ...(connectorCalls ? { escalate: connectorCalls.escalate } : {}),
    })
    const saved = toolOutputHooks((label, text) => toolOutputFiles().save(s.taskId, label, text))
    const folder = asker && !s.parentId ? this.scratchpadOf(s.taskId) : null
    const judge = askerJudge(
      (path) => readable(path, this.sentFiles(id), (output) => toolOutputFiles().holds(s.taskId, output), folder),
      (path, content) => writable(path, content, folder),
    )
    const subagents = this.host.subagentGate()
    const subagentsOff = !connection?.helper && this.host.preferences()?.subagents === 'off'
    const askerOptions: Options | null = asker
      ? {
          ...claudeAskerOptions({
            session: s,
            connection,
            abort,
            canUseTool: askerCanUseTool(judge),
            resume,
            preferences: this.host.preferencesSource(),
            hooks: claudeHooks(saved, askerHooks(judge)),
            folder,
          }),
          spawnClaudeCodeProcess: claudeSpawn(id),
        }
      : null
    const options: Options = askerOptions ?? {
      ...claudeLaunchOptions({
        session: scope,
        connection,
        advisorModel: this.host.claudeAdvisorModel(id),
        abort,
        canUseTool,
        resume,
        forkAt,
        preferences: this.host.preferencesSource(),
        longCache: !connection?.helper && this.host.waitsOnOthers(s.taskId),
        hooks: claudeHooks(
          saved,
          readOnly ? readOnlyBashHooks() : undefined,
          ciWaitHooks(() => this.host.deliversWatchedChecks(id)),
          ramuFileHooks(s),
          scratchpad
            ? scratchpadCapHooks(scratchpad, () => this.host.scratchpadFull()?.(s.taskId) ?? Promise.resolve(null))
            : undefined,
          connection && !connection.helper ? subagentCheckHooks() : undefined,
          reminder && skillReminderHooks(reminder),
          subagents && !connection?.helper
            ? subagentHooks(subagents, { taskId: s.taskId, sessionId: id }, () => this.host.get(id).settings)
            : undefined,
          !readOnly && this.host.commandQueue()
            ? heavyCommandHooks(this.host.commandQueue()!, { taskId: s.taskId, sessionId: id }, (command, cwd) =>
                this.host.heavyKind({ command, taskId: s.taskId, root: s.cwd, ...(cwd ? { cwd } : {}) }),
              )
            : undefined,
        ),
      }),
      spawnClaudeCodeProcess: claudeSpawn(id),
      ...(readOnly || connection?.helper || subagentsOff
        ? {
            disallowedTools: [
              ...(readOnly ? READ_ONLY_DENIED : []),
              ...(readOnly || connection?.replaceQuestions ? ['AskUserQuestion'] : []),
              ...(connection?.helper ? HELPER_DENIED : []),
              ...(subagentsOff ? SUBAGENT_TOOLS : []),
            ],
          }
        : {}),
    }
    // A helper's first launch takes the parked Claude Code process when one matches, and parks one for the next helper.
    const helper = !!connection?.helper && !resume
    const spare = helper ? this.spares.take('claude-code', spareKey(options)) : null
    const claimed = spare ? claimSpare(spare, input, options) : null
    const query = claimed?.query ?? this.host.providerQuery({ prompt: input, options })
    this.host.live.set(id, { query, input, abort, pending })
    this.launchSubagents.set(id, this.subagentsKey(true))
    if (recordUser) this.host.recordSent(id, prompt, attachments, from)
    const held = connection?.helper ? [] : this.host.takeHeldClaudeTokens()
    if (held.length) this.host.record(id, { kind: 'claude-token-held', names: held })
    if (claimed)
      claimed.ready.then(
        () => {
          if (this.host.live.get(id)?.query === query) input.push(actualPrompt, attachments)
        },
        () => {
          if (this.host.live.get(id)?.query !== query) return
          // The spare refused the claim or died before the request reached it: the same launch starts cold.
          spare!.close()
          const coldInput = new InputQueue()
          const cold = this.host.providerQuery({ prompt: coldInput, options })
          this.host.live.set(id, { query: cold, input: coldInput, abort, pending })
          coldInput.push(actualPrompt, attachments)
          this.host.live.get(id)!.done = this.host.pump(id, cold)
          this.host.refreshContext(id, cold)
        },
      )
    else input.push(actualPrompt, attachments)
    this.host.setState(id, resume ? 'running' : 'starting')
    this.host.live.get(id)!.done = this.host.pump(id, query)
    this.host.refreshContext(id, query)
    this.host.usageReader.refresh(query, s.settings.accountId ?? 'default')
    if (helper) this.warmHelper(options)
  }

  /** Where the files that came with a thread's messages are kept. */
  private sentFiles(id: string): string[] {
    return this.host
      .eventsOfKinds(id, ['user'])
      .flatMap((event) => (event.kind === 'user' ? (event.attachments ?? []).map((file) => file.path) : []))
  }

  /** Parked Claude Code processes for helpers: at most one, bounded by idle time, memory and the person's setting. */
  private readonly spares = new WarmSpares<ClaudeSpare>({
    enabled: () => !!this.host.providerPrewarm() && this.host.preferences()?.warmHelpers !== false,
  })

  /** Starts a Claude Code process shaped like this helper's launch, parked for the next helper. */
  private warmHelper(options: Options): void {
    const prewarm = this.host.providerPrewarm()
    if (!prewarm) return
    void this.spares.fill('claude-code', spareKey(options), async () => {
      // A parked process belongs to no thread yet; the helper that claims it stops it by closing its query.
      const shaped = spareOptions(options, claudeSpawn(`helper-spare:${randomUUID()}`))
      const parked = await prewarm(shaped.options)
      return { process: parked, bind: shaped.bind, close: () => parked.close() }
    })
  }

  /** The service is stopping: parked helper processes go and none is parked again. */
  releaseSpares(): void {
    this.spares.close()
  }

  /**
   * Closes a session's provider process. It says nothing about the turn: Ramu also does this to restart one (a settings
   * or account change, a limit, new tools), so the caller sets the state that follows.
   */
  halt(id: string): void {
    this.host.cancelWaiters(id)
    const events = this.host.requestEvents(id)
    const outcomes = requestOutcomes(events)
    // Runner callbacks are ignored after detaching it below. Persist cancellation here so its prompts cannot survive it.
    for (const event of events)
      if (
        (event.kind === 'permission-request' ||
          event.kind === 'elicitation' ||
          (event.kind === 'question' && event.responseMode !== 'message')) &&
        (!event.requestSource || event.requestSource.sessionId === id) &&
        !outcomes.has(event.requestId) &&
        !this.host.holdsDetached(event.requestId)
      ) {
        this.host.record(id, { kind: 'request-resolved', requestId: event.requestId, outcome: 'cancelled' })
        outcomes.set(event.requestId, 'cancelled')
      }
    const codex = this.host.runners.get(id)
    this.launchPins.delete(id)
    this.host.subagentGate()?.left(this.host.get(id).taskId)
    if (codex || this.host.live.has(id)) this.host.settleTasks(id)
    if (codex) {
      // A goal this process's own loop was driving is cleared at the provider before it stops, so no copy runs on.
      const goalCleared = this.host.processEnding(id, codex)
      this.host.runners.delete(id)
      this.host.trackDrain(
        id,
        goalCleared.then(() => codex.stop()),
      )
    }
    const live = this.host.live.get(id)
    if (!live) return
    for (const [requestId, p] of live.pending) {
      p.resolve({ behavior: 'deny', message: 'The turn ended before this was answered.', interrupt: true })
      if (!outcomes.has(requestId)) this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'cancelled' })
    }
    live.pending.clear()
    live.input.close()
    live.abort.abort()
    live.query.close?.()
    this.host.trackDrain(id, live.done ?? Promise.resolve())
    this.host.live.delete(id)
  }

  stop(id: string): void {
    // A live provider process can remain attached after its turn finishes. Closing that process is cleanup,
    // not an interrupted turn, including during application shutdown.
    const interrupted =
      ['starting', 'running', 'needs-input'].includes(this.host.get(id).state) ||
      this.host.isRecoveryPending(id) ||
      this.host.transitioning.has(id) ||
      this.host.hasRunningTasks(id)
    if (!this.host.shutdown()) this.host.clearProviderWait(id)
    const goal = this.host.shutdown() ? null : this.host.getGoal(id)
    // A goal closed with its done thread stays as it was closed.
    if (goal && goal.status !== 'completed' && !goal.closed) this.host.controlGoal(id, 'pause')
    if (!this.host.shutdown() && this.host.isRecoveryPending(id)) {
      this.db.prepare('DELETE FROM agent_recovery WHERE session_id = ?').run(id)
      this.host.setState(id, 'stopped')
    }
    // Bumped so work that began before the stop, such as a fallback in progress, sees it is stale.
    this.host.revisions.set(id, (this.host.revisions.get(id) ?? 0) + 1)
    // A Stop holds what is queued. The service going down is not one: held then, an idle thread's waiting reports
    // would stay held after the restart until the person sent something.
    if (!this.host.shutdown()) {
      if (interrupted || (this.host.queued(id).length && !this.host.queuePaused(id)))
        this.host.markStop(id, { at: Date.now() })
      this.host.pauseQueue(id)
    }
    this.halt(id)
    // A turn the service's shutdown cuts off was not stopped by anyone: its state stays for the next start to read.
    if (interrupted && !this.host.shutdown() && !['failed', 'stopped'].includes(this.host.get(id).state))
      this.host.setState(id, 'stopped')
  }

  async stopAndWait(id: string): Promise<void> {
    this.stop(id)
    await this.host.draining.get(id)
    await this.host.finalizing.get(id)
    // Steering has a batching delay and may still inspect the session after its runner stops.
    // Keep the database available until that pending dispatch has finished too.
    while (this.host.steering.has(id)) await new Promise((resolve) => setTimeout(resolve, 5))
  }

  /** `held` stops the turn for a paused chat: nothing is marked as the person stopping the work, so Resume goes on. */
  async interrupt(id: string, { held = false } = {}): Promise<void> {
    this.host.requestStop(id)
    if (held) {
      this.host.markStop(id, { at: 0, resumed: true })
      this.host.stopAwaiting(id)
      if (this.host.runners.has(id)) await this.host.runners.get(id)!.interrupt()
      else await this.host.live.get(id)?.query.interrupt()
      return
    }
    this.host.clearProviderWait(id)
    const goal = this.host.getGoal(id)
    // A stop before the agent said or did anything is not the person pausing the work: the goal waits as blocked, so
    // the next message starts the brief again rather than meeting a goal only Resume reopens.
    if (goal?.status === 'active' && !startedWork(this.db, id))
      this.host.saveGoal(id, { ...goal, status: 'blocked', reason: NOT_STARTED, updatedAt: Date.now() })
    else if (goal && goal.status !== 'completed' && !goal.closed) this.host.controlGoal(id, 'pause')
    this.host.markStop(id, { at: Date.now() })
    this.host.pauseQueue(id)
    this.host.stopAwaiting(id)
    if (this.host.runners.has(id)) await this.host.runners.get(id)!.interrupt()
    else await this.host.live.get(id)?.query.interrupt()
  }

  fail(id: string, error: unknown): void {
    // Stopped by the service shutting down (its SIGTERM reaches the provider too): not the provider's failure. The run
    // keeps its state, so restart recovery resumes it and its goal stays active.
    if (this.host.shutdown()) return
    this.host.record(id, { kind: 'error', message: errorMessage(error) })
    // A confident limit match holds the chat at the limit; a low-confidence one gets a single quiet retry first.
    const limit = classifyLimit(error, { channel: 'error' })
    if (limit && limit.confidence === 'low' && this.host.retryQuietly(id)) return
    if (limit && this.host.waitForGoalProvider(id)) return
    // A dropped connection is not the work failing: the turn waits and is tried again, so a goal or routine running
    // overnight survives a network drop or the Mac waking with its connections gone.
    if (!limit && isConnectionError(error) && this.host.waitForGoalProvider(id, undefined, 'network')) return
    const goal = this.host.getGoal(id)
    if (goal?.status === 'active')
      this.host.saveGoal(id, { ...goal, status: 'blocked', reason: errorMessage(error), updatedAt: Date.now() })
    this.host.setState(id, 'failed')
  }
}

const digestOf = (text: string) => createHash('sha256').update(text).digest('hex')
