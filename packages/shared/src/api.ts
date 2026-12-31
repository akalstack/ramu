import type {
  BrowserImportDomain,
  BrowserImportProfile,
  BrowserImportSource,
  BrowserImportCheck,
  BrowserImportStaged,
  BrowserImportTarget,
  BrowserImportedSite,
  BrowserProfileCatalog,
  BrowserProfileInfo,
  BrowserTabInfo,
} from './types/browser'
import type { RoutingCandidate, RoutingOutcome } from './workspace/projectRouting'
import type { ScratchpadListing } from './workspace/scratchpad'
import type { HostFolderListing, HostPlace } from './workspace/hostFolders'
import type { BranchChoice, BranchNamingIntent, BranchNamingStrategy } from './workspaceDefaults'
import type { AntigravitySignIn, ProviderEnvironmentStatus, ProviderEnvironmentValues } from './providers/environment'
import type { WorkModel } from './providers/workModel'
import type { HostOverview, HostDestination, HostTaskMethod } from './hostOverview'
import type { PersonServerChange, PersonServerChoice } from './personTools'
import type { BulkModelChangeResult, BulkModelItemRequest } from './chat/bulkModelChange'
import type { ThreadDoneImpact } from './chat/threadDone'
import type { RepositoryUse } from './workspace/repositoryRemoval'
import type { TouchedProjects } from './chat/touchedProjects'
import type { PrivacyPane } from './privacyPanes'
import type { TranscriptChanges } from './transcriptChanges'
import type { SettingsSnapshot, SettingEdit } from './settingsCompatibility'
import type { BackgroundActivity } from './chat/activity'
import type { RamuTheme, ThemeIssue, ThemeRole } from './theme'
import type { AppUpdateStatus } from './updates'
import type { NearbyHostsState } from './discovery/tracker'
import type { AgentSetupSnapshot } from './agentSetup'
import type { AccountLogin, LoginMethod, ProviderConfiguration, ProviderStatus } from './providers/providers'
import type {
  ChannelInfo,
  ChannelKind,
  ChannelPeople,
  ChannelPersonUpdate,
  ChannelsSummary,
  ChatTarget,
  ChannelUpdate,
  ChannelNotifications,
} from './types/channels'
import type { LimitRetryResult } from './chat/providerWait'
import type { ModelViewerLabels } from './interactive'
import type { VoiceBridge } from './voice/bridge'
import type { OwnFolder } from './workspace/projectPlace'
import type {
  McpConnectorConnection,
  McpConnectorGrant,
  McpConnectorInspection,
  McpConnectorManagement,
  McpConnectorAccountReadiness,
  McpConnectorProviderAccount,
  McpConnectorSelection,
  McpScope,
  ProjectSetup,
} from './mcp'
// The renderer-facing contract. Each method maps 1:1 to a validated handler in src/main/ipc.ts.
import type {
  PullMode,
  CommitBranchOptions,
  ChangeReview,
  ReviewListChanges,
  ChangeFile,
  ReviewBranchState,
  ReviewFileState,
  ReviewComment,
  UndoPreview,
  FileContext,
  SkillInfo,
  RoutineInput,
  RoutineRule,
  Routine,
  RoutineRun,
  BackgroundStatus,
  NetworkStatus,
  NetworkSettingsInput,
  TunnelChoice,
  PairingOffer,
  PairingOfferStatus,
  Computers,
  Memory,
  MemoryInput,
  MemorySnapshot,
  SearchOptions,
  SearchResults,
  ReplaceFilePreview,
  AppPreferences,
  ChatGoal,
  UsageReading,
  ContextUsage,
  AgentMcpStatus,
  NextMessageRoute,
  Aside,
  AsideAskOptions,
  AgentEvent,
  Attachment,
  AgentSettings,
  ModelPreferences,
  ProviderCatalog,
  AgentScope,
  ProjectAction,
  ProjectActionSettings,
  ChatSearchHit,
  FolderInspection,
  AgentSessionInfo,
  StartedThread,
  PendingThreadStart,
  CreateTaskInput,
  DiffContents,
  DiffOptions,
  DirEntry,
  MediaChunk,
  TransferChunk,
  TransferManifest,
  TransferSource,
  TransferTarget,
  FileContent,
  EditorConfigProps,
  GitStatus,
  GitCommit,
  GitCommitFile,
  GitWorkingFile,
  GitStash,
  GitBranchInfo,
  CommitDraft,
  ForgeStatus,
  LivePullRequestStatus,
  Rule,
  RuleFileStatus,
  RuleInput,
  RuleRevision,
  NativeInstructions,
  ForgeAccessReport,
  ForgeRepositoryAccount,
  ForgeRepositorySummary,
  ForgeConnectionSummary,
  GitlabSummary,
  BitbucketSummary,
  AzureSummary,
  ForgeSaveConnectionInput,
  ForgeSavedConnection,
  ForgeSaveServiceAccountInput,
  ForgeServiceAccount,
  ForgeTokenService,
  PullRequestAutomation,
  PullRequestWatchStatus,
  IssueLink,
  IssueSummary,
  PullRequestDraft,
  PullRequestFeedbackKind,
  PublishRepositoryInput,
  PullRequestInput,
  Project,
  Repository,
  RepositoryBinding,
  SaveResult,
  Task,
  TaskUiState,
  WorkspaceUiState,
  WorktreePlanEntry,
  WorktreeWorkspace,
  HostNameInfo,
} from './types'

/** A tool Ramu installed on a host and keeps current: what runs, what it can move to, and why it has not. */
export interface ToolUpdate {
  installedVersion: string | null
  /** The release Update moves to; the installed one when it is current. */
  supportedVersion: string
  updateAvailable: boolean
  /** False for a custom path, which stays the person's own. */
  managed: boolean
  /** Whether it updates by itself. Absent when Ramu does not update this copy, or on an older host. */
  automatic?: boolean
  /** An update is being fetched and checked, or it waits until nobody uses the tool. */
  phase?: 'installing' | 'waiting'
  /** A newer release still inside its waiting day; Update takes it at once. */
  waitingVersion?: string
  waitingUntil?: string
  /** The release that ran before, kept to go back to. */
  previousVersion?: string
  /** A new major release, which waits for a Ramu release that supports it. */
  heldVersion?: string
  /** What the person would have to approve again, so this update waits for the person. */
  approval?: string
  /** Why the last update was not used. */
  problem?: string
}

/** The end of a background command's output. `truncated`: there was more before it. */
export interface CommandOutput {
  output: string
  truncated: boolean
}

export interface TerminalInfo {
  id: string
  taskId: string
  repoId: string | null
  cwd: string
  exited: boolean
  /** Set for a persistent command Ramu launched for a thread. */
  background?: true
  /**
   * A setup terminal's ending for its command, so the shell ends (and the terminal closes) once a sign-in succeeds and
   * stays open on a failure to show its error. Its syntax is the host's shell's.
   */
  exitOnSuccess?: string
}

export type BackgroundTerminalState = 'running' | 'stopping' | 'exited' | 'failed' | 'unknown'

/** One persistent command Ramu launched for a thread. The host owns identity, lifecycle and output. */
export interface BackgroundTerminalInfo {
  id: string
  taskId: string
  repoId: string | null
  cwd: string
  command: string
  state: BackgroundTerminalState
  startedAt: number
  endedAt: number | null
  exitCode: number | null
  cursor: number
  /** The thread's scratchpad, when the command runs from it, so lists can show the script's place there. */
  scratchpad?: string
  /** Who asked it to stop. A command the person stopped must not be relaunched without a new instruction. */
  stoppedBy?: 'user' | 'agent'
  /** Set when a sub-agent (helper), not the thread's main agent, launched the command. */
  startedBy?: 'helper'
  /** The agent is waiting on this command right now, so its turn continues when the command settles. */
  agentWaiting?: true
  capabilities: { inspect: true; stop: boolean; forceStop: boolean; input: boolean }
}

/** How many of a host's threads have a turn going and how many wait on the person. */
export interface WorkingCounts {
  running: number
  needsInput: number
  /** How many of `running` stand still, on room on the host or a usage limit; absent from older hosts. */
  held?: number
}

/**
 * Where one thread of the current stretch of work stands, as the Live Activity names it. `limit` and `waiting` go on by
 * themselves; the rest but `working`, `failed` and `done` need the person.
 */
export type LiveActivityThreadStatus =
  'working' | 'waiting' | 'approval' | 'question' | 'limit' | 'input' | 'failed' | 'done'
/** What draws the eye: someone is needed, something failed, work goes on, all of it waits, or it is over. */
export type LiveActivityTone = 'attention' | 'failed' | 'working' | 'waiting' | 'done'

/**
 * What the phone's work Live Activity shows. Never prompts, paths, host names or credentials. `rows` holds thread
 * titles, so only the phone writes it, from what it already shows; a host's pushes (sent through Ramu Link or Apple)
 * carry counts only.
 */
export interface MobileLiveActivityContent {
  /** Threads under way; `held` of them wait and go on by themselves. */
  running: number
  held?: number
  /** Threads waiting on the person. */
  waiting: number
  startedAt: number
  /** How long the work has gone on ("14m 37s"), while all of it waits and its time stands still. */
  still?: string
  updatedAt: number
  locale: 'en' | 'id'
  tone: LiveActivityTone
  /** What the most urgent waiting thread needs, while `tone` is `attention`. */
  need?: 'approval' | 'question' | 'input'
  failed?: number
  done?: number
  /** Up to three threads of this stretch, the most urgent first. */
  rows?: { title: string; status: LiveActivityThreadStatus }[]
}
export interface MobileLiveActivityRegistration {
  activityId: string
  token: string
  computerId: string
  startedAt: number
  locale: 'en' | 'id'
  environment: 'sandbox' | 'production'
}

export interface ComputerSessionSummary {
  /** This screen's own name, for every call about it. */
  screen: string
  target: import('./computerBridge').ComputerTarget
  controller: import('./control/lease').Controller
  generation: number
  paused: boolean
  /** The computer whose screen this is; `local` is the host itself. */
  runtime: { id: string; name: string }
  /** That computer's system, when known, so shortcuts use its own command key. */
  os?: 'macos' | 'linux' | 'windows'
  /** Control passed to the person at the computer because they used its mouse or keyboard. Cleared at the next change of owner. */
  interruption?: 'local-input' | null
  /** The device asking the human controller for control, if any. */
  handoffRequest?: string | null
  /** Whether the person in control is using the device that asked. False means another of their devices has it. */
  controlledHere?: boolean
  /** A person handed the screen back a moment ago, so input of theirs that arrives late does not take it. */
  released?: boolean
  /** False when mouse and keyboard use on the computer cannot be noticed, so the person must take control explicitly. */
  detectsLocalInput?: boolean
  /** A touch screen on a host that takes a person's long press and can turn the device. */
  touch?: true
}

export interface ComputerLockedUse {
  installed: boolean
  enabled: boolean
  available: boolean
  stage: string
  session: string
  clientApproved: boolean
  blockers: string[]
  /** The release of the parts in macOS sign-in, and the app's own. Turning it off and on again updates the first. */
  components?: { installed: string; current: string }
  /** The installer this host last started: still open on the Mac, or why it stopped. */
  installer?: { running: boolean; error?: string }
}

type ComputerFrameMeta = import('./computerBridge').ComputerFrameMeta
type ComputerAction = import('./computerBridge').ComputerAction

/** Why a changed address was or was not adopted: only `moved` changes anything. */
export type ReviewAddressResult = 'moved' | 'unchanged' | 'mismatch' | 'unsupported' | 'unreachable'

/**
 * Where Make it a project puts an artifact's sources. `new`: a new folder `name` under `parent` (the usual place for
 * new projects when omitted) that joins the project list. `project`: the folder `folder` (a relative path) inside an
 * existing project, with a thread started there unless `startThread` is false.
 */
export type ArtifactProjectDestination =
  | { kind: 'new'; parent?: string; name?: string }
  | { kind: 'project'; projectId: string; folder?: string; startThread?: boolean }

/** Artifacts: what agents make and people keep, with their state, records, runs, shares and publishing. */
interface ArtifactMethods {
  'artifacts.list'(): import('./artifacts').ArtifactInfo[]
  /**
   * Artifacts a page at a time, pinned first then newest, matching the search and kind; `kinds` lists every kind the host
   * has, for the filter. `cursor` is the previous page's `next`.
   */
  'artifacts.page'(
    filter: { query?: string; kind?: import('./artifacts').ArtifactKind; pinned?: boolean },
    cursor: string | null,
    limit: number,
  ): import('./paging').Page<import('./artifacts').ArtifactInfo> & { kinds: import('./artifacts').ArtifactKind[] }
  'artifacts.get'(artifactId: string): import('./artifacts').ArtifactInfo
  /** Pinned artifacts in the Pinned row's order, at most six. */
  'artifacts.pinned'(): import('./artifacts').ArtifactInfo[]
  /** Puts pinned artifacts in this order, first to last. */
  'artifacts.reorderPinned'(ids: string[]): import('./artifacts').ArtifactInfo[]
  /** The stat tiles a page shows, kept for its pinned card when it is pinned. */
  'artifacts.saveSummary'(artifactId: string, stats: import('./artifacts').ArtifactStat[]): null
  /** Puts away the notification a pinned page raised. */
  'artifacts.dismissNotice'(artifactId: string): null
  /** The Google and Microsoft accounts a page may be allowed to read mail or calendar from. */
  'artifacts.accounts'(): import('./artifacts').ArtifactAccount[]
  'artifacts.exists'(artifactId: string): boolean
  'artifacts.versions'(artifactId: string): import('./artifacts').ArtifactVersion[]
  'artifacts.document'(artifactId: string, version?: number): import('./interactive').InteractiveDocument
  /**
   * Saves the person's own edit of a doc's Markdown as a new version on top of `base`, with no model turn; an edit made
   * from an earlier version merges onto the current one, and is refused when both changed the same lines.
   */
  'artifacts.editSource'(artifactId: string, base: number, text: string): import('./artifacts').ArtifactInfo
  /** A PDF or Word file the host makes from a version (the current one when absent), kept with it. */
  'artifacts.export'(
    artifactId: string,
    version: number | undefined,
    format: import('./interactiveExport').HostExportFormat,
  ): import('./interactiveExport').ExportedFile
  /** Keeps a thread's document as an artifact owned by the host. */
  'artifacts.keep'(
    sessionId: string,
    contentId: string,
    title?: string,
    icon?: string,
  ): import('./artifacts').ArtifactInfo
  /** Sets a picture (a JPEG, PNG or WebP data URL) as the artifact's app icon, or goes back to its emoji with null. */
  'artifacts.setAppIcon'(artifactId: string, dataUrl: string | null): import('./artifacts').ArtifactInfo
  /** The app icon picture as a data URL, or null while the artifact uses its emoji. */
  'artifacts.appIcon'(artifactId: string): string | null
  'artifacts.update'(
    artifactId: string,
    patch: { title?: string; icon?: string; pinned?: boolean; projectId?: string | null },
  ): import('./artifacts').ArtifactInfo
  'artifacts.delete'(artifactId: string): void
  'artifacts.restoreVersion'(artifactId: string, version: number): import('./artifacts').ArtifactInfo
  'artifacts.duplicate'(artifactId: string, title?: string): import('./artifacts').ArtifactInfo
  'artifacts.state'(artifactId: string): import('./artifacts').ArtifactState
  /** Saves over the revision read; `accepted: false` returns the newer state another device saved. */
  'artifacts.saveState'(
    artifactId: string,
    state: unknown,
    revision: number,
  ): import('./artifacts').ArtifactState & { accepted: boolean }
  'artifacts.grant'(
    artifactId: string,
    grants: import('./artifacts').ArtifactGrants,
  ): import('./artifacts').ArtifactInfo
  'artifacts.usage'(artifactId: string): import('./artifacts').ArtifactUsage
  /** One ramuContent call from the artifact's frame, checked against its grants. */
  'artifacts.call'(artifactId: string, method: string, args: unknown[]): unknown
  /** Starts an artifact run and returns its id at once; its steps arrive on artifacts:changed. */
  'artifacts.runStart'(
    artifactId: string,
    task: string,
    options?: {
      shape?: unknown
      maxSteps?: number
      name?: string
      functions?: { name: string; description: string; input: Record<string, string> }[]
    },
  ): string | null
  'artifacts.runFlow'(
    artifactId: string,
    name: string,
    functions?: { name: string; description: string; input: Record<string, string> }[],
  ): string | null
  /** Ask this artifact: a read-only agent answers a question about its records. */
  'artifacts.ask'(artifactId: string, question: string): import('./artifacts').ArtifactRun
  'artifacts.runs'(artifactId: string): import('./artifacts').ArtifactRun[]
  'artifacts.runStop'(runId: string): void
  'artifacts.runUndo'(runId: string): import('./artifacts').ArtifactRun
  'artifacts.runReply'(callId: string, value: unknown, error?: string): boolean
  'artifacts.runConfirm'(confirmId: string, allowed: boolean): boolean
  'artifacts.reportError'(
    artifactId: string,
    error: { message: string; version: number; device?: string; steps?: string[] },
  ): void
  'artifacts.clearError'(artifactId: string): void
  'artifacts.exportRecords'(artifactId: string): { json: string; csv: Record<string, string> }
  'artifacts.importCsv'(artifactId: string, collection: string, text: string): { added: number }
  /** Hands work the artifact cannot do itself to a new thread, with the artifact attached. */
  /** `selector` is an element Edit pointed at; the host attaches its screenshot. */
  'artifacts.startThread'(artifactId: string, prompt: string, selector?: string): StartedThread
  'artifacts.makeProject'(
    artifactId: string,
    destination?: ArtifactProjectDestination,
  ): { projectId: string; folder: string; thread: StartedThread | null }
  /** A share link; `editor` names the one person it lets edit a doc's text. */
  'artifacts.share'(artifactId: string, canAdd: boolean, editor?: string): import('./artifacts').ArtifactShare
  /** The editor a share link names saves a doc's text through it, merged like any edit. */
  'artifacts.shareEditSource'(token: string, base: number, text: string): import('./artifacts').ArtifactInfo
  'artifacts.shares'(artifactId: string): import('./artifacts').ArtifactShare[]
  'artifacts.revokeShare'(token: string): void
  'artifacts.renewShare'(token: string): import('./artifacts').ArtifactShare
  'artifacts.openShare'(token: string): {
    share: import('./artifacts').ArtifactShare
    artifact: Pick<import('./artifacts').ArtifactInfo, 'id' | 'kind' | 'title' | 'icon' | 'version' | 'capabilities'>
    document: import('./interactive').InteractiveDocument
    state: import('./artifacts').ArtifactState
  }
  'artifacts.shareCall'(token: string, method: string, args: unknown[]): unknown
  /** Whether this host has a GitHub login to publish an artifact to GitHub Pages with. */
  'artifacts.publishReady'(): boolean
  /** Deploys the artifact's current version to GitHub Pages on the person's own account; updates the same site later. */
  'artifacts.publish'(artifactId: string): import('./artifacts').ArtifactInfo
  /** Whether an artifact is open to people without Ramu, and its address. */
  'artifacts.publicStatus'(artifactId: string): import('./artifacts').PublicArtifactStatus
  /** Opens an artifact to anyone through its own listener and tunnel; only one that uses no host feature. */
  'artifacts.openPublic'(artifactId: string): import('./artifacts').PublicArtifactStatus
  'artifacts.closePublic'(artifactId: string): void
  /** Copies an artifact another host shared into a new one here, with no records, values or grants. */
  'artifacts.import'(
    document: import('./interactive').InteractiveDocument,
    from: { title: string; icon: string },
  ): import('./artifacts').ArtifactInfo
}

/** Whether a computer shows Ramu's notifications, as the last one sent told. */
export interface SystemNotificationStatus {
  /** `unasked`: macOS has not been asked yet. `blocked`: the last one was refused, or its prompt went unanswered. */
  state: 'unasked' | 'allowed' | 'blocked'
  /** Whether Ramu can open the system's notification settings here. */
  settings: boolean
}

