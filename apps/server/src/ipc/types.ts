import type { z } from 'zod'
import type { FileContext, SkillInfo, AppPreferences, ModelPreferences } from '@ramu/shared/types'
import type { AdministerBlock } from '@ramu/shared/devicePermissions'
import type { InstallReport } from '../background/hostUpdate'
import type { InstalledApp } from '@ramu/shared/updates'
import type { NeedsYouNotices } from '../background/notices'
import type { ActivityService } from '../background/activity'
import type { LearningService } from '../memory/learning'
import type { ProviderService } from '../providers/providers'
import type { KeepAwakeService } from '../background/keepAwake'
import type { AppUpdateService } from '../background/appUpdates'
import type { UsageService } from '../providers/usage'
import type { AccountUsage } from '../providers/accountUsage'
import type { ProviderEnvironmentStore } from '../providers/environmentStore'
import type { ForgeAccountStore } from '../workspace/forgeAccounts'
import type { BitbucketCredentials } from '../workspace/forge/bitbucketCredentials'
import type { AzureCredentials } from '../workspace/forge/azureCredentials'
import type { GitlabCredentials } from '../workspace/forge/gitlabCredentials'
import type { AttachmentStore } from '../attachments'
import type { HostFolders } from '../remote/hostFolders'
import type { AgentService } from '../agent'
import type { TerminalService } from '../workspace/pty'
import type { Workspace } from '../workspace/workspace'
import type { RoutineService } from '../background/routines'
import type { PullRequestWatchService } from '../background/pullRequestWatches'
import type { ReviewService } from '../review/reviews'
import type { MemoryService } from '../memory/memory'
import type { RuleStore } from '../rules/rules'
import type { RuleFiles } from '../rules/ruleFiles'
import type { KeyedLock } from './keyedLock'
import type { FileWatchers } from './watchers'