export interface RamuMethods extends ArtifactMethods {
  /** Test devices on this host: whether they are on, each platform's readiness and the devices. */
  'testDevices.status'(): import('./testDevices').TestDeviceStatus
  'testDevices.setEnabled'(enabled: boolean): void
  /** Where a thread's device stands: in line with its place, held, or none. */
  'testDevices.place'(taskId: string): import('./testDevices').TestDevicePlace
  /** Gives the device a thread holds back to Simlock, which deletes it; a thread in line stops waiting. */
  'testDevices.stop'(taskId: string): void
  /** The thread's recording under way, or null. */
  'recordings.current'(taskId: string): import('./recording').ActiveRecording | null
  /** Ends that recording and keeps what it has; one that already ended is left alone. */
  'recordings.stop'(taskId: string, recordingId: string): void
  /** The person's choices for test devices on this host: default models, a spare kept ready, how many run, slim. */
  'testDevices.setPreferences'(change: Partial<import('./types').TestDevicePreferences>): void
  /** Keeps the device a thread holds as its project's starting point, and gives it back. */
  'testDevices.saveStartingPoint'(taskId: string): void
  'testDevices.removeStartingPoint'(projectId: string, platform: import('./testDevices').TestPlatform): void
  /** Installs the pinned Simlock and agent-device and starts the daemon on the host; any full-access device may. */
  'testDevices.setUp'(): void
  /** Moves to the offered Simlock and agent-device at once, or says why it cannot now. */
  'testDevices.update'(): void
  /** Whether Simlock and agent-device update by themselves on this host. */
  'testDevices.setAutoUpdate'(enabled: boolean): void
  /** Goes back to the Simlock and agent-device used before, which then stay until a newer release. */
  'testDevices.rollBack'(): void
  'computer.status'(): {
    runtime: import('./computerBridge').ComputerRuntimeStatus
    /** Whether a single app can be granted instead of the whole display; null on a host that cannot. */
    apps: import('./computerBridge').ComputerRuntimeStatus | null
    /** Whether the host's Keep awake setting is holding it awake right now. */
    keepAwake: boolean
    /** Whether app drags may use the real pointer (window moves, text selection). */
    globalPointer: boolean
    /** The pinned Open Computer Use release this host runs. */
    appVersion?: string
    /** Runtime permission snapshot; null when it cannot be checked. */
    appPermissions: { allGranted: boolean; accessibilityTrusted: boolean; screenCaptureGranted: boolean } | null
    appUpdate?: ToolUpdate
  }
  /** Whether the agent can keep working while the Mac is locked (Open Computer Use's Locked Use). Paired owner devices may read it. */
  'computer.lockedUse'(): ComputerLockedUse
  /** Starts the macOS installer and permission prompts on the host. Owning host only. */
  'computer.lockedUseEnable'(): ComputerLockedUse
  'computer.lockedUseDisable'(): ComputerLockedUse
  /**
   * Installs Open Computer Use for app-scoped access, or updates Ramu's own copy. Installing, and an update macOS asks
   * about, happen on the owning host only.
   */
  'computer.installApps'(): { version: string }
  /** Whether the host updates Open Computer Use by itself (on unless turned off). */
  'computer.setAppAutoUpdate'(enabled: boolean): void
  /** Goes back to the Open Computer Use release that was in use before the current one. */
  'computer.rollBackApps'(): { version: string }
  /** Opens OCU doctor/onboarding on the owning Mac. Does not grant macOS permissions automatically. */
  'computer.openSetup'(): void
  'computer.resetDefaults'(): void
  'computer.apps'(): string[]
  'computer.setGlobalPointer'(enabled: boolean): void
  'computer.grant'(
    threadId: string,
    scope: { observe: boolean; input: boolean; app?: string },
  ): ComputerSessionSummary | null
  'computer.revoke'(threadId: string): void
  /** Current per-thread computer access on this host. Owning and paired owner devices only. */
  /** One entry per thread: its computer, else its test device. `testDevice` is its device beside a computer. */
  'computer.sessions'(): (ComputerSessionSummary & { threadId: string; testDevice?: ComputerSessionSummary })[]
  'computer.session'(threadId: string): ComputerSessionSummary | null
  'computer.takeControl'(threadId: string): ComputerSessionSummary | null
  'computer.requestHandoff'(threadId: string): ComputerSessionSummary | null
  'computer.approveHandoff'(threadId: string): ComputerSessionSummary | null
  'computer.declineHandoff'(threadId: string): ComputerSessionSummary | null
  'computer.giveToAgent'(threadId: string): ComputerSessionSummary | null
  'computer.stop'(threadId: string): ComputerSessionSummary | null
  /** With the hash of the frame already shown, an unchanged screen returns `unchanged` and no image. */
  'computer.frame'(
    threadId: string,
    since?: string,
  ): ComputerFrameMeta & { id: string; hash: string } & (
      { unchanged: true } | { unchanged?: undefined; mimeType: string; data: string }
    )
  /** Smooth video of the main display over WebRTC: send the viewer's offer, get the host's answer and the picture size. */
  'computer.rtcOffer'(
    threadId: string,
    offer: string,
  ): { id: string; sdp: string; width: number; height: number; scale: number }
  'computer.rtcKeyFrame'(threadId: string, peerId: string): void
  'computer.rtcClose'(threadId: string, peerId: string): void
  'computer.input'(threadId: string, generation: number, capturedAt: number, action: ComputerAction): void
  /** The kind of text field focused on the computer, for the controlling device's keyboard. */
  /** The person turns their test device. Only for a screen with `touch`. */
  'computer.rotate'(
    threadId: string,
    generation: number,
    orientation: import('./testDevices').TestDeviceOrientation,
  ): void
  'computer.focus'(threadId: string): import('./browserBridge').BrowserFieldFocus
  'computer.disconnect'(threadId: string): void
  'hostBrowser.status'(): {
    available: boolean
    /** `auto` prefers the connected desktop's native browser; `chromium` always uses this host's Chromium. */
    engine?: 'auto' | 'chromium'
    /** Whether the browser agents use right now is this host's Chromium (false: the connected desktop's native one). */
    selected?: boolean
    /** A paired device can see and control the browser agents use here: the host Chromium or the attached desktop's. */
    viewable: boolean
    location?: 'execution-host-chromium'
    reason?: string
  }
  'hostBrowser.setup'(): void
  'hostBrowser.profiles'(): BrowserProfileCatalog
  'hostBrowser.profileCreate'(name: string): BrowserProfileInfo
  'hostBrowser.profileRename'(id: string, name: string): void
  'hostBrowser.profileReview'(
    id: string,
    remove: boolean,
  ): { token: string; id: string; name: string; tabs: number; remove: boolean }
  'hostBrowser.profileConfirm'(token: string): void
  /** Closes this host's Chromium and its tabs; the next tab starts it again. */
  'hostBrowser.stop'(): void
  'hostBrowser.importSources'(): BrowserImportSource[]
  'hostBrowser.importProfiles'(source: string): BrowserImportProfile[]
  'hostBrowser.importInspect'(source: string, profileId: string): { token: string; domains: BrowserImportDomain[] }
  /** Into a new profile, by its name, or a saved one, naming the websites whose cookies there are replaced. */
  'hostBrowser.importRun'(token: string, domains: string[], target: BrowserImportTarget): BrowserImportStaged
  'hostBrowser.importCheck'(token: string, domains: string[], profileId: string): BrowserImportCheck
  /** Names and dates of the websites imported into a profile, and taking their cookies out of it again. */
  'hostBrowser.importWebsites'(profileId: string): BrowserImportedSite[]
  'hostBrowser.importRemove'(profileId: string): void
  'hostBrowser.importCancel'(token: string): void
  'hostBrowser.importKeep'(profileId: string): BrowserProfileInfo
  'hostBrowser.importDiscard'(profileId: string): void
  /** Automatic uses the connected desktop's native browser; Host Chromium always uses this host's. */
  'hostBrowser.setEngine'(engine: 'auto' | 'chromium'): void
  'hostBrowser.grants'(): { device: string; thread: string; expires: number }[]
  'hostBrowser.grant'(deviceId: string, taskId: string): void
  'hostBrowser.revoke'(deviceId: string, taskId: string): void
  'hostBrowser.list'(taskId: string): BrowserTabInfo[]
  'hostBrowser.open'(taskId: string, url: string, profileId?: string): { tab: BrowserTabInfo; profileFellBack: boolean }
  'hostBrowser.close'(taskId: string, tabId: string): void
  'hostBrowser.history'(taskId: string, tabId: string, direction: 'back' | 'forward' | 'reload'): void
  'hostBrowser.dialog'(taskId: string, tabId: string): import('./browserBridge').BrowserDialog | null
  'hostBrowser.answerDialog'(taskId: string, tabId: string, dialogId: string, accept: boolean, text?: string): void
  'hostBrowser.frame'(taskId: string, tabId: string): import('./browserBridge').BrowserScreenshot
  'hostBrowser.nextFrame'(
    taskId: string,
    tabId: string,
    after: number,
  ): import('./browserBridge').BrowserLiveFrame | null
  'hostBrowser.read'(taskId: string, tabId: string): import('./browserBridge').BrowserPageSnapshot
  'hostBrowser.upload'(
    taskId: string,
    tabId: string,
    generation: number,
    snapshot: number,
    ref: number,
    path: string,
    workspaceRoot?: number,
  ): { ok: boolean; reason?: string }
  'hostBrowser.downloads'(taskId: string): import('./browserBridge').BrowserDownloadInfo[]
  'hostBrowser.allowDownload'(taskId: string, tabId: string): void
  'hostBrowser.cancelDownload'(taskId: string, downloadId: string): void
  'hostBrowser.saveDownload'(
    taskId: string,
    downloadId: string,
    path: string,
    workspaceRoot?: number,
  ): { path: string; workspaceRoot: number; bytes: number }
  'hostBrowser.take'(taskId: string, tabId: string): BrowserTabInfo
  'hostBrowser.release'(taskId: string, tabId: string): BrowserTabInfo
  'hostBrowser.input'(
    taskId: string,
    tabId: string,
    generation: number,
    input: import('./browserBridge').BrowserHumanInput,
  ): void
  'hostBrowser.navigate'(taskId: string, tabId: string, url: string): BrowserTabInfo
  /** Zoom, appearance, a hard reload or clearing the cache for the tab this device controls. Never cookies. */
  'hostBrowser.adjust'(
    taskId: string,
    tabId: string,
    change: import('./browserBridge').BrowserTabAdjust,
  ): BrowserTabInfo
  /** The kind of field focused in the page, for the controlling device's keyboard. Never the field's value. */
  'hostBrowser.focus'(taskId: string, tabId: string): import('./browserBridge').BrowserFieldFocus
  /**
   * What a finger is about to press, so a phone's keyboard can rise with the tap instead of after it. Presses nothing
   * and takes no control.
   */
  'hostBrowser.probe'(
    taskId: string,
    tabId: string,
    point: { x: number; y: number; on?: import('./browserBridge').BrowserLayout },
  ): import('./browserBridge').BrowserFieldFocus
  /** Lays the page out at the controlling device's screen size, or restores the default with `null`. */
  'hostBrowser.fit'(taskId: string, tabId: string, size: { width: number; height: number } | null): { fitted: boolean }
  'hostBrowser.disconnect'(): void
  /**
   * Opens a page served only on the host's loopback for this phone alone: a fresh port on the address the phone reaches
   * the host at, answering only this phone's address and the cookie its one-time `openPath` sets. Closes after
   * `expiresAt`, when closed, or when the device is revoked.
   */
  'hostBrowser.phoneForward'(url: string): {
    id: string
    port: number
    targetPort: number
    openPath: string
    expiresAt: number
  }
  'hostBrowser.phoneForwardClose'(id: string): void
  /** Host-owned tab metadata only; no frame, profile credentials or control grant. */
  'browser.activity'(taskId: string): { available: boolean; tabs: BrowserTabInfo[]; externalURLs?: string[] }
  /** Local desktop-only document origin. Never forwarded to a remote host. */
  /** `origin` is the artifact's id: its documents share an origin, so the browser's storage lasts between openings. */
  'app.content.mount'(html: string, origin?: string): string
  /** Opens a web link in the person's own browser. Plain http(s) links only. */
  'app.openExternal'(url: string): void
  /** Opens the macOS Privacy & Security page where the person grants Ramu a permission it needs. */
  'app.openPrivacySettings'(pane: PrivacyPane): void
  /** Whether this computer lets Ramu notify, without asking for it; null where it has no notifications. */
  'app.notifications.status'(): SystemNotificationStatus | null
  /** Sends a test notification, which on macOS asks for the permission the first time. */
  'app.notifications.test'(): SystemNotificationStatus
  /** Opens the system's notification settings. */
  'app.notifications.openSettings'(): void
  /** A picture of this window, for a problem report. Local desktop only. */
  'app.captureWindow'(): { data: string; type: 'image/jpeg' }
  /** This desktop app's version, which a problem report keeps beside the host's. */
  'app.version'(): string
  /** Integrated browser tabs of this computer's desktop app; every call names the host and thread it is for. */
  'browser.profiles.list'(hostId: string): BrowserProfileCatalog
  'browser.profiles.importSources'(hostId: string): import('./types/browser').BrowserImportSource[]
  /** Copy website sign-ins once from another browser into a new hidden profile or a saved one. Local desktop only; values never reach the renderer. */
  'browser.import.profiles'(hostId: string, source: string): import('./types/browser').BrowserImportProfile[]
  'browser.import.inspect'(
    hostId: string,
    source: string,
    profileId: string,
  ): { token: string; domains: import('./types/browser').BrowserImportDomain[] }
  'browser.import.run'(
    hostId: string,
    token: string,
    domains: string[],
    target: BrowserImportTarget,
  ): import('./types/browser').BrowserImportStaged
  'browser.import.check'(hostId: string, token: string, domains: string[], profileId: string): BrowserImportCheck
  'browser.import.websites'(hostId: string, profileId: string): BrowserImportedSite[]
  'browser.import.remove'(hostId: string, profileId: string): void
  'browser.import.cancel'(hostId: string, token: string): void
  'browser.import.keep'(hostId: string, profileId: string): import('./types/browser').BrowserProfileInfo
  'browser.import.discard'(hostId: string, profileId: string): void
  'browser.profiles.create'(hostId: string, name: string): BrowserProfileInfo
  'browser.profiles.signIn'(hostId: string, profileId: string, url: string): void
  'browser.profiles.rename'(hostId: string, profileId: string, name: string): void
  /** Native review closes affected tabs and explains sign-out before removing site data. */
  'browser.profiles.clear'(hostId: string, profileId: string): { cancelled: boolean }
  'browser.profiles.delete'(hostId: string, profileId: string): { cancelled: boolean }
  'browser.runtimeStatus'(hostId: string): { available: boolean; reason?: string; warning?: string }
  'browser.list'(hostId: string, threadId: string): BrowserTabInfo[]
  'browser.downloads'(hostId: string, threadId: string): import('./browserBridge').BrowserDownloadInfo[]
  'browser.allowDownload'(hostId: string, threadId: string, tabId: string): void
  'browser.cancelDownload'(hostId: string, threadId: string, downloadId: string): void
  'browser.saveDownload'(hostId: string, threadId: string, downloadId: string): { cancelled: boolean }
  'browser.open'(
    hostId: string,
    threadId: string,
    url: string,
    profileId?: string,
  ): { tab: BrowserTabInfo; profileFellBack: boolean }
  'browser.dialog'(hostId: string, threadId: string, tabId: string): import('./browserBridge').BrowserDialog | null
  'browser.handleDialog'(
    hostId: string,
    threadId: string,
    tabId: string,
    dialogId: string,
    accept: boolean,
    text?: string,
  ): void
  'browser.changeProfile'(hostId: string, threadId: string, tabId: string, profileId: string): BrowserTabInfo
  'browser.navigate'(hostId: string, threadId: string, tabId: string, url: string): BrowserTabInfo
  'browser.back'(hostId: string, threadId: string, tabId: string): void
  'browser.forward'(hostId: string, threadId: string, tabId: string): void
  'browser.reload'(hostId: string, threadId: string, tabId: string): void
  'browser.close'(hostId: string, threadId: string, tabId: string): void
  /** Places the tab over this rectangle of the window; `hide` takes it off screen. */
  'browser.show'(
    hostId: string,
    threadId: string,
    tabId: string,
    bounds: { x: number; y: number; width: number; height: number },
  ): void
  'browser.hide'(hostId: string, threadId: string, tabId: string): void
  /** A small picture of a tab for a live view; reading it changes nothing. Null while the page cannot be captured. */
  'browser.preview'(hostId: string, threadId: string, tabId: string): import('./browserBridge').BrowserScreenshot | null
  /**
   * The person picks an element in the tab: hover shows its box, a click picks it, Escape cancels. Null when nothing
   * was picked; `forAgent` when it answered an agent's request and went to that agent.
   */
  'browser.pick'(
    hostId: string,
    threadId: string,
    tabId: string,
  ): (import('./browserPick').BrowserPickResult & { forAgent?: true }) | null
  'browser.cancelPick'(hostId: string, threadId: string, tabId: string): void
  /** Says no to an agent's request to pick an element in this tab. */
  'browser.declinePick'(hostId: string, threadId: string, tabId: string): void
  'browser.takeControl'(hostId: string, threadId: string, tabId: string): BrowserTabInfo
  /** The desktop resolves the active run from the execution server; the renderer never supplies a run identity. */
  'browser.giveControl'(hostId: string, threadId: string, tabId: string): BrowserTabInfo
  'app.content.release'(url: string): void
  'interactive.get'(sessionId: string, id: string, version: number): import('./interactive').InteractiveDocument
  'interactive.list'(sessionId: string): import('./interactive').InteractiveReference[]
  /** The desktop and light screenshots a version's checks took, for Compare. */
  'interactive.media'(sessionId: string, id: string, version: number): { wide: string | null; light: string | null }
  /** A PDF, PowerPoint or slide images the host makes from a thread's version, kept with it. */
  'interactive.export'(
    sessionId: string,
    id: string,
    version: number,
    format: import('./interactiveExport').HostExportFormat,
  ): import('./interactiveExport').ExportedFile
  /** Publishes an older version again as the newest one. */
  'interactive.restore'(sessionId: string, id: string, version: number): import('./interactive').InteractiveReference
  'onboarding.get'(): { needed: boolean }
  'onboarding.complete'(): void
  /** The host's first-run steps (provider, projects, first thread), each done, skipped or still to do, with its time. */
  'firstRun.get'(): import('./firstRun').FirstRunView
  /** Marks a first-run step done, or skipped, now; a step already marked keeps its first time. */
  'firstRun.mark'(step: import('./firstRun').FirstRunStep, skipped?: boolean): import('./firstRun').FirstRunView
  /** Ends first run, finished or skipped: it no longer opens on its own, and Help still shows it. */
  'firstRun.finish'(): import('./firstRun').FirstRunView
  'diagnostics.export'(): string
  'diagnostics.clear'(): void
  'diagnostics.nativeEvent'(kind: 'renderer-crash' | 'desktop-crash'): void
  /** The problem log, newest first. Owner devices only: entries name threads and hold the host's diagnostics. */
  'problems.list'(): import('./problems').ProblemSummary[]
  'problems.read'(id: string): import('./problems').Problem
  /** The screenshot sent with a report, or null without one. */
  'problems.screenshot'(id: string): { data: string; type: 'image/png' | 'image/jpeg' } | null
  /** Report a problem: the note, with this host's diagnostics read now and kept beside it. Never uploaded. */
  'problems.report'(input: import('./problems').ProblemReportInput): import('./problems').ProblemSummary
  /** An uncaught error in an app, counted on the open entry with the same stack. */
  'problems.crash'(input: import('./problems').ProblemCrashInput): import('./problems').ProblemSummary
  /** Open or Fixed; `fixedIn` is the commit or link that fixed it. */
  'problems.setStatus'(
    id: string,
    status: import('./problems').ProblemStatus,
    fixedIn?: string,
  ): import('./problems').ProblemSummary
  /** Takes these entries off the log for good, with their diagnostics and screenshots; answers with what is left. */
  'problems.remove'(ids: string[]): import('./problems').ProblemSummary[]
  /** Anonymous usage sharing: whether this build can send, whether the person turned it on, and the last send. */
  'telemetry.status'(): { available: boolean; enabled: boolean; lastSentAt: number | null }
  /** The exact JSON the next send would post, for "Show what's sent". */
  'telemetry.preview'(): string
  /** One use of a feature only the interface sees; ignored while sharing is off. */
  'telemetry.count'(feature: import('./telemetry').UiTelemetryFeature): void
  /** The desktop's own choices for the daily snapshot; ignored while sharing is off. */
  'telemetry.device'(device: import('./telemetry').TelemetryDevice): void
  /** Skills the person has in other tools on this host, each installed by staging its folder. */
  'skills.importable'(): import('./types').ImportableSkill[]
  'skills.availability'(): { available: boolean; installUrl: string }
  'skills.find'(query: string): string
  /** Skills in the skills.sh directory matching a query, most installed first. */
  'skills.search'(query: string): import('./types').DirectorySkill[]
  /** The directory's most installed skills, for Customize's recommendations. */
  'skills.popular'(): import('./types').DirectorySkill[]
  'skills.stage'(input: {
    source: string
    skill?: string
    projectId: string | null
    updatingId?: string
  }): import('./types').SkillInstallPreview
  /** One file of a staged or saved skill as text, to read before installing or after; null for binary or very large. */
  'skills.fileText'(ref: { stageId: string } | { skillId: string }, path: string): string | null
  /** Saves a staged skill with its scripts. A new install goes to the chosen project (null: all) and agents; an update keeps its own. */
  'skills.confirm'(
    stageId: string,
    options: { projectId: string | null; providers: import('./types').AgentProvider[] },
  ): import('./types').ManagedSkill
  /** Writes a skill the person authored. It is pinned, so learning never rewrites it. */
  'skills.create'(input: {
    name: string
    description: string
    content: string
    projectId: string | null
    /** Supporting files written beside SKILL.md. */
    files?: import('./skillBundle').SkillFiles
  }): import('./types').ManagedSkill
  /** Edit a copy: a separate authored skill with the same instructions; the original is untouched. */
  'skills.fork'(id: string, name?: string): import('./types').ManagedSkill
  /** A new revision of an authored skill; refused when the revision is stale or the skill is installed or learned. */
  'skills.edit'(
    id: string,
    changes: { description?: string; content?: string; files?: import('./skillBundle').SkillFiles | null },
    expectedRevision: number,
  ): import('./types').ManagedSkill
  'skills.copyUpdate'(id: string): import('./types').SkillCopyUpdate
  'skills.applyCopyUpdate'(
    id: string,
    revision: number,
    sourceRevision: number,
    changes: {
      description: string
      content: string
      files: Record<string, 'copy' | 'source'>
    },
  ): import('./types').ManagedSkill
  'skills.cancel'(stageId: string): void
  'skills.updateSource'(id: string): import('./types').SkillInstallPreview
  'skills.move'(id: string, projectId: string | null): void
  /** Which providers' exports carry a managed skill. Applies to new threads. */
  'skills.setProviders'(id: string, providers: import('./types').AgentProvider[]): void
  /** The chat apps a skill is used in, and only there; null uses it where its project says, as before. New threads. */
  'skills.setChannels'(id: string, channelIds: string[] | null): void
  /** How a managed skill runs as a helper when named with `@name`; each field left out follows the asking thread. */
  'skills.setHelper'(id: string, helper: import('./types').SkillHelper): void
  'skills.remove'(id: string): void
  /** This host's portable settings in the chosen groups; never paths, credentials or workspace state. */
  'settingsTransfer.export'(
    groups: import('./settingsTransfer').TransferGroup[],
  ): import('./settingsTransfer').SettingsExport
  /** Every value an import would change here, and the accounts its identities name that are not connected here. */
  'settingsTransfer.preview'(
    file: import('./settingsTransfer').SettingsExport,
    groups: import('./settingsTransfer').TransferGroup[],
  ): { changes: import('./settingsTransfer').TransferChange[]; connectHere: string[] }
  /** Applies a reviewed import; `expected` is how many changes the review showed, so a changed setting stops it. */
  'settingsTransfer.apply'(
    file: import('./settingsTransfer').SettingsExport,
    groups: import('./settingsTransfer').TransferGroup[],
    expected: number,
  ): { changed: number; connectHere: string[] }
  /** Tools other hosts sent for review here, which hosts each of this host's tools is kept on, and what can travel. */
  'toolSync.status'(): import('./toolSync').ToolSyncStatus
  /** Keeps tools another host sent, to review here; returns how many now wait. */
  /** `remove`: the other host removed them and asks this one to remove them too, after a review here. */
  'toolSync.receive'(tools: import('./toolSync').PortableTool[], from: string, remove?: boolean): { waiting: number }
  /** Before removing a tool here: asks this host's other hosts to remove it too, now and when they connect. */
  'toolSync.removeEverywhere'(key: string): void
  'toolSync.dismiss'(key: string): void
  /** Adds a waiting MCP server as it is on its other host, with no secret; returns what to finish here. */
  'toolSync.addServer'(key: string): {
    connection: import('./mcp').McpConnectorConnection
    choices: Record<string, import('./mcp').McpConnectorToolChoice>
    secrets: string[]
    connectHere: boolean
  }
  /** Keeps a change for a host that is away, instead of an earlier one for the same item; this host names itself in it. */
  'toolSync.hold'(change: import('./awayChanges').AwayChange): void
  /** Drops changes kept here: taken by their host, or no longer wanted. */
  'toolSync.unhold'(ids: string[]): void
  /** Takes changes asked while this host was away, to confirm here; returns the ids it has. */
  'toolSync.ask'(changes: import('./awayChanges').AwayChange[]): string[]
  /** A person here made or refused an asked change. */
  'toolSync.answered'(id: string): void
  /** Which hosts one of this host's tools is kept on; null is this host only. */
  'toolSync.setAvailability'(key: string, availability: import('./toolSync').ToolAvailability | null): void
  'toolSync.compare'(
    tools: import('./toolSync').PortableTool[],
  ): { key: string; state: import('./toolSync').ToolState }[]
  /** The skills and MCP servers a thread on this host called, as setup another host can install. */
  'toolSync.usedBy'(taskId: string): import('./toolSync').PortableTool[]
  'account.status'(): import('./account').AccountStatus
  /** Starts signing in with a code confirmed in the browser; the host waits for it and says so on `account:changed`. */
  'account.signIn'(): import('./account').AccountSignIn
  'account.cancelSignIn'(): void
  'account.signOut'(): void
  /** Deletes the account and every backup in it. */
  'account.delete'(): void
  /** Turns backup destinations on or off; the first time, returns the recovery code to keep. */
  'account.setBackup'(destinations: { account?: boolean; github?: boolean }): { recoveryCode: string | null }
  'account.backupNow'(): void
  'account.newRecoveryCode'(): string
  'account.deleteBackups'(destination: 'account' | 'github'): void
  'account.restoreChoices'(): import('./account').RestoreChoice[]
  /** One round of syncing this device's kept themes with the account; null when the host has no account backup key. */
  'account.themes.sync'(
    local: import('./themeSync').SyncedLibrary,
    have: string[],
    pictures: Record<string, string>,
  ): { library: import('./themeSync').SyncedLibrary; arrived: Record<string, string> } | null
  'account.restoreFile'(choice: {
    source: 'account' | 'github'
    slot: string
    version: string
  }): import('./settingsTransfer').SettingsExport
  'account.useRecoveryCode'(code: string, source: 'account' | 'github'): void
  /** Asks the person's other devices for the backup key; the number to compare comes in `account.keyRequestState`. */
  'account.requestKey'(): { id: string }
  'account.keyRequestState'(): { code: string | null; done: boolean; error: string | null } | null
  'account.keyRequests'(): { id: string; name: string; code: string | null; expiresAt: number }[]
  'account.answerKeyRequest'(id: string): void
  'account.approveKeyRequest'(id: string): void
  'account.denyKeyRequest'(id: string): void
  'account.setListed'(listed: boolean, trust?: import('./account').AccountTrust): void
  'account.setTrust'(trust: import('./account').AccountTrust): void
  'account.setHostAgents'(on: boolean): void
  'account.hosts'(): import('./account').ListedHostInfo[]
  'account.relay'(hostId: string, path: string, body: unknown): { status: number; body: unknown }
  'identities.get'(): import('./identities').IdentitySnapshot
  'identities.add'(input: {
    name: string
    gitAuthor: import('./identities').Identity['gitAuthor']
    rules?: import('./identities').IdentityRule[]
    color?: import('./identities').IdentityColor
    id?: string
  }): import('./identities').IdentitySnapshot
  'identities.update'(
    id: string,
    patch: Partial<Pick<import('./identities').Identity, 'name' | 'color' | 'gitAuthor' | 'rules'>> & {
      isDefault?: true
    },
  ): import('./identities').IdentitySnapshot
  /** Removes an identity; its projects move to `moveTo`. */
  'identities.remove'(id: string, moveTo: string | null): import('./identities').IdentitySnapshot
  /** Pins a project to an identity, or back to its rules with null. */
  'identities.pin'(projectId: string, identityId: string | null): import('./identities').IdentitySnapshot
  /** Which identities a connected account is for; empty makes it shared. */
  'identities.assign'(accountKey: string, identityIds: string[]): import('./identities').IdentitySnapshot
  'identities.suggestion'(projectId: string): import('./identities').IdentityRule | null
  'identities.answerSuggestion'(
    projectId: string,
    identityId: string | null,
    rule: import('./identities').IdentityRule | null,
  ): import('./identities').IdentitySnapshot
  'identities.writeGitConfig'(projectId: string): { repositories: number; email: string }
  /** The last action the guardrail stopped in a project, for its card. */
  'identities.mismatch'(projectId: string | null): import('./identities').IdentityMismatch | null
  'identities.continueAs'(projectId: string | null): import('./identities').IdentityMismatch
  'identities.useIdentity'(taskId: string, repoId: string): { identity: string }
  /** Connectors added on this host: Ramu's own (Jira, Linear, Google, Microsoft) and those installed plugins add. */
  'connectors.list'(): import('./builtInConnectors').InstalledConnector[]
  /** The connectors this version of Ramu offers and installed plugins add, and whether each is added. */
  'connectors.available'(): import('./builtInConnectors').ConnectorListing[]
  /** Adds a connector by name, ready for its key or sign-in; adding it again returns the same one. */
  'connectors.add'(name: string): import('./builtInConnectors').InstalledConnector
  /** Takes out the connector's MCP servers, skills and saved key together. */
  'connectors.remove'(id: string): void
  'connectors.setEnabled'(id: string, enabled: boolean): import('./builtInConnectors').InstalledConnector
  /** Turns one product of a suite (Gmail, Teams…) on or off; the others keep working on the same sign-in. */
  'connectors.setPart'(id: string, server: string, on: boolean): import('./builtInConnectors').InstalledConnector
  /** With `identityId`, keeps the value for that identity only, splitting the slot. */
  'connectors.setCredential'(
    id: string,
    slot: string,
    value: { token: string; fields: Record<string, string> },
    identityId?: string,
  ): import('./builtInConnectors').InstalledConnector
  'connectors.removeCredential'(
    id: string,
    slot: string,
    identityId?: string,
  ): import('./builtInConnectors').InstalledConnector
  /** Opens the service's sign-in; the host keeps the token once the browser comes back to its loopback callback. */
  'connectors.signIn'(id: string, slot: string, input: { clientId: string; clientSecret?: string }): { url: string }
  /** Released phones read plugins here; the host has none, so the list is empty. */
  'plugins.list'(): unknown[]
  /** Released phones read plugin themes here; the host has none. */
  'plugins.themes'(): unknown[]
  /** Released phones read plugin languages here; the host has none. */
  'plugins.languages'(): unknown[]
  /** Released phones turn connectors on and off here, by the same id `connectors.setEnabled` takes. */
  'plugins.setEnabled'(id: string, enabled: boolean): import('./builtInConnectors').InstalledConnector
  /** Plugins installed on this host, with what each added and any update waiting. */
  'plugins.installed'(): import('./plugins').InstalledPlugin[]
  /** Every plugin Ramu's index lists, read from the network at most hourly unless `fresh`. */
  'plugins.listings'(fresh?: boolean): import('./plugins').PluginListing[]
  /** Claude Code's own plugins and marketplaces on this host; `available` is false where it is missing or signed out. */
  'claudePlugins.list'(): import('./claudeCodePlugins').ClaudeCodePlugins
  /** Runs one `claude plugin` command on this host, for the click that named it. */
  'claudePlugins.run'(action: import('./claudeCodePlugins').ClaudeCodeAction): { command: string; output: string }
  /** The permission screen for using a Claude Code plugin on Ramu's other providers; `plugins.confirm` adds it. */
  'claudePlugins.review'(id: string): import('./plugins').PluginReview
  /** The permission screen for a Claude Code marketplace offer before installing it. */
  'claudePlugins.reviewOffer'(id: string): import('./plugins').PluginReview
  /** Installs a Claude Code plugin on chosen Claude logins and mirrors it for chosen other providers. */
  'claudePlugins.install'(input: {
    id: string
    use: import('./pluginUse').PluginUse
    community?: boolean
    accounts?: string[]
  }): import('./claudeCodePlugins').ClaudeCodeBatchResult
  /** Updates which Claude logins, other providers and projects get a Claude Code plugin. */
  'claudePlugins.setUse'(input: {
    id: string
    use: import('./pluginUse').PluginUse
    community?: boolean
    claudeAccounts?: string[]
  }): import('./claudeCodePlugins').ClaudeCodeBatchResult
  /** Removes a Claude Code plugin from all (or specified) Claude logins and removes its mirror. */
  'claudePlugins.uninstall'(input: {
    id: string
    accounts?: string[]
  }): import('./claudeCodePlugins').ClaudeCodeBatchResult
  /** Turns a Claude Code plugin on or off everywhere: Claude Code's own setting and Ramu's copy for other providers. */
  'claudePlugins.setEnabled'(id: string, enabled: boolean): void
  /** Removes a plugin from Claude Code's login on the host and Ramu's copy from the other providers. */
  'claudePlugins.remove'(id: string): void
  /** Fetches and checks a listed plugin and returns its permission screen; nothing is installed yet. */
  'plugins.review'(name: string): import('./plugins').PluginReview
  /** The permission screen for an installed plugin's waiting update: what it changes and its changelog. */
  'plugins.reviewUpdate'(id: string): import('./plugins').PluginReview
  'plugins.cancel'(reviewId: string): void
  /** Installs what a review showed; a community plugin needs `community`, set by its second confirmation. */
  'plugins.confirm'(
    reviewId: string,
    options?: { community?: boolean; use?: import('./pluginUse').PluginUse },
  ): import('./plugins').InstalledPlugin
  /** Changes which providers, logins and projects get an installed plugin. */
  'plugins.setUse'(id: string, use: import('./pluginUse').PluginUse): import('./plugins').InstalledPlugin
  /** Takes out every connector, skill, server and key the plugin added. */
  'plugins.uninstall'(id: string): void
  /** Off keeps the plugin, but its connectors, skills and servers stop until it is on again. */
  'plugins.turnOn'(id: string, enabled: boolean): import('./plugins').InstalledPlugin
  /** Turns a plugin off or on again in one project. */
  'plugins.setProjectEnabled'(id: string, projectId: string, enabled: boolean): import('./plugins').InstalledPlugin
  /** Lets a Ramu official plugin update by itself when an update adds no permission. */
  'plugins.setAutoUpdate'(id: string, on: boolean): import('./plugins').InstalledPlugin
  'plugins.checkUpdates'(): import('./plugins').InstalledPlugin[]
  /** `ramu plugin dev`: links a folder on the host as a Development plugin that reloads when it changes. */
  'plugins.dev'(folder: string): import('./plugins').InstalledPlugin
  /** Plugins a project's files point to that were not offered or dismissed there yet. */
  'plugins.suggestions'(projectId: string): (import('./plugins').PluginListing & { file: string })[]
  /** Hides a project's suggested plugin for good. */
  'plugins.dismissSuggestion'(projectId: string, name: string): void
  /**
   * A safety read by the host's maintenance model of a staged or installed skill, or an MCP server with the
   * tools it listed: what it would do that the person should know before agents use it.
   */
  'tools.audit'(
    target:
      | { kind: 'skill'; stageId: string }
      | { kind: 'skill'; skillId: string }
      | { kind: 'mcp'; connectionId: string; tools?: { name: string; description?: string }[] },
  ): import('./toolAudit').ToolAudit
  /**
   * Has the maintenance model remove what a safety check found from a staged skill, and stages the cleaned copy under a
   * new id for review; the old staged id is gone.
   */
  'tools.clean'(
    target: { kind: 'skill'; stageId: string },
    findings: import('./toolAudit').ToolAuditFinding[],
  ): { preview: import('./types').SkillInstallPreview; model: string }
  'agent.all'(): AgentSessionInfo[]
  'learning.get'(): import('./types').LearningSnapshot
  'learning.apply'(id: string): void
  'learning.retry'(id: string): void
  'learning.dismiss'(id: string): void
  /** Takes back what an applied review saved; returns how many notes and skills were left alone because they changed since. */
  'learning.undo'(id: string): { kept: number }
  'learning.control'(id: string, action: 'pin' | 'unpin' | 'disable' | 'archive' | 'restore'): void
  'learning.history'(id: string): import('./types').ManagedSkill[]
  'learning.revert'(id: string, revision: number): void
  'learning.run'(): void
  /** Threads had a saved progress summary; apps from then still ask for it. Always null, and saving one is refused. */
  'agent.checkpoint'(id: string): null
  'agent.saveCheckpoint'(id: string, summary: string): void
  'memory.revert'(id: string, index: number, updatedAt: number): Memory

  'app.systemLanguages': () => string[]
  'reviews.list'(sessionId?: string): ChangeReview[]
  /** The same list for every thread, as what changed after `since`: the `revision` the last read returned. */
  'reviews.changes'(since?: string): ReviewListChanges
  /** `reviews.changes` for one thread, which is what a window reads: a host's whole list can be too large to send. */
  'reviews.threadChanges'(taskId: string, since?: string): ReviewListChanges
  'reviews.get'(id: string): ChangeReview
  'reviews.branches'(id: string): ReviewBranchState[]
  'reviews.inspect'(id: string): ReviewFileState[]
  'reviews.compareCurrent'(id: string, fileId: string): ChangeFile
  /** One side of a changed image as a data URL, or null when the run kept no picture for it. */
  'reviews.image'(id: string, fileId: string, side: 'old' | 'new'): string | null
  /** One side of a changed 3D model in the host's model viewer, or null when the run kept no copy of it. */
  'reviews.modelViewer'(id: string, fileId: string, side: 'old' | 'new', labels: ModelViewerLabels): string | null
  'reviews.locate'(id: string, fileId: string, path: string): void
  /** The files ticked Viewed in one review (see `review/viewed.ts`), the same for every device of this host. */
  'reviews.viewed'(list: string): string[]
  'reviews.setViewed'(list: string, marks: string[], viewed: boolean): void
  'reviews.comment'(
    id: string,
    comment: Pick<ReviewComment, 'fileId' | 'side' | 'line' | 'endLine' | 'text' | 'scope'>,
    commentId?: string,
  ): ChangeReview
  'reviews.select'(id: string, commentIds: string[], selected: boolean): ChangeReview
  'reviews.reopenComment'(id: string, commentId: string): ChangeReview
  'reviews.reply'(id: string, commentId: string, text: string, replyId?: string): ChangeReview
  'reviews.removeReply'(id: string, commentId: string, replyId: string): ChangeReview
  'reviews.removeComment'(id: string, commentId: string): ChangeReview
  'reviews.resolveComment'(id: string, commentId: string): ChangeReview
  /**
   * With no comments, `note` goes to the agent as a comment on the run as a whole. `messageId` is the sending device's
   * own id for the message, as for `agent.submit`.
   */
  'reviews.sendComments'(
    id: string,
    commentIds: string[],
    note?: string,
    attachmentIds?: string[],
    context?: FileContext[],
    messageId?: string,
  ): ChangeReview
  'reviews.ai'(id: string): ChangeReview
  'reviews.markReviewed'(id: string, reviewed: boolean): ChangeReview
  'reviews.undoPreview'(id: string): UndoPreview
  'reviews.undoApply'(token: string, fileIds: string[]): ChangeReview
  /** Moves files set apart as someone else's into this turn's own changes. */
  'reviews.claimElsewhere'(id: string, fileIds: string[]): ChangeReview
  'reviews.chatUndoPreview'(sessionId: string, userSeq: number): UndoPreview
  'reviews.chatUndoApply'(token: string, fileIds: string[]): void
  'activity.status'(): BackgroundActivity[]
  /** What Ramu's work uses on this host. Owner devices only: it names running work. */
  'resources.snapshot'(): import('./resources').ResourceSnapshot
  /** Servers a thread's agents, terminals and commands are listening on; every thread's without one. */
  'servers.list'(taskId?: string): import('./servers').ThreadServer[]
  /** Stops one of the thread's servers; refused for anything it did not start. */
  'servers.stop'(taskId: string, pid: number, port: number): void
  /** Processes threads' work left running after whatever started them exited, apart from the servers listed above. */
  'servers.leftovers'(): import('./servers').ThreadLeftover[]
  /** Stops one of those leftovers; refused for anything that is not one right now. A container passes 0 and its id. */
  'servers.stopLeftover'(pid: number, container?: string): void
  /** Host memory and the low-memory state, without reading the process table. */
  'resources.host'(): import('./resources').HostResources
  /** Dismisses the suggestion in Room for agents to use Automatic; it is not offered again on this host. */
  'resources.dismissAutomaticTip'(): boolean
  /** What Ramu holds on this host's disk, from the last background measurement; a stale one starts a new one. */
  'storage.snapshot'(): Promise<import('./storage').StorageSnapshot>
  /** Measures Ramu's disk use again now and returns the new figures. */
  'storage.measure'(): Promise<import('./storage').StorageSnapshot>
  /**
   * Free up space: removes the chosen items of the last measurement. Items holding unsaved work are removed only when
   * `confirmed` names them too, after their changes are kept in Git. Items in `asSafe` stay when they are no longer
   * safe; send it only to a host whose snapshot says `checksOnFree`.
   */
  'storage.free'(ids: string[], confirmed: string[], asSafe?: string[]): Promise<import('./storage').StorageFreeResult>
  'activity.cancel'(id: string): void
  'updates.status'(): Promise<AppUpdateStatus>
  'updates.check'(): Promise<AppUpdateStatus>
  /** Whether the copy of this host's data from an earlier beta, kept when Ramu converted it, is still there. */
  'updates.v1Copy'(): boolean
  /** Deletes that copy; the converted data is not touched. Owner devices only. */
  'updates.removeV1Copy'(): void
  'updates.download'(): Promise<AppUpdateStatus>
  /**
   * Installs a downloaded update and restarts the app, after a confirmation. `idle` installs only if Auto-update is on
   * and nothing is running and nobody has used this computer for a while, without asking. Desktop only.
   */
  'updates.restart'(when?: 'idle'): Promise<void>
  /** Installs the newest release on this host: through its desktop app, or by rebuilding a headless source checkout. Owner devices only. */
  /** Offers a release still inside its waiting period now. */
  'updates.skipWait'(): Promise<AppUpdateStatus>
  /** `now` installs a release still inside its waiting period. */
  'updates.apply'(now?: boolean): import('./types').HostUpdateResult
  /** Quits and reopens the desktop app; the background service keeps running. */
  'app.relaunch'(): void
  /** Chats working or waiting for the user. */
  'agent.counts'(): WorkingCounts
  /** Notices waiting on a person, shared by every device paired with this computer. */
  'notices.list'(): import('./chat/notices').NeedsYouNotice[]
  'notices.dismiss'(id: string): void
  'notices.clear'(): void
  /**
   * **Fix it** on a notice: a failing check on the person's pull request goes to the thread already on it, or starts one
   * on its branch. Returns the thread doing it.
   */
  'notices.fix'(id: string): { taskId: string | null }
  'notifications.register'(token: string, computerId: string, categories?: string[]): void
  'notifications.unregister'(): void
  /**
   * The threads this device shows the person right now, repeated every minute while they stay in front and sent empty
   * when none is; the host sends no push about a thread someone is looking at.
   */
  /**
   * `present`: the person is using this device right now (a desktop app in front, or the phone app open), so news shows
   * there in the app's own notifications and no other device needs to raise one.
   */
  'notifications.viewing'(sessionIds: string[], present?: boolean): void
  /** Whether the person is using Ramu on another device right now, so this one raises no system notification. */
  'notifications.elsewhere'(): boolean
  /**
   * A desktop's answer about banners the host asked for in `notices:ask`, by their tokens. `shown`: the system showed it
   * and someone is using that computer, so the phone waits. `missed`: it did not, or nobody is. After `shown`, `opened`
   * says the person opened it and `left` that nobody is at the computer any more.
   */
  'notifications.banner'(answer: { tokens: string[]; state: import('./chat/noticeRouting').BannerState }): void
  /**
   * Until when what each push was about was dealt with, on any device, by the host's clock: a push whose `sentAt` is
   * later is still open. Keyed by the push's `key`.
   */
  'notifications.settled'(): Record<string, number>
  'liveActivity.status'(): { enabled: boolean }
  'liveActivity.register'(registration: MobileLiveActivityRegistration): { enabled: boolean }
  'liveActivity.unregister'(activityId: string): void
  'background.status'(): BackgroundStatus
  'background.stop'(): void
  'background.start'(): void
  'background.restart'(): void
  'background.keepAwake'(): { enabled: boolean; active: boolean; supported: boolean; error: string | null }
  'background.login'(enabled: boolean): { firstInstall: boolean }
  /** Whether this computer's service outlives the desktop app; off also turns off starting at login. Desktop only. */
  'background.keepRunning'(enabled: boolean): void
  /** Restarts this computer's service, then keeps the window as it is or reloads it, after a confirmation. Desktop only. */
  'background.restartService'(then: 'keep' | 'reload'): void
  /** The `ramu` command for terminals on this computer. The desktop answers these; they never reach a host. */
  'terminalCommand.status'(): import('./types').TerminalCommandStatus
  'terminalCommand.install'(): import('./types').TerminalCommandStatus
  'terminalCommand.remove'(): import('./types').TerminalCommandStatus
  /**
   * Access from other devices. These run only for the local desktop app, except device management
   * (`DEVICE_MANAGEMENT_METHODS` in `devicePermissions.ts`), which a paired full-access device may also use with the
   * settings permission.
   */
  'network.status'(): NetworkStatus
  'network.configure'(input: NetworkSettingsInput): NetworkStatus
  /** A new one-time code. `owner` names the dialog that made it: its next offer replaces this one while unused. */
  'network.pair'(role?: 'owner' | 'viewer', owner?: string): PairingOffer
  /** Withdraws an unused offer; false when it was already used, expired or unknown. */
  'network.cancelOffer'(offerId: string): boolean
  /** What became of one offer: pending, redeemed by a device, cancelled or expired. */
  'network.offer'(offerId: string): PairingOfferStatus
  /** Pairs a device that asked, spending the given open offer (and its access). */
  /** `readsThreads` lets a host's agents read a thread here by its link; pass it only where the approval says so. */
  'network.approveRequest'(requestId: string, access: 'owner' | 'viewer', readsThreads?: boolean): NetworkStatus
  'network.denyRequest'(requestId: string): NetworkStatus
  /** Stops the Ramu service holding this host's port, when Settings offered to (`errorHolder.stoppable`). */
  'network.stopPortHolder'(pid: number): NetworkStatus
  /** Sets where a paired device's permission stands: allowed, ask first or blocked. Host-only. */
  'network.setDevicePermission'(
    deviceId: string,
    permission: import('./devicePermissions').DevicePermission,
    setting: import('./devicePermissions').PermissionSetting,
  ): NetworkStatus
  /** Answers a device's request for a permission: for how long, or declined. Host-only. */
  'network.decidePermission'(requestId: string, answer: import('./devicePermissions').PermissionAnswer): NetworkStatus
  /** What newly paired full-access devices hold. Host-only. */
  'network.setDefaultPermissions'(permissions: import('./devicePermissions').DevicePermission[]): NetworkStatus
  /** What the calling device holds on this host. This computer itself holds everything. */
  'device.permissions'(): import('./devicePermissions').DevicePermissionsView
  /** Asks the person at the host for a permission this device lacks. */
  'device.requestPermission'(permission: import('./devicePermissions').DevicePermission): void
  /** A one-time code that only pairs this device's own computer for agents. Needs the Agents permission. */
  'device.agentPairing'(): { code: string }
  /** Invites the person at this host to connect back to the calling computer with the code it made for that. */
  'device.inviteBack'(invite: Pick<import('./types').PairBackInvite, 'name' | 'urls' | 'code' | 'expiresAt'>): void
  /** Invitations from paired computers to connect back to them. Host only. */
  'network.pairBackInvites'(): import('./types').PairBackInvite[]
  /** Answers an invitation, accepted or not, so it is not offered again. Host only. */
  'network.dismissPairBack'(id: string): void
  'network.revoke'(deviceId: string): NetworkStatus
  /** Removes every paired phone and computer except the calling one; linked hosts and this computer keep working. */
  'network.revokeOthers'(): NetworkStatus
  /** Days an unused device stays paired (1 to 3650), `never`, or null for the server default. Host-only, like the rest of `network.*`. */
  'network.setDeviceLifetime'(days: number | 'never' | null): NetworkStatus
  /** A tunnel's https:// address for this host, or null to remove it. */
  'network.setPublicUrl'(url: string | null): NetworkStatus
  /** Runs a tunnel for this host (turning on access for this computer only if it is off), or stops it with null. */
  'network.setTunnel'(choice: TunnelChoice | null): NetworkStatus
  /** Gives this host's Ramu Link slot back (or leaves the waitlist) and stops the link if it is the choice. Host only. */
  'network.releaseLink'(): NetworkStatus
  /**
   * When every one of the account's Ramu Links is taken, gives back the one another of its hosts holds, then takes this
   * host's own. Host only.
   */
  'network.releaseOtherLink'(hostId: string): NetworkStatus
  /** How this host is reached from anywhere (its tunnel and Ramu Link), for a paired device such as a phone. */
  'network.link'(): { tunnel: NetworkStatus['tunnel'] | null }
  /** Turns on Ramu Link for this host; a paired device needs the settings permission. */
  'network.useLink'(): { tunnel: NetworkStatus['tunnel'] | null }
  /** One device's pairing lifetime: days, never, or back to this host's default. Host only. */
  'network.setDeviceExpiry'(deviceId: string, days: number | 'never' | 'default'): NetworkStatus
  /** Renames a paired device as this host lists it; `null` gives it back the name it paired with. */
  'network.renameDevice'(deviceId: string, name: string | null): NetworkStatus
  /** Names this host for every device and host that sees it; `null` goes back to the computer's own name. */
  'network.renameHost'(name: string | null): HostNameInfo
  /**
   * A paired device saying what it runs on, so this host shows the right icon and OS for it. A computer also says its
   * own name, which replaces the one it paired with but never a name someone chose for it.
   */
  'device.describe'(os: import('./types').DeviceOs, name?: string): void
  /** Renames the calling device as the host lists it; `null` gives it back the name it paired with. */
  'device.rename'(name: string | null): void
  /** What this host is called, and the computer's own name when the person chose another. */
  'host.name'(): HostNameInfo
  /** Hosts only: the most access threads that paired host starts here may have. */
  'network.setHostAccess'(deviceId: string, access: 'edits' | 'auto' | 'full'): NetworkStatus
  /** Hosts only: whether that paired host's agents may read a thread here by its link. */
  'network.setHostReadsThreads'(deviceId: string, readsThreads: boolean): NetworkStatus
  /** Other hosts this host's agents may start threads on. */
  'network.agentHosts'(): import('./types').AgentHostSummary[]
  /** Pairs this host with another as a host pairing, using a code from `ramu pair` there. */
  'network.addAgentHost'(address: string, code: string, name?: string): import('./types').AgentHostSummary[]
  'network.forgetAgentHost'(id: string): import('./types').AgentHostSummary[]
  'network.linkAccountHost'(listedId: string): import('./types').AgentHostSummary[]
  /** Revokes an incoming host link (either a `kind: 'host'` device or a computer's agent pairing + Agents grant). */
  'network.revokeAgentHost'(deviceId: string): NetworkStatus
  /** Computers this app is connected to, all at once. Handled by the desktop app itself. */
  'computers.settings.invoke'(id: string, method: string, args: unknown[]): unknown
  'computers.settings.get'(id: string): SettingsSnapshot
  'computers.settings.patch'(id: string, edits: SettingEdit[]): SettingsSnapshot
  'computers.list'(): Computers
  'computers.scope'(id: string | null): Computers
  'computers.tasks.invoke'<M extends HostTaskMethod>(
    id: string,
    method: M,
    args: Parameters<RamuMethods[M]>,
  ): ReturnType<RamuMethods[M]>
  /** Runs an allow-listed method on one host's server, whichever window asks. Same as `RamuBridge.invokeOn`. */
  'computers.invoke'(id: string, method: string, args: unknown[]): unknown
  'computers.overview'(id: string): HostOverview
  /** Opens the live view window above other apps, or closes it. Desktop only. */
  'live.window'(open: boolean, hideFromSharing?: boolean): void
  /** From the live view window or an artifact's own window: bring the main window forward on that thread. */
  'live.open'(hostId: string, taskId: string): void
  'live.close'(): void
  /** Files of other hosts being saved to this computer's Downloads, and the ones just saved. Desktop only. */
  'hostDownloads.list'(): import('./hostDownload').HostDownload[]
  /** Starts saving one, or answers with the download of it already under way. */
  'hostDownloads.start'(hostId: string, taskId: string, repoId: string, path: string): string
  /** Goes on with a failed one from where it stopped. */
  'hostDownloads.retry'(id: string): void
  /** Stops one and removes what was saved so far. */
  'hostDownloads.cancel'(id: string): void
  /** Forgets a finished or failed one; a finished file stays. */
  'hostDownloads.dismiss'(id: string): void
  /** Opens a finished one in its app. Refused for programs, scripts and installers. */
  'hostDownloads.open'(id: string): void
  'hostDownloads.reveal'(id: string): void
  /** Artifacts installed as apps on this desktop: each has a launcher that opens it in its own window. Desktop only. */
  'artifactApps.list'(): import('./artifacts').InstalledArtifactApp[]
  /**
   * Adds or refreshes an artifact's launcher in the system's app list, with its title and a 512 px PNG of its icon as
   * a data URL. Desktop only.
   */
  'artifactApps.install'(app: import('./artifacts').InstalledArtifactApp, iconPng: string): void
  'artifactApps.remove'(hostId: string, artifactId: string): void
  /** Opens an artifact in its own window, or brings that window forward. Desktop only. */
  'artifactApps.open'(hostId: string, artifactId: string): void
  /** Memory the desktop app's own windows and browser tabs use, in bytes. */
  'computers.appMemory'(): number
  /** Notes in the desktop's own log that a conversation was behind its host and was read again. Desktop only. */
  'computers.missedRows'(id: string, sessionId: string, why: import('./chat/missedRows').MissedWhy, rows: number): void
  /** Memory (bytes) and CPU (percent of one core) used by the desktop app's own processes. */
  'computers.appUsage'(): { rssBytes: number; cpu: number }
  /** The threads this window shows from a host: only they stream in full, and the host's other threads arrive in brief. */
  'computers.threads'(id: string, sessionIds: string[]): void
  'computers.navigate'(id: string, destination: HostDestination): void
  'computers.navigation.ready'(): void
  /** The hosts whose workspace stores this window shows besides its own; their host events reach it while on screen. */
  /** Brings a computer's window to the front. Rejects when it cannot be reached. */
  'computers.open'(id: string): void
  /** `alternates` are the link's https backup addresses, tried in turn only when the one before cannot be reached. */
  'computers.pair'(url: string, code: string, name?: string, alternates?: string[], key?: string): Computers
  /** Asks a nearby host to pair; a person there allows it when both show the number sent as `computers:pairCode`. */
  'computers.pairByRequest'(url: string, name?: string): Computers
  /** Asks a host listed in this person's Ramu account to pair; the number to match arrives as `computers:pairCode`. */
  'computers.pairThroughAccount'(listedId: string, name?: string): Computers
  'computers.cancelPairRequest'(): null
  'computers.sshHosts'(): string[]
  /** Nearby hosts heard on this computer's networks. Browsing runs here, never on a selected host, and lists only. */
  'computers.discovery.start'(): NearbyHostsState
  'computers.discovery.state'(): NearbyHostsState
  'computers.discovery.stop'(): NearbyHostsState
  /** Adds a computer over SSH: `target` is user@host or an alias from ~/.ssh/config. */
  'computers.pairSsh'(target: string, name?: string): Computers
  'computers.forget'(id: string): Computers
  'computers.retry'(id: string): Computers
  /**
   * Moves a saved host to a new address after that address proves it is the host paired with; otherwise changes nothing.
   * The person's choice keeps that route, plain http included.
   */
  'computers.reviewAddress'(id: string, url: string): ReviewAddressResult
  'computers.update'(
    id: string,
    /** `name: null` goes back to the host's own name, which then follows the host and its Ramu account listing. */
    changes: {
      name?: string | null
      enabled?: boolean
      retryMode?: 'events' | 'periodic'
      routeMode?: 'auto' | 'manual'
    },
  ): Computers
  /** Renderer acknowledgement after its workspace has been safely persisted. */
  'skills.list'(taskId: string): SkillInfo[]
  'routines.list'(): Routine[]
  /** What agents did by themselves under the autonomy policy's Undo tier, newest first. */
  'autonomy.activity'(): import('./autonomyActivity').AutonomyActivityEntry[]
  /** Reverses one of them. */
  'autonomy.undo'(id: string): import('./autonomyActivity').AutonomyActivityEntry
  'routines.save'(input: RoutineInput, id?: string): Routine
  'routines.pause'(id: string, paused: boolean): Routine
  'routines.delete'(id: string): void
  /** A reminder or untilDone routine is done for this occurrence. */
  'routines.markDone'(id: string): Routine
  'routines.snooze'(id: string, until: number): Routine
  /** "Just the next one": a reminder's next time is skipped and its message comes at `at` instead. */
  'routines.moveNext'(id: string, at: number): Routine
  /** About how often a routine would start in a month and what a run has cost lately, for its limit. */
  'routines.estimate'(input: RoutineInput, id?: string): import('./types').RoutineEstimate
  /** Where each connector trigger stands on this host; null on a host without connector triggers. */
  /** Routine templates from Ramu and installed plugins, each added in one click. */
  'routines.templates'(): import('./routineTemplates').RoutineTemplate[]
  'routines.triggers'(): Record<
    import('./routineTriggers').TriggerNeed,
    import('./routineTriggers').TriggerState
  > | null
  'routines.runNow'(id: string): RoutineRun
  'routines.runs'(id?: string): RoutineRun[]
  /** One routine's whole run history, newest first, a page at a time; `cursor` is the previous page's `next`. */
  'routines.runsPage'(id: string, cursor: string | null, limit: number): import('./paging').Page<RoutineRun>
  'routines.preview'(rule: RoutineRule, timezone: string): number[]
  /** The latest requests a webhook routine received, newest first. */
  'routines.deliveries'(id: string): import('./types').WebhookDelivery[]
  /** Starts a run from a delivery again, whatever its outcome was (a filter that was too strict, a paused routine). */
  'routines.replay'(id: string, deliveryId: string): import('./types').WebhookDelivery
  /** Starts a run from a made-up request shaped like the preset expects. */
  'routines.sendTest'(id: string): import('./types').WebhookDelivery
  /** Where senders reach this routine, through every route the host has, and its signing secret for copying. */
  'routines.webhook'(id: string): { path: string; urls: { url: string; via: string }[]; secret: string | null }
  /** A new address and secret; the old ones stop working at once. */
  'routines.rotateWebhook'(id: string): Routine
  /** A secret the sender chose (Sentry gives you one), or null to sign nothing. */
  'routines.setWebhookSecret'(id: string, secret: string | null): Routine
  /** The routine project's repositories on GitHub, to create its webhook on. */
  'routines.githubRepos'(id: string): { repoId: string; name: string; slug: string }[]
  /** A project's repositories on GitHub; a routine there can start from new issues and pull requests. */
  'routines.projectGithubRepos'(projectId: string): { repoId: string; name: string; slug: string }[]
  /** A project's repositories on a Git host whose CI a "Check failed" routine reads, with their default branches. */
  'routines.checkRepos'(projectId: string): import('./checkTriggers').CheckRepository[]
  /** Creates the webhook on that repository with the routine's HTTPS address, secret and events. */
  'routines.connectGithub'(id: string, repoId: string): Routine
  /** Each routine's standby, the linked hosts a routine can move to, and the copies this host keeps as a standby. */
  'routines.failover'(): import('./types').RoutineFailoverStatus
  /** Moves a routine with its state to a linked host (by its id in `routines.failover` links): made there, then removed here. */
  'routines.move'(id: string, linkId: string): void
  /** Moves a routine taken over while its host was offline back to that host. */
  'routines.moveBack'(id: string): void
  /** Clears the notice that a routine moved here while its host was offline. */
  'routines.dismissMoved'(id: string): Routine
  /** Sends a routine's results to the chat app conversation that asked for it, or leaves them in Ramu. */
  'routines.answerChatOffer'(id: string, accept: boolean): Routine
  /** Daily recaps are gone; apps released with them still ask, and get an empty answer. */
  'recaps.get'(): { items: never[]; generatedAt: null; generating: false; error: null }
  'memory.get'(): MemorySnapshot
  'memory.save'(input: MemoryInput, id?: string): Memory
  'memory.archive'(id: string): Memory
  'memory.restore'(id: string): Memory
  'memory.delete'(id: string): void
  'memory.history'(
    id: string,
  ): { action: string; actor: string; reason: string | null; before: Partial<Memory> | null; at: number }[]
  /** The person's "Not relevant" on a note a turn used: later requests like `request` rank it lower. */
  'memory.notRelevant'(id: string, request: string): void
  /** Undo from the chat for an agent's save or rewrite of a note, refused when the note changed since. */
  'memory.undoChange'(id: string): Memory
  'memory.dream'(): MemorySnapshot
  /**
   * Keeps notes another host sent under their own ids: a copy the person chose, or personal notes following them. A note
   * held here is replaced only by a newer version (`updatedAt`); `from` names the host they came from.
   */
  'memory.adopt'(notes: import('./types').MemoryCopy[], from: string): { added: number; updated: number; kept: number }
  /** Other tools whose memories are on this host. */
  'memory.importSources'(): import('./types').MemoryImportSource[]
  /** What one tool, or with `file` the file or folder at `path`, holds that Ramu does not have yet. Saves nothing. */
  'memory.importPreview'(source: {
    tool: import('./types').MemoryImportTool
    path?: string
  }): import('./types').MemoryImportPreview
  /** Saves the notes chosen from a preview, except any Ramu has since got. */
  'memory.import'(tool: import('./types').MemoryImportTool, notes: MemoryInput[]): { added: number; existing: number }
  /** What Continue on another host shows and sends, read on the thread's own host. */
  'threads.continuationPackage'(taskId: string): import('./continuation').ContinuationPackage
  /**
   * What this host would do with a continued thread: its project, the model it would run (this host's own default),
   * where a clone would go.
   */
  'threads.prepareContinuation'(repo: Pick<import('./continuation').ContinuationRepo, 'remoteUrl' | 'repoName'>): {
    host?: import('./continuation').ContinuationHost
    match: import('./continuation').ContinuationMatch | null
    settings: AgentSettings
    parent: string
  }
  'threads.continueHere'(start: import('./continuation').ContinuationStart): StartedThread
  /** The model and access a chat continued here would run with, and why this host cannot take it when it cannot. */
  'threads.prepareChat'(): {
    settings: AgentSettings
    /** Only from an older host, whose chats in the app can be turned off. */
    blocked?: 'chats-off'
    host?: import('./continuation').ContinuationHost
    /** Absent from a host before chat instructions. */
    instructions?: true
  }
  /** Starts a chat a person sent here from another host, listed under Chats. */
  'threads.continueChatHere'(start: import('./continuation').ContinuationChatStart): StartedThread
  /** Where another host clones a project from: its one repository's remote. Null without one or with several. */
  'projects.cloneSource'(projectId: string): { remoteUrl: string; repoName: string } | null
  /** Continue in a new worktree: a linked thread on a new branch with this conversation and the uncommitted changes. */
  'threads.continueInWorktree'(sessionId: string, settings?: AgentSettings): StartedThread
  /**
   * The thread goes on in another repository or worktree with its conversation; the folder it leaves stays as it is.
   * `waits`: its agent is working, so it moves once the turn ends.
   */
  'threads.changeFolder'(taskId: string, folder: import('./types').ThreadFolder): { waits: boolean }
  /**
   * **Fork from here**: a new thread in the same checkout, on the same model, that knows the conversation up to and
   * including the reply at `replySeq` (the provider's own fork of its session where it can, a brief otherwise).
   */
  'threads.fork'(sessionId: string, replySeq: number): StartedThread
  /**
   * **Merge back**: sends the fork's latest reply, with a link to it, to the thread it came from; `done` marks the fork
   * done.
   */
  'threads.mergeBack'(forkTaskId: string, options: { done?: boolean }): import('./chat/threadFork').MergeBackResult
  /** Other hosts' threads this host holds a checkpoint of and could continue, newest first. */
  'threads.checkpoints'(): import('./continuation').CheckpointCopy[]
  /** Continues another host's thread here from its last checkpoint; that host's copy stops once it is back. */
  'threads.continueFromCheckpoint'(taskId: string): StartedThread
  /** Stops a thread (or every thread, when none is named) following a thread it messaged; its reports no longer go there. */
  'threads.unfollow'(threadId: string, followerTaskId?: string): void
  /**
   * The person takes over a thread another thread here started or follows: it stops reporting there and becomes their
   * own. False when it reports to no thread here.
   */
  'threads.stopReporting'(threadId: string): { stopped: boolean }
  /** A chat or another thread takes this thread's reports from now on. False when they already go there. */
  'threads.follow'(threadId: string, followerTaskId: string): { following: boolean }
  /** Labels the original thread once its continuation has started. */
  'threads.noteContinued'(taskId: string, event: import('./continuation').ContinuedEvent): void
  /** Where the folder picker starts: home, the computer's root, each mounted drive, then project folders. */
  'folders.places'(): HostPlace[]
  /** One folder's subfolders. `path` is absolute, or starts with `~` for the host's home folder. */
  'folders.list'(path: string): HostFolderListing
  /** Folders whose name contains the text, below the host's home and project folders, repositories first. */
  'folders.search'(query: string): import('./workspace/hostFolders').HostFolder[]
  'folders.create'(parent: string, name: string): string
  /** Clones into a new folder. A client-chosen `cloneId` lets progress be read and the clone cancelled. */
  'folders.clone'(parent: string, name: string, url: string, cloneId?: string): string
  /** How far a running clone has got; null when it is not running (finished, cancelled or unknown). */
  'folders.cloneProgress'(cloneId: string): {
    phase: string
    percent: number | null
    running: boolean
    transport?: 'ssh' | 'https'
    fellBack?: boolean
  } | null
  /** Stops a running clone and removes the folder it was filling. */
  'folders.cancelClone'(cloneId: string): boolean
  'folders.addProject'(path: string): { project: Project; repositories: Repository[] }
  /** Git repositories on the host worked in lately and not yet added, newest first, for adding in one click. */
  'folders.recentRepositories'(): import('./workspace/hostFolders').RecentRepository[]
  /** Clones of `repository` (`owner/repo`) on `origin` (such as `github.com`) already on the host. */
  'folders.findCheckouts'(repository: string, origin: string): import('./workspace/hostFolders').FoundCheckout[]
  /** Connects a clone of that repository to its project, or makes it one. Refused for any other repository. */
  'folders.connectCheckout'(
    path: string,
    repository: string,
    origin: string,
  ): { project: Project; repository: Repository }
  'projects.list'(): Project[]
  /**
   * Picks the destination project for a first prompt before any thread exists; ambiguous or unknown asks the person.
   * With `split`, a request that needs work in several projects returns `split`. `others` adds projects on the client's
   * other hosts (ids are the client's own), so one prompt can reach them; `localHost` is this host's name as the client
   * shows it, so a prompt can tell copies of a project apart.
   */
  'projects.route'(
    prompt: string,
    settings: AgentSettings,
    options?: { others?: RoutingCandidate[]; localHost?: string },
  ): RoutingOutcome
  'projects.setup'(projectId: string | null): ProjectSetup
  /**
   * An empty project, as `project_create` makes it: a folder with a Git repository and a first commit, added as a
   * project. Older apps may send a `stack`, which changes nothing. `parent` is the host folder it goes in; the usual place
   * (`projects.defaultParent`, beside the person's other repositories) when omitted.
   */
  'projects.create'(input: { name: string; stack?: import('./stacks').StackId; parent?: string }): {
    project: Project
    path: string
  }
  /** Where a new project's folder goes when the person does not choose: beside their other repositories. */
  'projects.defaultParent'(): string
  'projects.inspect'(dir: string): FolderInspection
  /** Adds the Git repository a folder is in, or the plain folder itself; repositories inside it are not added with it. */
  'projects.addFolder'(dir: string): { project: Project; repositories: Repository[] }
  'repos.list'(projectId: string): Repository[]
  /** Only older apps call this. One entry holds one repository, so a second is refused; a project works across several. */
  'repos.add'(projectId: string, dir: string): Repository
  'repos.pick'(purpose?: 'project' | 'repository'): string | null
  'workspaces.list'(): WorktreeWorkspace[]
  'workspaces.rename'(workspaceId: string, name: string, before: string): WorktreeWorkspace
  /** Removes a worktree workspace no thread uses: its clean worktrees and its record, keeping the branches. */
  'workspaces.remove'(workspaceId: string): void
  /** Every thread; with options, open threads, the newest finished ones and those kept, the rest paged by `tasks.donePage`. */
  'tasks.list'(options?: import('./doneThreads').ThreadListOptions): Task[]
  /** The projects, threads and sessions a list of hosts shows, in one read; `known` is the key of the last one held. */
  'tasks.overview'(known?: string): import('./hostOverview').HostLists
  /** For apps from before `tasks.donePage`: finished threads of any list after the cursor, newest first, and how many are left after them; `limit` 0 reads only the count. */
  'tasks.olderDone'(cursor: import('./doneThreads').DoneCursor, limit: number): { tasks: Task[]; remaining: number }
  /**
   * The finished threads of one list after the cursor (from the newest when null), newest first, and how many of that
   * list are left after them; `limit` 0 reads only the count.
   */
  'tasks.donePage'(
    cursor: import('./doneThreads').DoneCursor | null,
    limit: number,
    filter: import('./donePages').DoneFilter,
  ): { tasks: Task[]; remaining: number }
  /** Whether this host deleted the thread, and whether it was a project; null when it has no record of that. */
  'tasks.deleted'(taskId: string): { project: boolean } | null
  'tasks.agentDefaults'(
    projectId: string,
    defaultProvider: AgentSettings['provider'],
  ): import('./workspace/agentDefaults').ProjectAgentDefaults
  'tasks.workspaceOptions'(projectId: string): {
    defaultCheckoutMode: 'current' | 'worktree'
    branchPrefix: string
    branchNaming: BranchNamingStrategy
    branchInstructions: string
    /** The prefixes a branch named by type of work gets; older hosts leave them out. */
    branchTypes?: string[]
    configSource?: 'ramu.json' | '.ramu/config.json'
    configError?: string
    worktreeUnavailable: string | null
    /** Threads whose changes are still uncommitted in the project's own checkout. */
    uncommittedThreads?: string[]
  }
  'tasks.plan'(
    projectId: string,
    title: string,
    repoIds: string[],
    choice?: BranchChoice,
    naming?: { branchPrefix: string; strategy: BranchNamingStrategy },
  ): WorktreePlanEntry[]
  'tasks.generateBranch'(
    projectId: string,
    title: string,
    intent: BranchNamingIntent,
    requestId?: string,
    thread?: WorkModel,
  ): BranchChoice
  'tasks.cancelBranch'(requestId: string): void
  'tasks.create'(input: CreateTaskInput, plan?: WorktreePlanEntry[]): Task
  'tasks.setup'(taskId: string): RepositoryBinding[]
  /**
   * `tasks.create`, then `tasks.setup` for a worktree, then `agent.start`, in one call. A failure after the thread
   * exists comes back as `error` with its `task` (and no session), so the caller can keep and retry it.
   */
  'thread.start'(
    /** `messageId` names the first message, as in `agent.start`. */
    input: CreateTaskInput & { messageId?: string },
    plan: WorktreePlanEntry[] | undefined,
    prompt: string,
    settings?: AgentSettings,
    attachments?: string[],
    context?: FileContext[],
  ): { task: Task; session: AgentSessionInfo | null; error?: string }
  /**
   * The same, answering as soon as the thread exists: the host sets it up and starts its agent on its own, so the thread
   * opens and lists at once and nothing waits on the screen that asked. `link` also links it to a pull request once
   * its agent runs. Until then `thread.pendingStart` reads its first message and how far the start got.
   */
  'thread.begin'(
    input: CreateTaskInput & { messageId?: string },
    plan: WorktreePlanEntry[] | undefined,
    prompt: string,
    settings?: AgentSettings,
    attachments?: string[],
    context?: FileContext[],
    link?: { repoId: string; url: string; purpose: 'work' | 'review' },
  ): { task: Task }
  /**
   * Opens a pull request in a thread in one call: the thread already on it (`existing`), or a new worktree on its branch
   * made at once whose agent catches up on it (`work`) or reviews it read-only (`review`). The description is read and
   * the agent started on the host, as `thread.begin` does, so the screen that asked waits on nothing.
   */
  'thread.beginPullRequest'(
    taskId: string,
    repoId: string,
    url: string,
    purpose: 'work' | 'review',
    projectId: string,
    settings?: AgentSettings,
  ): { task: Task } | { existing: string }
  /**
   * Reverts a merged pull request (see `forge.revertPullRequest`); a revert that conflicts starts a thread in `projectId`
   * on the revert's branch, named in the answer, to resolve the conflicts and open the pull request.
   */
  'thread.beginRevert'(
    taskId: string,
    repoId: string,
    url: string,
    projectId: string,
    settings?: AgentSettings,
  ): import('./types').PullRequestRevert
  /**
   * Rebases a stack (see `forge.rebaseStack`); a layer that conflicts starts a thread in `projectId` on its branch, named
   * in the answer, to resolve the conflicts and push it.
   */
  'thread.beginStackRebase'(
    taskId: string,
    repoId: string,
    url: string,
    projectId: string,
    settings?: AgentSettings,
  ): import('./types').PullRequestStackRebase
  /** A thread `thread.begin` made whose agent has not started yet; null once it runs, or for any other thread. */
  'thread.pendingStart'(taskId: string): PendingThreadStart | null
  /** Tries a failed start again: sets the thread up where it needs it and starts its agent with the first message. */
  'thread.retryStart'(taskId: string): void
  /** Starts one thread in a project on this host for a person on another host's New thread box, at the project's default checkout. */
  'threads.startInProject'(
    input: { projectId: string; title: string; prompt: string },
    settings: AgentSettings,
  ): StartedThread
  /** Start a thread from this, on a reply in a chat: a thread in the picked project that reports back to the chat. */
  'threads.startFromChat'(
    chatSessionId: string,
    input: { projectId: string; title: string; prompt: string },
    settings: AgentSettings,
  ): StartedThread
  /** Turns a chat an older build bound to a project back into a chat; refused with a reason when it has worktree files or changes. */
  'threads.makeChat'(taskId: string): void
  'tasks.rename'(taskId: string, title: string): Task
  /** AI-written title. An automatic call leaves a title the user typed alone; `force` replaces it. */
  'tasks.generateTitle'(taskId: string, settings: AgentSettings, force?: boolean): Task
  /** An AI-written title to offer in a rename field. It changes nothing: `tasks.rename` stores the name the person keeps. */
  'tasks.suggestTitle'(taskId: string, settings: AgentSettings): { title: string }
  /**
   * `by` names who archived it when that is not the person: a thread's agent or Ramu on its own. Only the host's own
   * calls set it.
   */
  'tasks.archive'(taskId: string, archived: boolean, by?: import('./archivedThreads').ArchivedBy): Task
  /** The routines, waits and reminders that depend on these threads, to ask about before they go away. */
  'routines.ofThreads'(taskIds: string[]): import('./chat/threadRoutines').ThreadRoutines
  /** Archives a thread for the person, who agreed that the routines sending into it pause and its waits end. */
  'tasks.archivePausing'(taskId: string): Task
  /** Takes back `tasks.archivePausing`: the thread, its routines and its waits are as they were. */
  'tasks.undoArchive'(taskId: string): Task
  /** Archived threads, newest first, a page at a time after `cursor`; `query` keeps those whose title holds it. */
  'tasks.archived'(
    cursor: import('./archivedThreads').ArchivedCursor | null,
    limit: number,
    query?: string,
  ): { tasks: Task[]; remaining: number }
  /** Every archived thread and when it was archived: what **Delete all** asks the person to confirm. */
  'tasks.archivedRefs'(): import('./archivedDeletion').ArchivedRef[]
  /**
   * Deletes, on the host and without force, those of `refs` still archived as they were; it answers at once and the job
   * goes on by itself. A call during a job adds to it.
   */
  'tasks.deleteArchived'(
    refs: import('./archivedDeletion').ArchivedRef[],
  ): import('./archivedDeletion').ArchivedDeletion
  /** The host's running or latest **Delete all**, or null since the host started. */
  'tasks.archivedDeletion'(): import('./archivedDeletion').ArchivedDeletion | null
  'tasks.pin'(taskId: string, pinned: boolean): Task
  /** Saves the person's own list order: each thread with its place. */
  'tasks.reorder'(places: [taskId: string, place: number][]): void
  /** What a small model suggests for grouping this host's projects; it changes nothing. */
  'projects.suggestGroups'(): import('./chat/tidyUp').TidySuggestion
  /** Puts projects in a group the person made, changes that group, or takes them out of it. */
  'tasks.group'(groups: [taskId: string, group: import('./types').ProjectGroup | null][]): void
  /**
   * `stopTurn` also stops the turn the thread's agent is working on, which the person agreed to. `byAgent` records
   * the commands it stops as stopped by an agent or Ramu, not by the person.
   */
  'tasks.done'(taskId: string, done: boolean, stopTurn?: boolean, byAgent?: boolean): Task
  /** What marking the thread done would stop, so the person can confirm first. */
  'tasks.doneImpact'(taskId: string): ThreadDoneImpact
  'tasks.delete'(
    taskId: string,
    removeWorktrees: boolean,
    review?: import('./chat/taskRemoval').TaskRemovalReview,
    /** What becomes of the project's own folder; without it, it goes to the trash. */
    folder?: import('./projectFolder').FolderChoice,
  ): import('./projectFolder').FolderOutcome | null
  /** A project's own folder and whether it can go when the project is deleted; null when it has none. */
  'tasks.folderImpact'(taskId: string): import('./projectFolder').ProjectFolder | null
  /** Folders of deleted projects, and leftovers, still in the trash. */
  'trash.folders'(): import('./projectFolder').TrashedFolder[]
  /** Puts one of them back where it was. */
  'trash.restoreFolder'(stepId: string): import('./projectFolder').RestoredFolder
  /** Threads past their cleanup time that cleanup left alone because their work is not committed and pushed. */
  'threads.held'(): import('./threadCleanup').HeldThread[]
  /** **Keep**: cleanup never touches the thread again. */
  'threads.keep'(taskId: string): void
  /** **Push**: pushes the branches of a held thread's worktrees. */
  'threads.pushHeld'(taskId: string): void
  /** **Discard**: deletes a held thread with its worktrees and the changes in them. */
  'threads.discardHeld'(taskId: string): void
  /** `folder` renames its folder on the host too, to the same name or `folderName`; the service checks and undoes it as one. */
  'projects.rename'(projectId: string, name: string, options?: { folder?: boolean; folderName?: string }): Project
  /** Where the repository's folder would go with this name, and why it cannot; a host without it renames names only. */
  'projects.folderRename'(projectId: string, name: string): import('./workspace/repositoryRename').RepositoryFolderPlan
  'projects.setRouting'(projectId: string, aliases: string[], description: string): Project
  'projects.reorder'(projectIds: string[]): Project[]
  /** Each project's icon by project id: which kind shows and a key that changes with the image. */
  'projects.icons'(): Record<string, import('./projectIcon').ProjectIconInfo>
  /** A project's icon image, read once per key; null while it shows a monogram. */
  'projects.icon'(projectId: string): import('./projectIcon').ProjectIconImage | null
  /** Images in the project's folder that could be its icon, best first, for **Change icon…**. */
  'projects.iconCandidates'(projectId: string): import('./projectIcon').ProjectIconCandidate[]
  /** **Change icon…**, **Use detected icon** and **Use initials**: saved on the host, so every device shows it. */
  'projects.setIcon'(
    projectId: string,
    choice: import('./projectIcon').ProjectIconChoice,
  ): import('./projectIcon').ProjectIconInfo
  /** With `deleteThreads`, deletes the project's threads too, archived ones included; folders on disk always stay. */
  'projects.remove'(projectId: string, options?: { deleteThreads: true }): void
  'projects.reveal'(projectId: string): void
  'projects.finishedWork'(projectId: string): import('./types').ProjectFinishedWork
  'projects.setFinishedWork'(
    projectId: string,
    choice: import('./types').FinishedWork,
  ): import('./types').ProjectFinishedWork
  'projects.actions'(projectId: string): ProjectAction[]
  'projects.setActions'(projectId: string, actions: ProjectAction[]): ProjectAction[]
  'projects.actionSettings'(projectId: string): ProjectActionSettings
  'projects.setActionVisibility'(projectId: string, actionId: string, hidden: boolean): ProjectActionSettings
  'projects.resetActionOrder'(projectId: string): ProjectActionSettings
  'projects.reorderActions'(projectId: string, actionIds: string[]): ProjectActionSettings
  /** The isolated workspaces that still have a copy of the repository; ones whose copy is gone are left out. */
  'repos.removalReview'(repoId: string): RepositoryUse[]
  /** `detach` names the workspaces, from the review, whose copies the person agreed to remove; branches stay. */
  'repos.remove'(repoId: string, options?: { detach: string[] }): void
  'tasks.bindings'(taskId: string): RepositoryBinding[]
  /** Where a project's own folder is and whether it is there; absent on an older host. */
  'tasks.folder'(taskId: string): OwnFolder
  /** The threads a chat started and what is left of their checkouts, for the chat's Explorer. */
  'chats.touched'(chatId: string): TouchedProjects
  'settings.models.get'(): ModelPreferences | null
  'providers.status'(
    configuration?: ProviderConfiguration,
    checkLatest?: boolean,
    refresh?: boolean,
  ): Promise<ProviderStatus[]>
  /** One provider's status and its logins' sign-in, read alone so the others keep their last result. */
  'providers.statusOf'(
    provider: import('./types').AgentProvider,
    configuration?: ProviderConfiguration,
  ): Promise<ProviderStatus>
  /** Sign-in email per provider and login ID, for the logins whose CLI reports one. */
  'providers.accountEmails'(): Promise<Record<string, Record<string, string>>>
  /** Each login's sign-in email and whether it uses an API key, by provider and account, for naming logins. */
  'providers.accountLogins'(): Promise<Record<string, Record<string, AccountLogin>>>
  'mcpConnectors.status'(): McpConnectorManagement & {
    canAdminister: boolean
    /** Why not, when not: older hosts leave it out. */
    administerBlock?: import('./devicePermissions').AdministerBlock
  }
  'mcpConnectors.save'(
    input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>,
    connectionId?: string,
  ): McpConnectorConnection
  /** Where a server is used (every thread, projects, chat apps and who may use it there); its tool choices stay. */
  'mcpConnectors.setScope'(connectionId: string, scope: McpScope): McpConnectorConnection
  /** Who uses a server and where, in one step: its agents, their logins and its place. No approval moves to another login. */
  'mcpConnectors.setUse'(connectionId: string, use: import('./mcpUse').McpUse): McpConnectorConnection
  'mcpConnectors.account'(account: McpConnectorProviderAccount): void
  /** Drops a provider account from shared approvals; its provider login is untouched. */
  'mcpConnectors.removeAccount'(provider: McpConnectorProviderAccount['provider'], accountId: string): void
  'mcpConnectors.check'(connectionId: string, selection: McpConnectorSelection): Promise<McpConnectorInspection>
  /**
   * The last lines a local command wrote to its error output, credentials removed, for the server's details. Only who
   * may change servers reads them: they are the command's own text.
   */
  'mcpConnectors.output'(connectionId: string): string[]
  /**
   * Checks a server once and gives it to every listed provider login, each tool following the access mode, always
   * allowed, or left off; tools not named keep what was chosen before, else follow the access mode. The answer names its
   * tools only; `mcpConnectors.check` describes them.
   */
  'mcpConnectors.turnOn'(
    connectionId: string,
    logins: { provider: import('./types').AgentProvider; accountId: string }[],
    choices?: Record<string, import('./mcp').McpConnectorToolChoice>,
    /** `off` leaves every tool `choices` does not name off, as on the host the server was copied from. */
    others?: 'default' | 'off',
  ): Promise<McpConnectorInspection>
  /** Sets every tool that is on, of these servers or (null) all of them; returns what it replaced, for Undo. */
  'mcpConnectors.setApprovals'(
    connectionIds: string[] | null,
    choice: import('./mcp').McpServerChoice,
  ): import('./mcp').McpApprovalsBefore
  'mcpConnectors.restoreApprovals'(before: import('./mcp').McpApprovalsBefore): void
  /** Keeps every tool choice after a look at what the server changed; `catalogRevision` is the one those changes named. */
  'mcpConnectors.acceptChanges'(connectionId: string, catalogRevision: string): void
  /** Checks every shared connection a login could use again and returns its readiness. */
  'mcpConnectors.recheckAccount'(
    provider: McpConnectorProviderAccount['provider'],
    accountId: string,
    projectId: string | null,
  ): Promise<McpConnectorAccountReadiness[]>
  'mcpConnectors.approve'(
    input: Omit<McpConnectorGrant, 'id' | 'accountIds' | 'shared'> & { accountId: string },
  ): McpConnectorGrant
  /**
   * Starts OAuth sign-in on the host and returns the page to open there, or null when stored tokens already work.
   * Only the host's own window can run it: the callback is a loopback listener on the host.
   */
  'mcpConnectors.signIn'(connectionId: string): Promise<{ url: string } | null>
  'mcpConnectors.completeSignIn'(connectionId: string, address: string): Promise<boolean>
  'mcpConnectors.cancelSignIn'(connectionId: string): void
  /** Write-only: the value is stored on the host and never returned by any method. */
  'mcpConnectors.setCredential'(connectionId: string, name: string, value: string): Promise<void>
  'mcpConnectors.removeCredential'(connectionId: string, name: string): Promise<void>
  /** Removes Ramu's credentials and asks the service to revoke its OAuth tokens: `revoked`, `unsupported`, `failed` or `none`. */
  'mcpConnectors.disconnect'(connectionId: string): Promise<'none' | 'revoked' | 'unsupported' | 'failed'>
  /** Adds one identity's own account on a connection's server; it is signed in and approved on its own. */
  'mcpConnectors.splitForIdentity'(connectionId: string, identityId: string): McpConnectorConnection
  'mcpConnectors.remove'(connectionId: string): Promise<void>
  'mcpConnectors.checkCredentialStore'(): Promise<'available' | 'unavailable' | 'not-checked'>
  /** The servers declared in the person's own files and in every project, by address, with what each still needs. */
  'mcpConnectors.found'(): import('./mcpUse').FoundMcpServers
  /** Stops giving a server from before importing existed to every agent, in every project. Its own agents keep it. */
  'mcpConnectors.stopSharing'(key: string): void
  /** Drops an imported server's reminder that a header or variable still needs a value. */
  'mcpConnectors.dismissNeed'(connectionId: string, name: string): void
  /**
   * Copy a declared server's non-secret definition into MCP connector, for who and where `use` says. Connects nothing.
   * The other two forms are from older apps and import for one project.
   */
  'mcpConnectors.import'(
    ...args:
      | [key: string, use: import('./mcpUse').McpUse]
      | [projectId: string, key: string]
      | [key: string, projectId: string, providers: McpConnectorProviderAccount['provider'][]]
  ): McpConnectorConnection
  /** Write-only: store one header or environment secret on the host. Nothing reads the value back. */
  'mcpConnectors.setSecret'(connectionId: string, kind: 'header' | 'env', name: string, value: string): Promise<void>
  /** Remove one secret from a connection and delete its stored value. */
  'mcpConnectors.removeSecret'(connectionId: string, kind: 'header' | 'env', name: string): Promise<void>
  /**
   * Give a declared server to every provider and account, or stop. With a project the choice covers that project
   * only; `null` removes that choice (or the host-wide one). Takes effect for new sessions.
   */
  'mcpConnectors.share'(key: string, shared: boolean | null, projectId?: string): void
  /** Copy a skill from the person's own provider folder to every provider and account. Applies to new threads. */
  'skills.share'(name: string, shared: boolean | null, projectId?: string): void
  /**
   * The terminal command that signs a login in; `remote` for a person on another device, whose browser cannot reach this
   * host; `method` for a provider with another way to connect, which the login then uses once it is signed in.
   */
  'providers.loginCommand'(
    provider: ProviderStatus['provider'],
    configuration?: ProviderConfiguration,
    remote?: boolean,
    method?: LoginMethod,
  ): Promise<string | null>
  /**
   * In-app sign-in for runtimes without a login command. Resolves once signed in, or, for a browser sign-in that ends
   * with a code (the Antigravity CLI), with the page to open; `providers.completeSignIn` then finishes it.
   */
  'providers.signIn'(
    provider: ProviderStatus['provider'],
    accountId?: string,
    method?: AntigravitySignIn,
  ): Promise<{ url: string } | void>
  /** Finishes a browser sign-in with the code its page showed; `code` null abandons it. */
  'providers.completeSignIn'(
    provider: ProviderStatus['provider'],
    accountId: string,
    code: string | null,
  ): Promise<void>
  /** Signs one login in with an API key on the execution host; `key` null removes it so the subscription login is used. */
  'providers.setApiKey'(
    provider: ProviderStatus['provider'],
    accountId: string,
    variable: string,
    key: string | null,
  ): Promise<void>
  /** Installs the release that has waited a day; `now` installs the newest at once. */
  'providers.update'(provider: ProviderStatus['provider'], now?: boolean): Promise<ProviderStatus>
  'providers.updates'(): Promise<ProviderStatus[]>
  'providers.dismissUpdate'(provider: ProviderStatus['provider'], binary: string, latestVersion: string): void
  'providers.environment'(retry?: boolean): Promise<ProviderEnvironmentStatus>
  'providers.setEnvironment'(values: ProviderEnvironmentValues): Promise<ProviderEnvironmentStatus>
  'providers.pickBinary'(): string | null
  'settings.app.snapshot'(): SettingsSnapshot
  'settings.app.patch'(edits: SettingEdit[]): SettingsSnapshot
  /** A card of settings an agent asked to change, or null once it is gone. */
  'settings.changeCard.get'(cardId: string): import('./settingsChanges').SettingsChangeCard | null
  /** Saves the card's changes; refused for a row that changed since the agent asked. */
  'settings.changeCard.apply'(cardId: string): import('./settingsChanges').SettingsChangeCard
  /** Puts back the values from before the card applied; refused for a row the person changed since. */
  'settings.changeCard.undo'(cardId: string): import('./settingsChanges').SettingsChangeCard
  'settings.changeCard.dismiss'(cardId: string): import('./settingsChanges').SettingsChangeCard
  /**
   * A tool suggested in a thread, whether it is on now and what this device may do with the card; null once it is gone
   * or Suggest tools while threads run is off. Turning it on goes through Customize's own calls.
   */
  'toolSuggestions.get'(cardId: string): import('./toolSuggestions').ToolSuggestionView | null
  /** Not now: hides this suggestion, and the same tool's later ones, in the thread's project. */
  'toolSuggestions.dismiss'(cardId: string): import('./toolSuggestions').ToolSuggestionView | null
  'settings.permissions.clear'(removal?: import('./types').PermissionRemoval): void
  'settings.permissions.list'(): import('./types').SavedPermissionRule[]
  'settings.permissions.remove'(id: string): void
  'settings.app.get'(): AppPreferences
  /** Shared mobile display preferences kept on the host the phones are paired with. */
  'preferences.layers.get'(): import('./modelFlow').PreferenceLayersSnapshot
  /** Sets or clears (no `value`) one shared mobile field; the host refuses any other field or value. */
  'preferences.layers.set'(edit: {
    id: import('./sharedFields').SharedMobileField
    value?: string | boolean
    at: number
    by: string
  }): import('./modelFlow').PreferenceLayersSnapshot & { applied: boolean }
  'settings.app.set'(preferences: AppPreferences): void
  'settings.models.set'(preferences: ModelPreferences): void
  'ui.get'(): { workspace: WorkspaceUiState; tasks: Record<string, TaskUiState> }
  'ui.setWorkspace'(ui: WorkspaceUiState): void
  'ui.setTask'(taskId: string, ui: TaskUiState): void
  'files.search'(taskId: string, options: SearchOptions): SearchResults
  'files.replacePreview'(taskId: string, options: SearchOptions, replacement: string): ReplaceFilePreview[]
  'files.replaceApply'(
    taskId: string,
    options: SearchOptions,
    replacement: string,
    expected: ReplaceFilePreview[],
  ): void
  'files.create'(taskId: string, repoId: string, path: string, kind: 'file' | 'dir'): void
  'files.rename'(taskId: string, repoId: string, path: string, destination: string): void
  'files.copy'(taskId: string, repoId: string, path: string, destination: string): void
  /** Copies items of this host into a folder: by absolute path, or as a thread shows them, in or outside its folders. */
  'files.import'(
    taskId: string,
    repoId: string,
    dir: string,
    from: string[] | Extract<TransferSource, { taskId: string }>,
  ): string[]
  'files.dropInfo'(paths: string[]): { path: string; kind: 'file' | 'dir' }[]
  /** Every file, folder and link a copy to another host will send. */
  'files.transfer.manifest'(source: TransferSource): TransferManifest
  /** One chunk of a file listed by the manifest of `source`'s item `root`. */
  'files.transfer.read'(source: TransferSource, root: number, path: string, offset: number): TransferChunk
  /** Starts receiving a copy from another host. */
  'files.transfer.begin'(): { id: string }
  'files.transfer.write'(
    id: string,
    write: {
      root: number
      path: string
      kind: 'file' | 'dir' | 'link'
      mode: number
      target?: string
      offset: number
      data: string
      gzip: boolean
    },
  ): void
  /** Places everything received under free names and returns where it landed (relative to the target). */
  'files.transfer.finish'(id: string, target: TransferTarget): string[]
  'files.transfer.cancel'(id: string): void
  /**
   * Moves files and folders inside the checkout to the trash of the computer they are on. `left` names what stayed where
   * it was, since its disk has no trash; `none` says the computer has none at all.
   */
  'files.trash'(taskId: string, repoId: string, paths: string[]): { left: string[]; none?: boolean }
  /** Permanently deletes a file or folder inside the checkout. */
  'files.delete'(taskId: string, repoId: string, path: string): void
  /** Whether an agent is writing in this checkout, so a rename, move or delete can collide with its work. */
  'files.writer'(taskId: string, repoId: string): { active: boolean }
  'files.reveal'(taskId: string, repoId: string, path: string): void
  /** Opens a file in the app this computer uses for it. Refused for programs, scripts and installers. */
  'files.open'(taskId: string, repoId: string, path: string): void
  'files.info'(taskId: string, repoId: string, path: string): { size: number }
  /** An address on this host that streams a video or audio file to a player, for a connection that is not sealed. */
  'files.stream'(taskId: string, repoId: string, path: string): { path: string }
  'files.explorerBindings'(context: string): RepositoryBinding[]
  /**
   * The pull requests a chat's threads link, finished threads included, the open ones first and then the latest updated.
   * `cursor` is the previous page's `next`.
   */
  'work.pullRequests'(
    scope: import('./chat/workPages').WorkScope,
    filter: import('./chat/workPages').WorkPullFilter,
    cursor: string | null,
    limit: number,
  ): import('./chat/workPages').WorkPullPage
  /** The artifacts made in them on this host, in the Artifacts page's order. */
  'work.artifacts'(
    scope: import('./chat/workPages').WorkScope,
    filter: import('./chat/workPages').WorkArtifactFilter,
    cursor: string | null,
    limit: number,
  ): import('./chat/workPages').WorkArtifactPage
  /** Every routine made in them or running in them. */
  'work.routines'(scope: import('./chat/workPages').WorkScope): Routine[]
  /** The thread's scratchpad: its files, newest first, and how full it is. Never makes the folder. */
  'scratchpad.list'(taskId: string): ScratchpadListing
  /** Deletes one file or folder in the scratchpad. */
  'scratchpad.delete'(taskId: string, path: string): void
  /** Empties the scratchpad; refused while a command runs from it. */
  'scratchpad.clear'(taskId: string): void
  /** Moves a scratchpad file into the thread's working folder at `target`; returns where it landed. */
  'scratchpad.moveToProject'(taskId: string, path: string, repoId: string, target: string): string
  'files.browse'(
    context: string,
    repoId: string,
    path: string,
    cursor?: string,
  ): {
    entries: DirEntry[]
    truncated: boolean
    nextCursor?: string
  }
  'files.list'(taskId: string, repoId: string, path: string): DirEntry[]
  'files.read'(taskId: string, repoId: string, path: string): FileContent
  'files.editorconfig'(taskId: string, repoId: string, path: string): EditorConfigProps
  'files.image'(taskId: string, repoId: string, path: string): string
  /** The 3D viewer for a `.glb` or `.gltf` file in the project. */
  'files.modelViewer'(taskId: string, repoId: string, path: string, labels: ModelViewerLabels): string
  'files.media'(taskId: string, repoId: string, path: string): { mimeType: string; size: number; url: string }
  /** One part of a file's bytes (see `attachments.chunk`), for a phone to keep and open from its own storage. */
  'files.chunk'(taskId: string, repoId: string, path: string, offset: number): MediaChunk
  'files.write'(taskId: string, repoId: string, path: string, content: string, baseHash: string | null): SaveResult
  'git.status'(taskId: string, repoId: string): GitStatus
  /** Each uncommitted change's size and fingerprint, its staged and unstaged part apart. */
  'git.workingFiles'(taskId: string, repoId: string): GitWorkingFile[]
  'git.lineStats'(taskId: string, repoId: string): { added: number; removed: number }
  'git.diff'(taskId: string, repoId: string, path: string, staged: boolean | 'all', options?: DiffOptions): DiffContents
  'git.stage'(taskId: string, repoId: string, paths: string[]): void
  'git.unstage'(taskId: string, repoId: string, paths: string[]): void
  'git.discardPreview'(
    taskId: string,
    repoId: string,
    paths: string[],
  ): { fingerprint: string; files: { path: string; untracked: boolean }[] }
  'git.discard'(taskId: string, repoId: string, paths: string[], fingerprint?: string): void
  'git.undoCommit'(taskId: string, repoId: string, expectedHead: string): string
  'git.commitBranchInfo'(taskId: string, repoId: string): { branch: string | null; defaultBranch: string | null }
  'git.createBranch'(taskId: string, repoId: string, name: string): void
  'git.createBranchFrom'(taskId: string, repoId: string, name: string, from: string): void
  'git.renameBranch'(taskId: string, repoId: string, name: string): void
  'git.mergeBranch'(taskId: string, repoId: string, name: string): void
  'git.deleteBranch'(taskId: string, repoId: string, name: string): void
  'git.stashes'(taskId: string, repoId: string): GitStash[]
  'git.stashFiles'(taskId: string, repoId: string, oid: string): GitCommitFile[]
  'git.stashFileDiff'(taskId: string, repoId: string, oid: string, path: string, options?: DiffOptions): DiffContents
  'git.stash'(taskId: string, repoId: string, name: string, stagedOnly?: boolean, paths?: string[]): void
  'git.popStash'(taskId: string, repoId: string, oid: string): void
  'git.applyStash'(taskId: string, repoId: string, oid: string): void
  'git.dropStash'(taskId: string, repoId: string, oid: string): void
  'git.commit'(
    taskId: string,
    repoId: string,
    message: string,
    fingerprint?: string,
    amendHead?: string,
    branchOptions?: CommitBranchOptions,
  ): string
  'git.history'(taskId: string, repoId: string): GitCommit[]
  /** The commits `head` leads to after the first `skip`; `head` is the branch's newest commit in `git.history`. */
  'git.historyPage'(
    taskId: string,
    repoId: string,
    head: string,
    skip: number,
    limit: number,
  ): import('./types').GitCommitPage
  'git.branches'(taskId: string, repoId: string): GitBranchInfo[]
  /** Reads the checkout's cached Git state again now (an explicit refresh), announcing what changed with `git:state`. */
  'git.refreshState'(taskId: string, repoId: string): void
  /** `whenIdle`: wait for the threads working in the checkout to finish (holding new turns back) instead of refusing. */
  'git.checkout'(taskId: string, repoId: string, branch: string, options?: { whenIdle?: boolean }): void
  /** Changed files in the checkout that another thread wrote last, so a commit from this thread leaves them out. */
  'git.otherThreadPaths'(taskId: string, repoId: string): string[]
  'git.init'(taskId: string, repoId: string): void
  'git.fetch'(taskId: string, repoId: string): void
  'git.pull'(taskId: string, repoId: string, mode?: PullMode): void
  'git.refreshRemote'(taskId: string, repoId: string, mayPull: boolean): boolean
  'git.autoPull'(taskId: string, repoId: string): boolean
  'git.sync'(taskId: string, repoId: string, approval?: import('./protectedBranch').SyncApproval): void
  'git.continueOperation'(taskId: string, repoId: string): void
  /** A conflicted file with its conflicts, for choosing a side in each. */
  'git.conflictFile'(taskId: string, repoId: string, path: string): import('./types').ConflictFile
  /** Keeps one side of one conflict (`hunk`) or of the whole file, and stages the file once nothing is left. */
  'git.resolveConflict'(
    taskId: string,
    repoId: string,
    path: string,
    choice: import('./conflicts').ConflictChoice,
    hunk?: number,
    hash?: string,
  ): { resolved: boolean }
  /** One side for every conflicted file; files that cannot take it are listed instead. */
  'git.resolveAllConflicts'(
    taskId: string,
    repoId: string,
    choice: import('./conflicts').ConflictChoice,
  ): { resolved: number; skipped: { path: string; error: string }[] }
  'git.abortOperation'(taskId: string, repoId: string): void
  'git.push'(taskId: string, repoId: string, expectedBranch?: string, remote?: string): void
  /** Remotes to choose between before publishing a branch with no upstream; null when nothing needs choosing. */
  'git.remoteChoices'(taskId: string, repoId: string): string[] | null
  'git.commitFiles'(taskId: string, repoId: string, oid: string): GitCommitFile[]
  'git.commitFileDiff'(taskId: string, repoId: string, oid: string, path: string, options?: DiffOptions): DiffContents
  'git.commitDetails'(taskId: string, repoId: string, oid: string): string
  'git.compareUpstream'(taskId: string, repoId: string, base?: string): string
  /** One file of that comparison, whole on both sides. */
  'git.compareFileDiff'(
    taskId: string,
    repoId: string,
    path: string,
    base?: string,
    options?: DiffOptions,
  ): DiffContents
  'git.generateCommit'(taskId: string, repoId: string, settings: AgentSettings, includeBranch?: boolean): CommitDraft
  /** Live pull request updates: on or off, whether GitHub can reach this host, and each repository's webhook. */
  'forge.livePullRequests'(): LivePullRequestStatus
  /** Adds a webhook to each GitHub repository of the projects (on) or removes them again (off). */
  'forge.setLivePullRequests'(enabled: boolean): Promise<LivePullRequestStatus>
  /**
   * The pull request for the checked-out branch. `fresh` skips the host's short-lived copy, for a person's explicit
   * refresh.
   */
  'forge.pullRequest'(taskId: string, repoId: string, fresh?: boolean): ForgeStatus
  'forge.watchStatus'(taskId: string, repoId: string, url: string): PullRequestWatchStatus
  'forge.watch'(taskId: string, repoId: string, url: string, sessionId: string | null): void
  /** The switch on one pull request; choosing what Settings says follows Settings again. */
  'forge.setWatchAutomation'(
    taskId: string,
    repoId: string,
    url: string,
    kind: PullRequestAutomation,
    on: boolean,
  ): void
  /** Delivers feedback to the watched thread, or returns null when no thread is watching. */
  'forge.sendFeedback'(taskId: string, repoId: string, kind: PullRequestFeedbackKind): string | null
  'forge.pullRequestDraft'(taskId: string, repoId: string): PullRequestDraft
  /** Publishes the branch when needed, then opens the pull request. */
  /** GitHub sign-ins this host already holds (read-only). Pass nothing; the host runs `gh auth status`. */
  'forge.connections'(): ForgeConnectionSummary
  /** GitLab servers this host can use; `check` asks each one who is signed in. */
  'forge.gitlab'(check: boolean): GitlabSummary
  /**
   * Checks and saves a GitLab token for one server (`gitlab.com` or `host[:port]`) as the first saved GitLab account,
   * replacing it when one is saved. Host only.
   */
  'forge.saveGitlab'(input: { origin: string; token: string }): import('./types').GitlabSummary
  /** Removes the first saved GitLab account. */
  'forge.removeGitlab'(): import('./types').GitlabSummary
  /** Bitbucket Cloud's credential on this host; `check` asks Bitbucket whose it is. */
  /** A thread's card in the chat that started it, from host state; a thread on another host says where it lives. */
  'threads.card'(threadId: string): import('./workCards').WorkCardAnswer
  /** A request a thread split across projects, as its card shows it, from host state. */
  'threads.split'(splitId: string): import('./workCards').WorkSplit
  /** The split card's Start all, Edit, Remove, Reply, Start anyway and Stop. */
  'threads.splitAction'(splitId: string, action: import('./workCards').WorkSplitAction): import('./workCards').WorkSplit
  /** Start now: a start waiting for room on a host under pressure goes ahead at once; false when it was not waiting. */
  'threads.startNow'(threadId: string): { started: boolean }
  /** **Take over** from the board: stops the thread's running turn so the person writes next; false when none ran. */
  'threads.takeOver'(threadId: string): { stopped: boolean }
  /** Stop on an automatic start's card ends what those threads are doing; Undo also marks them done. */
  'threads.stopStarted'(threadIds: string[], undo: boolean): { stopped: number }
  /** Stops the threads this one started, and theirs; `agent.stop` on the thread itself leaves them working. */
  'threads.stopChildren'(threadId: string): { stopped: number }
  /** A thread whose agent has not started yet, waiting for room or for the thread it starts after; null otherwise. */
  'threads.parked'(threadId: string): import('./types').ParkedThread | null
  /** Changes a parked thread's brief and its files, or the model, effort and access its agent starts with. */
  'threads.editParked'(
    threadId: string,
    edit: { prompt?: string; settings?: AgentSettings; attachments?: string[] },
  ): import('./types').ParkedThread
  /** A message for a parked thread: it waits with the thread, and its agent reads it after the brief. */
  'threads.queueParked'(
    threadId: string,
    text: string,
    attachments?: string[],
    context?: import('./types').FileContext[],
  ): import('./types').ParkedThread
  /** Takes back a message waiting with a parked thread, by its place among them. */
  'threads.unqueueParked'(threadId: string, index: number): import('./types').ParkedThread
  /** Move up or Move to front in the line for room; false when it does not wait or is already first. */
  'threads.moveParked'(threadId: string, to: 'up' | 'front'): { moved: boolean }
  /**
   * The card's Change, before the thread changed files: another project moves the work there in one step (the old
   * thread stops and is archived), otherwise the model and access apply to the thread's agent, or to the start of one
   * that has not started yet.
   */
  'threads.changeCard'(
    threadId: string,
    change: { projectId?: string; settings?: AgentSettings },
  ): import('./workCards').WorkCard
  /** Chat apps linked to this host, with who may talk there and what was ignored. */
  'channels.list'(): ChannelsSummary
  /** The chats on linked chat apps a routine can post in, groups and direct ones. */
  /** Stops a chat's turn and its threads', and holds what would start more until Resume. */
  'chats.pause'(taskId: string): import('./chat/chatPause').PauseState
  /** The same, with the button it was pressed on; a host from before it knows only `chats.pause` (see `pauseProject`). */
  'chats.pauseFrom'(
    taskId: string,
    button: import('./chat/chatPause').PauseButton,
  ): import('./chat/chatPause').PauseState
  'chats.resume'(taskId: string): import('./chat/chatPause').PauseState
  'chats.pauseState'(taskId: string): import('./chat/chatPause').PauseState
  'channels.chatTargets'(): ChatTarget[]
  /**
   * Links a chat app with its bot token (and Slack's app-level token), checked with the app first; tokens go to the host
   * credential store. WhatsApp takes no token: the channel shows a QR code to link a separate number as a device.
   */
  'channels.add'(kind: ChannelKind, token?: string, appToken?: string): ChannelInfo
  /** Replaces a linked bot's token, checked with the app first; an empty one keeps the saved one. WhatsApp has none. */
  'channels.setToken'(id: string, token?: string, appToken?: string): ChannelInfo
  /** Connects a channel that failed again now. */
  'channels.retry'(id: string): ChannelInfo
  /** Who in a chat app still waits for this thread's answer after a turn there failed; null when nobody does. */
  'channels.openAnswer'(sessionId: string): import('./chat/openAnswer').OpenAnswer | null
  /** The owner does not answer them: what goes on in the thread stays in the app. */
  'channels.leaveUnanswered'(sessionId: string): void
  /** Sends a test message to the owner's direct messages. */
  'channels.test'(id: string): { sent: true }
  /** Changes who may talk on a channel, its reactions or its limit. */
  'channels.update'(id: string, update: ChannelUpdate): ChannelInfo
  'channels.notifications'(id: string, notifications: ChannelNotifications): ChannelInfo
  /** Unlinks a channel and deletes its token, or signs WhatsApp's linked device out and deletes its keys. */
  'channels.remove'(id: string): ChannelsSummary
  /** People on the host's chat apps and what introductions taught Ramu this week; empty on a device that is not the host. */
  'channels.people'(): ChannelPeople
  /** Changes what Ramu calls a person, its note on them, how to talk to them, or their access. */
  'channels.person.update'(id: string, update: ChannelPersonUpdate): ChannelPeople
  /**
   * Turns writing down voice notes on or off on this host, or sets the language spoken in them. Turning it on starts the
   * download; `channels:changed` tells how far it is.
   */
  'channels.voiceNotes'(change: { on?: boolean; language?: string }): import('./voiceNotes').VoiceNotesStatus
  /** Turns it off and deletes what it downloaded. */
  'channels.voiceNotes.remove'(): import('./voiceNotes').VoiceNotesStatus
  /** The MCP servers a person who can ask can be given, with their tools; empty where people can't be changed. */
  'channels.person.servers'(): PersonServerChoice[]
  /** Picks a server for a person who may use tools, changes how it works for them, or takes it away. */
  'channels.person.server'(personId: string, serverId: string, change: PersonServerChange): ChannelPeople
  /** Opens a repository to a person who can ask, or to a group's people, for reading only; `on` false closes it. */
  'channels.repository'(
    reader: import('./chatRepositories').RepositoryReader,
    repositoryId: string,
    on: boolean,
  ): ChannelPeople
  /** Adds someone by their id in a channel's app, with Can ask access. */
  'channels.person.add'(channelId: string, id: string, name: string): ChannelPeople
  /** Puts the second entry's accounts into the first, as one person. */
  'channels.person.link'(intoId: string, fromId: string): ChannelPeople
  /** Takes one account out of an entry into one of its own. */
  'channels.person.unlink'(personId: string, channelId: string, id: string): ChannelPeople
  /** Forgets an entry and takes away its Can ask access. */
  'channels.person.remove'(id: string): ChannelPeople
  /** Takes back what an introduction changed in an entry. */
  'channels.learned.undo'(id: string): ChannelPeople
  /**
   * A chat with Ramu inside the app to open, a long-lived thread with no project listed under Chats: one opened and never
   * written in, or a new one. An older host turns its chats in the app on when they are off.
   */
  'chats.start'(): { taskId: string }
  /** For older apps: chats in the app are always on, so this changes nothing and answers true. */
  'chats.enable'(on: boolean): { inAppChat: boolean }
  /**
   * Clear chat: deletes a chat's conversation so far (in the app or a chat app's conversation), which starts fresh in
   * the same thread, as `/clear` does in it. Clients offer Undo for a few seconds before they call it. False when there
   * was nothing to clear.
   */
  'chats.clear'(taskId: string): { cleared: boolean }
  /** A chat's standing instructions, or the ones a thread a chat started was given. */
  'chats.instructions'(taskId: string): import('./chat/chatInstructions').InstructionsView
  /** Replaces a chat's standing instructions; empty text removes them. */
  'chats.setInstructions'(taskId: string, text: string): import('./chat/chatInstructions').InstructionsView
  /** The repositories and folders the person gave a chat to work with. */
  'chats.context'(taskId: string): import('./chat/chatContext').ChatContextEntry[]
  /** Says at the top of a project just started that Choose for me chose one, for these repositories. */
  'chats.chosen'(taskId: string, repositories: { id: string; name: string }[]): void
  /**
   * Removes a project Choose for me started and gives its first message back, to go on in one repository; refused once
   * a thread of it has started.
   */
  'chats.useOne'(taskId: string): { text: string; attachments: import('./types').Attachment[] }
  /** Replaces a chat's context; an empty list removes it. */
  'chats.setContext'(
    taskId: string,
    items: import('./chat/chatContext').ChatContextItem[],
  ): import('./chat/chatContext').ChatContextEntry[]
  'forge.bitbucket'(check: boolean): BitbucketSummary
  /**
   * Checks and saves a Bitbucket API token (with its account email) or access token as the first saved Bitbucket
   * account, replacing it when one is saved. Host only.
   */
  'forge.saveBitbucket'(input: { email?: string; token: string }): BitbucketSummary
  /** Removes the first saved Bitbucket account. */
  'forge.removeBitbucket'(): BitbucketSummary
  /** Azure DevOps on this host; `check` asks Azure DevOps whose token it is. */
  'forge.azure'(check: boolean): AzureSummary
  /**
   * Checks and saves an Azure DevOps personal access token for an organization as the first saved Azure DevOps
   * account, replacing it when one is saved. Host only.
   */
  'forge.saveAzure'(input: { organization: string; token: string }): AzureSummary
  /** Removes the first saved Azure DevOps account. */
  'forge.removeAzure'(): AzureSummary
  /**
   * Checks and saves another GitLab, Bitbucket or Azure DevOps account, such as a work one beside a personal one, or
   * with `replaceId` a new token for a saved account. The old token stays until the new one is accepted. Host only.
   */
  'forge.saveServiceAccount'(input: ForgeSaveServiceAccountInput): ForgeServiceAccount
  /** Removes one saved GitLab, Bitbucket or Azure DevOps account and deletes its token from the host. Host only. */
  'forge.removeServiceAccount'(service: ForgeTokenService, id: string): void
  /** The account a GitLab server, Bitbucket or an Azure DevOps organization uses when no identity decides. */
  'forge.selectServiceAccount'(service: ForgeTokenService, id: string): void
  /** Instruction files providers read on their own (AGENTS.md, CLAUDE.md, rules folders) for a project and the user; read-only. */
  'rules.native'(projectId: string | null): NativeInstructions
  /** Saves or replaces a GitHub token on this host after the server vouches for it. Host administrators only. */
  'forge.saveConnection'(input: ForgeSaveConnectionInput): ForgeSavedConnection
  /** Verifies a saved token again; a failure records why and keeps the credential. */
  'forge.checkConnection'(connectionId: string): ForgeSavedConnection
  'forge.setConnectionEnabled'(connectionId: string, enabled: boolean): void
  /** Removes only Ramu's saved token; a detected CLI sign-in is untouched and watches that used it end. */
  'forge.removeConnection'(connectionId: string): void
  /** The account an origin uses: a saved connection id, `cli` or `cli:<login>`. */
  'forge.selectAccount'(origin: string, account: string): void
  /** Pins this repository to an account, or clears the pin with null. */
  'forge.setRepositoryAccount'(taskId: string, repoId: string, account: string | null): void
  /** API reads, writes and Git transport for this repository, separately; nothing is pushed. */
  'forge.checkAccess'(taskId: string, repoId: string): ForgeAccessReport
  'rules.list'(): Rule[]
  /** Where Claude Code's copy of each path rule was last written, with any problem writing it. */
  'rules.files'(): RuleFileStatus[]
  'rules.save'(input: RuleInput): Rule
  'rules.remove'(ruleId: string): void
  'rules.history'(ruleId: string): RuleRevision[]
  'rules.restore'(ruleId: string, revision: number): Rule
  'forge.publishRepository'(taskId: string, repoId: string, input: PublishRepositoryInput): void
  /** `setupError` says which of the reviewers, assignees, labels or milestone asked for the service refused. */
  'forge.createPullRequest'(
    taskId: string,
    repoId: string,
    input: PullRequestInput,
  ): ForgeStatus & { setupError?: string }
  /**
   * Create pull request: answers at once and the host publishes and opens it, following
   * `pullRequestCreations:changed`. A second call for the same checkout answers with the one already running.
   */
  'forge.startPullRequest'(
    taskId: string,
    repoId: string,
    input: PullRequestInput,
  ): import('./types').PullRequestCreation
  /** The host's pull requests being created, failed ones with what the person typed, and those opened lately. */
  'forge.pullRequestCreations'(): import('./types').PullRequestCreation[]
  /** Forgets a failed or opened one. */
  'forge.dismissPullRequestCreation'(id: string): void
  /** An opening message that hands failing checks or open review comments to an agent. */
  'forge.pullRequestFeedback'(taskId: string, repoId: string, kind: PullRequestFeedbackKind): string
  /** The repository's pull requests in groups for the account in use; `force` skips the host's short cache. */
  'forge.pullRequests'(
    taskId: string,
    repoId: string,
    includeClosed: boolean,
    force: boolean,
  ): import('./types').PullRequestList
  /**
   * The same list with only the pull request `url` names, whatever its state, read from the service: empty when the
   * service has none with that number. It answers for one the lists do not have; a failed read throws.
   */
  'forge.pullRequestByUrl'(taskId: string, repoId: string, url: string): import('./types').PullRequestList
  /**
   * Pull requests of every Git repository in every project on this host, for the Pull requests page. A pull request
   * reachable from two projects is listed once, under the first.
   */
  'forge.allPullRequests'(includeClosed: boolean, force: boolean): import('./types').RepositoryPullRequests[]
  /**
   * The same page in parts as each repository answers, so a slow one holds up no other: ask first with `after` null,
   * then with each part's `next` until it is null.
   */
  'forge.allPullRequestsPart'(
    includeClosed: boolean,
    force: boolean,
    after: string | null,
  ): import('./types').PullRequestListsPart
  /** Load more on the Pull requests page: the next page of each repository's list after the cursor it gave. */
  'forge.pullRequestPage'(requests: import('./types').PullRequestPageRequest[]): import('./types').PullRequestPage[]
  /** The pull request's description as Markdown, for its full view. */
  'forge.pullRequestDescription'(taskId: string, repoId: string, url: string): string
  /** The pull request's latest history, oldest first. */
  'forge.pullRequestTimeline'(taskId: string, repoId: string, url: string): import('./types').PullRequestTimelineEvent[]
  /** Posts the person's own review with its inline comments (on the new side of each line). Never available to agents. */
  'forge.submitReview'(
    taskId: string,
    repoId: string,
    url: string,
    review: {
      verdict: import('./types').ReviewVerdict
      body: string
      comments: { path: string; line: number; startLine?: number; body: string }[]
      /**
       * The head commit the person reviewed. When the pull request has moved on since, the review is refused, so
       * nobody approves code they did not see.
       */
      head?: string
    },
  ): void
  /**
   * The files the pull request changes with their diffs, and the head commit they were read at; null where the service
   * is not supported yet.
   */
  'forge.pullRequestFiles'(
    taskId: string,
    repoId: string,
    url: string,
  ): { files: import('./types').PullRequestFile[]; more: boolean; head?: string } | null
  /** The Pull requests list's saved views on this host, shared by every device signed in to it. */
  'forge.pullRequestViews'(): import('./pullRequestViews').PullRequestSavedView[]
  /**
   * Saves a view (a new one without an id, or renames or updates one by id); a view with the same name is replaced.
   * Returns every view.
   */
  'forge.savePullRequestView'(
    view: Omit<import('./pullRequestViews').PullRequestSavedView, 'id'> & { id?: string },
  ): import('./pullRequestViews').PullRequestSavedView[]
  'forge.deletePullRequestView'(viewId: string): import('./pullRequestViews').PullRequestSavedView[]
  /** The review guide kept for the pull request, for whichever head it was written at; null when none was written. */
  'forge.reviewGuide'(taskId: string, repoId: string, url: string): import('./reviewGuide').ReviewGuide | null
  /**
   * Writes a review guide for the pull request's current head with a model (the thread's, or the writing model), or
   * returns the kept one when it is already for that head.
   */
  'forge.writeReviewGuide'(taskId: string, repoId: string, url: string): import('./reviewGuide').ReviewGuide
  /** Marks a file viewed or not on the service, where it keeps that (GitHub); the person's own tick. */
  'forge.setFileViewed'(taskId: string, repoId: string, url: string, path: string, viewed: boolean): void
  /** How many commits `head` is ahead of `since` on the pull request; null where the service cannot say. */
  'forge.newCommits'(taskId: string, repoId: string, url: string, since: string, head: string): number | null
  'forge.mergeOptions'(taskId: string, repoId: string, url: string): import('./types').MergeOptions
  /** The merge Ramu holds until the checks pass, or why it stopped; null when it holds none. */
  'forge.mergeWait'(taskId: string, repoId: string, url: string): import('./types').MergeWait | null
  /** Stops Ramu holding a merge, or clears why it stopped. */
  'forge.cancelMergeWait'(taskId: string, repoId: string, url: string): void
  /** The re-run of failed checks waiting for their run to end, or why it stopped; null when there is none. */
  'forge.checksRerun'(taskId: string, repoId: string, url: string): import('./types').ChecksRerun | null
  /** Stops waiting to re-run failed checks, or clears why it stopped. */
  'forge.cancelChecksRerun'(taskId: string, repoId: string, url: string): void
  /**
   * Merge, close, reopen, mark ready or update the branch. Never available to agents. Returns the wait where Ramu
   * holds a merge the service will not.
   */
  'forge.pullRequestAction'(
    taskId: string,
    repoId: string,
    url: string,
    action: import('./types').PullRequestAction,
  ): import('./types').MergeWait | null
  /**
   * Opens a pull request reverting a merged one, titled `Revert “<title>”` and linking back: the service's own revert
   * where it has one, otherwise `git revert` on a new branch from the base, pushed. Conflicts and missing permissions
   * come back instead of a pull request; `thread.beginRevert` also hands conflicts to a new thread.
   */
  'forge.revertPullRequest'(taskId: string, repoId: string, url: string): import('./types').PullRequestRevert
  /**
   * The stack `url` belongs to (pull requests whose base is another's head branch, bottom first), the open layers a
   * rebase would move, and the stack rebase or merge running or lately run on it.
   */
  'forge.pullRequestStack'(taskId: string, repoId: string, url: string): import('./types').PullRequestStackView
  /**
   * Rebases each open layer of `url`'s stack onto the one below in a throwaway worktree and force-pushes it with a
   * lease; a layer on a merged one moves onto its base and is retargeted. Stops at the first conflict, naming its files;
   * `thread.beginStackRebase` also hands them to a new thread. Its steps are read with `forge.pullRequestStack`.
   */
  'forge.rebaseStack'(taskId: string, repoId: string, url: string): import('./types').PullRequestStackRebase
  /**
   * Starts merging `url`'s stack bottom-up and answers at once: each layer above the first is retargeted once the one
   * below merged, waits for its checks or the merge queue, then merges with `method` (the repository's first allowed
   * one when null). It stops at the first failure; its steps are read with `forge.pullRequestStack`.
   */
  'forge.mergeStack'(
    taskId: string,
    repoId: string,
    url: string,
    method: import('./types').MergeMethod | null,
  ): import('./types').PullRequestStackOperation
  'forge.reviewThreads'(taskId: string, repoId: string, url: string): import('./types').PullRequestThread[]
  /** A comment author's picture as a data URL, fetched by the host from a known avatar host; null otherwise. */
  'forge.avatar'(url: string): string | null
  /**
   * Brings the pull request up to date with its base: on the hosting service when it can, otherwise by merging the base
   * in with Git, in the folder that has the branch or in a worktree of its own, and pushing. Real conflicts go to the
   * thread on the pull request (`where: 'thread'`), or to a new one started with `settings`. A second call while that
   * thread is at it answers with the same thread.
   */
  'forge.updateBranch'(
    taskId: string,
    repoId: string,
    url: string,
    settings?: import('./types').AgentSettings,
  ): import('./pullRequestConflicts').UpdateBranchResult
  /**
   * Hands the pull request's failing checks, with their logs, to the thread on it, or to a new one started with
   * `settings`. A second call while that thread is at it answers with the same thread.
   */
  'forge.fixChecks'(
    taskId: string,
    repoId: string,
    url: string,
    settings?: import('./types').AgentSettings,
  ): import('./pullRequestConflicts').UpdateBranchResult
  /** The same for the pull request's open review comments. */
  'forge.addressReviews'(
    taskId: string,
    repoId: string,
    url: string,
    settings?: import('./types').AgentSettings,
  ): import('./pullRequestConflicts').UpdateBranchResult
  /** How to open a pull request in a thread: to work on it, or to review it with an agent. */
  'forge.pullRequestHandoff'(
    taskId: string,
    repoId: string,
    url: string,
    purpose: 'work' | 'review',
    /** Leave out the description, which takes a call to the service; `thread.beginPullRequest` reads it later. */
    description?: boolean,
  ): import('./types').PullRequestHandoff
  /** Records that a new thread works on (or reviews) a pull request, after its first message started. */
  'forge.linkPullRequest'(taskId: string, repoId: string, url: string, purpose: 'work' | 'review'): void
  /** Every pull request linked to a thread, newest link last. */
  'forge.threadPullRequests'(taskId: string): import('./types').TaskPullRequest[]
  /**
   * Links a pull request of one of the thread's repositories to it, by link or number, whatever branch is checked
   * out; returns the thread's pull requests.
   */
  'forge.attachPullRequest'(taskId: string, reference: string): import('./types').TaskPullRequest[]
  /**
   * Removes a pull request from a thread, ending this thread's watch of it; a branch match no longer links it back.
   * Returns the thread's pull requests.
   */
  'forge.detachPullRequest'(taskId: string, url: string): import('./types').TaskPullRequest[]
  /** Drafted replies or review waiting for `url`, or null. */
  'forge.drafts'(url: string): import('./types').PullRequestDraftBatch | null
  /** Pushes when asked, then posts the checked replies; a failed push posts nothing; one rejected because the remote branch moved is reported in `pushRejected`. */
  'forge.sendReplies'(batchId: string, input: import('./types').SendRepliesInput): import('./types').SendRepliesResult
  'forge.sendReview'(
    batchId: string,
    review: {
      verdict: import('./types').ReviewVerdict
      body: string
      comments: { path: string; line: number; body: string }[]
      /** The person's edits to the review's answers to threads already on the pull request. */
      replies?: { threadId: string; outcome: import('./types').ReviewReplyOutcome; reply: string }[]
      /** Resolve the threads the answers settle; on unless turned off. */
      resolve?: boolean
    },
  ): void
  'forge.discardDrafts'(batchId: string): void
  /** A card of pull request writes an agent asked for, or null once it is gone. */
  'forge.writeCard'(cardId: string): import('./types').PullRequestWriteCard | null
  /** Posts the card's waiting writes (all when none are named), with the person's edited text. */
  'forge.postWrites'(
    cardId: string,
    itemIds?: string[],
    edits?: { itemId: string; body: string }[],
  ): import('./types').PullRequestWriteCard
  'forge.undoWrite'(cardId: string, itemId: string): import('./types').PullRequestWriteCard
  'forge.dismissWrites'(cardId: string, itemIds?: string[]): import('./types').PullRequestWriteCard
  /** One action the person takes on a pull request; returns the new comment's id where it made one. */
  'forge.pullRequestWrite'(
    taskId: string,
    repoId: string,
    url: string,
    write: import('./types').PullRequestWrite,
  ): string | null
  /**
   * What reviewers, assignees, labels and a milestone can be chosen from, with what is chosen now; `url` null for a
   * pull request not opened yet. Kept briefly on the host; `force` reads the service again.
   */
  'forge.pullRequestCandidates'(
    taskId: string,
    repoId: string,
    url: string | null,
    force: boolean,
  ): import('./types').PullRequestCandidates
  /**
   * People whose name matches `query` that a reviewer or assignee picker can add beyond the candidates' first page;
   * empty where the service cannot search.
   */
  'forge.pullRequestPeople'(
    taskId: string,
    repoId: string,
    url: string | null,
    query: string,
  ): import('./types').PullRequestPerson[]
  /** The pull request's conversation comments on no file. */
  'forge.pullRequestConversation'(
    taskId: string,
    repoId: string,
    url: string,
  ): import('./types').PullRequestConversationComment[]
  /** Keeps the person's edits to drafted replies or a drafted review on the host, where the agent can read them. */
  'forge.editDrafts'(
    batchId: string,
    change:
      | {
          kind: 'replies'
          edits: { threadId: string; outcome: import('./types').ReviewReplyOutcome; reply: string }[]
        }
      | {
          kind: 'review'
          verdict: import('./types').ReviewVerdict
          body: string
          comments: { id: string; body: string }[]
          replies?: { threadId: string; outcome: import('./types').ReviewReplyOutcome; reply: string }[]
        },
  ): void
  /** Kept for released phone builds; newer apps use `forge.issueChoices`. */
  'forge.issues'(repoId: string, search: string): IssueSummary[]
  /** A picker's open issues matching `search`, and whether the repository has more than it lists. */
  'forge.issueChoices'(repoId: string, search: string): import('./types').IssueChoices
  /** Repositories the host's GitHub account can see (yours when the search is empty), or one `owner/name`; to clone. */
  /** Repositories to clone. `origin` names a GitHub Enterprise server that has a saved connection on this host. */
  'forge.searchRepositories'(search: string, origin?: string): ForgeRepositorySummary[]
  /** The GitHub account this repository would use, with its source, before anything runs. */
  'forge.repositoryAccount'(taskId: string, repoId: string): ForgeRepositoryAccount
  'forge.issue'(repoId: string, number: number): { link: IssueLink; prompt: string }
  /** Records the issue a chat was started from, so its pull request can close it. */
  'forge.linkIssue'(taskId: string, link: IssueLink | null): void
  'forge.issueLink'(taskId: string): IssueLink | null
  /**
   * Work → Issues: issues from every tracker connected here (GitHub, GitLab, connectors whose data lists issues) in one
   * list, read with no model call. `force` skips the host's short cache.
   */
  'issues.list'(filter: import('./issues').IssueFilter, force?: boolean): import('./issues').IssueList
  /** The same list in parts as each tracker answers: ask first with `after` null, then with each part's `next`. */
  'issues.listPart'(
    filter: import('./issues').IssueFilter,
    force: boolean,
    after: string | null,
  ): import('./issues').IssueListPart
  /** The issues after a list's `next` or a page's, reading the trackers further as needed; there is no last page but the end. */
  'issues.page'(filter: import('./issues').IssuePageFilter, cursor: string, limit: number): import('./issues').IssuePage
  /**
   * The trackers' own search for issues matching `query`, past what `issues.list` has read: each service is asked
   * once, and the answer is kept a minute unless `force` asks again.
   */
  'issues.search'(
    query: string,
    state: import('./issues').IssueState | 'all',
    force?: boolean,
  ): import('./issues').IssueList
  /** One listed issue in full: its description and comments as Markdown, and who and what it is marked with. */
  'issues.read'(id: string): import('./issues').IssueDetail
  /** The first message of a thread started from an issue, and the project it opens in when one matches. */
  'issues.brief'(id: string): { prompt: string; projectId: string | null }
  /** Links a thread to the issue it was started from: its subject, and its pull request's reference to the issue. */
  /** `known` links a project to an issue this host does not list itself. */
  'issues.attach'(taskId: string, id: string, known?: import('./issues').IssueToLink): void
  'term.open'(taskId: string, repoId: string | null, cols: number, rows: number): TerminalInfo
  'term.openSetup'(cols: number, rows: number): TerminalInfo
  'term.write'(termId: string, data: string): void
  'term.resize'(termId: string, cols: number, rows: number): void
  'term.close'(termId: string): void
  /** How many of these terminals have a command running in the foreground. */
  'term.busy'(termIds: string[]): number
  /** Plain text on this computer's clipboard, up to a million characters, for the editor's Paste. */
  'clipboard.readText'(): string
  /** Writes plain text, with an HTML version when there is one, so rich targets keep tables, lists and links. */
  'clipboard.write'(text: string, html?: string): void
  /** Absolute paths of files copied in the system file manager on this computer; none when it holds text. */
  'clipboard.readFiles'(): string[]
  /** Puts these files of this computer on the clipboard for the file manager to paste. */
  /** Puts a picture itself on the clipboard, from a PNG `data:` address. */
  'clipboard.writeImage'(pngDataUrl: string): void
  'clipboard.writeFiles'(paths: string[]): void
  /**
   * The terminal's context menu; `addToChat` puts the selection, or the rows on screen, into the thread's chat. `block`
   * is the command and output under the pointer, which the menu offers to copy.
   */
  'term.menu'(
    selection: string,
    point: { x: number; y: number },
    block?: string,
  ): 'selectAll' | 'clear' | 'addToChat' | { paste: string } | null
  'agent.list'(taskId: string): AgentSessionInfo[]
  /** The MCP servers (connectors) and skills a thread's agents used, each once, Ramu's own tools left out. */
  'agent.sources'(taskId: string): import('./chat/threadSources').ThreadSources
  /** The conversations of these threads, which tell whose an artifact is; at most `FILES_THREADS` threads. */
  'agent.files'(taskIds: string[]): import('./chat/workContents').ThreadFiles
  /** Each call a thread's agents made to a connector's tool or a skill, oldest first; its result is read by `agent.sourceDetail`. */
  'agent.sourceCalls'(taskId: string): import('./chat/threadSources').SourceCall[]
  /** What one of those calls was given and returned, each capped; null when the call is gone. */
  'agent.sourceDetail'(sessionId: string, toolUseId: string): import('./chat/threadSources').SourceCallDetail | null
  'agent.get'(sessionId: string): AgentSessionInfo
  'agent.goal'(sessionId: string): ChatGoal | null
  'agent.goal.control'(sessionId: string, action: 'pause' | 'resume' | 'clear'): ChatGoal | null
  /**
   * Released apps still call these two, from when Ramu ran goal checks itself. The host accepts them and returns the
   * goal unchanged.
   */
  'agent.goal.verify'(sessionId: string, command: string | null): ChatGoal
  'agent.goal.quick'(sessionId: string, on: boolean): ChatGoal
  /** This goal's own limit on automatic turns: a number, null for none, or `default` to follow Settings. */
  'agent.goal.limit'(sessionId: string, limit: number | null | 'default'): ChatGoal
  'agent.events'(sessionId: string): AgentEvent[]
  /** The end of a transcript, bounded and starting at a turn where one fits, to show a long thread while the rest loads. */
  'agent.tail'(
    sessionId: string,
    pictures?: 'later',
  ): { complete: boolean; events: { seq: number; event: AgentEvent }[] }
  /**
   * Only the transcript rows that changed since `cursor` (a prior `cursor` from this call or a snapshot's revision
   * counter); `reset` means a full snapshot. With `paged`, a catch-up too long for one answer comes in parts: `more`
   * says to ask again from the returned `cursor`. With `pictures` `later`, each large picture or long output a
   * tool returned is a reference (see `toolPictures`) that `agent.picture` or `agent.toolText` reads, and each run of
   * finished work before the newest rows of a snapshot is a marker that `agent.work` reads.
   */
  'agent.changes'(
    sessionId: string,
    cursor: number,
    knownLastSeq: number,
    paged?: boolean,
    snapshotAfter?: number,
    pictures?: 'later',
  ): TranscriptChanges
  /**
   * The newest page of a thread, bounded and starting at a turn where one fits, or with `held` only what changed since
   * a page the client kept. `before` reads the page before those rows. Pictures, long outputs and earlier work are left
   * out as `agent.changes` does with `pictures` `later`.
   */
  'agent.page'(
    sessionId: string,
    request: import('./transcriptPage').PageRequest,
  ): import('./transcriptPage').TranscriptPage
  /**
   * How far a thread's transcript is, for a client to tell cheaply whether it holds the end: the newest row, and the
   * length of the newest written reply, whose row grows in place.
   */
  'agent.newest'(sessionId: string): import('./chat/missedRows').NewestRows
  /** Earlier work a snapshot read with `pictures` left out (see `earlierWork`), with its calls' results. */
  'agent.work'(sessionId: string, from: number, to: number): { seq: number; event: AgentEvent }[]
  /** The whole of a long output left out of a thread's events; null when its event was rewound or never had it. */
  'agent.toolText'(reference: import('./chat/toolPictures').ToolPicture): string | null
  /**
   * The end of what a background command the provider runs has printed, while it runs and after. Null when the command
   * is not this thread's, or its output is no longer on the host.
   */
  'agent.commandOutput'(sessionId: string, commandId: string): CommandOutput | null
  /** A picture left out of a thread's events; null when its event was rewound or never had it. */
  'agent.picture'(picture: import('./chat/toolPictures').ToolPicture): { mimeType: string; data: string } | null
  'term.list'(taskId: string): TerminalInfo[]
  /** Runs a command in the workspace's newest idle shell, or a new one, and returns that shell. */
  'term.run'(ctx: string, command: string): TerminalInfo
  /** Starts a persistent command in the thread's folder; repeating a running one returns it instead of starting another. */
  'term.background.launch'(taskId: string, repoId: string | null, command: string): BackgroundTerminalInfo
  /** The thread's persistent commands, running first. Works while the thread is idle. */
  'term.background.list'(taskId: string): BackgroundTerminalInfo[]
  /** One command and its bounded output; rejects an id the thread does not own. */
  'term.background.inspect'(taskId: string, termId: string): BackgroundTerminalInfo & { output: string }
  /** Requests termination of that command's process group (`force` kills it). Safe to repeat and after it ended. */
  'term.background.stop'(taskId: string, termId: string, force?: boolean): BackgroundTerminalInfo
  /** With `since` (the cursor already shown), only the output after it when the host still holds that much; the output always ends at `cursor`. */
  'term.snapshot'(
    termId: string,
    since?: number,
  ): { output: string; cursor: number; exited: boolean; resume?: 'live' | 'replay' | 'snapshot' }
  /** Your messages and the agent's replies that contain `query`, newest first, across every chat. */
  'agent.searchMessages'(query: string): ChatSearchHit[]
  /** The same search a page at a time, newest first; `cursor` is the previous page's `next`. */
  'agent.searchMessagesPage'(
    query: string,
    cursor: string | null,
    limit: number,
  ): import('./paging').Page<ChatSearchHit>
  'agent.scope'(taskId: string): AgentScope
  'attachments.pick'(): Attachment[]
  'attachments.add'(name: string, base64: string): Attachment
  /** Starts an upload that arrives in parts (a phone's video); returns its token. */
  'attachments.begin'(name: string, size: number): string
  /** The next part of an upload, in order, as base64 of at most about 4.5 MB. */
  'attachments.part'(token: string, index: number, base64: string): void
  /** Turns a complete upload into an attachment. */
  'attachments.finish'(token: string): Attachment
  /**
   * A single-file address a player streams a video or audio attachment from, for 30 minutes: `path` on the host's
   * own address, and `local` on this computer's loopback when the caller runs on the host.
   */
  'attachments.stream'(id: string): { path: string; local?: string }
  /** A short-lived address that serves this one file, of any type, to be saved. */
  'attachments.download'(id: string): { path: string }
  /**
   * One part of an attachment's bytes, base64, for a phone to keep on its own storage and play, show or share from
   * there. The bytes cross the same connection as every other call, so a sealed connection seals them too; `size` is
   * the whole file's.
   */
  'attachments.chunk'(id: string, offset: number): MediaChunk
  'attachments.status'(ids: string[]): { id: string; available: boolean }[]
  'attachments.text'(attachmentId: string): string | null
  'attachments.preview'(id: string): string | null
  /** The 3D viewer for a model attachment, as a document for the isolated content frame, with labels in the reader's language. */
  'attachments.modelViewer'(id: string, labels: ModelViewerLabels): string
  /** Saves a host's attachment where the person chooses on this computer; false when they cancel. */
  'attachments.saveFrom'(hostId: string, id: string, name: string): boolean
  /** Saves a picture given as a `data:` address, such as one in a reply; false when they cancel. */
  'attachments.saveImage'(name: string, dataUrl: string): boolean
  'attachments.reveal'(id: string): void
  /**
   * `messageId` is the sending device's own id for the first message, which its transcript entry carries as
   * `messageId`: the host starts one id once, so a repeat answers with the session the first one made. `startedBy` is
   * set only by the host itself, for a message another thread or a chat app sent.
   */
  'agent.start'(
    taskId: string,
    prompt: string,
    settings?: AgentSettings,
    attachments?: string[],
    context?: FileContext[],
    startedBy?: undefined,
    messageId?: string,
  ): AgentSessionInfo
  'agent.catalog'(refresh?: boolean): ProviderCatalog[]
  /** Applies at once unless the provider's own sub-agents or commands are running; then it waits for them, or `now` ends them. `next` also waits for a running turn to end. */
  'agent.configure'(sessionId: string, settings: AgentSettings, when?: 'now' | 'next'): AgentSessionInfo
  /** Applies a model and login change atomically per thread/chat, deferring running turns to their next turn, and returns per-item outcomes with previous values for Undo. */
  'agent.configureBulk'(items: BulkModelItemRequest[]): Promise<BulkModelChangeResult>
  'files.all'(taskId: string): { repoId: string; path: string }[]
  'files.resolveLink'(
    taskId: string,
    href: string,
    /** `folders` also resolves directories (`kind: 'folder'`); without it only files match. */
    options?: { folders?: boolean },
  ): { repoId: string; path: string; line?: number; column?: number; kind?: 'file' | 'folder' } | null
  /**
   * Every place each of up to 100 links in a message names, in order, so chat shows as links only the paths that open.
   * An empty list names nothing this thread can open; more than one asks the person to choose. `repoName` is the
   * repository's name, absent for a file outside the thread's folders.
   */
  'files.resolveLinks'(
    taskId: string,
    hrefs: string[],
    options?: { folders?: boolean },
  ): {
    repoId: string
    repoName?: string
    path: string
    line?: number
    column?: number
    kind?: 'file' | 'folder'
  }[][]
  'agent.send'(sessionId: string, text: string): void
  /**
   * `messageId` is the sending device's own id for the message: the host queues one id once, so a device may send it
   * again after a lost answer, a timeout or a restart of either side without making a second copy. The id names the
   * message from then on: its queue entry has it as `id`, its transcript entry as `messageId`. Without one the host
   * names the message.
   */
  'agent.submit'(
    sessionId: string,
    text: string,
    mode: 'queue' | 'steer',
    attachments?: string[],
    context?: FileContext[],
    messageId?: string,
  ): void
  'agent.removeQueued'(sessionId: string, messageId: string): void
  /** Keeps a waiting steer for when the turn is done instead. */
  'agent.deferQueued'(sessionId: string, messageId: string): void
  'agent.reorderQueued'(sessionId: string, order: string[]): void
  'agent.resumeQueue'(sessionId: string): void
  /** Holds a queued message while the person edits it, or releases it unchanged. */
  'agent.holdQueued'(sessionId: string, messageId: string, held: boolean): void
  /**
   * Replaces a queued message's text, and its files when `attachments` is given, and releases its hold, so it goes out
   * at its usual moment. Refused when the message is not held.
   */
  'agent.editQueued'(sessionId: string, messageId: string, text: string, attachments?: string[]): void
  /** `interrupt` stops a running turn first and sends the message as the next one. */
  'agent.sendQueuedNow'(sessionId: string, messageId: string, interrupt?: boolean): void
  /**
   * Sends these queued messages now, in the queue's order and each as its own message: into the running turn, or as one
   * turn. Ids no longer waiting are ignored, and messages queued since stay.
   */
  'agent.sendAllQueuedNow'(sessionId: string, messageIds: string[]): void
  /**
   * Steers these queued messages into the running turn once its running tools finish, in the queue's order and each as
   * its own message, never stopping the turn. If it ends first they start the next one together.
   */
  'agent.steerAllQueued'(sessionId: string, messageIds: string[]): void
  'agent.interrupt'(sessionId: string): void
  /**
   * Try again now for a thread held at a usage limit: re-checks usage and, only if there is room or the provider has no
   * reading, sends the continuation. Otherwise the thread stays in the limit wait with the updated reset time and no
   * failed turn. A thread that is not at a limit returns `{ resumed: false, retryAt: null, guessed: false }`.
   */
  'agent.retryLimitNow'(sessionId: string): LimitRetryResult
  /**
   * Sets this thread's own auto-resume choice (true or false), or clears it with null to follow the global
   * `fallback.autoResume`. Takes effect at once: it clears or re-arms the thread's limit timer. Does not touch the provider.
   */
  'agent.setAutoResume'(sessionId: string, autoResume: boolean | null): AgentSessionInfo
  /** Opening message for a new chat that continues this one, carrying the transcript as context. */
  'agent.continuationPrompt'(sessionId: string): string
  'agent.stop'(sessionId: string): void
  'agent.rewind'(sessionId: string, userSeq: number): void
  /** Latest plan usage per provider and window. */
  'usage.get'(): UsageReading[]
  /** Readings for every login of every provider, not just the selected one. */
  'usage.accounts'(): UsageReading[]
  /** Finished turns per day and provider for the last `days` days, with cost where the provider reports it. */
  'usage.activity'(days: number): import('./usageAcrossHosts').ActivityRow[]
  /** Finished work by day, model and login over up to 90 days, valued at API prices beside what API keys were billed. */
  'usage.costs'(days: number): import('./usageCost').CostReport
  /** What a chat's thread used over all its finished turns, its helpers' included; null before any reported tokens. */
  'usage.thread'(sessionId: string): import('./usageCost').ThreadCost | null
  /** What a US dollar is worth in other currencies today, from the host's daily copy; null when it has none. */
  'usage.rates'(): import('./usageCost').ExchangeRates | null
  /** Reads plan usage now, without a turn, for the providers that can say (Claude and Codex), when the stored reading is old. */
  'usage.refresh'(): UsageReading[]
  /** The context window usage last reported for a chat, if any. */
  'agent.context'(sessionId: string): ContextUsage | null
  /** Claude Code's own advisor model from the user's Claude settings, or null when it is off. */
  'advisor.claude'(): { model: string | null }
  /** Side questions about a chat; they never reach the main conversation. */
  /**
   * Up to three predicted next messages for a thread whose turn just ended, the most likely first; empty when the
   * thread is working, waiting on the person, or the setting is off. Made once per turn, when a device asks.
   */
  'agent.nextMessages'(sessionId: string): string[]
  'aside.list'(sessionId: string): Aside[]
  /**
   * Starts an aside (asideId null) or continues one. Returns at once; the answer arrives as aside:changed. `settings` is
   * the model chosen in the thread's composer when the session has not taken it yet; `options` carries a model and
   * files chosen in the aside itself.
   */
  'aside.ask'(
    sessionId: string,
    asideId: string | null,
    quote: string,
    quoteFrom: 'assistant' | 'user',
    question: string,
    settings?: AgentSettings,
    options?: AsideAskOptions,
  ): Aside
  'aside.delete'(sessionId: string, asideId: string): void
  /** Asks again when the aside's last answer failed, such as at a usage limit; the answer arrives as aside:changed. */
  'aside.retry'(sessionId: string, asideId: string): Aside
  /**
   * Starts a thread, in no project, where an agent designs a theme from the wish: it replies with theme cards the
   * person previews and keeps on their own device. `seed` is the theme to start from; `referenceIds` are pictures.
   */
  'theme.startThread'(brief: string, seed?: RamuTheme, referenceIds?: string[]): StartedThread
  /**
   * A draft theme from this host's provider for a brief. `seed` is the theme being refined; locked roles come back
   * unchanged. The draft may carry readability issues after the repair rounds; applying it stays a device action.
   */
  'theme.generate'(
    brief: string,
    seed: RamuTheme,
    locked?: { light: ThemeRole[]; dark: ThemeRole[] },
    feedback?: string,
    /** Up to three reference images (ids from `attachments.add`) the model looks at for mood and palette. */
    referenceIds?: string[],
  ): { theme: RamuTheme; issues: ThemeIssue[]; provider: string; model: string }
  /** Up to three drafts in different directions for a brief, to choose between. Each uses a draft's provider usage. */
  'theme.candidates'(
    brief: string,
    seed: RamuTheme,
    locked?: { light: ThemeRole[]; dark: ThemeRole[] },
    referenceIds?: string[],
  ): { theme: RamuTheme; issues: ThemeIssue[]; provider: string; model: string }[]
  /** Keep the chat's current provider despite the usage threshold: for the next message, for this chat until its limit resets, or clear. */
  'agent.holdProvider'(sessionId: string, scope: 'message' | 'chat' | null): void
  'agent.mcpStatus'(sessionId: string): Promise<AgentMcpStatus>
  /** Rules, servers, skills and MCP connector connections this thread has, with how far each got. Names and states only. */
  'agent.setup'(sessionId: string): Promise<AgentSetupSnapshot>
  /** For a shared connection this provider also loads itself: hide the shared copy (`native`) or serve both. Takes effect on the next launch of the thread. */
  'agent.chooseDuplicate'(sessionId: string, connectionId: string, use: 'native' | 'both'): void
  'agent.reloadMcp'(sessionId: string): Promise<void>
  'agent.reconnectMcp'(sessionId: string, name: string): Promise<void>
  /** Starts the provider's sign-in for an MCP server that needs one and gives the page to open. */
  'agent.signInMcp'(sessionId: string, name: string): Promise<import('./types').McpSignIn>
  /** Hands the provider the address the browser ended on after an MCP sign-in, when it could not return to the host. */
  'agent.finishMcpSignIn'(sessionId: string, name: string, callbackUrl: string): Promise<void>
  'agent.providerHold'(sessionId: string): 'message' | 'chat' | 'picked' | null
  /** Where the thread's next message would run under the host's routing, without changing anything. */
  'agent.nextRoute'(sessionId: string): Promise<NextMessageRoute>
  /**
   * Where a new thread on these settings would start under the host's routing, without starting it: other settings and
   * the reason when a usage limit moves it, or null when it starts as chosen.
   */
  'agent.startRoute'(settings: AgentSettings): Promise<{ settings: AgentSettings; reason: string } | null>
  /** Moves one running command to the background so the agent can carry on (Claude only). Waits a few seconds for a command Claude has not yet listed as movable; throws when nothing was left to move, so older clients that ignored a false answer now show the reason. */
  'agent.backgroundTool'(sessionId: string, toolUseId: string): boolean
  /** Stops one sub-agent or background task; the main agent keeps going. */
  'agent.stopTask'(sessionId: string, agentId: string): void
  /** Sends a message to a sub-agent through the main agent (Claude SendMessage, Codex send_input). */
  'agent.messageTask'(sessionId: string, agentId: string, text: string): void
  'agent.replyPermission'(
    sessionId: string,
    requestId: string,
    allow: boolean,
    message?: string,
    scope?: import('./types').PermissionScope,
    pattern?: string,
  ): void
  'agent.forgetPermission'(sessionId: string, requestId: string, scope: 'project' | 'user' | 'destination'): void
  /** Approves a new project's card, putting its folder in `parent`; that folder is where the next project goes too. */
  'agent.createProjectIn'(sessionId: string, requestId: string, parent: string): void
  'agent.replyQuestion'(sessionId: string, requestId: string, answers: Record<string, string>): void
  'agent.replyElicitation'(
    sessionId: string,
    requestId: string,
    action: import('./types').ElicitationAction,
    answers: Record<string, string>,
  ): void
  'agent.elicitationDraft'(sessionId: string, requestId: string, drafts: Record<string, string>): void
  'agent.questionDraft'(sessionId: string, requestId: string, drafts: Record<string, string>): void
  'agent.dismissQuestion'(sessionId: string, requestId: string): void
  /** A button pressed on an inline card; it reaches the agent as the person's message. */
  'agent.inlineUiAction'(sessionId: string, action: import('./chat/inlineUi').InlineUiActionEvent): void
  'agent.answerSecret'(sessionId: string, requestId: string, answer: import('./types').SecretAnswer): void
  /**
   * Stores secrets a person typed in owner-only files on the host, all or none, and returns where each is, for the
   * message to name instead of the value. `taskId` is the thread the message goes to, or null before it exists.
   */
  'agent.saveSecrets'(
    taskId: string | null,
    secrets: import('./types').SecretInput[],
  ): import('./secrets').SecretReference[]
}