export interface Services {
  computer?: import('../computer/service').ComputerService
  /** Threads' own test devices: the same sessions as computers', kept apart from them. */
  testDeviceScreens?: import('../computer/service').ComputerService
  computerVideo?: import('../computer/rtc').RtcViewers
  /** Keeps Ramu's own copy of Open Computer Use current. */
  computerUpdates?: import('../computer/ocuUpdates').OcuUpdates
  /** Keeps Ramu's own Simlock and agent-device current. */
  simlockUpdates?: import('../testDevice/simlockUpdate').SimlockUpdates
  hostBrowser?: import('../browser/hostBrowser').HostBrowser
  browser?: import('../browser/desktopBroker').DesktopBrowserBroker
  getMcpConnector?: () => import('../connectors/mcp/service').McpConnectorService
  /** The managed servers a session's agent also loads itself, and the ones it is not given a second copy of. */
  mcpDuplicates?: (session: import('@ramu/shared/types').AgentSessionInfo) => {
    duplicates: ReadonlySet<string>
    hidden: string[]
  }
  /** The chat app a thread answers and whether it answers the owner, which decides the MCP servers it gets. */
  threadChatApp?: (taskId: string) => { id: string; owner: boolean } | null
  /** Ramu's built-in connectors: Jira, Linear, Google and Microsoft, with their keys and sign-ins. */
  connectors?: import('../connectors/service').ConnectorService
  /** Work, personal and client identities, and which one each project acts as. */
  identities?: import('../identities/service').IdentityService
  /** The optional Ramu account: sign-in, sealed settings backups and Your hosts. */
  account?: import('../account/service').AccountService
  threadTitles?: import('../agent/threadTitles').ThreadTitles
  interactive?: import('../interactive/store').InteractiveStore
  pages?: import('../interactive/pages').PageStore
  /** PDF and Word files made from a version and kept with it. */
  artifactExports?: import('../interactive/exports').ArtifactExports
  pageAi?: import('../interactive/pageAi').PageAi
  /** Sends a page's notification to paired phones and this host's desktop. */
  notifyPage?: (page: import('@ramu/shared/artifacts').ArtifactInfo, title: string, body: string) => void
  /** Pages opened to people without Ramu, each on its own listener and tunnel. */
  publicPages?: import('../interactive/publicPages').PublicPages
  publicPageTunnel?: () => import('@ramu/shared/types').TunnelChoice
  diagnostics?: import('../background/diagnostics').LocalDiagnostics
  /** Report a problem and the crashes apps catch, with the diagnostics of their moment. */
  problems?: import('../background/problems').ProblemLog
  /** Anonymous, opt-in usage sharing. */
  telemetry?: import('../background/telemetry').TelemetryService
  externalSkills?: import('../memory/externalSkills').ExternalSkills
  /** What agents did by themselves under the autonomy policy's Undo tier. */
  autonomyActivity?: import('../agent/autonomyActivity').AutonomyActivity
  workspace: Workspace
  terminals: TerminalService
  resources?: import('../background/resources').ResourceService
  /** What Ramu holds on the host's disk, and Free up space. */
  storage?: import('../background/storage').StorageService
  /** Turns nobody started just now, waiting for room while the host is under pressure. */
  admission?: import('../background/admission').AdmissionQueue
  /** Agents' heavy commands (installs, test suites, builds) waiting for room on the host. */
  commandQueue?: import('../background/commandQueue').CommandQueue
  /** Suspends heavy commands while the host stays under pressure; absent where a process tree cannot be suspended. */
  pauser?: import('../background/pressurePause').PressurePauser | null
  servers?: import('../background/servers').ServerService
  testDevices?: import('../testDevice/testDevices').TestDevices
  recordings?: import('../recording/recorder').Recordings
  agents: AgentService
  /** Follow-ups sent under a device's own request id, each queued once. */
  submittedRequests?: import('../agent/submittedRequests').SubmittedRequests
  routines: RoutineService
  /** Standby copies, takeovers and moves of routines between linked hosts. */
  linkedThreads?: Pick<import('../background/linkedThreads').LinkedThreads, 'hint'>
  routineFailover?: import('../background/routineFailover').RoutineFailover
  /** Threads' checkpoints, and other hosts' threads this host can continue from theirs. */
  threadCheckpoints?: import('../background/threadCheckpoints').ThreadCheckpoints
  /** Routines started by connected services' events, and which of those this host can watch. */
  connectorTriggers?: import('../background/connectorTriggers').ConnectorTriggers
  pullRequestWatches?: PullRequestWatchService
  conflictWork?: import('../background/pullRequestWork').PullRequestWork
  /** Who works on a pull request's failing checks, or on something else that holds its merge. */
  fixWork?: import('../background/pullRequestWork').PullRequestWork
  /** Signed plugins from Ramu's index, and folders linked while building one. */
  plugins?: import('../plugins/service').PluginService
  /** The durable ids of the hosts this one is linked to. */
  linkedHosts?: () => string[]
  /** Chat apps linked to this host, each conversation with a thread of its own. */
  channels?: import('../connectors/channels/service').ChannelService
  /** Voice notes from chat apps as text, on this host. */
  voiceNotes?: import('../voice/voiceNotes').VoiceNotes
  /** The MCP servers a person who can ask in a chat app can be given. */
  personServers?: () => import('@ramu/shared/personTools').PersonServerChoice[]
  /** The person's chats with Ramu inside the app (Chat in Ramu). */
  inAppChat?: import('../connectors/channels/inAppChat').InAppChat
  /** A chat's standing instructions. */
  chatInstructions?: import('../workspace/chatInstructions').ChatInstructionsService
  /** The repositories and folders a chat works with. */
  chatContext?: import('../workspace/chatContext').ChatContextService
  /** Pause and Resume of chats. */
  chatPause?: import('../background/chatPause').ChatPause
  /** Clear chat and `/clear`. */
  threadClear?: import('../background/threadClear').ThreadClear
  /** Clears old tool details and old chat messages in the cleanup sweep. */
  historyTrim?: import('../agent/historyTrim').HistoryTrim
  livePullRequests?: import('../background/livePullRequests').LivePullRequests
  pullRequestIndex?: import('../background/pullRequestIndex').PullRequestIndex
  /** What a thread's lifecycle state needs from Git and its transcript: checks seen passing, work on the remote. */
  lifecycleFacts?: import('../background/lifecycleFacts').LifecycleFactsService
  /** Work → Issues: every connected tracker's issues in one list. */
  issues?: import('../background/issueIndex').IssueIndex
  pullRequestDrafts?: import('../background/pullRequestDrafts').PullRequestDrafts
  pullRequestWrites?: import('../background/pullRequestWrites').PullRequestWrites
  mergeWaits?: import('../background/mergeWaits').MergeWaits
  checksReruns?: import('../background/checksReruns').ChecksReruns
  settingsChanges?: import('../settings/settingsChanges').SettingsChanges
  /** Tools suggested in threads from what they do. */
  toolSuggestions?: import('../toolSuggestions').ToolSuggestions
  learning?: LearningService
  memory?: MemoryService
  threads?: import('../background/threads').ThreadService
  /** Fork from here on a reply, and Merge back from the fork. */
  threadForks?: import('../background/threadForks').ThreadForks
  /** Threads agents here started on linked hosts. */
  remoteThreads?: import('../background/remoteThreads').RemoteThreads
  /** Requests across projects that a thread split into parts. */
  workSplits?: import('../background/workSplits').WorkSplits
  rules?: RuleStore
  /** Claude Code's copies of path rules; synced whenever rules or a project's repositories change. */
  ruleFiles?: RuleFiles
  reviews: ReviewService
  notices?: NeedsYouNotices
}
export interface RuntimeHost {
  browserDevice?(): string | undefined
  browserGrantEligible?(deviceId: string): boolean
  /** The name of the device the current call came from: a paired device's own name, or this computer's. */
  callerName?(): string | undefined
  userData: string
  /**
   * Setting up providers, accounts, keys and connections: the person here, or a full-access device with the Change
   * settings permission over an encrypted connection.
   */
  canAdministerIntegrations?(): boolean
  /** Why the current call may not, when it may not: a screen says which piece is missing. */
  administerBlock?(): AdministerBlock | null
  /** The port of this host's loopback server, where a player on this computer streams an attachment. */
  loopbackPort?(): number | undefined
  /** The current call comes from this host itself, for steps that need someone at it (an OS prompt, a keychain). */
  callerIsLocal?(): boolean
  /** The current call comes from a paired device with view-only access. */
  callerIsViewer?(): boolean
  send(channel: string, payload: unknown): void
  native(
    method: 'pickExecutable' | 'pickDirectory' | 'pickAttachments' | 'reveal' | 'open',
    path?: string,
  ): Promise<unknown>
  /** This host's own desktop app, when it is open: whether it is, and asking it to install a prepared update. */
  desktopApp?: {
    attached(): boolean
    installUpdate(version: string): Promise<void>
    /** Hears what each desktop app reports about the app installed on this host when it connects. */
    onInstalled?(listener: (app: InstalledApp) => void): void
    /** Hears how an install goes that the closed app was opened for. */
    onInstallReport?(listener: (report: InstallReport) => void): void
    /** Asks, every so often while no app is open, to install a downloaded release if nothing runs here. */
    whileClosed?(install: (idle: () => Promise<boolean>) => Promise<boolean>): void
  }
  /** Stops the service so its service manager starts the newly built version. */
  restartService?(): void
}