export type PushEvents = {
  'settings:changed': AppPreferences
  'settings:models': ModelPreferences
  'activity:changed': BackgroundActivity[]
  'menu:action': { action: 'settings' | 'check-updates' | 'report-problem' | 'first-run' }
  /** A swipe asked to go back or forward through what was opened in this window. */
  'navigate:history': { direction: 'back' | 'forward' }
  /** A `ramu://pair` link was opened; the text is validated by the screen that uses it. */
  'pair:link': { link: string }
  /** A `ramu://new` link was opened, already bounded and cleaned; it fills New thread and never sends. */
  'prompt:link': import('./promptLink').PromptLink
  /** A `ramu://plugin/<name>` link was opened; the name is already checked. It opens Browse and never installs. */
  'plugin:link': { name: string }
  /** The live view window closed. */
  'live:closed': Record<string, never>
  /** The live view window asked to open its thread here. */
  'live:open': { hostId: string; taskId: string }
  /** A download from another host moved on, ended or was cancelled. */
  'host-downloads:changed': Record<string, never>
  /** An artifact was installed as an app on this desktop, or removed. */
  'artifact-apps:changed': Record<string, never>
  /** Routines, watches or reviews changed; `scope: 'reviews'` when only a thread's recorded changes did. */
  'background:changed': { scope?: 'reviews' }
  /** A review's Viewed ticks changed, from any device. */
  'reviews:viewed': { id: string }
  /**
   * Projects, repositories, chats or sessions were created, renamed, moved or removed (by any client). `scope: 'threads'`
   * says only threads' own fields changed (done, pinned, archived, renamed), so re-reading the thread list is enough.
   */
  'workspace:changed': { scope?: 'threads' }
  'memory:changed': Record<string, never>
  /** An artifact, its records or one of its runs changed; `run` carries a run's newest steps while it works. */
  'artifacts:changed': {
    artifactId: string
    run?: import('./artifacts').ArtifactRun
    /** `id` is the host's for this one notice, from hosts that ask about banners. */
    notice?: { id?: string; title: string; body: string }
  }
  'rules:changed': Record<string, never>
  /** A linked chat app connected, failed, or changed who may talk there. */
  'channels:changed': null
  /** A connector or plugin was added, removed, signed in or changed. */
  'connectors:changed': null
  /** Tools another host sent for review here, or which hosts a tool is kept on, changed. */
  'toolSync:changed': null
  /** The activity list of what agents did by themselves changed. */
  'autonomy:changed': null
  'identities:changed': null
  'account:changed': null
  /** The guardrail stopped an action that would act as another identity than the project's. */
  'identities:mismatch': import('./identities').IdentityMismatch
  'connectors:signInFailed': { connectorId: string; slot: string; message: string }
  /** `rejected`: the server no longer accepts this device's token, so reconnecting is pointless until it is paired again. */
  'background:connection': {
    connected: boolean
    rejected?: boolean
    restarted?: boolean
    /** The connection came back within the host's replay window and the missed events were delivered: nothing needs reading again. */
    resumed?: boolean
    /** Turned off on this desktop; it does not try to connect. */
    paused?: boolean
    /** The host runs an older Ramu and can only be updated (`host`), or this app is older than the host (`app`). */
    outdated?: 'host' | 'app'
    /** This computer's service is restarting on purpose and is expected back shortly. */
    restarting?: boolean
    /** A new network, a wake or the host's own announcement started a new try: the host is connecting, not offline. */
    connecting?: boolean
    /** What a lost connection waits for: the network to return, or the host itself. */
    waiting?: 'network' | 'computer'
    /** When the next attempt is due, for a host reached over SSH. */
    retryAt?: number
    error?: string
  }
  'computers:changed': Computers
  /** The number a nearby host shows while this computer asks it to pair (see `computers.pairByRequest`). */
  'computers:pairCode': { address: string; code: string }
  'computers:navigate': { hostId: string; destination: HostDestination }
  'computers:activity': { ids: string[] }
  'updates:changed': AppUpdateStatus
  'providers:updates': ProviderStatus[]
  'mcp:changed': Record<string, never>
  /** A thread's MCP connections changed, such as when a sign-in finished: its MCP status is read again. */
  'agent:mcp': { sessionId: string }
  /** A paired device's permissions changed; each device reads its own again. */
  'device:permissions': Record<string, never>
  /** Nearby devices waiting for the person at this host to allow them. Sent only to apps on the host itself. */
  'pairing:requests': { requests: NetworkStatus['requests'] }
  /** A device signed in to this host's Ramu account that the host paired on its own. Sent only to apps on the host. */
  'pairing:joined': { deviceId: string; name: string; role: 'owner' | 'viewer'; kind?: 'host' }
  /** A link to a host on the Ramu account waits there for a person, who allows the request showing `code`. */
  'network:linking': { listedId: string; code: string }
  'pairBack:invites': { invites: import('./types').PairBackInvite[] }
  /** A paired device changed this host's devices. Sent only to apps on the host itself. */
  'devices:changed': import('./types').DeviceChange
  /** Linked hosts changed on this host (added, forgotten, revoked or renamed). */
  'agentHosts:changed': null
  /** Paired devices asking for a permission, waiting for the person here. Sent only to apps on the host itself. */
  'permission:requests': { requests: NetworkStatus['permissionRequests'] }
  'notify:inapp': {
    hostId?: string
    sessionId: string
    taskId: string
    /** The question or approval it is about, which opening it scrolls to, and the session asking (a helper's own). */
    requestId?: string
    requestSessionId?: string
    kind: 'done' | 'input' | 'failed'
    title: string
    body: string
  }
  'notify:open': { sessionId: string; taskId: string; requestId?: string }
  /** A clicked link the person chose to open in the integrated browser; the window opens it in the active thread. */
  'browser:open-link': { url: string }
  /** A clicked pull request link to show in Ramu's own view when it lists that pull request. */
  'pull-request:open-link': { url: string }
  /** Native browser state changed on this desktop; clients refresh only their thread's tabs. */
  'browser:changed': Record<string, never>
  'hostBrowser:changed': Record<string, never>
  'hostBrowser:present': BrowserTabInfo
  /** Explicit agent presentation request; never navigates or activates another host/thread. */
  'browser:present': BrowserTabInfo
  /** `routineRun` on an idle state: a routine's run is still under way there, and its end comes as a notice of its own. */
  'agent:event': { sessionId: string; event: AgentEvent; seq?: number; revision?: number; routineRun?: true }
  /** The chat's transcript was cut back: events from `seq` on are gone. */
  'agent:rewound': { sessionId: string; seq: number }
  'usage:changed': UsageReading[]
  /** A login was signed in, signed out or given a key: names, emails and usage are read again. */
  'logins:changed': Record<string, never>
  'context:changed': { sessionId: string; context: ContextUsage }
  'aside:changed': { sessionId: string; aside: Aside | null; asideId: string }
  'term:data': { id: string; data: string; cursor?: number }
  'term:exit': { id: string; code: number }
  /** Output of terminal `id` was withheld from a slow connection; fetch `term.snapshot(id, since)` to catch up. */
  'term:behind': { id: string }
  /** A shell was opened, ended or closed in this workspace (`taskId` is the workspace context). */
  'term:changed': { taskId: string }
  /** A thread's recording started or ended. */
  'recording:changed': { taskId: string }
  /** Where the agent acts on the screen named `id`, or null once its pointer goes away, and what it does there. */
  'agent:pointer': {
    id: string
    pointer: import('./agentPointer').AgentPointer | null
    doing?: import('./control/doing').AgentDoing | null
  }
  'notices:changed': import('./chat/notices').NeedsYouNotice[]
  /**
   * The host is about to tell the phone of these notices and asks this desktop whether it showed them. Sent only to a
   * desktop that says it answers (`BANNERS_HEADER`), each with a token of that connection for `notifications.banner`.
   */
  'notices:ask': { asks: { token: string; id: string }[] }
  'fs:changed': { cwd: string; path: string }
  /** Git state the host caches for a watched checkout changed: read the named parts again (they are served cached). */
  'git:state': import('./types/git').GitStateChange
  /** A pull request of the checkout at `cwd` may have changed (the agent pushed or ran a `gh pr` command): read it again. */
  'forge:changed': { cwd: string }
  'pullRequestCreations:changed': null
  /** Another window changed a device-wide UI value (`value` null means removed). */
  'device-state:changed': { key: string; value: string | null }
}