/** One RPC method: a validated argument tuple and the function that runs with it. */
export interface Method {
  args: z.ZodType<unknown[]>
  // Each handler declares its own parameter types; the dispatcher only ever calls it with the parsed tuple.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (...args: any[]) => unknown
}
export type MethodTable = Record<string, Method>

/** Everything a handler group needs: the injected services plus the runtime pieces built once per dispatcher. */
export interface HandlerContext extends Services {
  host: RuntimeHost
  lock: KeyedLock
  watchers: FileWatchers
  hostFolders: HostFolders
  activity: ActivityService
  providers: ProviderService
  awake: KeepAwakeService
  attachmentStore: AttachmentStore
  updates: AppUpdateService
  hostUpdates: import('../background/hostUpdate').HostUpdater
  usage: UsageService
  accountUsage: AccountUsage
  /** Reads every login's plan usage now, after logins, keys or enabled providers change. */
  usageConfigurationChanged: () => void
  environment: ProviderEnvironmentStore
  apiKeys: import('../providers/apiKeyStore').ProviderApiKeyStore
  forgeAccounts: ForgeAccountStore
  bitbucket: BitbucketCredentials
  azure: AzureCredentials
  gitlab: GitlabCredentials
  loadPreferences(): AppPreferences
  savePreferences(preferences: AppPreferences, models?: ModelPreferences): void
  /** The stored preferences as written, without defaults or validation. */
  storedPreferences(): Partial<AppPreferences>
  managedSkills(taskId: string): SkillInfo[]
  withContext(ws: Workspace, taskId: string, prompt: string, context?: FileContext[]): Promise<string>
  cwdOf(taskId: string, repoId: string): string
  gitCwdOf(taskId: string, repoId: string): string
}

/** A handler group: given the shared context, returns its slice of the method table. */
export type RegisterHandlers = (ctx: HandlerContext) => MethodTable