/** What the desktop shell does for theme backgrounds. Pictures stay on this computer, named by their hash. */
export interface BackdropBridge {
  /** Whether this window can let the desktop behind it show through, blurred by the system. */
  readonly seeThrough: boolean
  setSeeThrough(on: boolean): void
  /** Keeps a PNG, JPEG or WebP data URL and returns its id. */
  saveImage(dataUrl: string): Promise<string>
  /** A kept picture as a data URL, or null when this computer does not have it. */
  readImage(id: string): Promise<string | null>
}

export interface RamuBridge {
  /** The host this window belongs to ('local' for the first window). Available before any call completes. */
  readonly hostId: string
  invoke<M extends keyof RamuMethods>(
    method: M,
    ...args: Parameters<RamuMethods[M]>
  ): Promise<Awaited<ReturnType<RamuMethods[M]>>>
  /**
   * Like `invoke`, but on an explicit host. Only methods the main process allow-lists work on a host other than this
   * window's own; it rejects for an unknown, offline or paused host. `invoke` itself is unchanged (variadic).
   */
  invokeOn<M extends keyof RamuMethods>(
    host: string,
    method: M,
    ...args: Parameters<RamuMethods[M]>
  ): Promise<Awaited<ReturnType<RamuMethods[M]>>>
  /**
   * Like `invokeOn`, for a read its screen may stop waiting for: `dropRead` with the same number gives it up while it
   * has not been sent yet. One already on its way still answers.
   */
  readOn?<M extends keyof RamuMethods>(
    readId: number,
    host: string,
    method: M,
    ...args: Parameters<RamuMethods[M]>
  ): Promise<Awaited<ReturnType<RamuMethods[M]>>>
  dropRead?(readId: number): void
  /**
   * Like `invokeOn`, for a mutation the caller may send again after a lost connection (a message kept in an outbox):
   * every attempt carries `operationKey`, so a host that already ran it answers with the first result instead of
   * running it twice.
   */
  invokeOnce<M extends keyof RamuMethods>(
    operationKey: string,
    host: string,
    method: M,
    ...args: Parameters<RamuMethods[M]>
  ): Promise<Awaited<ReturnType<RamuMethods[M]>>>
  /**
   * Host events carry their server's host ID; window events carry the shell's host ID.
   */
  on<E extends keyof PushEvents>(event: E, listener: (payload: PushEvents[E], hostId?: string) => void): () => void
  /** Device-wide UI state (panel widths and the like) shared by every window, loaded synchronously at startup. */
  readonly deviceState: Readonly<Record<string, string>>
  setDeviceState(key: string, value: string | null): void
  /**
   * The conversations this window shows the person right now (each by its host), or none while the window is hidden;
   * the app raises no system notification about one of them.
   */
  setOnScreen?(conversations: { host: string; taskId: string }[]): void
  /** The on-disk path of a file or folder dropped onto the window ('' when it has none). */
  pathForFile(file: File): string
  /** Local dictation. Only the desktop shell has it; audio never leaves this computer. */
  readonly voice?: VoiceBridge
  /** Theme background pictures and the see-through window. Only the desktop shell has them. */
  readonly backdrop?: BackdropBridge
}
