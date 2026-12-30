import type { IssueToLink } from '@ramu/shared/issues'
import {
  attemptStatus,
  connectionGate,
  connectionPending,
  hostWaits,
  mayConnect,
  protocolStatus,
  restoredStatus,
} from './hostConnection'
import { keepOpenRowsIn, TRANSCRIPT_FOLDS_KEY } from './openFolds'
import { correlationId } from './correlationId'
import {
  KEY_MISSING_MESSAGE,
  PAIR_NEEDS_LINK_MESSAGE,
  PROTOCOL_HEADER,
  PROTOCOL_VERSION,
  UPDATE_APP_MESSAGE,
  UPDATE_HOST_MESSAGE,
} from '@ramu/contracts'
import { typedCodeKey } from '@ramu/client-runtime/sealed'
import type { ThreadListRead } from './threadsSync'
import { withoutToolPictures as withoutPictureData } from '@ramu/shared/chat/toolPictures'
import { GAP_MS } from '@ramu/shared/chat/missedRows'
import { readTranscriptChanges } from '@ramu/shared/transcriptChanges'
import {
  changeRow,
  createPendingChanges,
  threadRemoved,
  type PendingChange,
  withPendingChanges,
  type ThreadPatch,
} from '@ramu/shared/chat/pendingChanges'
import { answeredWith, applyChatPatch, inOrder, type ChatPatch } from './chatPatch'
import { relay as relayToHost } from './account'
import { appForeground } from './chatViewport'
import type { ListedHostInfo } from '@ramu/shared/account'
import { requestPairing } from '@ramu/shared/pairRequest'
import { SecureRandomUnavailable } from './pairingModel'
import { secureRandom } from './secureRandom'
import {
  agentActivityLabel,
  currentStep,
  isTurnThinking,
  latestCall,
  turnStartedAt,
  turnSteps,
} from '@ramu/shared/chat/agentActivity'
import { keepPauses, NO_PAUSES, pausedSince, turnPauses } from '@ramu/shared/chat/turnPauses'
import { awaitedCommands, runningCommands } from '@ramu/shared/chat/helperPresentation'
import './socketTransport'
import { holdSealKey } from './sealedHosts'
import { phoneSealed } from './phoneSealed'
import { onOwnNetwork } from '@ramu/shared/sealed'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'
import { mayUse, type DevicePermission, type DevicePermissionsView } from '@ramu/shared/devicePermissions'
import { VIEW_ONLY_WRITE_NOTICE } from './viewerAccess'
import { CREDENTIAL_NOT_SAVED, saveIssuedCredential } from './saveCredential'
import { planLayerSync } from '@ramu/shared/sharedFields'
import { inputSummary } from '@ramu/shared/chat/inputSummary'
import type { BranchNamingIntent, BranchChoice } from '@ramu/shared/workspaceDefaults'
import { rememberExplorerNavigation, type ExplorerNavigation } from './explorerNavigation'
import { isCompacting } from '@ramu/shared/chat/compaction'
import { newChatHost } from './newChatHost'
import {
  addExplorerFile,
  consumeComposerDraft,
  type ComposerSnapshot,
  type ExplorerFileInput,
  type ExplorerDestination,
  draftsWithoutHost,
} from './composerDrafts'
import { createWorkspaceTask, workspaceCreation } from './workspaces'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Alert, AppState, NativeModules, Platform } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import { showError } from './toast'
import { fetch as nativeFetch } from 'expo/fetch'
import { shareFields, shareHostRows, shareRows } from './shareRows'
import { sameFields } from './storeFields'
import { openWork, readWork, workHolds, workKey, type EarlierWork } from '@ramu/shared/chat/earlierWork'
import { createSource, type Source } from './storeSource'
import * as Network from 'expo-network'
import { thisDeviceName, thisDeviceOs } from './deviceOs'
import Constants from 'expo-constants'
import type { PushEvents, RamuMethods } from '@ramu/shared/api'
import type { PushArgs } from '@ramu/shared/pushChannels'
import { HostCatalogReader, type HostCatalogs } from '@ramu/shared/providers/hostCatalogs'
import type { BackgroundActivity } from '@ramu/shared/chat/activity'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { endedRuns } from '@ramu/shared/reminders'
import { NOTICE_SWITCH, noticeSwitches } from '@ramu/shared/chat/noticeRouting'
import type { LimitRetryResult } from '@ramu/shared/chat/providerWait'
import type {
  AgentEvent,
  AgentProvider,
  AgentSessionInfo,
  AgentSettings,
  AppPreferences,
  FileContext,
  WorktreePlanEntry,
  ProviderCatalog,
  UsageReading,
} from '@ramu/shared/types'
import {
  deleteToken,
  onOtherTab,
  oneTabAtATime,
  dropPageCopies,
  readLocal,
  readPageCopy,
  readKeyBound,
  readRenewedAt,
  readDrafts,
  readOutbox,
  readSendJournal,
  writeDrafts,
  readToken,
  saveKeyBound,
  saveRenewedAt,
  saveToken,
  writeLocal,
  writePageCopy,
  writeOutbox,
  writeSendJournal,
} from '../storage'
import { DELIVERY_DEADLINE_MS, remainingJournal, restoreOutbox, UNANSWERED_SEND, withDeadline } from './sendJournal'
import { isAtWork, KEPT_THREADS, rowsLeft, threadsToLetGo } from './heldThreads'
import { noteMemory } from './appMemory'
import { profileSaveDelay, rowsToSave, savedOutbox, savedParts } from './profileSave'
import { hostWatches } from './hostWatches'
import { isUploading, nextToSendAcross } from '@ramu/shared/outbox'
import { sendAllIds, withQueueActions, type QueueAction, type SendAllKind } from '@ramu/shared/chat/queueActions'
import { mapBounded } from '@ramu/shared/mapBounded'
import {
  heldEventApplies,
  holdsTranscript,
  keepsRepositories,
  listedThread,
  rebuildDelay,
  readsTranscript,
  showsStaleWork,
  THREAD_ROWS,
  transcriptMark,
  type RefreshDepth,
} from './refreshDepth'
import { renewalDue, renewCredential } from './tokenRenewal'
import { SCROLL_HOLD_MS, SCROLL_RECHECK_MS, scrollBusy } from './scrollBusy'
import { screenSlide } from './screenSlide'
import { ensurePhoneProver, forgetDeviceKey } from './deviceKey'
import {
  HostClient,
  HostError,
  SuspendedError,
  normalizeAddress,
  operationKey,
  checkHostConnection,
  readConnectionStatus,
} from './transport'
import { probeReachableHosts, type ReachableHostProbe } from './reachableHosts'
import {
  verifyHost,
  findHostRoute,
  chooseHostRoute,
  routeRefused,
  type ReviewRouteResult,
  rememberRoutes,
  developmentHostRoute,
  networkIdentityKey,
} from './hostRoutes'
import { routeSpeed, upgradeRoutes } from '@ramu/shared/networkLabel'
import { newerTaskSnapshot } from '@ramu/shared/chat/threadStatus'
import {
  ACCEPTED_HOLD_MS,
  editOutboxItem,
  holdOutboxItem,
  holdsQueue,
  reconcileDelivered,
  resendsItself,
  sentId,
  sendOutboxNow,
  transcript,
  visibleText,
} from './transcript'
import type { Language } from './settingsModel'
import { replyPreview } from '@ramu/shared/chat/replyPreview'
import { afterEarlier, SAVED_LIMITS, SAVED_PAGES } from './threadPages'
import {
  positionOf,
  positionSent,
  readPage,
  type TranscriptPosition,
  pageToSave,
  rowsToApply,
} from '@ramu/shared/transcriptPage'
import { isUnknownMethodError } from '@ramu/shared/unknownMethod'
import { mergeTranscript, transcriptRows, updateThreadMetadata, readTranscriptBundle } from './transcriptChanges'
import { buildTranscript, threadFacts, withItems, type TranscriptBuild } from './transcriptBuild'
import { startedId, STARTED_THREADS_KEY, startingChat, restoreStarted, threadAt, withStarted } from './startedHere'
import type { ThreadFound } from './conversationOpen'
import { deletedThread } from '@ramu/shared/threadHosts'
import { deliverProject, withoutStarting, type ProjectStart } from './startChat'
import { STANDALONE, type Chat, type Computer, type MobileProject } from './types'
import { followedName, savedHost } from './hostName'
import type { PermissionScope, Task } from '@ramu/shared/types'
import { attachmentsOf } from './attachmentPreviews'
import {
  arrivedAs,
  arrivedIds,
  bringFile,
  forgetUploads,
  restoreUploads,
  uploadSources,
  uploadsLeft,
  withArrival,
  type UploadSource,
} from './messageUploads'
import { uploadFile } from './uploadFile'
import { withDraftAttachment } from './pendingUploads'
import type { Attachment } from '@ramu/shared/types'
import { settleLater } from './laterStart'
import { isDoneThread, threadListOptions, type DoneCursor } from '@ramu/shared/doneThreads'
import { doneBase, readDonePage, type DoneBase, type DoneFilter, type DonePage } from '@ramu/shared/donePages'
import { heldThreads } from './archivedThreads'
import { appRelease } from './appRelease'
import { chatSettings } from './chatSettings'
import { threadSettings } from '@ramu/shared/chat/threadSettings'
import { hostAwayNow } from '@ramu/shared/offlineHosts'

// A request that carries a sealed host's token travels sealed; everything else goes as it is.
const expoFetch = phoneSealed.fetch(nativeFetch as unknown as typeof globalThis.fetch)

/** Expo metadata also works in bridgeless builds where SourceCode is not exposed through NativeModules. */
function developmentBundleUrl(): string | undefined {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return undefined
  const host = Constants?.expoConfig?.hostUri
  if (host) return /^https?:\/\//.test(host) ? host : `http://${host}`
  const source = NativeModules?.SourceCode
  return source?.scriptURL ?? source?.getConstants?.().scriptURL
}

export type { Language }

/** How often a file cut off by the connection is tried by itself before its message says so. */
const UPLOAD_TRIES = 4

/** What a message keeps of its files: what they are, and where those not yet on the host are on this phone. */
function filesOf(ids: string[] | undefined): Pick<OutboxItem, 'files' | 'sources' | 'uploads'> {
  const files = attachmentsOf(ids)
  const sources = uploadSources(ids)
  return {
    ...(files.length ? { files } : {}),
    ...(sources ? { sources, uploads: Object.keys(sources).length } : {}),
  }
}

export interface OutboxItem {
  id: string
  computerId: string
  chatId: string
  kind: 'message' | 'chat'
  text: string
  /** The issue a new thread starts from, linked once the host has made it so its pull request closes the issue. */
  issue?: import('@ramu/shared/types').IssueLink
  /** An issue from Work → Issues, by its address: the host links the new thread to it once it is made. */
  trackedIssue?: string
  /** Its details, for a host that does not list the issue itself. */
  issueToLink?: IssueToLink
  mode: 'send' | 'queue' | 'steer'
  createdAt: number
  state?: 'waiting' | 'sending' | 'accepted' | 'uncertain' | 'refused' | 'review'
  /** When the host acknowledged it; an accepted message stops holding the queue after ACCEPTED_HOLD_MS. */
  acceptedAt?: number
  /** When its delivery came into doubt, and how often the phone has sent it again by itself since. */
  failedAt?: number
  resent?: number
  /**
   * Last sent under `requestId` (its own id unless changed since it first went out): the host takes one id once, so it
   * may go again as often as its delivery is in doubt. A message the phone saved before every send carried its id has
   * none, and goes again by itself at most once.
   */
  once?: boolean
  requestId?: string
  error?: string
  settings?: AgentSettings
  projectId?: string
  /** It starts a project, with this set before its agent runs. */
  project?: ProjectStart
  checkout?: 'current' | 'worktree'
  /**
   * Written while the host was away, and left for it to decide once it is back: the project (and with it where the
   * thread works), or only where it works. Gone once decided.
   */
  later?: 'project' | 'checkout'
  workspaceId?: string
  branchNaming?: BranchNamingIntent
  branchChoice?: BranchChoice
  reviewedPlan?: WorktreePlanEntry[]
  branchPrefix?: string
  attachments?: string[]
  /** What those files are, for drawing them before the host has the message. */
  files?: import('@ramu/shared/types').Attachment[]
  /** Where those still on their way to the host are on this phone, by their stand-in, and how many had to go. */
  sources?: Record<string, UploadSource>
  uploads?: number
  context?: FileContext[]
  /** The model picked for this message: the host takes it first, and without it the message does not go out. */
  configure?: ModelChange
  /** Open in the message box to be changed; it and the messages behind it in its thread wait until it is saved. */
  held?: boolean
}

/** A model choice with the options picked with it. */
export interface ModelChange {
  provider: AgentProvider
  model: string
  effort: string
  settings?: Pick<AgentSettings, 'access' | 'accountId' | 'serviceTier' | 'autoFallback'>
}
interface State {
  computers: Computer[]
  projects: MobileProject[]
  chats: Chat[]
  selected: string
  language: Language
  outbox: OutboxItem[]
  drafts: Record<string, string>
  usage: Record<string, UsageReading[]>
  catalogs: Record<string, ProviderCatalog[]>
  ready: boolean
  error: string | null
}
export interface Store extends State {
  resolveChat(computerId: string, taskId: string): string
  select(id: string): void
  setLanguage(language: Language): void
  pair(name: string, address: string, code: string, key?: string): Promise<string>
  /**
   * Asks a nearby host to pair this phone; `onCode` shows the number the host must match. Rejects with
   * `SecureRandomUnavailable` when this phone cannot ask, so the person types a code instead.
   */
  /** Asks a host listed in this person's Ramu account to pair, with no code to type; `onCode` shows the number. */
  pairThroughAccount(
    listed: Pick<ListedHostInfo, 'id' | 'name' | 'hostKey'>,
    onCode: (code: string) => void,
    signal: AbortSignal,
  ): Promise<string>
  pairByRequest(
    name: string,
    address: string,
    onCode: (code: string, expiresAt: number) => void,
    signal: AbortSignal,
  ): Promise<string>
  /**
   * Moves a saved host to a new address the person picked, plain http included, only after that address proves it is
   * the host this phone paired with. The phone then keeps that route (`routeMode: manual`).
   */
  reviewAddress(id: string, address: string, signal?: AbortSignal): Promise<ReviewRouteResult>
  /** Back to picking the fastest route on its own, checking now. */
  automaticRoute(id: string): void
  probeHosts: ReachableHostProbe
  /** Turns a host's connection off without forgetting it, or back on. */
  setConnected(id: string, on: boolean): Promise<void>
  forget(id: string): Promise<void>
  /** Renames a saved host on this phone only. */
  rename(id: string, name: string): Promise<void>
  retry(id: string): void
  invoke<M extends keyof RamuMethods>(
    computerId: string,
    method: M,
    ...args: Parameters<RamuMethods[M]>
  ): Promise<Awaited<ReturnType<RamuMethods[M]>>>
  subscribe(computerId: string, listener: (...args: PushArgs) => void): () => void
  /** Asks a host for on-demand channels (file changes, a thread's context size, terminal output) while a screen shows them. */
  watch(computerId: string, channels: readonly string[], keys?: Record<string, readonly string[]>): () => void
  /**
   * Resolves once the read a thread's screen started when it opened has caught that thread up (at once when none is
   * running), so the screen can keep its cover until the rows it shows are the ones that stay. Resolves to why that read
   * failed, or null.
   */
  caughtUp(computerId: string, sessionId: string): Promise<string | null>
  /** Whether this phone holds the whole transcript as its host last gave it, even if that turned out to be empty. */
  transcriptRead(computerId: string, sessionId: string): boolean
  /** Reads an open thread again after its opening read failed; resolves as `caughtUp` does. */
  rereadThread(computerId: string, sessionId: string): Promise<string | null>
  /**
   * Reads the thread's transcript until what waits on the person is in `chat.items`. Resolves false when the thread
   * has no such request, and rejects when the host could not be read.
   */
  loadRequests(chatId: string): Promise<boolean>
  /** `full` re-reads every transcript (after a reconnect); otherwise chats already streaming keep their live transcript. */
  refresh(computerId: string, depth?: RefreshDepth): Promise<void>
  /** How far down this phone holds each host's finished threads; a host not read since the app started has none. */
  doneBases: Record<string, DoneBase>
  /** Reads a page of a host's finished threads, which then arrive in `chats`; `limit` 0 only counts them. */
  readDone(computerId: string, cursor: DoneCursor, limit: number, filter: DoneFilter): Promise<DonePage>
  /**
   * Reads a thread this phone does not hold (archived, or finished long ago) from its host into `chats`, and keeps it
   * there while the app runs, so a link, a notification or a tab left open finds it.
   */
  openThread(computerId: string, taskId: string): Promise<ThreadFound>
  send(
    id: string,
    text: string,
    mode: 'send' | 'queue' | 'steer',
    attachments?: string[],
    context?: FileContext[],
    /** A model picked for it: the message shows at once, and the host takes the model before it. */
    configure?: ModelChange,
  ): Promise<void>
  createChat(input: {
    computerId: string
    projectId: string
    text: string
    provider: AgentProvider
    model: string
    effort: string
    mode: 'current' | 'worktree'
    /** Left for the host to decide once it is back; `mode` and an Auto `projectId` only stand in until then. */
    later?: OutboxItem['later']
    workspaceId?: string
    branchNaming?: BranchNamingIntent
    branchChoice?: BranchChoice
    reviewedPlan?: WorktreePlanEntry[]
    branchPrefix?: string
    attachments?: string[]
    settings?: Pick<AgentSettings, 'access' | 'autoFallback' | 'serviceTier'>
    context?: FileContext[]
    issue?: import('@ramu/shared/types').IssueLink
    trackedIssue?: string
    issueToLink?: IssueToLink
    /** Starts a project instead of a thread. */
    project?: ProjectStart
  }): Promise<string>
  previewOutbox(id: string): Promise<WorktreePlanEntry[]>
  resumeOutbox(id: string, plan: WorktreePlanEntry[]): Promise<void>
  cancelOutbox(id: string): string | undefined
  /**
   * Sends a message now: one in doubt or refused again in its place, and one waiting behind another in its thread ahead
   * of the one holding it back.
   */
  resendOutbox(id: string): void
  /** Sends a message whose files did not reach the host without them. */
  sendWithoutFiles(id: string): void
  /** Keeps a message on this phone from going out while it is edited; letting go sends it in its place. */
  holdOutbox(id: string, held: boolean): void
  /** Changes a message on this phone where it is; `attachments` are its new files, left out when they did not change. */
  editOutbox(id: string, text: string, attachments?: string[]): void
  stop(id: string): void
  answer(id: string, request: string, answers: Record<string, string>): void
  /**
   * Answers an approval; `project` or `user` also saves it, for this exact request or the chosen `pattern`, and `thread`
   * allows that kind of request until the thread ends.
   */
  decide(id: string, request: string, decision: 'allow' | 'deny', scope?: PermissionScope, pattern?: string): void
  /** Removes a saved approval, so the same request asks again. */
  forgetApproval(id: string, request: string, scope: 'project' | 'user' | 'destination'): void
  elicitation(
    id: string,
    request: string,
    action: 'accept' | 'decline' | 'cancel',
    answers: Record<string, string>,
  ): void
  /** Sends a secret, or a decline, straight to the host; the agent gets only a file path. */
  /** False when the host did not take it, which is reported: what was typed is still there to send again. */
  answerSecret(id: string, request: string, answer: import('@ramu/shared/types').SecretAnswer): Promise<boolean>
  toggleGoal(id: string): void
  clearGoal(id: string): void
  /** Checks a thread held at a usage limit now instead of at the timer; resolves with whether it continued. */
  retryLimitNow(id: string): Promise<LimitRetryResult | null>
  /** This thread's own auto-resume choice at a limit; null clears it so the thread follows the host's default. */
  setAutoResume(id: string, autoResume: boolean | null): void
  removeQueued(id: string, message: string): void
  /** Holds a waiting steer while the person edits it, or releases it unchanged. */
  holdQueued(id: string, message: string, held: boolean): void
  /** Puts the edited text and files in the held message's place. False when the host did not take them, which is reported. */
  editQueued(id: string, message: string, text: string, attachments?: string[]): Promise<boolean>
  /**
   * Takes a thread back to before one of its messages. The conversation shows it at once, `work` does it on the host, and
   * a message sent meanwhile goes out after it. Rejects, with the conversation as it was, when the host refused.
   */
  rewindThread(id: string, seq: number, work: () => Promise<unknown>): Promise<void>
  /** Lists a host's projects in this order, named by the host's own ids. Rejects, with the old order back, when it refused. */
  reorderProjects(computerId: string, order: string[]): Promise<void>
  /** Puts the waiting messages in this order. */
  reorderQueued(id: string, order: string[]): void
  /** Sends one queued message now, stopping a running turn first. */
  sendQueuedNow(id: string, message: string): void
  /** Sends every message waiting in the thread now, in order, each as its own message. */
  sendAllQueued(id: string, kind: SendAllKind): void
  /** Queued messages just steered or sent here that their host has not answered for yet. */
  queueActions: Readonly<Record<string, QueueAction>>
  /** Steers one queued message into the running turn once its active tools finish, without stopping it. */
  steerQueued(id: string, message: string): void
  /** Keeps a waiting steer for when the turn is done instead. */
  deferQueued(id: string, message: string): void
  /** Resolves once the computer has applied it (or refused, which restores the old values and reports why). */
  setModel(
    id: string,
    provider: AgentProvider,
    model: string,
    effort: string,
    settings?: Pick<AgentSettings, 'access' | 'autoFallback' | 'serviceTier' | 'accountId'>,
  ): Promise<void>
  isOnline(id: string): boolean
  /** The thread's events as received, oldest first; a screen of one sub-agent reads its own conversation from them. */
  eventsOf(computerId: string, sessionId: string): AgentEvent[]
  /** How many threads this phone holds whole in memory, and their rows, for Diagnostics. */
  threadsHeld(): { threads: number; rows: number }
  /** The person tapped a thread: its read starts while its screen is still being drawn. */
  openingThread(chatId: string): void
  /** Whether the thread has turns older than the ones held here, which its host gives when asked. */
  earlierLeft(computerId: string, sessionId: string): boolean
  /** Reads turns older than the ones held: enough to show more, a `wide` part to look through, or `all` of them. */
  readEarlier(computerId: string, sessionId: string, reach?: 'page' | 'wide' | 'all'): Promise<void>
  /** Puts back the earlier work that holds `quote`, for a jump to a step's words; the rest stays on its host. */
  openQuotedWork(computerId: string, sessionId: string, quote: string): Promise<void>
  setDraft(key: string, text: string): void
  /** Adds an attachment that finished uploading after its composer closed to that draft's saved attachments. */
  addDraftAttachment(key: string, attachment: Attachment): void
  /**
   * Shows a change to a thread at once (pinned, done, archived, renamed, deleted, a request answered) while `call` makes
   * it on the host. It stays until a read started after the host confirmed it; a refusal takes it back and rethrows. With
   * `key`, a repeat while one is on its way joins it instead of running again.
   */
  changeChat<T>(id: string, patch: ThreadPatch, call: () => Promise<T>, key?: string): Promise<T>
  rememberExplorer(host: string, context: string, navigation: Omit<ExplorerNavigation, 'at'>): void
  addExplorerFile(input: ExplorerFileInput): Promise<ExplorerDestination>
  clearComposerDraft(key: string, expected: Partial<ComposerSnapshot>): boolean

  dismissError(): void
  enablePush(): Promise<void>
  disablePush(): Promise<void>
  /** Switches one kind of background alert on or off, and tells every online host. */
  notifications: { computerId: string; chatId: string; title: string; body: string }[]
  /** Work the computer does on its own (cleanups, indexing…), per computer. */
  activity: Record<string, BackgroundActivity[]>
  /** Whether each host's models (`catalogs`) are there to choose from, and if not, why. */
  modelLists: Record<string, Omit<HostCatalogs, 'catalogs'>>
  /** Asks a host for its models again; `rediscover` has it ask every provider. The last good list stays meanwhile. */
  readModelList(computerId: string, rediscover?: boolean): void
  /** Open threads, by `scoped(computerId, sessionId)`, whose host is catching up what this phone holds of them. */
  syncing: ReadonlySet<string>
  /** Hosts not caught up since the app was last in the background: what they bring was written while away. */
  suspended: ReadonlySet<string>
  /** How reading each host's thread list over its current connection ended; a host still being read has no entry. */
  threadReads: Record<string, ThreadListRead>
  /** What a new chat starts with on each computer: its default model step and default access, as set in its Settings. */
  defaults: Record<string, AgentSettings>
  /** Shared preferences on each paired computer, refreshed when its settings change. */
  appPreferences: Record<string, AppPreferences>
  /** Whether this phone should be offered a control that needs a host permission; unknown counts as yes. */
  mayUse(computerId: string, permission: DevicePermission): boolean
  /** What this phone holds on each host, followed as the host changes it; null when the host cannot say. */
  permissions: Record<string, DevicePermissionsView | null>
  /** Reads this phone's permissions on a host again, as after asking for one. */
  reloadPermissions(computerId: string): void
  /** The computer's model sets and steps (Settings › Models), which the step slider walks through. */
  modelPrefs: Record<string, import('@ramu/shared/types').ModelPreferences | null>
  /** The mobile layer of shared display preferences each computer keeps; null when the computer is too old to offer it. */
  mobileLayers: Record<string, import('@ramu/shared/preferenceScopes').PreferenceLayer | null>
  setMobileLayer(computerId: string, layer: import('@ramu/shared/preferenceScopes').PreferenceLayer): void
  /** What the computer keeps for every device: finished, failed or waiting chats nobody has dealt with yet. */
  notices: Record<string, NeedsYouNotice[]>
  /** The chat has been looked at (here or anywhere); its notice is cleared on every device. */
  acknowledge(chatId: string): void
  dismissNotice(computerId: string, id: string): void
  dismissNotification(index: number): void
}
const Context = createContext<Store | null>(null)
/** One entry per id, the latest kept: a saved profile from an interrupted write can hold the same host or send twice. */
/** What a thread's rows and lines count its turn from: when it began, and what it waited out. */
function clock(
  events: AgentEvent[],
  startedAt: number | null,
  held: Chat['pauses'],
): Pick<Chat, 'turnStartedAt' | 'turnPaused' | 'pauses'> {
  const pauses = keepPauses(held ?? NO_PAUSES, turnPauses(events))
  return {
    turnStartedAt: startedAt,
    turnPaused: startedAt === null ? null : pausedSince(pauses, startedAt),
    pauses,
  }
}
function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>()
  const kept: T[] = []
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]!
    if (seen.has(item.id)) continue
    seen.add(item.id)
    kept.push(item)
  }
  return kept.length === items.length ? items : kept.reverse()
}
/** How often messages waiting for an online host are offered to it again when nothing else wakes the queue. */
const OUTBOX_RETRY_MS = 20_000
/** How long the next message of a thread waits for the read back of the one just delivered. */
const RECONCILE_WAIT_MS = 10_000
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
export const scoped = (computer: string, id: string) => `${computer}:${id}`
const raw = (id: string) => id.slice(id.indexOf(':') + 1)
/** The phone's own language, which iOS and Android let people choose; anything Ramu has no copy for reads as English. */
function systemLanguage(): Language {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('id') ? 'id' : 'en'
  } catch {
    return 'en'
  }
}
const defaults: State = {
  computers: [],
  projects: [],
  chats: [],
  selected: '',
  language: systemLanguage(),
  outbox: [],
  drafts: {},
  usage: {},
  catalogs: {},
  ready: false,
  error: null,
}
const settingsFor = (provider: AgentProvider, model: string, effort: string): AgentSettings => ({
  provider,
  model,
  effort: (effort || null) as AgentSettings['effort'],
  access: 'full',
  autoFallback: true,
})

/** What a thread or project is called until its host names it: its first message, shortened. */
const startTitle = ({ project, text }: Pick<OutboxItem, 'project' | 'text'>, language: Language) =>
  project?.title ?? (visibleText(text).slice(0, 60) || translate(language, 'Discuss attachments'))

/** Saves the profile and the threads that changed, without what their hosts give back. */
const saveProfile = <T extends { chats: Chat[] }>(profile: T, options?: Parameters<typeof writeLocal>[2]) =>
  writeLocal(profile, rowsToSave<Chat['items'][number]>, options)

/** Outbox ids handed to the network but not yet recorded in the saved profile; see `sendJournal.ts`. */
let sendJournal: string[] = []

export function StoreProvider({ children }: { children: ReactNode }) {
  const [queueActions, setQueueActions] = useState<Readonly<Record<string, QueueAction>>>({})
  const [state, setState] = useState<State>(() => {
    const saved = readLocal(defaults)
    sendJournal = readSendJournal()
    // An edit the app closed on is let go: the message goes out as it was, in its place.
    const outbox = restoreUploads(
      uniqueById(restoreOutbox(savedOutbox(readOutbox<OutboxItem>(), saved.outbox, saved.computers), sendJournal)).map(
        ({ held: _held, ...item }) => item,
      ),
    )
    // The drafts file is newer than the profile's copy whenever both exist.
    const drafts = readDrafts() ?? saved.drafts
    return {
      ...defaults,
      ...saved,
      ready: false,
      chats: uniqueById(restoreStarted(saved.chats, outbox, drafts, (item) => startTitle(item, saved.language))),
      computers: uniqueById(saved.computers).map((c) => ({
        ...savedHost(c),
        status: restoredStatus(c.status),
        again: undefined,
      })),
      outbox,
      drafts,
    }
  })
  // The latest state, written only by `change`. Copying `state` here on render would be wrong: React can render this
  // provider with an older state while a later update waits (a keystroke renders before a pending network update), and
  // a change made then would build on that older copy, dropping a just-queued message or the draft Send compares.
  const ref = useRef(state)
  const connections = useRef(
    new Map<
      string,
      {
        client: HostClient
        controller: AbortController
        generation: number
        live?: boolean
        /** The threads read on this connection, each with how far that read came. */
        read: Map<string, number>
        /** Its host is from before `agent.page`: a thread opened there is read whole. */
        whole?: boolean
      }
    >(),
  )
  const gate = useRef(connectionGate())
  const [watches] = useState(hostWatches)
  const generations = useRef(new Map<string, number>())
  const eventRows = useRef(new Map<string, Map<number, AgentEvent>>())
  // Each held transcript as last built, and the sequence numbers written to its rows since: with both, a rebuild redoes
  // only the turns that changed. A change made any other way drops the written set, so the next build reads all rows.
  const builds = useRef(new Map<string, TranscriptBuild>())
  const written = useRef(new Map<string, Set<number>>())
  // The host's change counter for each transcript held in `eventRows`, so a refresh reads only what changed.
  const changeCursors = useRef(new Map<string, number>())
  // Of a thread held from some row on, where that copy stands. One read whole from an older host has none.
  const heldPages = useRef(new Map<string, TranscriptPosition>())
  // Threads just read as another conversation than the one drawn, so none of its older rows stay above the new ones.
  const replaced = useRef(new Set<string>())
  // How far the page saved of each thread goes, so one that did not change is not written again.
  const savedPages = useRef(new Map<string, number>())
  // Each thread whose earlier rows are being read, with what changed among them meanwhile.
  const earlierReads = useRef(new Map<string, { live: Map<number, AgentEvent>; done: Promise<void> }>())
  // How often each transcript was read by itself or let go of, so a host read that began earlier leaves it alone.
  const transcriptMoves = useRef(new Map<string, number>())
  const transcriptMoved = (key: string) => transcriptMoves.current.set(key, (transcriptMoves.current.get(key) ?? 0) + 1)
  // Threads on screen, by scoped session id: they always read in full.
  const shownSessions = useRef(new Set<string>())
  // How many screens show each of them: a helper's screen closing over its thread leaves the thread on screen.
  const shownBy = useRef(new Map<string, number>())
  // Threads opened since the app started whose transcript is held, by scoped session id, the last opened at the end.
  const openedSessions = useRef(new Set<string>())
  const catchUps = useRef(new Map<string, Promise<string | null>>())
  // Each thread being read by itself (`readThread`), with what arrives for it meanwhile.
  const gapReads = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  /** Threads read since the tap that opens them, before their screen asks the host to stream them. */
  const readAtTap = useRef(new Set<string>())
  const threadsReading = useRef(new Map<string, { live: PushEvents['agent:event'][]; done: Promise<void> }>())
  const listeners = useRef(new Map<string, Set<(...args: PushArgs) => void>>())
  const refreshing = useRef(new Map<string, Promise<void>>())
  // A host's list says nothing of a thread that got its place here after that read of it began: how many reads had
  // begun when each did, by its id on this phone.
  const listReads = useRef(0)
  const placedAt = useRef(new Map<string, number>())
  const buffers = useRef(new Map<string, PushEvents['agent:event'][]>())
  const flushing = useRef(new Set<string>())
  const changeTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const threadsOnly = useRef(new Map<string, boolean>())
  const active = useRef(AppState.currentState !== 'background')
  const pushToken = useRef<string | null>(null)
  const [notifications, setNotifications] = useState<Store['notifications']>([])
  const [activity, setActivity] = useState<Record<string, BackgroundActivity[]>>({})
  const [modelLists, setModelLists] = useState<Store['modelLists']>({})
  const [doneBases, setDoneBases] = useState<Record<string, DoneBase>>({})
  // Finished threads listed or read by page since the app started, per host. Later reads of the list keep them, so one
  // that newer ones push out of the host's list leaves no hole in this phone's.
  const listedDone = useRef(new Map<string, Set<string>>())
  const keepDone = (id: string, tasks: readonly { id: string; status: string; doneAt?: number | null }[]) => {
    const kept = listedDone.current.get(id) ?? new Set<string>()
    for (const task of tasks) if (isDoneThread(task)) kept.add(task.id)
    listedDone.current.set(id, kept)
  }
  // Threads opened by a link, a notification or the Archived page, per host: later reads of the list keep them,
  // archived or long finished, while the app runs.
  const openedThreads = useRef(new Map<string, Set<string>>())
  /** Finished threads to keep listed past the newest ones: those listed so far, on screen or being opened. */
  const keptThreads = (id: string, depth: RefreshDepth) => {
    const onScreen = ref.current.chats.filter(
      (chat) => chat.computerId === id && chat.sessionId && shownSessions.current.has(scoped(id, chat.sessionId)),
    )
    return [
      ...(typeof depth === 'object' ? depth : []),
      ...onScreen.flatMap((chat) => (chat.taskId ? [chat.taskId] : [])),
      ...(openedThreads.current.get(id) ?? []),
      ...(listedDone.current.get(id) ?? []),
    ]
  }
  const [syncing, setSyncing] = useState<ReadonlySet<string>>(() => new Set())
  const [suspended, setSuspended] = useState<ReadonlySet<string>>(() => new Set())
  const [threadReads, setThreadReads] = useState<Record<string, ThreadListRead>>({})
  const markThreadRead = (id: string, read?: ThreadListRead) =>
    setThreadReads((reads) => {
      if (reads[id] === read) return reads
      const { [id]: _dropped, ...rest } = reads
      return read ? { ...rest, [id]: read } : rest
    })
  // Overlapping catch-up reads per thread; it reads as syncing until the last one settles.
  const syncReads = useRef(new Map<string, number>())
  const catchUp = <T,>(keys: readonly string[], work: Promise<T>): Promise<T> => {
    if (!keys.length) return work
    for (const key of keys) syncReads.current.set(key, (syncReads.current.get(key) ?? 0) + 1)
    setSyncing(new Set(syncReads.current.keys()))
    return work.finally(() => {
      for (const key of keys) {
        const left = (syncReads.current.get(key) ?? 1) - 1
        if (left) syncReads.current.set(key, left)
        else syncReads.current.delete(key)
      }
      setSyncing(new Set(syncReads.current.keys()))
    })
  }
  const [notices, setNotices] = useState<Record<string, NeedsYouNotice[]>>({})
  const [modelPrefs, setModelPrefs] = useState<Record<string, import('@ramu/shared/types').ModelPreferences | null>>({})
  const [appPreferences, setAppPreferences] = useState<Record<string, AppPreferences>>({})
  const [permissions, setPermissions] = useState<Record<string, DevicePermissionsView | null>>({})
  const loadPermissions = (id: string) =>
    void invoke(id, 'device.permissions').then(
      (view) => setPermissions((p) => ({ ...p, [id]: view })),
      () => setPermissions((p) => ({ ...p, [id]: null })),
    )
  const [mobileLayers, setMobileLayers] = useState<
    Record<string, import('@ramu/shared/preferenceScopes').PreferenceLayer | null>
  >({})
  const [startSettings, setStartSettings] = useState<Record<string, AgentSettings>>({})
  // The phone carries shared mobile settings between its paired hosts: any host holding an older value (or none) is
  // given the newest one, and a clear spreads as a clear. Each (host, field, revision) is tried once at a time; a failure clears
  // it, so a viewer-role or unreachable host causes no retry loop and is tried again on the next change to the layers.
  const syncAttempts = useRef(new Set<string>())
  useEffect(() => {
    const plan = planLayerSync(mobileLayers)
    for (const [host, edits] of Object.entries(plan))
      for (const edit of edits) {
        const key = `${host}|${edit.id}|${edit.at}|${edit.by}|${edit.value ?? ''}`
        if (syncAttempts.current.has(key)) continue
        syncAttempts.current.add(key)
        void invoke(host, 'preferences.layers.set', edit).then(
          (result) => setMobileLayers((p) => ({ ...p, [host]: result.mobile })),
          // A failed attempt is not final: the next change to the layers plans it again.
          () => syncAttempts.current.delete(key),
        )
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mobileLayers] by design; the values it reads beyond these are current as of that run
  }, [mobileLayers])
  const loadDefaults = (id: string) => {
    void invoke(id, 'preferences.layers.get').then(
      (snapshot) => setMobileLayers((p) => ({ ...p, [id]: snapshot.mobile })),
      () => {},
    )
    loadModels(id)
    loadPermissions(id)
  }
  const catalogReader = useRef<HostCatalogReader | null>(null)
  /** Each host's models, read apart from the rest of the host, which must not wait for a slow provider or fail with it. */
  const modelCatalogs = () =>
    (catalogReader.current ??= new HostCatalogReader({
      read: (id, rediscover) =>
        rediscover
          ? latestCalls.current.invoke(id, 'agent.catalog', true)
          : latestCalls.current.invoke(id, 'agent.catalog'),
      changed: (id) => {
        if (!ref.current.computers.some((computer) => computer.id === id)) return
        const { catalogs, state, reading } = modelCatalogs().get(id)
        if (catalogs.length && catalogs !== ref.current.catalogs[id])
          change((s) => ({ ...s, catalogs: { ...s.catalogs, [id]: catalogs } }))
        setModelLists((lists) => ({ ...lists, [id]: { state, reading } }))
      },
      // Away or without a connection nothing is asked; connecting reads it again.
      wanted: (id) => active.current && !!connections.current.get(id)?.live,
    }))
  // Hosts whose settings still have to be read: the last read failed, or is still on its way.
  const settingsDue = useRef(new Set<string>())
  const settingsReads = useRef(new Map<string, number>())
  const loadModels = (id: string) => {
    const turn = (settingsReads.current.get(id) ?? 0) + 1
    settingsReads.current.set(id, turn)
    settingsDue.current.add(id)
    void Promise.all([invoke(id, 'settings.models.get'), invoke(id, 'settings.app.get')]).then(
      ([models, app]) => {
        // A slower, older answer never brings back a login or model choice changed since.
        if (settingsReads.current.get(id) !== turn) return
        settingsDue.current.delete(id)
        setAppPreferences((p) => ({ ...p, [id]: app }))
        setModelPrefs((p) => ({ ...p, [id]: models }))
        // The model chosen directly, else the default set's default step, with its login, as the desktop starts.
        const step =
          models?.defaultModel ??
          models?.sets
            .find((set) => set.id === models.defaultSetId)
            ?.steps.find((item) => item.id === models.defaultStepId) ??
          models?.sets[0]?.steps[0]
        setStartSettings((d) => ({
          ...d,
          [id]: {
            provider: step?.provider ?? 'claude-code',
            model: step?.model ?? '',
            effort: step?.effort ?? null,
            ...(step?.accountId ? { accountId: step.accountId } : {}),
            access: app.defaultAccess,
            autoFallback: app.defaultAutoFallback,
            serviceTier: 'standard',
          },
        }))
      },
      () => {},
    )
  }
  const noticesRef = useRef(notices)
  noticesRef.current = notices
  const appPreferencesRef = useRef(appPreferences)
  appPreferencesRef.current = appPreferences
  // Quick thread actions show at once over what the hosts last said (see `changeChat`).
  const [pending] = useState(() => createPendingChanges<ChatPatch>())
  const [pendingVersion, setPendingVersion] = useState(0)
  useEffect(() => pending.subscribe(() => setPendingVersion((version) => version + 1)), [pending])
  const shownChats = useMemo(
    () =>
      pending.size
        ? withPendingChanges(state.chats, pending, applyChatPatch).filter(
            (chat) => !threadRemoved(pending.patches(chat.id)),
          )
        : state.chats,
    // `pendingVersion` stands for the pending changes, which live outside React state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.chats, pending, pendingVersion],
  )
  // A host's projects in the order the person gave them, until the host lists them so itself.
  const [projectOrders] = useState(() => createPendingChanges<string[]>())
  const [orderVersion, setOrderVersion] = useState(0)
  useEffect(() => projectOrders.subscribe(() => setOrderVersion((version) => version + 1)), [projectOrders])
  const shownProjects = useMemo(
    () =>
      projectOrders.size
        ? state.computers.reduce((projects, { id }) => {
            const order = projectOrders.patches(id).at(-1)
            if (!order) return projects
            const listed = projects.filter((project) => project.computerId === id)
            const moved = inOrder(
              listed,
              order.map((project) => scoped(id, project)),
            )
            return projects.map((project) => (project.computerId === id ? moved.shift()! : project))
          }, state.projects)
        : state.projects,
    // `orderVersion` stands for the pending orders, which live outside React state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.projects, state.computers, projectOrders, orderVersion],
  )
  const change = (fn: (s: State) => State) => {
    const changed = fn(ref.current)
    const next = {
      ...changed,
      computers: uniqueById(changed.computers),
      outbox: uniqueById(reconcileDelivered(changed.outbox, changed.chats)),
    }
    ref.current = next
    setState(next)
  }
  // Before anything is drawn, so rows open as they were left the last time the app ran.
  useState(() =>
    keepOpenRowsIn({
      read: () => ref.current.drafts[TRANSCRIPT_FOLDS_KEY],
      write: (value) => change((s) => ({ ...s, drafts: { ...s.drafts, [TRANSCRIPT_FOLDS_KEY]: value } })),
    }),
  )
  const report = (error: unknown) => {
    // A request the phone stopped on purpose (backgrounded, connection replaced) is not an error to show.
    if (error instanceof SuspendedError) return
    // The phone's own copy is English; a host's message without a catalog entry is shown as it came.
    const message = error instanceof Error ? error.message : String(error)
    change((s) => ({ ...s, error: translate(ref.current.language, message) }))
  }
  const clearSaveError = () => {
    if (ref.current.error?.startsWith(translate(ref.current.language, 'Could not save phone data. {0}', { 0: '' })))
      change((state) => ({ ...state, error: null }))
  }
  const status = (id: string, value: Computer['status'], error?: string, again?: boolean) => {
    if (value !== 'connecting' && value !== 'offline') waits.current.end(id)
    change((s) => ({
      ...s,
      computers: s.computers.map((c) =>
        c.id === id
          ? {
              ...c,
              status: value,
              again: again || undefined,
              // A new status starts without the busy mark: only a connected host that stopped answering carries it.
              busy: undefined,
              // Phone-side connection copy is English; a host's own message passes through unchanged.
              error: error && translate(ref.current.language, error),
              // Also as it goes, or a host connected for hours would count as last seen when it connected.
              lastSeen: value === 'online' || c.status === 'online' ? Date.now() : c.lastSeen,
            }
          : c,
      ),
    }))
    gate.current.settle(id)
  }
  async function invoke<M extends keyof RamuMethods>(
    id: string,
    method: M,
    ...args: Parameters<RamuMethods[M]>
  ): Promise<Awaited<ReturnType<RamuMethods[M]>>> {
    if (ref.current.computers.find((computer) => computer.id === id)?.access === 'viewer' && !viewerMayInvoke(method))
      throw new HostError(VIEW_ONLY_WRITE_NOTICE[ref.current.language], 403)
    const usable = () => {
      const held = connections.current.get(id)
      return held && !held.controller.signal.aborted ? held : undefined
    }
    // A host shown online or connecting whose connection is being re-opened (the app came back to the foreground, or a
    // live link dropped) takes the call once the connection is there; only a host that stays unreachable refuses it.
    const connection =
      usable() ??
      (await gate.current.wait(id, usable, () =>
        connectionPending(ref.current.computers.find((computer) => computer.id === id)?.status),
      ))
    if (!connection)
      throw new HostError(translate(ref.current.language, 'This host is offline. Reconnect before taking this action.'))
    try {
      return await connection.client.invoke(method, ...args)
    } catch (error) {
      if (
        error instanceof HostError &&
        error.status === 401 &&
        connections.current.get(id) === connection &&
        !connection.controller.signal.aborted
      ) {
        connection.controller.abort()
        connection.client.close()
        status(id, 'revoked', error.message)
      }
      throw error
    }
  }
  /**
   * Registers this phone's push token with a host for every kind of alert: which kinds reach it is the host's switches
   * under Settings → Notifications. Registering again clears the categories an older build of the app switched off.
   */
  const registerPushOn = (id: string) => invoke(id, 'notifications.register', pushToken.current!, id)
  const rebuilds = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; due: number }>())
  const rebuildCosts = useRef(new Map<string, number>())
  // Publish completed text blocks and coalesce other activity updates, leaving time for native input.
  /** The newest read of each host's threads that is on screen. */
  const landedReads = useRef(new Map<string, number>())
  /**
   * Lets go of what the person's taps showed, now that a read says it itself. An open thread still to be drawn with what
   * its host sent keeps them until it is: without them an answered request would ask again for a moment.
   */
  const landRead = (computerId: string, drawn?: string) => {
    const read = landedReads.current.get(computerId)
    if (read === undefined) return
    pending.readLanded(read, (chatId) => {
      if (drawn ? chatId !== drawn : !chatId.startsWith(`${computerId}:`)) return false
      const sessionId = ref.current.chats.find((chat) => chat.id === chatId)?.sessionId
      const key = sessionId && scoped(computerId, sessionId)
      return !key || !shownSessions.current.has(key) || !rebuilds.current.has(key)
    })
  }
  const rebuild = (computerId: string, sessionId: string, kind?: AgentEvent['kind'], now = false) => {
    const key = scoped(computerId, sessionId)
    const delay = now ? 0 : rebuildDelay(rebuildCosts.current.get(key) ?? 0, shownSessions.current.has(key), kind)
    const due = Date.now() + delay
    const waiting = rebuilds.current.get(key)
    if (!now && waiting && waiting.due <= due) return
    clearTimeout(waiting?.timer)
    const run = () => {
      // The reader is scrolling, or a screen slides in: wait for that to end (for a bounded time) so the rebuild does
      // not hitch it.
      if (scrollBusy.holds(SCROLL_HOLD_MS) || screenSlide.holds()) {
        rebuilds.current.set(key, {
          timer: setTimeout(run, SCROLL_RECHECK_MS),
          due: Date.now() + SCROLL_RECHECK_MS,
        })
        return
      }
      rebuilds.current.delete(key)
      const startedAt = Date.now()
      const rows = eventRows.current.get(key)
      if (!rows) return
      const anew = replaced.current.delete(key)
      const built = threadFacts(
        buildTranscript(
          builds.current.get(key),
          rows,
          written.current.get(key),
          ref.current.chats.some(
            (chat) =>
              chat.computerId === computerId &&
              chat.sessionId === sessionId &&
              (chat.executionState === 'running' || chat.executionState === 'starting'),
          ),
        ),
        sessionId,
      )
      const { facts } = built
      let build = built.build
      written.current.set(key, new Set())
      const events = build.events
      const preview = events.findLast((event) => event.kind === 'text' && !event.agentId)
      change((s) => ({
        ...s,
        chats: s.chats.map((chat) => {
          if (chat.computerId !== computerId || chat.sessionId !== sessionId) return chat
          // The next build starts from the rows on screen, so its unchanged rows are those same objects.
          build = withItems(build, shareRows(chat.items, build.items))
          return {
            ...chat,
            items: heldPages.current.has(key)
              ? shareRows(chat.items, afterEarlier(anew ? undefined : chat.items, build.items))
              : build.items,
            activityLabel: agentActivityLabel(chat.executionState),
            ...clock(events, facts.turnStartedAt, chat.pauses),
            step: currentStep(chat.executionState, events),
            thinking: isTurnThinking(events),
            call: latestCall(events),
            steps: facts.steps,
            preview: preview?.kind === 'text' ? preview.text.slice(-140) : chat.preview,
            lastReply: preview?.kind === 'text' ? replyPreview(preview.text) : chat.lastReply,
            inputSummary: ['stopped', 'failed'].includes(chat.executionState ?? '') ? null : facts.inputSummary,
            compacting: chat.executionState !== 'stopped' && chat.executionState !== 'failed' && isCompacting(events),
            commands: facts.commands,
            awaited: facts.awaited,
          }
        }),
      }))
      builds.current.set(key, build)
      rebuildCosts.current.set(key, Date.now() - startedAt)
      const drawn = ref.current.chats.find((chat) => chat.computerId === computerId && chat.sessionId === sessionId)
      // After the render that shows it.
      if (drawn && pending.size) setTimeout(() => landRead(computerId, drawn.id))
      // The message this host's outbox waited on may have just appeared.
      if (ref.current.outbox.some((o) => o.computerId === computerId && o.state === 'waiting')) void flush(computerId)
    }
    if (now) return run()
    rebuilds.current.set(key, { timer: setTimeout(run, delay), due })
  }
  const applyEvent = (computerId: string, received: PushEvents['agent:event']) => {
    // As its history is read: a tool's picture is asked for when its row is opened, and not kept until then.
    const payload =
      received.seq != null
        ? { ...received, event: withoutPictureData(received.sessionId, received.seq, received.event) }
        : received
    const key = scoped(computerId, payload.sessionId)
    const rows = eventRows.current.get(key)
    if (!rows) return
    const previous = payload.seq != null ? rows.get(payload.seq) : undefined
    // A row older than what is held is read with its page.
    const older = payload.seq != null && !previous && payload.seq < (heldPages.current.get(key)?.from ?? 0)
    if (older) earlierReads.current.get(key)?.live.set(payload.seq!, payload.event)
    else if (payload.seq != null) {
      rows.set(payload.seq, payload.event)
      written.current.get(key)?.add(payload.seq)
    }
    const chat = ref.current.chats.find(
      (chat) => chat.computerId === computerId && chat.sessionId === payload.sessionId,
    )
    let startsWorking = false
    if (chat) {
      const updated = updateThreadMetadata(chat, payload.event)
      startsWorking = updated.status === 'running' && chat.status !== 'running'
      if (updated !== chat) change((s) => ({ ...s, chats: s.chats.map((entry) => (entry === chat ? updated : entry)) }))
    }
    // A thread starting work reaches the screen with the rows it started for, in the same update. Apart, the chat on
    // screen read as its last turn resuming until the message that started the work arrived.
    if (!older && (!previous || !['text', 'thinking'].includes(payload.event.kind)))
      rebuild(computerId, payload.sessionId, payload.event.kind, startsWorking)
  }
  /** Reads the rows missing from the thread on screen, once those only late have come. The poll tries again if it fails. */
  const readGap = (id: string, sessionId: string) => {
    const key = scoped(id, sessionId)
    if (gapReads.current.has(key) || threadsReading.current.has(key)) return
    gapReads.current.set(
      key,
      setTimeout(() => {
        gapReads.current.delete(key)
        const chat = ref.current.chats.find((c) => c.computerId === id && c.sessionId === sessionId)
        if (chat?.taskId && shownSessions.current.has(key)) void readThread(id, chat.taskId, sessionId).catch(() => {})
      }, GAP_MS),
    )
  }
  /** Shows a banner in the app about a thread, in place of an earlier one about it. */
  const notifyThread = (id: string, taskId: string, title: string, body: string) => {
    const chatId = ref.current.chats.find((c) => c.computerId === id && c.taskId === taskId)?.id ?? scoped(id, taskId)
    setNotifications((n) =>
      [
        ...n.filter((x) => !(x.computerId === id && x.chatId === chatId)),
        { computerId: id, chatId, title, body },
      ].slice(-30),
    )
  }
  const receive = (id: string, ...[channel, payload]: PushArgs) => {
    if (channel === 'agent:event') {
      const key = scoped(id, payload.sessionId)
      threadsReading.current.get(key)?.live.push(payload)
      const held = buffers.current.get(id)
      // The thread on screen does not wait for the rest of its host to be read. Its state is applied after that read
      // too, which may have been answered before it changed.
      const onScreen = shownSessions.current.has(key) && eventRows.current.has(key)
      if (held && (!onScreen || payload.event.kind === 'state')) held.push(payload)
      // A row that does not follow the ones held: the host left some out, or they were sent while the phone was away.
      const rows = onScreen && changeCursors.current.has(key) ? eventRows.current.get(key) : undefined
      if (rows && payload.seq != null && payload.seq > 1 && !rows.has(payload.seq) && !rows.has(payload.seq - 1))
        readGap(id, payload.sessionId)
      if (!held || onScreen) {
        applyEvent(id, payload)
        if (!eventRows.current.has(key) && !threadsReading.current.has(key)) void refresh(id).catch(report)
      }
      const chat = ref.current.chats.find((c) => c.computerId === id && c.sessionId === payload.sessionId)
      const e = payload.event as AgentEvent
      // What the host's switches turned off is only in Needs you and on the thread's row.
      const about =
        e.kind === 'state'
          ? e.state === 'failed'
            ? 'failures'
            : e.state === 'needs-input'
              ? 'needs-you'
              : // A routine's run says itself when all of it ended, in the host's notices.
                e.state === 'idle' && !payload.routineRun
                ? 'finished'
                : null
          : e.kind === 'question' || (e.kind === 'goal' && e.goal?.status === 'turn-limit')
            ? 'needs-you'
            : null
      const notify = chat && about && noticeSwitches(appPreferencesRef.current[id]?.notifications)[NOTICE_SWITCH[about]]
      if (notify)
        setNotifications((n) =>
          [
            ...n.filter((x) => !(x.computerId === id && x.chatId === chat.id)),
            {
              computerId: id,
              chatId: chat.id,
              title: chat.title,
              body:
                e.kind === 'state' && e.state === 'idle'
                  ? 'Finished'
                  : e.kind === 'state' && e.state === 'failed'
                    ? 'Stopped with an error'
                    : 'Needs your input',
            },
          ].slice(-30),
        )
    } else if (channel === 'agent:rewound') {
      // Changing a message, on this device or another, removed the turns from this message on; a refresh only adds rows.
      const rows = eventRows.current.get(scoped(id, payload.sessionId))
      for (const seq of rows?.keys() ?? []) if (seq >= payload.seq) rows!.delete(seq)
      written.current.delete(scoped(id, payload.sessionId))
      const buffered = buffers.current.get(id)
      if (buffered)
        buffers.current.set(
          id,
          buffered.filter(
            (event) => event.sessionId !== payload.sessionId || event.seq == null || event.seq < payload.seq,
          ),
        )
      if (rows) rebuild(id, payload.sessionId)
      // A cleared chat's Undo puts its conversation back under the same numbers, so it is read again.
      const owner = ref.current.chats.find((chat) => chat.computerId === id && chat.sessionId === payload.sessionId)
      threadsReading.current.delete(scoped(id, payload.sessionId))
      if (owner) void readThread(id, owner.taskId, payload.sessionId).catch(() => {})
    } else if (channel === 'workspace:changed') {
      // Chats and projects changed on the computer or another device: reload the lists right away instead of at the next poll.
      // When only threads' own rows changed (renamed, pinned, a message sent), each project keeps its repositories;
      // one full change in the burst reads everything.
      threadsOnly.current.set(id, payload?.scope === 'threads' && threadsOnly.current.get(id) !== false)
      clearTimeout(changeTimers.current.get(id))
      changeTimers.current.set(
        id,
        setTimeout(() => {
          changeTimers.current.delete(id)
          const light = threadsOnly.current.get(id)
          threadsOnly.current.delete(id)
          void refresh(id, light ? THREAD_ROWS : false).catch(report)
        }, 120),
      )
    } else if (channel === 'settings:models' || channel === 'settings:changed') {
      loadDefaults(id)
      // A provider turned on or off changes which models there are.
      if (channel === 'settings:changed')
        void modelCatalogs()
          .reload(id, false)
          .catch(() => {})
    } else if (channel === 'device:permissions') loadPermissions(id)
    else if (channel === 'identities:mismatch') {
      // The guardrail's card on the phone: the action would act as another identity than its project's.
      const say = (text: string, values?: Record<string, string>) => translate(ref.current.language, text, values)
      Alert.alert(
        say('This would act as {name}', { name: payload.actual.name }),
        say(
          '{action} would use an account of {actual} ({actualEmail}), but this repository is {expected} ({expectedEmail}).',
          {
            action: say(payload.action),
            actual: payload.actual.name,
            actualEmail: payload.actual.email,
            expected: payload.expected.name,
            expectedEmail: payload.expected.email,
          },
        ) +
          '\n\n' +
          say('To use {name}, put its account in it under Settings → Identities.', { name: payload.expected.name }),
        [
          { text: say('Cancel'), style: 'cancel' },
          {
            text: say('Continue as {name}', { name: payload.actual.name }),
            onPress: () =>
              void invoke(id, 'identities.continueAs', payload.projectId).then(
                () =>
                  Alert.alert(
                    say('Try the action again within ten minutes and it runs once as {name}.', {
                      name: payload.actual.name,
                    }),
                  ),
                () => {},
              ),
          },
        ],
      )
    } else if (channel === 'notices:changed') {
      const switches = noticeSwitches(appPreferencesRef.current[id]?.notifications)
      for (const ended of endedRuns(payload, noticesRef.current[id], Date.now()))
        if (switches[NOTICE_SWITCH[ended.kind === 'failed' ? 'failures' : 'routines']])
          notifyThread(id, ended.taskId, ended.title, ended.body)
      setNotices((i) => ({ ...i, [id]: payload }))
    } else if (channel === 'activity:changed') setActivity((a) => ({ ...a, [id]: payload }))
    else if (channel === 'usage:changed') change((s) => ({ ...s, usage: { ...s.usage, [id]: payload } }))
    else if (channel === 'notify:inapp') notifyThread(id, payload.taskId, payload.title, payload.body)
    for (const listener of listeners.current.get(id) ?? []) listener(...([channel, payload] as PushArgs))
  }
  const refresh = (id: string, depth: RefreshDepth = false): Promise<void> => {
    // A deeper refresh must not be satisfied by a light one already in flight.
    if (refreshing.current.has(id)) {
      // Behind one that failed too: the thread just opened still needs its full read.
      const again = () => refresh(id, depth)
      return depth ? refreshing.current.get(id)!.then(again, again) : refreshing.current.get(id)!
    }
    const connection = connections.current.get(id)
    if (!connection) return Promise.resolve()
    const current = () => connections.current.get(id) === connection && !connection.controller.signal.aborted
    const read = <M extends keyof RamuMethods>(method: M, ...args: Parameters<RamuMethods[M]>) => {
      if (!current()) throw new SuspendedError('Connection suspended during refresh')
      return invoke(id, method, ...args)
    }
    // Not after the transcripts: one that failed, or a phone put away before they all arrived, left the model picker
    // without the host's logins. A read that failed is tried again by the periodic refresh.
    if (depth === true) loadDefaults(id)
    else if (depth === 'live' && settingsDue.current.has(id)) loadModels(id)
    buffers.current.set(id, [])
    const revisions = new Map<string, number>()
    /** What arrived live meanwhile, but for what the transcripts just read already hold. */
    const applyHeld = () => {
      for (const payload of buffers.current.get(id)?.splice(0) ?? [])
        if (heldEventApplies(payload, revisions.get(payload.sessionId) ?? 0)) applyEvent(id, payload)
    }
    const threadRead = pending.readStarted()
    const listRead = ++listReads.current
    const orderRead = projectOrders.readStarted()
    const promise = (async () => {
      // Models and usage change rarely and usage is pushed, so only a reconnect or a first read asks for them.
      const known = ref.current
      if (depth === true) void modelCatalogs().read(id)
      else if (['loading', 'failed'].includes(modelCatalogs().get(id).state)) void modelCatalogs().ask(id)
      const [projects, everyTask, usage] = await Promise.all([
        read('projects.list'),
        read('tasks.list', threadListOptions(keptThreads(id, depth))),
        depth !== true && known.usage[id] ? known.usage[id] : read('usage.get'),
      ])
      const tasks = withoutStarting(everyTask, ref.current.outbox, ref.current.chats, id)
      const newestSessions = new Map<string, AgentSessionInfo>()
      // An older host does not name each thread's session in the list, so all of them are read, helpers included.
      for (const candidate of tasks.some((task) => task.mainSession === undefined) ? await read('agent.all') : []) {
        const held = newestSessions.get(candidate.taskId)
        if (!candidate.parentId && (!held || candidate.createdAt > held.createdAt))
          newestSessions.set(candidate.taskId, candidate)
      }
      const heldRepos = new Map(known.projects.filter((p) => p.computerId === id).map((p) => [p.id, p.repos] as const))
      const projectViews = await mapBounded(projects, 8, async (p) => {
        const held = keepsRepositories(depth) ? heldRepos.get(scoped(id, p.id)) : undefined
        const repos = held ? held.map((name) => ({ name })) : await read('repos.list', p.id)
        return {
          ...p,
          id: scoped(id, p.id),
          computerId: id,
          kind: repos.length === 1 ? ('repo' as const) : ('workspace' as const),
          repos: repos.map((r) => r.name),
        }
      })
      /** Each thread of the list, made when they are all put on screen, from the thread as the phone has it then. */
      const chats: { taskId: string; chat: (held: Chat | undefined) => Chat }[] = []
      // Bound concurrency for large workspaces and many saved computers: a pool, so one slow thread holds only its own
      // slot, not a whole batch.
      await mapBounded(heldThreads(tasks, keptThreads(id, depth)), 6, async ({ mainSession, ...task }) => {
        const session = mainSession ?? newestSessions.get(task.id)
        const listedState = task.executionState ?? newestSessions.get(task.id)?.state
        const mark = transcriptMark({ ...task, mainSession }, appRelease())
        const known = ref.current.chats.find((c) => c.computerId === id && c.taskId === task.id)
        const ownKey = session && scoped(id, session.id)
        const movesBefore = ownKey && transcriptMoves.current.get(ownKey)
        /** Opening the thread read it meanwhile, or is reading it: that has more of it than this read of the host. */
        const readApart = () =>
          !!ownKey && (threadsReading.current.has(ownKey) || transcriptMoves.current.get(ownKey) !== movesBefore)
        const listed = (known: Chat, sessionId: string, fields: Partial<Chat> = {}) => {
          if (!current()) return
          const place = {
            id: known.id,
            sessionId,
            projectId: task.projectId === STANDALONE ? STANDALONE : scoped(id, task.projectId),
            computerId: id,
          }
          chats.push({
            taskId: task.id,
            chat: (held) => ({
              ...listedThread(held?.sessionId === sessionId ? held : known, task, place),
              ...fields,
            }),
          })
        }
        if (known && session && known.sessionId === session.id) {
          const key = scoped(id, session.id)
          const awaitingDelivery = ref.current.outbox.some((o) => o.chatId === known.id && o.state === 'accepted')
          const staleWork = showsStaleWork(known, listedState)
          const streamed = eventRows.current.has(key)
          const reads = readsTranscript(depth, {
            taskId: task.id,
            state: listedState,
            knownState: known.executionState,
            awaitingDelivery,
            staleWork,
          })
          const shown = shownSessions.current.has(key)
          // The event stream already keeps this transcript current; only the task's own fields (title, pin, branch) may
          // differ. One on screen that was never read whole, as after a dropped connection, is read again here.
          if (!reads && streamed && !(shown && !changeCursors.current.has(key))) return listed(known, session.id)
          // The thread on screen and one asked for are read by themselves, once, whichever asks first.
          if (shown || (typeof depth === 'object' && depth.has(task.id))) {
            if (!mainSession || threadsReading.current.has(key) || connection.read.get(key) !== mainSession.cursor)
              await readThread(id, task.id, session.id)
            return listed(known, session.id)
          }
          if (!awaitingDelivery && !staleWork && holdsTranscript(known, mark, listedState))
            return listed(known, session.id, chatSettings(session.settings))
        }
        const readTranscript = async () => {
          if (!session)
            return {
              revision: 0,
              cursor: undefined as number | undefined,
              reset: true,
              events: [] as { seq: number; event: AgentEvent }[],
              position: undefined as TranscriptPosition | undefined,
            }
          const key = scoped(id, session.id)
          // A thread nobody has open reads only its last turns; opening it reads the rest. So a cold start costs a
          // list and a preview per thread, not every transcript on the host.
          const focused = typeof depth === 'object' && depth.has(task.id)
          if (!focused && !changeCursors.current.has(key) && !shownSessions.current.has(key)) {
            const tail = await read('agent.tail', session.id, 'later')
            return { revision: 0, cursor: undefined, reset: true, events: tail.events, position: undefined }
          }
          return readUpdate(id, session.id)
        }
        let events: AgentEvent[] = []
        let seqs: number[] = []
        let apart = false as boolean
        const bundle = await readTranscriptBundle(
          [
            readTranscript(),
            task.branch === undefined ? read('tasks.bindings', task.id) : Promise.resolve(null),
            session ? read('agent.goal', session.id) : Promise.resolve(null),
          ],
          current,
          (snapshot) => {
            if (!session) return
            if ((apart = readApart())) return
            const key = scoped(id, session.id)
            // Applied to the rows held now, with what arrived live while this read was in flight.
            const rows = transcriptRows(mergeTranscript(eventRows.current.get(key), { ...snapshot, cursor: 0 }))
            events = rows.map((x) => x.event)
            seqs = rows.map((x) => x.seq)
            eventRows.current.set(key, new Map(rows.map((x) => [x.seq, x.event])))
            if (snapshot.cursor !== undefined) changeCursors.current.set(key, snapshot.cursor)
            if (snapshot.position) heldPages.current.set(key, snapshot.position)
            else heldPages.current.delete(key)
            revisions.set(session.id, snapshot.revision)
          },
        )
        if (!bundle) return
        // A long thread's rows take the JavaScript thread for a moment, which a screen sliding in needs.
        await screenSlide.rest()
        if (!current()) return
        const reading = apart && ref.current.chats.find((c) => c.computerId === id && c.sessionId === session?.id)
        if (reading) return listed(reading, reading.sessionId!)
        const [, bindings, goal] = bundle
        const queue = [...events].reverse().find((e) => e.kind === 'queue')
        const text = [...events].reverse().find((e) => e.kind === 'text' || e.kind === 'user')
        const reply = events.findLast((e) => e.kind === 'text' && !e.agentId)
        // The host's own reading, as the desktop uses it: the main session's state and the task's status. Rebuilding
        // them from events disagreed with it, since hosts do not record a state event for every run and finish.
        const sessionState = listedState
        const completeBlocksOnly = sessionState === 'running' || sessionState === 'starting'
        const key = session ? scoped(id, session.id) : undefined
        const held = key ? eventRows.current.get(key) : undefined
        // The rows held are the ones just read: keep their build, so the events that arrived meanwhile rebuild only
        // their own turn.
        const seeded =
          key && held?.size === events.length && seqs.every((seq, at) => at === 0 || seq > seqs[at - 1]!)
            ? buildTranscript(undefined, held, undefined, completeBlocksOnly)
            : undefined
        const anew = !!key && replaced.current.delete(key)
        const shownItems = known?.sessionId === session?.id ? known?.items : undefined
        const builtItems = shareRows(shownItems, seeded?.items ?? transcript(events, seqs, completeBlocksOnly))
        if (key && seeded) {
          builds.current.set(key, withItems(seeded, builtItems))
          written.current.set(key, new Set())
        }
        const items =
          key && heldPages.current.has(key)
            ? shareRows(shownItems, afterEarlier(anew ? undefined : shownItems, builtItems))
            : builtItems
        const chat: Chat = {
          ...task,
          id: ref.current.chats.find((c) => c.computerId === id && c.taskId === task.id)?.id ?? scoped(id, task.id),
          taskId: task.id,
          sessionId: session?.id ?? null,
          projectId: task.projectId === STANDALONE ? STANDALONE : scoped(id, task.projectId),
          computerId: id,
          ...chatSettings(threadSettings({ session: session?.settings, listed: task.startSettings })),
          preview: text && 'text' in text ? visibleText(text.text).slice(-140) : '',
          lastReply: reply?.kind === 'text' ? replyPreview(reply.text) : '',
          status: task.status,
          inputSummary: ['stopped', 'failed'].includes(sessionState ?? '')
            ? null
            : inputSummary(events, session?.id ?? ''),
          executionState: sessionState,
          activityLabel: agentActivityLabel(sessionState),
          ...clock(events, turnStartedAt(events), known?.pauses),
          step: currentStep(sessionState, events),
          thinking: isTurnThinking(events),
          call: latestCall(events),
          steps: turnSteps(events),
          compacting: sessionState !== 'stopped' && sessionState !== 'failed' && isCompacting(events),
          commands: runningCommands(events),
          awaited: awaitedCommands(events),
          items,
          queue: queue?.kind === 'queue' ? queue.messages : [],
          queuePaused: queue?.kind === 'queue' ? !!queue.paused : false,
          queueStopped: queue?.kind === 'queue' && queue.stoppedAt !== undefined,
          queueSteers: queue?.kind === 'queue' ? queue.steers : undefined,
          goal,
          readMark: mark,
          // A worktree's own branch, or the branch its checkout has out; a current-checkout thread has none of its own.
          branch: bindings ? (bindings[0]?.taskBranch ?? bindings[0]?.checkedOut ?? '') : (task.branch ?? ''),
        }
        chats.push({
          taskId: task.id,
          // The rest of the host may take long enough for the person to open the thread and read all of it.
          chat: (held) =>
            held && held.sessionId === chat.sessionId && readApart()
              ? listedThread(held, task, {
                  id: held.id,
                  sessionId: held.sessionId,
                  projectId: chat.projectId,
                  computerId: id,
                })
              : chat,
        })
      })
      if (!current()) return
      // Both are pushed as they change; only a reconnect can have missed anything.
      if (depth === true) {
        void read('activity.status').then(
          (list) => setActivity((a) => ({ ...a, [id]: list })),
          () => {},
        )
        void read('notices.list').then(
          (list) => setNotices((i) => ({ ...i, [id]: list })),
          () => {},
        )
      }
      change((s) => ({
        ...s,
        // The same projects stay the same list: a new one saved every changed thread a moment after each refresh.
        projects: shareHostRows(s.projects, id, projectViews),
        chats: [
          ...s.chats.filter(
            (c) =>
              c.computerId !== id ||
              ((c.pending || (placedAt.current.get(c.id) ?? 0) >= listRead) &&
                !chats.some((next) => c.taskId && next.taskId === c.taskId)),
          ),
          // A read that finished late never brings back a state the host has since moved past: of two reads of the same
          // thread, the one with the newer `snapshotAt` stays.
          ...chats.map(({ taskId, chat }) => {
            const held = s.chats.find((c) => c.computerId === id && c.taskId === taskId)
            const next = newerTaskSnapshot(held, chat(held))
            // Its page may have opened under the id it was started with while this was read.
            return shareFields(held, held && next.id !== held.id ? { ...next, id: held.id } : next)
          }),
        ],
        usage: { ...s.usage, [id]: usage },
      }))
      keepDone(id, tasks)
      setDoneBases((bases) => ({ ...bases, [id]: doneBase(tasks, bases[id]) }))
      // After the render that shows the read, so a confirmed change never flashes back for a frame.
      setTimeout(() => {
        landedReads.current.set(id, Math.max(threadRead, landedReads.current.get(id) ?? 0))
        landRead(id)
        projectOrders.readLanded(orderRead, (host) => host === id)
      })
      markThreadRead(id, 'read')
      dropPages()
      applyHeld()
      void flush(id)
    })().finally(() => {
      if (refreshing.current.get(id) === promise) {
        // A refresh that failed still held them back; the host will not send them again.
        applyHeld()
        refreshing.current.delete(id)
        buffers.current.delete(id)
      }
    })
    refreshing.current.set(id, promise)
    return promise
  }
  /**
   * The read a thread's screen starts when it opens, kept so the screen can wait for it. Opening a thread reads quietly;
   * only a catch-up after the connection dropped says Syncing. A failure is the screen's to show, beside its Retry.
   */
  const readOpened = (id: string, sessionId: string) => {
    const chat = ref.current.chats.find((c) => c.computerId === id && c.sessionId === sessionId)
    if (!chat?.taskId || !connections.current.get(id)?.client) return undefined
    const key = scoped(id, sessionId)
    const read: Promise<string | null> = readThread(id, chat.taskId, sessionId)
      .then(
        () => null,
        (error: unknown) =>
          error instanceof SuspendedError
            ? null
            : translate(ref.current.language, error instanceof Error ? error.message : String(error)),
      )
      .finally(() => {
        if (catchUps.current.get(key) === read) catchUps.current.delete(key)
      })
    catchUps.current.set(key, read)
    return read
  }
  /**
   * Brings one thread up to date from where its last read stopped, or reads all of it, without touching the rest of the
   * host or waiting for it. Whoever asks while it is being read gets that same read.
   */
  const readThread = (id: string, taskId: string, sessionId: string): Promise<void> => {
    const key = scoped(id, sessionId)
    const running = threadsReading.current.get(key)
    if (running) return running.done
    const connection = connections.current.get(id)
    if (!connection) return Promise.resolve()
    const reading = { live: [] as PushEvents['agent:event'][], done: Promise.resolve() }
    const isNewest = () => threadsReading.current.get(key) === reading
    if (!connection.read.has(key))
      // Asking also has the host watch the thread's folders. Its messages do not wait for it.
      void invoke(id, 'tasks.bindings', taskId).then(
        ([first]) => {
          const branch = first?.taskBranch ?? first?.checkedOut ?? ''
          if (first && connections.current.get(id) === connection)
            change((s) => {
              const chat = s.chats.find((c) => c.computerId === id && c.sessionId === sessionId)
              return !chat || chat.branch === branch
                ? s
                : { ...s, chats: s.chats.map((c) => (c === chat ? { ...c, branch } : c)) }
            })
        },
        () => {},
      )
    reading.done = (async () => {
      const result = await readUpdate(id, sessionId)
      if (connections.current.get(id) !== connection) throw new SuspendedError('Connection suspended during refresh')
      // Events were removed meanwhile (`agent:rewound`), and a read begun since has what is left.
      if (!isNewest()) return threadsReading.current.get(key)?.done
      const newer = reading.live.filter(
        (payload) => payload.seq != null && heldEventApplies(payload, result.revision ?? 0),
      )
      const rows = result.reset ? new Map<number, AgentEvent>() : (eventRows.current.get(key) ?? new Map())
      const changed = [...result.events, ...newer.map(({ seq, event }) => ({ seq: seq!, event }))]
      for (const { seq, event } of changed) {
        rows.set(seq, withoutPictureData(sessionId, seq, event))
        written.current.get(key)?.add(seq)
      }
      eventRows.current.set(key, rows)
      changeCursors.current.set(key, result.cursor)
      if (result.position) heldPages.current.set(key, result.position)
      else heldPages.current.delete(key)
      transcriptMoved(key)
      // This read has what a read of the host still holds back; applied later, it would put older text back.
      const buffered = buffers.current.get(id)
      if (buffered)
        buffers.current.set(
          id,
          buffered.filter((payload) => payload.sessionId !== sessionId || payload.event.kind === 'state'),
        )
      connection.read.set(key, result.cursor)
      if (!changed.length && !result.reset && !reading.live.length) return
      if (result.reset) {
        builds.current.delete(key)
        written.current.delete(key)
      }
      change((s) => ({
        ...s,
        chats: s.chats.map((chat) =>
          chat.computerId === id && chat.sessionId === sessionId
            ? // A whole transcript's old moments say nothing of its state now, which the list and the live events give.
              [...result.events.filter(({ event }) => !result.reset || event.kind !== 'state'), ...reading.live].reduce(
                (next, { event }) => updateThreadMetadata(next, event),
                chat,
              )
            : chat,
        ),
      }))
      rebuild(id, sessionId, undefined, true)
    })().finally(() => {
      if (isNewest()) threadsReading.current.delete(key)
    })
    threadsReading.current.set(key, reading)
    return reading.done
  }
  /**
   * What brings one thread up to date: the rows that changed since the copy held here, or saved by an earlier run of
   * the app, else its newest page. A host from before pages gives the whole thread, as every host did.
   */
  const readUpdate = async (
    id: string,
    sessionId: string,
  ): Promise<{
    reset: boolean
    cursor: number
    revision: number
    events: { seq: number; event: AgentEvent }[]
    position: TranscriptPosition | undefined
  }> => {
    const key = scoped(id, sessionId)
    const connection = connections.current.get(id)
    const held = eventRows.current.get(key)
    const cursor = held ? changeCursors.current.get(key) : undefined
    const position = cursor === undefined ? undefined : heldPages.current.get(key)
    if (connection && !connection.whole && (cursor === undefined || position))
      try {
        const saved = cursor === undefined ? await readPageCopy(key) : null
        const from = position ?? saved?.position
        // On screen, the rows the person may be reading stay, however much came after them.
        const reach = position && shownSessions.current.has(key) ? position.from : undefined
        const page = await readPage((request) => invoke(id, 'agent.page', sessionId, request), from, reach)
        const rows = saved ? new Map(saved.rows.map((row) => [row.seq, row.event])) : held
        const changed = rowsToApply(page, rows)
        if (page.reset && !page.same) replaced.current.add(key)
        const base = { cursor: page.cursor, revision: page.revision, position: positionOf(page) }
        if (page.reset || !saved) return { ...base, reset: page.reset, events: changed }
        for (const { seq, event } of changed) rows!.set(seq, event)
        return { ...base, reset: true, events: transcriptRows(rows!) }
      } catch (error) {
        if (!isUnknownMethodError(error)) throw error
        connection.whole = true
      }
    const lastSeq = held ? Math.max(0, ...held.keys()) : 0
    const result = await readTranscriptChanges(
      (from, after) => invoke(id, 'agent.changes', sessionId, from, lastSeq, true, after, 'later'),
      // A copy that begins with a page is not one such a host can go on from.
      position ? 0 : (cursor ?? 0),
    )
    return { ...result, position: undefined }
  }
  /**
   * Reads the turns before the ones held: until one more is there to show, or `all` of them. It ends once they are on
   * screen. Whoever asks while they are read gets that read first.
   */
  const readEarlier: Store['readEarlier'] = async (id, sessionId, reach = 'page') => {
    const key = scoped(id, sessionId)
    const chatNow = () => ref.current.chats.find((c) => c.computerId === id && c.sessionId === sessionId)
    let brought = false
    for (;;) {
      const running = earlierReads.current.get(key)
      if (running) await running.done
      await threadsReading.current.get(key)?.done
      const position = heldPages.current.get(key)
      if (!position || position.complete || brought) return
      if (earlierReads.current.has(key)) continue
      const reading = { live: new Map<number, AgentEvent>(), done: Promise.resolve() }
      const moves = transcriptMoves.current.get(key)
      reading.done = (async () => {
        const page = await invoke(id, 'agent.page', sessionId, {
          held: positionSent(position),
          before: reach === 'page' ? 'page' : 'wide',
        })
        const chat = chatNow()
        // Turns were removed: the thread as it is now is read instead.
        if (page.reset) return chat && heldPages.current.has(key) ? readThread(id, chat.taskId, sessionId) : undefined
        const now = heldPages.current.get(key)
        const held = eventRows.current.get(key)
        // Read again or let go of meanwhile: what is held then is not what this page goes before.
        if (!now || !held || (transcriptMoves.current.get(key) !== moves && now.from !== position.from)) return
        const rows = new Map<number, AgentEvent>()
        for (const { seq, event } of [...page.apart, ...page.events])
          rows.set(seq, withoutPictureData(sessionId, seq, event))
        for (const [seq, event] of [...reading.live, ...held]) rows.set(seq, event)
        // Older turns kept on screen from before may be these; then the ones before them are what was asked for.
        const drawn = new Set(chat?.items.map((item) => item.kind === 'user' && item.seq))
        brought = reach !== 'all' && page.events.some(({ seq, event }) => event.kind === 'user' && !drawn.has(seq))
        eventRows.current.set(key, rows)
        heldPages.current.set(key, { ...now, from: page.from, complete: page.complete })
        builds.current.delete(key)
        written.current.delete(key)
        rebuild(id, sessionId, undefined, true)
        // They are drawn once the reader stops scrolling.
        while (eventRows.current.get(key) === rows && !builds.current.has(key))
          await new Promise((resolve) => setTimeout(resolve, SCROLL_RECHECK_MS))
      })().finally(() => {
        if (earlierReads.current.get(key) === reading) earlierReads.current.delete(key)
      })
      earlierReads.current.set(key, reading)
      await reading.done
    }
  }
  /** Saves the newest turns of a thread opened here, with where they stand, for the next start of the app. */
  const savePage = (key: string) => {
    const rows = eventRows.current.get(key)
    const position = heldPages.current.get(key)
    const computer = ref.current.computers.find((c) => key.startsWith(`${c.id}:`))
    if (!rows || !position || !computer || computer.access === 'viewer') return
    if (savedPages.current.get(key) === position.cursor) return
    const page = pageToSave(rows, position, SAVED_LIMITS)
    if (!page) return
    savedPages.current.set(key, position.cursor)
    void writePageCopy(key, { version: 1, ...page }, SAVED_PAGES).catch(() => savedPages.current.delete(key))
  }
  /** Removes the saved pages of threads and hosts that are no longer here. */
  const dropPages = () => {
    const kept = new Set(ref.current.chats.flatMap((c) => (c.sessionId ? [scoped(c.computerId, c.sessionId)] : [])))
    dropPageCopies((key) => kept.has(key))
    for (const key of savedPages.current.keys()) if (!kept.has(key)) savedPages.current.delete(key)
  }
  /** Forgets everything built from a transcript; the thread reads it again when it is next opened. */
  const forgetTranscript = (key: string) => {
    clearTimeout(rebuilds.current.get(key)?.timer)
    rebuilds.current.delete(key)
    for (const held of [eventRows, builds, written, changeCursors, heldPages, rebuildCosts]) held.current.delete(key)
    transcriptMoved(key)
    for (const connection of connections.current.values()) connection.read.delete(key)
    openedSessions.current.delete(key)
  }
  /**
   * Lets go of the threads opened longest ago. Without it the app held every thread opened since it started, whole and
   * twice over (its events and the rows drawn from them), and slowed down with each one.
   */
  const letThreadsGo = (limit = KEPT_THREADS) => {
    const chatOf = (key: string) =>
      ref.current.chats.find((chat) => !!chat.sessionId && scoped(chat.computerId, chat.sessionId) === key)
    const left = threadsToLetGo(
      openedSessions.current,
      (key) =>
        shownSessions.current.has(key) || threadsReading.current.has(key) || isAtWork(chatOf(key)?.executionState),
      limit,
    )
    if (!left.length) return
    for (const key of left) {
      savePage(key)
      forgetTranscript(key)
    }
    const gone = new Set(left)
    const shorter = (chat: Chat) => {
      if (!chat.sessionId || !gone.has(scoped(chat.computerId, chat.sessionId))) return chat
      const items = rowsLeft(chat.items)
      return items === chat.items ? chat : { ...chat, items: [...items] }
    }
    if (ref.current.chats.some((chat) => shorter(chat) !== chat)) change((s) => ({ ...s, chats: s.chats.map(shorter) }))
  }
  const threadsHeld = () => {
    let rows = 0
    for (const held of eventRows.current.values()) rows += held.size
    return { threads: openedSessions.current.size, rows }
  }
  const readRequests = async (chatId: string): Promise<boolean> => {
    const chat = ref.current.chats.find((c) => c.id === chatId)
    if (!chat?.sessionId) return false
    const { computerId: id, sessionId } = chat
    const key = scoped(id, sessionId)
    if (!connections.current.has(id)) return false
    // Every read brings the requests that wait, wherever in the thread they are.
    await readThread(id, chat.taskId, sessionId)
    const asked = new Set<string>()
    for (const event of eventRows.current.get(key)?.values() ?? [])
      if ('requestId' in event && event.requestId && event.kind !== 'request-resolved') asked.add(event.requestId)
    return (chat.inputSummary?.requests ?? []).every((request) => asked.has(request.requestId))
  }
  /** Only these come from a pick; a full settings object here once carried the old model back in. */
  const pickedOptions = (extra?: ModelChange['settings']) =>
    extra
      ? {
          access: extra.access,
          autoFallback: extra.autoFallback,
          ...(extra.serviceTier ? { serviceTier: extra.serviceTier } : {}),
          ...(extra.accountId ? { accountId: extra.accountId } : {}),
        }
      : {}
  /** The settings a pick leads to. Switching provider drops the old one's account. */
  const withModel = (current: AgentSettings, { provider, model, effort, settings }: ModelChange): AgentSettings => ({
    ...current,
    ...(provider !== current.provider ? { accountId: undefined } : {}),
    provider,
    model,
    effort: (effort || null) as AgentSettings['effort'],
    ...pickedOptions(settings),
  })
  const configureSession = async (computerId: string, sessionId: string, picked: ModelChange) => {
    const info = await invoke(computerId, 'agent.get', sessionId)
    await invoke(computerId, 'agent.configure', sessionId, withModel(info.settings, picked))
  }
  /** A model picked with a message shows on its thread until the host has taken it, whatever reads land meanwhile. */
  const modelHolds = useRef(new Map<string, PendingChange>())
  const releaseModel = (outboxId: string, how: 'settle' | 'fail') => {
    modelHolds.current.get(outboxId)?.[how]()
    modelHolds.current.delete(outboxId)
  }
  const pickedPatch = (chat: Chat, picked: ModelChange): ThreadPatch => ({
    agent: {
      provider: picked.provider,
      model: picked.model,
      effort: picked.effort,
      ...(chat.settings ? { settings: withModel(chat.settings, picked) } : {}),
    },
  })
  /** Links what was just started to the issue it was started from; losing it only loses the link. */
  const linkTracked = ({ computerId, trackedIssue, issueToLink }: OutboxItem, taskId: string) => {
    if (!trackedIssue) return
    // An older host takes no details of an issue it does not list, so they go only where they are needed.
    void (
      issueToLink
        ? invoke(computerId, 'issues.attach', taskId, trackedIssue, issueToLink)
        : invoke(computerId, 'issues.attach', taskId, trackedIssue)
    ).catch(() => {})
  }
  /** A start that has its thread on the host: it stays through reads begun before, and its id leads there from now on. */
  const placed = (chat: Chat, taskId: string) => {
    placedAt.current.set(chat.id, listReads.current)
    change((s) => ({
      ...s,
      drafts: { ...s.drafts, [STARTED_THREADS_KEY]: withStarted(s.drafts[STARTED_THREADS_KEY], chat.id, taskId) },
      // The host's list may have brought it meanwhile; the one that was started here, and is open, stays.
      chats: s.chats.filter((c) => c.id === chat.id || c.computerId !== chat.computerId || c.taskId !== taskId),
    }))
  }
  const deliver = async (waiting: OutboxItem): Promise<Promise<void> | undefined> => {
    const chat = ref.current.chats.find((c) => c.id === waiting.chatId)
    if (!chat) throw new Error('Thread not found')
    let item = waiting
    if (item.kind === 'chat' && item.later && !chat.taskId) {
      const decided = await settleLater(
        item,
        {
          route: async () => {
            const outcome = await invoke(
              item.computerId,
              'projects.route',
              item.text,
              item.settings ?? chat.settings ?? settingsFor(chat.provider, chat.model, chat.effort),
              {},
            )
            return outcome.kind === 'resolved' ? outcome.projectId : null
          },
          options: (projectId) => invoke(item.computerId, 'tasks.workspaceOptions', projectId),
        },
        { none: STANDALONE, raw, scoped: (id) => scoped(item.computerId, id) },
      )
      // Saved before the thread is made, so a retry makes the same one rather than deciding again.
      item = { ...item, ...decided }
      change((s) => ({
        ...s,
        outbox: s.outbox.map((o) => (o.id === item.id ? { ...o, ...decided } : o)),
        chats: s.chats.map((c) =>
          c.id === chat.id ? { ...c, projectId: decided.projectId!, mode: decided.checkout ?? c.mode } : c,
        ),
      }))
    }
    let sessionId = chat.sessionId
    if (item.kind === 'chat') {
      let taskId = chat.taskId
      if (item.project && !taskId) {
        const started = await deliverProject(invoke, { ...item, project: item.project }, sentId(item), (made) =>
          change((s) => ({
            ...s,
            outbox: s.outbox.map((o) =>
              o.id === item.id && o.project ? { ...o, project: { ...o.project, taskId: made } } : o,
            ),
          })),
        )
        linkTracked(item, started.taskId)
        taskId = started.taskId
        sessionId = started.sessionId
      } else if (!taskId) {
        const projectId = item.projectId === STANDALONE ? STANDALONE : raw(item.projectId!)
        const title = item.text.split('\n')[0]!.slice(0, 60) || translate(ref.current.language, 'Discuss attachments')
        const creation = workspaceCreation({
          projectId,
          title,
          checkout: item.checkout,
          workspaceId: item.workspaceId,
          branchPrefix: item.branchPrefix,
          branchNaming: item.branchNaming,
          branchChoice: item.branchChoice,
          requestId: item.id,
        })
        // Only a new worktree needs a plan, and only a plan needs the repository list: skip both round trips otherwise.
        const planned = () =>
          createWorkspaceTask(
            creation,
            async () => {
              const repos = projectId === STANDALONE ? [] : await invoke(item.computerId, 'repos.list', projectId)
              return invoke(
                item.computerId,
                'tasks.plan',
                projectId,
                title,
                repos.map((r) => r.id),
              )
            },
            async (_input, plan) => plan,
            item.reviewedPlan,
          )
        // Persist the host task immediately; if the start fails, the thread remains reviewable.
        const adopt = (task: Task) => {
          placed(chat, task.id)
          change((s) => ({
            ...s,
            chats: s.chats.map((c) =>
              c.id === chat.id
                ? {
                    ...c,
                    taskId: task.id,
                    workspaceId: task.workspaceId,
                    branchNamingFallback: task.branchNamingFallback,
                  }
                : c,
            ),
          }))
        }
        // One host call creates the thread, sets a worktree up and starts the agent.
        const plan = await planned()
        const result = await invoke(
          item.computerId,
          'thread.start',
          { ...creation, messageId: sentId(item) },
          plan,
          item.text,
          item.settings,
          item.attachments,
          item.context,
        )
        adopt(result.task)
        // The link lets this thread's pull request close the issue; losing it only loses that line.
        if (item.issue) void invoke(item.computerId, 'forge.linkIssue', result.task.id, item.issue).catch(() => {})
        linkTracked(item, result.task.id)
        if (result.error || !result.session) throw new Error(result.error ?? 'The agent did not start.')
        taskId = result.task.id
        sessionId = result.session.id
      } else {
        // Only a worktree has anything to set up; the host's setup of a current checkout does nothing.
        if (item.checkout === 'worktree') await invoke(item.computerId, 'tasks.setup', taskId)
        const session = await startAgent(item, taskId, item.settings)
        sessionId = session.id
      }
      placed(chat, taskId)
      change((s) => ({
        ...s,
        chats: s.chats.map((c) => (c.id === chat.id ? { ...c, taskId, sessionId, pending: false } : c)),
      }))
    } else if (!sessionId) {
      const session = await startAgent(
        item,
        chat.taskId,
        item.settings ?? chat.settings ?? settingsFor(chat.provider, chat.model, chat.effort),
      )
      sessionId = session.id
    } else {
      if (item.configure) {
        await configureSession(item.computerId, sessionId, item.configure).catch((error: unknown) => {
          // The host kept its model, so the thread shows that again.
          releaseModel(item.id, 'fail')
          void refresh(item.computerId, true).catch(() => {})
          throw error
        })
        releaseModel(item.id, 'settle')
        // A retry of the message never sets the model again, over one picked since.
        change((s) => ({
          ...s,
          outbox: s.outbox.map((o) => (o.id === item.id ? { ...o, configure: undefined } : o)),
        }))
      }
      await submitFollowUp(item, sessionId)
    }
    change((s) => ({
      ...s,
      outbox: s.outbox.map((o) =>
        o.id === item.id ? { ...o, state: 'accepted', acceptedAt: Date.now(), error: undefined } : o,
      ),
      chats: s.chats.map((c) => (c.id === chat.id ? { ...c, sessionId, pending: false } : c)),
    }))
    // If its history entry never appears (a renamed or archived thread), stop holding the queue once the hold ends.
    setTimeout(() => {
      change((s) => s)
      void flush(item.computerId)
    }, ACCEPTED_HOLD_MS + 500)
    // Keep the acknowledged bubble until the authoritative message or queue entry is mounted.
    const delivered = ref.current.chats.find((c) => c.id === chat.id)
    const reconcile = (
      delivered?.taskId && sessionId
        ? // A thread just made has its place in the list to read too.
          eventRows.current.has(scoped(item.computerId, sessionId))
          ? readThread(item.computerId, delivered.taskId, sessionId)
          : refresh(item.computerId, new Set([delivered.taskId]))
        : refresh(item.computerId, true)
    ).catch(report)
    // Another message for this thread takes its history baseline next, and a new thread is made against the refreshed
    // lists, so only those wait for the refresh, and only briefly (see `flush`). Other threads' messages go out at once.
    if (
      ref.current.outbox.some(
        (o) =>
          o.computerId === item.computerId &&
          o.id !== item.id &&
          o.state !== 'accepted' &&
          (o.chatId === item.chatId || o.kind === 'chat'),
      )
    )
      return reconcile
    void reconcile.then(() => flush(item.computerId))
    return undefined
  }
  /** Starts a thread's agent with `item` as its first message, under the message's id. */
  const startAgent = (item: OutboxItem, taskId: string, settings: OutboxItem['settings']) =>
    invoke(
      item.computerId,
      'agent.start',
      taskId,
      item.text,
      settings,
      item.attachments,
      item.context,
      undefined,
      sentId(item),
    )
  /** Sends a follow-up under its own id: the host takes it once only, so a send in doubt may simply go again. */
  const submitFollowUp = async (item: OutboxItem, sessionId: string) => {
    change((s) => ({
      ...s,
      outbox: s.outbox.map((o) => (o.id === item.id ? { ...o, once: true } : o)),
    }))
    // submit handles idle chats too and preserves attachments; the host decides queue/steer semantics.
    await invoke(
      item.computerId,
      'agent.submit',
      sessionId,
      item.text,
      item.mode === 'steer' ? 'steer' : 'queue',
      item.attachments,
      item.context,
      sentId(item),
    )
  }
  /** Threads being taken back to an earlier message: what is sent to one before that ended would be removed with the rest. */
  const rewinds = useRef(new Map<string, Promise<void>>())
  /** Messages whose files are being brought to their host now, and how often one's upload was cut off. */
  const bringing = useRef(new Set<string>())
  const cutOff = useRef(new Map<string, number>())
  /** Brings a waiting message's files to the host; the message goes out in its place once the last is there. */
  const bringFiles = async (item: OutboxItem) => {
    if (bringing.current.has(item.id)) return
    bringing.current.add(item.id)
    const still = () => ref.current.outbox.find((o) => o.id === item.id)
    try {
      for (let id = uploadsLeft(item)[0]; id; id = uploadsLeft(still() ?? {})[0]) {
        const file = id
        const arrived = await bringFile(still()!, file, (picked) =>
          uploadFile({ invoke, language: ref.current.language }, item.computerId, picked),
        )
        change((s) => ({ ...s, outbox: withArrival(s.outbox, item.id, file, arrived) }))
      }
      cutOff.current.delete(item.id)
    } catch (error) {
      const cuts = (cutOff.current.get(item.id) ?? 0) + 1
      // Cut off by the connection or the app leaving the screen: it goes on by itself once the host answers again.
      const lost = error instanceof HostError && !error.refused
      const again = error instanceof SuspendedError || (lost && cuts < UPLOAD_TRIES)
      if (again) {
        if (!(error instanceof SuspendedError)) cutOff.current.set(item.id, cuts)
        return
      }
      cutOff.current.delete(item.id)
      change((s) => ({
        ...s,
        outbox: s.outbox.map((o) =>
          o.id === item.id
            ? { ...o, state: 'refused', error: error instanceof Error ? error.message : String(error) }
            : o,
        ),
      }))
      return
    } finally {
      bringing.current.delete(item.id)
    }
    void flush(item.computerId)
  }
  const flush = async (id: string) => {
    if (ref.current.computers.some((c) => c.id === id && c.status === 'online' && c.access !== 'viewer'))
      for (const item of ref.current.outbox)
        if (item.computerId === id && (item.state ?? 'waiting') === 'waiting' && uploadsLeft(item).length)
          void bringFiles(item)
    if (flushing.current.has(id)) return
    flushing.current.add(id)
    try {
      while (
        active.current &&
        !connections.current.get(id)?.controller.signal.aborted &&
        (ref.current.computers.find((c) => c.id === id)?.status === 'online' || connections.current.get(id)?.live) &&
        ref.current.computers.find((c) => c.id === id)?.access !== 'viewer'
      ) {
        // While the first refresh after reconnecting still runs, only a follow-up on a thread this phone already has
        // may go out: a new thread or session is created against the refreshed lists.
        const online = ref.current.computers.find((c) => c.id === id)?.status === 'online'
        const mine = ref.current.outbox.filter((o) => {
          // A refresh can briefly leave a thread out: its message waits for it without stopping the others.
          const chat = o.computerId === id ? ref.current.chats.find((c) => c.id === o.chatId) : undefined
          return !!chat && !rewinds.current.has(chat.id) && (online || (o.kind === 'message' && !!chat.sessionId))
        })
        // Each thread keeps its own order: one message in doubt, or not yet in its history, never holds another thread.
        const item = nextToSendAcross(
          mine,
          (o) => o.chatId,
          (o) => o.state === 'accepted' && !holdsQueue(o),
        )
        if (!item) break
        change((s) => ({
          ...s,
          outbox: s.outbox.map((o) => (o.id === item.id ? { ...o, state: 'sending' } : o)),
        }))
        // Let the tap, composer clear and sending state paint before the durable profile save below.
        await new Promise((resolve) => setTimeout(resolve, 0))
        if (ref.current.computers.find((computer) => computer.id === id)?.access === 'viewer') {
          change((s) => ({
            ...s,
            outbox: s.outbox.map((queued) =>
              queued.id === item.id
                ? { ...queued, state: 'waiting', error: VIEW_ONLY_WRITE_NOTICE[s.language] }
                : queued,
            ),
          }))
          break
        }
        try {
          // Record only this message before the call; the full profile (every transcript) saves on its own routine.
          sendJournal = [...sendJournal, item.id]
          writeSendJournal(sendJournal)
          if (!active.current || connections.current.get(id)?.controller.signal.aborted) {
            change((s) => ({ ...s, outbox: s.outbox.map((o) => (o.id === item.id ? { ...o, state: 'waiting' } : o)) }))
            break
          }
          const reconciling = await withDeadline(
            deliver(item),
            DELIVERY_DEADLINE_MS,
            () => new HostError(UNANSWERED_SEND, 0, true),
          )
          // Delivered: the read back only keeps the next message of the thread from measuring against an old
          // history, so it waits for that read only briefly and never counts it against the delivery.
          if (reconciling) await withDeadline(reconciling, RECONCILE_WAIT_MS, () => new Error('late')).catch(() => {})
        } catch (error) {
          // The host already took it and only the reading back ran late (a busy host): it is delivered, not in doubt,
          // and must not hold the thread's next messages.
          if (ref.current.outbox.find((o) => o.id === item.id)?.state === 'accepted') {
            report(error)
            continue
          }
          // Only a confirmed pre-allocation rejection can approve new bases. An unknown outcome
          // keeps its original request and plan until delivery is reconciled.
          const review =
            item.kind === 'chat' &&
            !!item.reviewedPlan &&
            error instanceof HostError &&
            !error.ambiguous &&
            error.message === 'Repository HEAD changed since preview. Review the worktree plan and try again.'
          change((s) => ({
            ...s,
            outbox: s.outbox.map((o) =>
              o.id === item.id
                ? {
                    ...o,
                    // A host that answered no is not in doubt: nothing was sent, and checking the host finds nothing.
                    state: review ? 'review' : error instanceof HostError && error.refused ? 'refused' : 'uncertain',
                    error: error instanceof Error ? error.message : String(error),
                    failedAt: Date.now(),
                  }
                : o,
            ),
          }))
          report(error)
          // The host answered this one, so it can take the next; with no answer, wait for the connection to settle.
          if (!(error instanceof HostError && error.refused)) break
        }
      }
    } finally {
      flushing.current.delete(id)
    }
  }
  // A message waiting for a host that is online goes out on the next event from it; a quiet host sent none, so the
  // phone also looks again on its own while any wait.
  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => {
    const timer = setInterval(() => {
      // A quiet host sends no update to look again at a message in doubt, so the phone does: one due to go out again
      // turns back to waiting here.
      if (ref.current.outbox.some((o) => o.state === 'uncertain' && resendsItself(o))) change((s) => s)
      for (const computer of ref.current.computers)
        if (
          computer.status === 'online' &&
          ref.current.outbox.some((o) => o.computerId === computer.id && (o.state ?? 'waiting') === 'waiting')
        )
          void flushRef.current(computer.id)
    }, OUTBOX_RETRY_MS)
    return () => clearInterval(timer)
  }, [])
  const routeTimes = useRef(new Map<string, number>())
  const due = (key: string, every: number) => {
    const now = Date.now()
    if (now - (routeTimes.current.get(key) ?? -Infinity) < every) return false
    routeTimes.current.set(key, now)
    return true
  }

  async function hostToken(id: string): Promise<string | null> {
    const token = await readToken(id)
    if (token) holdSealKey(token, ref.current.computers.find((c) => c.id === id)?.sealKey)
    return token
  }

  /**
   * Has an address prove it is a saved host, before anything of this phone's is sent there. On the person's own
   * network a host paired before this phone could know its key tells it now; from there on it is only spoken to sealed,
   * and the token, which may have been read on the way until now, is renewed at the next connection. An address that
   * takes only sealed connections is no use without that key: `needsKey` hears it, and the token stays here.
   */
  async function proveHost(
    computer: Computer,
    token: string,
    address: string,
    signal: AbortSignal,
    needsKey?: () => void,
  ): Promise<Awaited<ReturnType<typeof verifyHost>>> {
    const result = await verifyHost({
      fetch: (target, init) => expoFetch(target, init) as ReturnType<Parameters<typeof verifyHost>[0]['fetch']>,
      baseUrl: address,
      deviceId: computer.deviceId!,
      token,
      expectedHostId: computer.hostId,
      challenge: operationKey(),
      signal,
    })
    if (result.state !== 'verified') return result
    const saved = () =>
      ref.current.computers.find((c) => c.id === computer.id && c.deviceId === computer.deviceId) ?? null
    if (result.sealKey && onOwnNetwork(address) && saved() && !saved()!.sealKey) {
      await saveRenewedAt(computer.id, 0)
      if (saved() && !saved()!.sealKey) {
        const { sealKey } = result
        holdSealKey(token, sealKey)
        change((s) => ({
          ...s,
          computers: s.computers.map((c) => (c.id === computer.id ? { ...c, sealKey } : c)),
        }))
        // A connection opened before the key was known carries on unsealed, so it is replaced.
        if (connections.current.get(computer.id)?.live) void connect(saved()!, true).catch(report)
      }
    }
    if (result.sealedOnly && !saved()?.sealKey) {
      needsKey?.()
      return { state: 'unreachable' }
    }
    return result
  }

  /** While the host answers, keep the other addresses it names. Only a proven answer is believed. */
  async function learnRoutes(id: string) {
    const computer = ref.current.computers.find((c) => c.id === id)
    if (!computer?.hostId || !computer.deviceId) return
    // A connection that just chose its route already learned the others; it still looks for a faster one now, not at
    // the next minute's poll, so coming home or back to the app moves to the local network at once.
    if (!due(`learn:${id}`, 60_000)) return void upgradeRoute(id)
    const token = await hostToken(id)
    if (!token) return
    const result = await proveHost(computer, token, computer.address, AbortSignal.timeout(8000)).catch(() => null)
    if (result?.state !== 'verified' || !active.current) return
    change((s) => ({
      ...s,
      computers: shareRows(
        s.computers,
        s.computers.map((c) =>
          c.id === id && c.address === computer.address && c.deviceId === computer.deviceId
            ? { ...c, routes: rememberRoutes(c.address, result.routes, c.routes) }
            : c,
        ),
      ),
    }))
    void upgradeRoute(id)
  }

  /**
   * Moves a connected host to the fastest verified route, its plain local network included. Kept off while the person
   * chose a route by hand.
   */
  async function upgradeRoute(id: string) {
    const computer = ref.current.computers.find((c) => c.id === id)
    if (!computer?.deviceId || computer.routeMode === 'manual' || computer.status !== 'online') return
    const candidates = upgradeRoutes(computer.address, computer.routes ?? [])
    if (!candidates.length) return
    if (!due(`upgrade:${id}`, 60_000)) return
    const token = await hostToken(id)
    if (!token) return
    const best = routeSpeed(candidates[0]!)
    const found = await findHostRoute({
      address: computer.address,
      routes: candidates,
      prefer: (address) => routeSpeed(address) === best,
      signal: AbortSignal.timeout(6000),
      verify: (address, signal) => proveHost(computer, token, address, signal),
      usable: (address, signal) => checkHostConnection(address, token, expoFetch as typeof globalThis.fetch, signal),
    }).catch(() => null)
    const current = ref.current.computers.find((c) => c.id === id)
    if (
      !found ||
      !active.current ||
      !current ||
      current.address !== computer.address ||
      current.routeMode === 'manual' ||
      current.deviceId !== computer.deviceId
    )
      return
    const moved: Computer = {
      ...current,
      address: found.address,
      hostId: found.hostId,
      routes: rememberRoutes(current.address, found.routes, current.routes),
    }
    change((s) => ({ ...s, computers: s.computers.map((c) => (c.id === id ? moved : c)) }))
    void connect(moved, true).catch(report)
  }

  function automaticRoute(id: string) {
    change((s) => ({
      ...s,
      computers: s.computers.map((c) => (c.id === id ? { ...c, routeMode: 'auto' as const } : c)),
    }))
    routeTimes.current.delete(`upgrade:${id}`)
    void upgradeRoute(id)
  }

  /**
   * After the phone changes network or comes back to the foreground: every host on Automatic checks its route at once
   * rather than within the minute. A route that stopped answering (the phone left the host's Wi-Fi or VPN) gives way to
   * the next by the Automatic order, and a faster one that now answers (home again) is taken.
   */
  async function recheckRoutes() {
    for (const computer of ref.current.computers) {
      routeTimes.current.delete(`upgrade:${computer.id}`)
      if (computer.status !== 'online') {
        if (mayConnect(computer.status)) {
          startWaiting(computer.id)
          void connect(computer, true).catch(report)
        }
        continue
      }
      if (!computer.deviceId || computer.routeMode === 'manual') continue
      const token = await hostToken(computer.id)
      if (!token || !active.current) continue
      const answer = await proveHost(computer, token, computer.address, AbortSignal.timeout(3000)).catch(() => null)
      const current = ref.current.computers.find((c) => c.id === computer.id)
      if (!current || current.address !== computer.address || !active.current) continue
      if (answer?.state === 'verified') void upgradeRoute(computer.id)
      else {
        startWaiting(current.id)
        void connect(current, true).catch(report)
      }
    }
  }

  /** Why each host's last attempt failed, shown once it reads Offline and not while it is still connecting. */
  const lastFailure = useRef(new Map<string, string>())
  const waits = useRef(
    hostWaits((id) => {
      if (ref.current.computers.find((c) => c.id === id)?.status === 'connecting')
        status(id, 'offline', lastFailure.current.get(id))
    }),
  )
  /** Gives a host that is about to be connected to its time to answer, whatever became of it before. */
  const startWaiting = (id: string, again = false) => {
    waits.current.begin(id)
    lastFailure.current.delete(id)
    const shown = ref.current.computers.find((c) => c.id === id)
    if (shown && (shown.status === 'offline' || shown.again)) status(id, waits.current.failed(id), undefined, again)
  }
  const reconnectTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  /** Saves a host this phone just paired with, by code or by request, and connects to it. */
  async function savePairing(
    name: string,
    url: string,
    result: { deviceId: string; token: string; hostId?: unknown; sealKey?: string },
  ): Promise<string> {
    // The host's own id says which computer this is, so pairing it again at a new address keeps its entry (and the
    // drafts, unread state and queued messages keyed to it). The address decides only for a host without an id.
    const saved =
      (typeof result.hostId === 'string' ? ref.current.computers.find((c) => c.hostId === result.hostId) : undefined) ??
      ref.current.computers.find((c) => c.address === url)
    // The id is not a secret and an address can be answered by whoever carries it. A host with another key is therefore
    // a new entry, and never gets the drafts and queued messages meant for the one saved here.
    const another =
      !!saved?.sealKey && (result.sealKey ? saved.sealKey !== result.sealKey : saved.hostId !== result.hostId)
    const known = another ? undefined : saved
    const id = known?.id ?? uid()
    // A browser reaches a host only from outside its network, so it never speaks to one it cannot seal to.
    if (Platform.OS === 'web' && !result.sealKey)
      throw new Error(translate(ref.current.language, 'This host is too old for Ramu in a browser. Update Ramu there.'))
    await saveIssuedCredential(() => saveToken(id, result.token)).catch((error: unknown) => {
      throw error instanceof Error && error.message === CREDENTIAL_NOT_SAVED
        ? new Error(translate(ref.current.language, CREDENTIAL_NOT_SAVED))
        : error
    })
    // A host this phone already seals to stays sealed, even if pairing it again brought no key.
    const sealKey = result.sealKey ?? (known?.hostId && known.hostId === result.hostId ? known.sealKey : undefined)
    holdSealKey(result.token, sealKey)
    const computer: Computer = {
      id,
      name: name || (known?.named ? known.name : new URL(url).hostname),
      // A name given at pairing may be the person's or one copied from the host; the host's first answer decides.
      ...(name ? {} : known?.named ? { named: true } : { named: false }),
      address: url,
      os: 'linux',
      status: 'connecting',
      lastSeen: 0,
      deviceId: result.deviceId,
      ...(typeof result.hostId === 'string' ? { hostId: result.hostId } : {}),
      ...(sealKey ? { sealKey } : {}),
    }
    // Another host joins the lists where it is; the one being looked at stays, so pairing does not swap the screen for
    // a host whose threads are still loading.
    change((s) => ({
      ...s,
      selected: s.selected && s.selected !== id && s.computers.some((c) => c.id === s.selected) ? s.selected : id,
      computers: [...s.computers.filter((c) => c.id !== id), computer],
    }))
    startWaiting(id)
    void connect(computer).catch(report)
    return id
  }
  async function reviewAddressFor(id: string, address: string, signal?: AbortSignal): Promise<ReviewRouteResult> {
    const computer = ref.current.computers.find((c) => c.id === id)
    if (!computer) throw new Error('That host is no longer saved')
    if (signal?.aborted) return 'unreachable'
    const url = normalizeAddress(address)
    if (url === computer.address) return 'unchanged'
    if (routeRefused(computer.address, url)) return 'refused'
    if (!computer.deviceId) return 'unsupported'
    const token = await hostToken(id)
    if (!token) return 'unsupported'
    let failure: ReviewRouteResult = 'unreachable'
    const result = await findHostRoute({
      address: computer.address,
      routes: [url],
      signal: signal ?? new AbortController().signal,
      verify: async (candidate, probeSignal) => {
        const identity = await proveHost(computer, token, candidate, probeSignal)
        // A host that does not have this phone paired cannot confirm it is the saved one.
        if (identity.state !== 'verified') failure = identity.state === 'forgotten' ? 'mismatch' : identity.state
        return identity
      },
      usable: (candidate, probeSignal) =>
        checkHostConnection(candidate, token, expoFetch as typeof globalThis.fetch, probeSignal),
    })
    if (!result) return failure
    const current = ref.current.computers.find((c) => c.id === id)
    if (
      !current ||
      current.deviceId !== computer.deviceId ||
      (current.hostId && current.hostId !== result.hostId) ||
      !active.current ||
      signal?.aborted
    )
      return 'unreachable'
    const moved: Computer = {
      ...current,
      address: url,
      hostId: result.hostId,
      routes: rememberRoutes(current.address, result.routes, current.routes),
      status: 'connecting',
      error: undefined,
      routeMode: 'manual',
    }
    change((s) => ({ ...s, computers: s.computers.map((c) => (c.id === id ? moved : c)) }))
    startWaiting(id)
    void connect(moved).catch(report)
    return 'moved'
  }

  const connect = async (computer: Computer, resuming = false, retries = 0): Promise<void> => {
    clearTimeout(reconnectTimers.current.get(computer.id))
    reconnectTimers.current.delete(computer.id)
    const old = connections.current.get(computer.id)
    old?.controller.abort()
    old?.client.close()
    connections.current.delete(computer.id)
    markThreadRead(computer.id)
    const generation = (generations.current.get(computer.id) ?? 0) + 1
    generations.current.set(computer.id, generation)
    // A connection the person turned off stays off: no connecting and no retries.
    if (!active.current || ref.current.computers.find((c) => c.id === computer.id)?.status === 'paused') return
    const held = ref.current.computers.find((c) => c.id === computer.id) ?? computer
    const shown = held.status
    const starting = attemptStatus(shown, retries > 0)
    if (starting && (!resuming || shown !== 'online')) status(computer.id, starting, undefined, held.again)
    const token = await hostToken(computer.id)
    if (generations.current.get(computer.id) !== generation || !active.current) return
    if (!token) {
      status(computer.id, 'revoked', 'Missing device credential. Pair again.')
      return
    }
    const connection = {
      client: new HostClient(computer.address, token, expoFetch as typeof globalThis.fetch),
      controller: new AbortController(),
      generation,
      live: false,
      read: new Map<string, number>(),
    }
    connections.current.set(computer.id, connection)
    gate.current.settle(computer.id)
    const current = () =>
      active.current && !connection.controller.signal.aborted && connections.current.get(computer.id) === connection
    let backoff = retries
    try {
      if (computer.deviceId) {
        const hint = developmentHostRoute(computer.address, developmentBundleUrl())
        let needsKey = false
        const route = await chooseHostRoute({
          address: computer.address,
          routes: [...(hint ? [hint] : []), ...(computer.routes ?? [])],
          keep: computer.routeMode === 'manual',
          signal: connection.controller.signal,
          verify: (address, signal) =>
            proveHost(computer, token, address, signal, () => {
              needsKey = true
            }),
          // The saved address is connected to next in any case. It is checked first only after that has failed, when it
          // may answer without carrying the app and another address has to be found.
          usable: async (address, signal) =>
            (!retries && address === computer.address) ||
            checkHostConnection(address, token, expoFetch as typeof globalThis.fetch, signal),
        })
        if (!current()) return
        if (route === 'forgotten') throw new HostError('Pairing was revoked. Pair this host again.', 401)
        if (!route && needsKey) {
          // No timer: only another network or pairing again changes this, and both connect again by themselves.
          connection.controller.abort()
          connection.client.close()
          connections.current.delete(computer.id)
          status(computer.id, 'keyMissing', translate(ref.current.language, KEY_MISSING_MESSAGE))
          return
        }
        if (!route) throw new HostError('Host unreachable. Checking saved addresses again shortly.')
        const saved = ref.current.computers.find((c) => c.id === computer.id)
        if (!saved || saved.deviceId !== computer.deviceId) return
        const resolved: Computer = {
          ...saved,
          address: route.address,
          hostId: route.hostId,
          routes: rememberRoutes(saved.address, route.routes, saved.routes),
          error: undefined,
        }
        routeTimes.current.set(`learn:${computer.id}`, Date.now())
        change((s) => ({ ...s, computers: s.computers.map((c) => (c.id === computer.id ? resolved : c)) }))
        if (route.address !== computer.address) {
          void connect(resolved).catch(report)
          return
        }
      }
      const info = await readConnectionStatus(connection.client, connection.controller.signal)
      if (!current()) return
      const reached = protocolStatus(info.protocol)
      if (reached === 'appOutdated') throw new HostError(UPDATE_APP_MESSAGE, 426)
      change((s) => ({
        ...s,
        computers: s.computers.map((c) =>
          c.id === computer.id
            ? {
                ...c,
                access: info.access ?? c.access,
                os: info.platform === 'darwin' ? 'macos' : info.platform === 'win32' ? 'windows' : 'linux',
                ...(info.os ? { system: info.os } : {}),
                ...(info.version ? { version: info.version } : {}),
                ...followedName(c, info.hostname),
              }
            : c,
        ),
      }))
      if (reached === 'hostOutdated') {
        // Kept open for its update alone, and looked at again shortly, so the host is used once it runs this protocol.
        status(computer.id, 'hostOutdated', UPDATE_HOST_MESSAGE)
        const timer = setTimeout(() => {
          reconnectTimers.current.delete(computer.id)
          const saved = ref.current.computers.find((c) => c.id === computer.id)
          if (current() && saved?.status === 'hostOutdated') void connect(saved, false, 1).catch(report)
        }, 30_000)
        reconnectTimers.current.set(computer.id, timer)
        return
      }
      // The host shows this phone with its own icon and OS.
      void connection.client.invoke('device.describe', thisDeviceOs()).catch(() => {})
      // Rotate the device token weekly, and at once when it is not bound to this phone's key yet; a failure only
      // retries next connect.
      void oneTabAtATime(`ramu-renew-${computer.id}`, async () => {
        const [renewedAt, bound, prover, held] = await Promise.all([
          readRenewedAt(computer.id),
          readKeyBound(computer.id),
          ensurePhoneProver(),
          readToken(computer.id),
        ])
        // Another tab renewed it while this one waited its turn; its token arrives through `onOtherTab`.
        if (held !== connection.client.currentToken()) return false
        return renewalDue(Date.now(), renewedAt, !!prover && !bound)
          ? renewCredential(
              {
                address: connection.client.address,
                token: () => connection.client.currentToken(),
                useToken: (next) => connection.client.useToken(next),
              },
              connection.client.fetch,
              (next) => {
                holdSealKey(next, ref.current.computers.find((c) => c.id === computer.id)?.sealKey)
                return saveToken(computer.id, next)
              },
              async (at, nowBound) => {
                await saveRenewedAt(computer.id, at)
                await saveKeyBound(computer.id, nowBound)
              },
              Date.now(),
              prover,
            )
          : false
      }).catch(() => {})
      await connection.client.stream(
        (...args) => {
          if (current()) receive(computer.id, ...args)
        },
        async () => {
          if (!current()) return
          connection.live = true
          backoff = 0
          // Before anything is read, so nothing falls between the read and the events that follow it.
          watches.connected(computer.id, (channels, keys) => connection.client.watch(channels, keys))
          // Reachability and history synchronization are separate. A long transcript must not keep the host Connecting.
          status(computer.id, 'online')
          // Screens already open keep what they read before; nothing replays what changed while this host was away.
          for (const listener of listeners.current.get(computer.id) ?? [])
            listener('background:connection', { connected: true })
          void flush(computer.id)
          void learnRoutes(computer.id)
          if (pushToken.current) void registerPushOn(computer.id).catch(report)
          // The threads on screen were last read before the connection dropped. They read as catching up from here, so
          // nothing that arrives for them in between passes for new.
          const shown = [...shownSessions.current].filter((key) => key.startsWith(`${computer.id}:`))
          // Before the rest of the host, whose list and other threads can take a while.
          for (const key of shown) readOpened(computer.id, key.slice(computer.id.length + 1))
          const caughtUp = catchUp(
            shown,
            (async () => {
              await refreshing.current.get(computer.id)?.catch(() => {})
              if (current()) await refresh(computer.id, true)
            })(),
          )
          setSuspended((hosts) => {
            if (!hosts.has(computer.id)) return hosts
            const left = new Set(hosts)
            left.delete(computer.id)
            return left
          })
          try {
            await caughtUp
            if (current()) void flush(computer.id)
          } catch (error) {
            if (!current()) return
            markThreadRead(computer.id, 'failed')
            report(error)
          }
        },
        connection.controller.signal,
        (late) => {
          if (!current()) return
          change((s) => ({
            ...s,
            computers: s.computers.map((c) =>
              c.id === computer.id && c.status === 'online' && !!c.busy !== late
                ? { ...c, busy: late || undefined }
                : c,
            ),
          }))
        },
      )
    } catch (error) {
      const wasLive = !!connection.live
      connection.live = false
      if (!current()) return
      if (error instanceof HostError && error.status === 401) {
        // Another tab of this browser may have renewed the token meanwhile; the new one still works.
        const held = await readToken(computer.id)
        if (!current()) return
        if (held && held !== token && held !== connection.client.currentToken()) {
          void connect(computer, true).catch(report)
          return
        }
        status(computer.id, 'revoked', error.message)
        return
      }
      // Turned away for connecting without its key, by a host that could not be asked first.
      if (error instanceof HostError && error.message === KEY_MISSING_MESSAGE) {
        status(computer.id, 'keyMissing', translate(ref.current.language, KEY_MISSING_MESSAGE))
        return
      }
      // A host newer than this app: nothing helps until the app is updated, which restarts it and connects again.
      if (error instanceof HostError && error.status === 426) {
        status(computer.id, 'appOutdated', error.message)
        return
      }
      if (wasLive) waits.current.begin(computer.id)
      const failure = error instanceof Error ? error.message : 'Host unreachable'
      lastFailure.current.set(computer.id, failure)
      const next = waits.current.failed(computer.id)
      status(
        computer.id,
        next,
        next === 'offline' ? failure : undefined,
        next === 'connecting' && ref.current.computers.find((c) => c.id === computer.id)?.again,
      )
      // Retire this generation now, so late history reads cannot hold up or overwrite the next connection.
      connection.controller.abort()
      connection.client.close()
      connections.current.delete(computer.id)
      const timer = setTimeout(
        () => {
          reconnectTimers.current.delete(computer.id)
          if (!active.current || generations.current.get(computer.id) !== generation) return
          const saved = ref.current.computers.find((c) => c.id === computer.id)
          if (saved && mayConnect(saved.status)) void connect(saved, false, backoff + 1).catch(report)
        },
        Math.min(30_000, 1000 * 2 ** Math.min(backoff, 5)) + Math.random() * 500,
      )
      reconnectTimers.current.set(computer.id, timer)
    }
  }
  useEffect(() => {
    active.current = AppState.currentState !== 'background'
    for (const computer of ref.current.computers)
      if (mayConnect(computer.status)) {
        if (active.current) startWaiting(computer.id)
        void connect(computer).catch(report)
      }
    change((s) => ({ ...s, ready: true }))
    if (ref.current.drafts['push-enabled'] === 'yes')
      void import('./push')
        .then((module) => module.registerPush(ref.current.language))
        .then((token) => {
          pushToken.current = token
          for (const c of ref.current.computers) if (c.status === 'online') void registerPushOn(c.id).catch(report)
        })
        .catch(report)
    const app = AppState.addEventListener('change', (next) => {
      // Native sheets and permission prompts briefly report inactive; only background suspends transport.
      const foreground = appForeground(active.current, next)
      if (foreground === active.current) return
      active.current = foreground
      if (!foreground) {
        for (const key of openedSessions.current) savePage(key)
        for (const timer of reconnectTimers.current.values()) clearTimeout(timer)
        reconnectTimers.current.clear()
        waits.current.endAll()
        void saveProfile({
          ...ref.current,
          usage: undefined,
          catalogs: undefined,
          ready: undefined,
          error: undefined,
        })
          .then(clearSaveError)
          .catch((error) =>
            report(
              new Error(
                translate(ref.current.language, 'Could not save phone data. {0}', {
                  0: error instanceof Error ? error.message : String(error),
                }),
              ),
            ),
          )
      }
      if (!foreground) setSuspended(new Set(connections.current.keys()))
      if (!foreground)
        for (const [id, connection] of connections.current) {
          generations.current.set(id, connection.generation + 1)
          connection.controller.abort()
          connection.client.close()
          // Suspending this phone says nothing about the host's availability.
        }
      else {
        // What the network was before says nothing now; a phone without one hears so in a moment.
        waits.current.setNetwork(true)
        for (const computer of ref.current.computers)
          if (mayConnect(computer.status)) {
            startWaiting(computer.id)
            void connect(computer, true).catch(report)
          }
        void readNetwork()
        // Away, the phone may have moved to another network; the first upgrade is no longer held back a minute.
        for (const computer of ref.current.computers) routeTimes.current.delete(`upgrade:${computer.id}`)
      }
    })
    // With no network nothing can answer, so the hosts still being connected to are offline at once.
    let connected = true
    const noteNetwork = (now: boolean | undefined) => {
      const back = !connected && now !== false
      connected = now !== false
      waits.current.setNetwork(connected)
      if (connected || !active.current) return back
      for (const computer of ref.current.computers)
        if (computer.status === 'connecting') status(computer.id, 'offline', lastFailure.current.get(computer.id))
      return back
    }
    const readNetwork = () =>
      Network.getNetworkStateAsync().then(
        (state) => void noteNetwork(state.isConnected),
        () => {},
      )
    void readNetwork()
    // The system is short of memory: only what is on screen or at work stays whole.
    const lowMemory = AppState.addEventListener('memoryWarning', () => letThreadsGo(0))
    // Joining or leaving a Wi-Fi or VPN changes which route answers; check them now, not at the next minute's poll.
    let network: string | null = null
    let networkRequest = 0
    const networkChange = Network.addNetworkStateListener((state) => {
      const back = noteNetwork(state.isConnected)
      const request = ++networkRequest
      // Expo reports Wi-Fi to Wi-Fi as the same state. Include the device address so a new LAN is rechecked too.
      void Network.getIpAddressAsync()
        .catch(() => '')
        .then((ip) => {
          if (request !== networkRequest) return
          const next = networkIdentityKey(state, ip)
          const changed = network !== null && next !== network
          network = next
          if ((changed || back) && active.current && state.isConnected) void recheckRoutes()
        })
    })
    const otherTab = onOtherTab({
      token: (id, next) => {
        const computer = ref.current.computers.find((c) => c.id === id)
        if (!computer) return
        if (next) {
          holdSealKey(next, computer.sealKey)
          connections.current.get(id)?.client.useToken(next)
        } else void forgetLatest.current(id).catch(report)
      },
      // A host paired in another tab. Its token is saved before the list that names it.
      profile: (text) => {
        const saved = (JSON.parse(text) as Partial<State>).computers ?? []
        const known = new Set(ref.current.computers.map((c) => c.id))
        for (const computer of saved.filter((c) => !known.has(c.id)))
          void readToken(computer.id).then((token) => {
            if (!token || ref.current.computers.some((c) => c.id === computer.id)) return
            change((s) => ({ ...s, computers: [...s.computers, computer], selected: s.selected || computer.id }))
            startWaiting(computer.id)
            void connect(computer).catch(report)
          })
      },
    })
    const poll = setInterval(() => {
      if (active.current) noteMemory(threadsHeld())
      if (active.current)
        for (const computer of ref.current.computers)
          if (computer.status === 'online') {
            void refresh(computer.id, 'live').catch(report)
            void learnRoutes(computer.id)
          }
      // A safety net: threads, transcripts and lists arrive as they change, and a dropped connection replays what it
      // missed, so this only catches what slipped past both. Once a minute keeps the radio and the host quiet.
    }, 60_000)
    return () => {
      otherTab()
      app.remove()
      lowMemory.remove()
      networkChange.remove()
      clearInterval(poll)
      // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup must see the latest value, not the one from mount
      for (const timer of reconnectTimers.current.values()) clearTimeout(timer)
      reconnectTimers.current.clear()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup must see the latest value, not the one from mount
      for (const timer of gapReads.current.values()) clearTimeout(timer)
      // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup must see the latest value, not the one from mount
      for (const timer of changeTimers.current.values()) clearTimeout(timer)
      // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup must see the latest value, not the one from mount
      for (const { timer } of rebuilds.current.values()) clearTimeout(timer)
      changeTimers.current.clear()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup must see the latest value, not the one from mount
      threadsOnly.current.clear()
      rebuilds.current.clear()
      active.current = false
      // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup must see the latest value, not the one from mount
      for (const connection of connections.current.values()) {
        connection.controller.abort()
        connection.client.close()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mount only] by design; the values it reads beyond these are current as of that run
  }, [])
  // Saved after a pause in changes (see `profileSaveDelay`). Typing never triggers it: drafts save on their own below.
  const [initialParts] = useState(() => savedParts(state))
  const lastSaved = useRef(initialParts)
  useEffect(() => {
    const timer = setTimeout(
      () => {
        const outbox = ref.current.outbox
        lastSaved.current = savedParts(ref.current)
        void saveProfile({
          computers: ref.current.computers,
          projects: ref.current.projects,
          chats: ref.current.chats,
          selected: ref.current.selected,
          language: ref.current.language,
          outbox,
          drafts: ref.current.drafts,
        })
          .then(() => {
            // The profile now records these messages' outcomes, so the journal no longer needs them.
            const left = remainingJournal(sendJournal, outbox)
            if (left.length !== sendJournal.length) {
              sendJournal = left
              writeSendJournal(left)
            }
          })
          .then(clearSaveError)
          .catch((error) =>
            report(
              new Error(
                translate(ref.current.language, 'Could not save phone data. {0}', {
                  0: error instanceof Error ? error.message : String(error),
                }),
              ),
            ),
          )
      },
      profileSaveDelay(
        lastSaved.current,
        savedParts(state),
        state.chats.some((chat) => chat.status === 'running'),
      ),
    )
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [state.computers, state.projects, state.chats, state.selected, state...] by design; the values it reads beyond these are current as of that run
  }, [state.computers, state.projects, state.chats, state.selected, state.language, state.outbox])
  // Waiting messages save on their own at once: closing the app right after a send keeps it, and it costs little.
  useEffect(() => {
    try {
      writeOutbox(state.outbox)
    } catch (error) {
      report(
        new Error(
          translate(ref.current.language, 'Could not save phone data. {0}', {
            0: error instanceof Error ? error.message : String(error),
          }),
        ),
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the outbox changes; reporting keeps no state
  }, [state.outbox])
  // Drafts save on their own, small and soon after typing pauses; the profile keeps a copy whenever it saves.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        writeDrafts(ref.current.drafts)
      } catch (error) {
        report(
          new Error(
            translate(ref.current.language, 'Could not save drafts. {0}', {
              0: error instanceof Error ? error.message : String(error),
            }),
          ),
        )
      }
    }, 400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [state.drafts] by design; it reads the latest drafts when it fires
  }, [state.drafts])
  /**
   * Does something to a thread on its host. `patch` shows what it does at once; a refusal takes that back and says why.
   * Resolves with whether the host took it.
   */
  const sessionAction = async (
    id: string,
    fn: (computer: string, session: string) => Promise<unknown>,
    patch?: ChatPatch,
  ): Promise<boolean> => {
    const chat = ref.current.chats.find((c) => c.id === id)
    if (!chat?.sessionId) return false
    const run = () => fn(chat.computerId, chat.sessionId!)
    try {
      await (patch ? changeRow(pending, id, patch, run) : run())
    } catch (error) {
      report(error)
      return false
    }
    void refresh(chat.computerId).catch(report)
    return true
  }
  /** The goal as the person sees it, with a tap the host has not answered yet. */
  const shownGoal = (id: string) => {
    const chat = ref.current.chats.find((c) => c.id === id)
    return chat ? pending.patches(id).reduce(applyChatPatch, chat).goal : null
  }
  const controlGoal = (id: string, action: 'pause' | 'resume' | 'clear') => {
    const goal = ref.current.chats.find((c) => c.id === id)?.goal
    const now = { pause: 'paused', resume: 'active', clear: 'cleared' } as const
    void sessionAction(
      id,
      (pc, session) => invoke(pc, 'agent.goal.control', session, action),
      goal ? { goalAfter: { goal, now: now[action] } } : undefined,
    )
  }
  /** Moves a queued message into the conversation at once; a refusal puts it back and says why. */
  const actOnQueued = (id: string, message: string, action: QueueAction) => {
    const chat = ref.current.chats.find((c) => c.id === id)
    if (!chat?.sessionId) return
    setQueueActions((current) => ({ ...current, [message]: action }))
    const acted =
      action === 'queue'
        ? invoke(chat.computerId, 'agent.deferQueued', chat.sessionId, message)
        : invoke(
            chat.computerId,
            'agent.sendQueuedNow',
            chat.sessionId,
            message,
            ...(action === 'send' ? ([true] as const) : []),
          )
    void acted
      .then(() => refresh(chat.computerId, true))
      .catch(report)
      .finally(() => setQueueActions(({ [message]: _done, ...rest }) => rest))
  }
  const sendAll = (id: string, kind: SendAllKind) => {
    const chat = ref.current.chats.find((c) => c.id === id)
    // What the person sees waiting, without those already on their way from here.
    const ids = sendAllIds(withQueueActions(chat?.queue ?? [], queueActions))
    if (!chat?.sessionId || !ids.length) return
    setQueueActions((current) => ({
      ...current,
      ...Object.fromEntries(ids.map((message) => [message, kind])),
    }))
    const method = kind === 'steer' ? 'agent.steerAllQueued' : 'agent.sendAllQueuedNow'
    void invoke(chat.computerId, method, chat.sessionId, ids)
      .then(() => refresh(chat.computerId, true))
      .catch(report)
      .finally(() =>
        setQueueActions((current) =>
          Object.fromEntries(Object.entries(current).filter(([message]) => !ids.includes(message))),
        ),
      )
  }
  // Screens key effects on these (a card's read, a poll, a subscription). Rebuilt with every store change, which while
  // a thread streams is several times a second, they made those effects fetch and re-subscribe each time, and the phone
  // ran warm. They keep one identity and always call the current function.
  const latestCalls = useRef({ invoke, refresh, readRequests })
  const forgetLatest = useRef<Store['forget']>(async () => {})
  latestCalls.current = { invoke, refresh, readRequests }
  const stableCalls = useRef({
    invoke: ((...args: unknown[]) =>
      (latestCalls.current.invoke as (...a: unknown[]) => unknown)(...args)) as typeof invoke,
    refresh: ((...args: Parameters<typeof refresh>) => latestCalls.current.refresh(...args)) as typeof refresh,
    readModelList: ((id, rediscover = false) =>
      void (rediscover
        ? modelCatalogs()
            .reload(id, true)
            .catch(() => {})
        : modelCatalogs().read(id))) as Store['readModelList'],
    subscribe: (id: string, listener: Parameters<Store['subscribe']>[1]) => {
      const set = listeners.current.get(id) ?? new Set()
      set.add(listener)
      listeners.current.set(id, set)
      return () => {
        set.delete(listener)
      }
    },
  }).current
  const store: Store = {
    ...state,
    chats: shownChats,
    projects: shownProjects,
    notifications,
    activity,
    modelLists,
    readModelList: stableCalls.readModelList,
    syncing,
    suspended,
    threadReads,
    notices,
    defaults: startSettings,
    modelPrefs,
    mobileLayers,
    setMobileLayer: (id, layer) => setMobileLayers((p) => ({ ...p, [id]: layer })),
    appPreferences,
    mayUse: (id, permission) => mayUse(permissions[id], permission, Date.now()),
    permissions,
    reloadPermissions: loadPermissions,
    invoke: stableCalls.invoke,
    refresh: stableCalls.refresh,
    acknowledge: (chatId) => {
      const chat = ref.current.chats.find((c) => c.id === chatId)
      if (chat?.sessionId) store.dismissNotice(chat.computerId, `agent:${chat.sessionId}`)
    },
    dismissNotice: (computerId, noticeId) => {
      if (!(noticesRef.current[computerId] ?? []).some((n) => n.id === noticeId)) return
      setNotices((i) => ({ ...i, [computerId]: (i[computerId] ?? []).filter((n) => n.id !== noticeId) }))
      void invoke(computerId, 'notices.dismiss', noticeId).catch(() => {})
    },
    enablePush: async () => {
      const { registerPush } = await import('./push')
      const token = await registerPush(ref.current.language)
      pushToken.current = token
      change((s) => ({ ...s, drafts: { ...s.drafts, 'push-enabled': 'yes' } }))
      await Promise.all(ref.current.computers.filter((c) => c.status === 'online').map((c) => registerPushOn(c.id)))
    },
    disablePush: async () => {
      if (ref.current.computers.some((c) => c.status !== 'online'))
        throw new Error('Reconnect every host before disabling push so each registration can be removed.')
      await Promise.all(ref.current.computers.map((c) => invoke(c.id, 'notifications.unregister')))
      pushToken.current = null
      change((s) => ({ ...s, drafts: { ...s.drafts, 'push-enabled': '' } }))
    },
    doneBases,
    readDone: async (computerId, cursor, limit, filter) => {
      const page = await readDonePage((method, ...args) => invoke(computerId, method, ...args), cursor, limit, filter)
      const tasks = page.tasks.map(({ id, doneAt }) => ({ id, doneAt: doneAt! }))
      if (tasks.length) {
        keepDone(computerId, page.tasks)
        // The list is read again with these kept, so each arrives as a thread like the rest, with its preview. A read
        // already under way started without them, so this one follows it.
        void (async () => {
          await refreshing.current.get(computerId)?.catch(() => {})
          await refresh(computerId)
        })().catch(() => {})
      }
      return { tasks, remaining: page.remaining }
    },
    openThread: async (computerId, taskId) => {
      if (ref.current.chats.some((chat) => chat.computerId === computerId && chat.taskId === taskId)) return 'here'
      const listed = await invoke(computerId, 'tasks.list', { ...threadListOptions([taskId]), recentDone: 0 })
      if (!listed.some((task) => task.id === taskId))
        // Not listed is not deleted: only the host's own record of having deleted it says so.
        return deletedThread((method, id) => invoke(computerId, method, id), taskId).then((gone) =>
          gone ? (gone.project ? 'project-deleted' : 'deleted') : 'missing',
        )
      const opened = openedThreads.current.get(computerId) ?? new Set<string>()
      opened.add(taskId)
      openedThreads.current.set(computerId, opened)
      // As for older finished threads: the list is read again with it kept, so it arrives as a thread like the rest.
      await refreshing.current.get(computerId)?.catch(() => {})
      await refresh(computerId)
      return 'here'
    },
    resolveChat: (computerId, taskId) =>
      ref.current.chats.find((c) => c.computerId === computerId && c.taskId === taskId)?.id ??
      scoped(computerId, taskId),
    select: (selected) => change((s) => ({ ...s, selected })),
    setLanguage: (language) => change((s) => ({ ...s, language })),
    pair: async (name, address, code, key) => {
      const url = normalizeAddress(address)
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15_000)
      try {
        // A typed code brings no key: on the host's own network the host tells it first, so the code travels sealed.
        const sealTo =
          key ??
          (await typedCodeKey(url, expoFetch).catch((error: unknown) => {
            if (error instanceof Error && error.message === PAIR_NEEDS_LINK_MESSAGE)
              throw new Error(translate(ref.current.language, PAIR_NEEDS_LINK_MESSAGE))
            throw error
          }))
        const send = sealTo
          ? (input: string, init: RequestInit) => phoneSealed.fetchSealed(input, sealTo, init)
          : expoFetch
        const response = await send(`${url}/pair`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', [PROTOCOL_HEADER]: String(PROTOCOL_VERSION) },
          body: JSON.stringify({ name: thisDeviceName(), code }),
          signal: controller.signal,
        })
        const result = await response.json().catch(() => ({}))
        if (response.status === 429)
          throw new Error('Too many pairing attempts. Wait a minute, then use a fresh code from the host.')
        if (!response.ok || !result.token || !result.deviceId)
          throw new Error(result.error || `Pairing failed (${response.status})`)
        // The key it was sealed to; one told in an unsealed answer is believed only on the person's own network.
        const sealKey = sealTo ?? (onOwnNetwork(url) ? result.sealKey : undefined)
        return await savePairing(name, url, { ...result, sealKey })
      } finally {
        clearTimeout(timer)
      }
    },
    pairThroughAccount: async ({ id: listedId, name, hostKey }, onCode, signal) => {
      const random = await secureRandom()
      if (!random) throw new SecureRandomUnavailable()
      const result = await requestPairing({
        post: (path, body, aborted) => relayToHost(listedId, path, body, aborted),
        name: thisDeviceName(),
        random,
        onCode,
        signal,
      })
      // The account lists hosts, so it could name one of its own: the answer has to come from the host that was asked
      // for, never from one posing as a host this phone already uses.
      if (result.hostId !== hostKey)
        throw new Error(translate(ref.current.language, '{name} is not the host your Ramu account listed.', { name }))
      const addresses = result.addresses ?? []
      if (!addresses.length) throw new Error('The host paired but sent no address. Turn on network access there.')
      // The first address that answers; the host's identity is checked on every address as after any pairing.
      let url = addresses[0]!
      let reached = false
      for (const address of addresses) {
        const answers = await expoFetch(`${address.replace(/\/$/, '')}/health`)
          .then(() => true)
          .catch(() => false)
        if (answers) {
          url = address.replace(/\/$/, '')
          reached = true
          break
        }
      }
      const saved = await savePairing(name, url, result)
      // Paired, yet every address is private to the host's own network (a cloud machine's, or home seen from 5G).
      if (!reached)
        showError(
          translate(
            ref.current.language,
            'Paired with {name}, but this phone can’t reach it from here. Turn on Ramu Link on that computer, or join its network or VPN.',
            { name },
          ),
        )
      return saved
    },
    pairByRequest: async (name, address, onCode, signal) => {
      const url = normalizeAddress(address)
      const random = await secureRandom()
      if (!random) throw new SecureRandomUnavailable()
      const result = await requestPairing({
        post: async (path, body, aborted) => {
          const response = await expoFetch(`${url}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', [PROTOCOL_HEADER]: String(PROTOCOL_VERSION) },
            body: JSON.stringify(body),
            signal: aborted,
          })
          const text = await response.text()
          let parsed: unknown = null
          try {
            parsed = text ? JSON.parse(text) : null
          } catch {}
          return { status: response.status, body: parsed }
        },
        name: thisDeviceName(),
        random,
        onCode,
        signal,
      })
      return savePairing(name, url, result)
    },
    reviewAddress: reviewAddressFor,
    automaticRoute,
    probeHosts: (signal, found) => {
      const computers = ref.current.computers
      return probeReachableHosts({
        computers,
        bundleUrl: developmentBundleUrl(),
        signal,
        found: (host) => {
          if (signal.aborted) return
          if (host.pairedHostId) {
            const original = computers.find((c) => c.id === host.pairedHostId)
            const current = ref.current.computers.find((c) => c.id === host.pairedHostId)
            if (
              !current ||
              current.deviceId !== original?.deviceId ||
              (current.hostId && current.hostId !== host.hostId)
            )
              return
            // The host proved it is the same one: remember the addresses it is reachable at now.
            change((s) => ({
              ...s,
              computers: s.computers.map((c) =>
                c.id === current.id
                  ? {
                      ...c,
                      routes: rememberRoutes(
                        c.address,
                        host.routes.map((route) => route.url),
                        c.routes,
                      ),
                    }
                  : c,
              ),
            }))
          }
          found(host)
        },
        tokenFor: readToken,
        fetch: expoFetch as typeof globalThis.fetch,
        usable: async (address, token, probeSignal) => {
          // Reuse a live client: closing a temporary probe of its pooled socket would disconnect the conversation.
          const existing = [...connections.current.values()].find(
            (connection) =>
              !connection.controller.signal.aborted &&
              connection.client.address === address &&
              connection.client.currentToken() === token,
          )
          if (existing) {
            // An older host answers too: it is at this address, and connecting offers its update.
            return !!(await existing.client.invoke('background.status'))
          }
          return checkHostConnection(address, token, expoFetch as typeof globalThis.fetch, probeSignal)
        },
      })
    },
    setConnected: async (id, on) => {
      const computer = ref.current.computers.find((c) => c.id === id)
      if (!computer || computer.status === 'revoked') return
      if (!on) {
        clearTimeout(reconnectTimers.current.get(id))
        reconnectTimers.current.delete(id)
        const connection = connections.current.get(id)
        generations.current.set(id, (generations.current.get(id) ?? 0) + 1)
        connection?.controller.abort()
        connection?.client.close()
        connections.current.delete(id)
        status(id, 'paused')
      } else {
        status(id, 'connecting')
        startWaiting(id)
        const saved = ref.current.computers.find((c) => c.id === id)
        if (saved) await connect(saved)
      }
      await saveProfile({ ...ref.current, usage: undefined, catalogs: undefined, ready: undefined, error: undefined })
    },
    rename: async (id, name) => {
      const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60)
      if (!clean) return
      change((s) => ({
        ...s,
        computers: s.computers.map((c) => (c.id === id && c.name !== clean ? { ...c, name: clean, named: true } : c)),
      }))
      await saveProfile({ ...ref.current, usage: undefined, catalogs: undefined, ready: undefined, error: undefined })
    },
    forget: async (id) => {
      waits.current.end(id)
      clearTimeout(reconnectTimers.current.get(id))
      reconnectTimers.current.delete(id)
      // Unregister push best-effort only if already live, so forgetting an offline or connecting host never hangs.
      const liveConnection = connections.current.get(id)
      if (liveConnection?.live && !liveConnection.controller.signal.aborted) {
        let timer: ReturnType<typeof setTimeout> | undefined
        await Promise.race([
          liveConnection.client.invoke('notifications.unregister').catch(() => {}),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 1500)
          }),
        ]).finally(() => clearTimeout(timer))
      }
      const current = ref.current
      const computers = current.computers.filter((c) => c.id !== id)
      const next = {
        ...current,
        computers,
        selected: current.selected === id ? (computers[0]?.id ?? '') : current.selected,
        projects: current.projects.filter((p) => p.computerId !== id),
        chats: current.chats.filter((c) => c.computerId !== id),
        outbox: current.outbox.filter((o) => o.computerId !== id),
        drafts: draftsWithoutHost(current.drafts, id),
        usage: Object.fromEntries(Object.entries(current.usage).filter(([key]) => key !== id)),
        catalogs: Object.fromEntries(Object.entries(current.catalogs).filter(([key]) => key !== id)),
      }
      await saveProfile(
        {
          computers: next.computers,
          projects: next.projects,
          chats: next.chats,
          selected: next.selected,
          language: next.language,
          outbox: next.outbox,
          drafts: next.drafts,
        },
        { replaceBackups: true },
      )
      generations.current.set(id, (generations.current.get(id) ?? 0) + 1)
      const connection = connections.current.get(id)
      connection?.controller.abort()
      connection?.client.close()
      connections.current.delete(id)
      for (const key of [...eventRows.current.keys()]) if (key.startsWith(`${id}:`)) forgetTranscript(key)
      listeners.current.delete(id)
      buffers.current.delete(id)
      setNotifications((n) => n.filter((x) => x.computerId !== id))
      markThreadRead(id)
      setActivity((a) => Object.fromEntries(Object.entries(a).filter(([key]) => key !== id)))
      modelCatalogs().forget(id)
      setModelLists((lists) => Object.fromEntries(Object.entries(lists).filter(([key]) => key !== id)))
      change((latest) => ({
        ...latest,
        computers: latest.computers.filter((c) => c.id !== id),
        selected: latest.selected === id ? next.selected : latest.selected,
        projects: latest.projects.filter((p) => p.computerId !== id),
        chats: latest.chats.filter((c) => c.computerId !== id),
        outbox: latest.outbox.filter((o) => o.computerId !== id),
        drafts: draftsWithoutHost(latest.drafts, id),
        usage: Object.fromEntries(Object.entries(latest.usage).filter(([key]) => key !== id)),
        catalogs: Object.fromEntries(Object.entries(latest.catalogs).filter(([key]) => key !== id)),
      }))
      // Drain snapshots queued during removal and purge both recovery slots before removing credentials.
      await saveProfile(
        { ...ref.current, usage: undefined, catalogs: undefined, ready: undefined, error: undefined },
        { replaceBackups: true },
      )
      await deleteToken(id)
      if (!ref.current.computers.length) await forgetDeviceKey()
    },
    retry: (id) => {
      const computer = ref.current.computers.find((c) => c.id === id)
      if (!computer) return
      // One already offline stays listed as such while it is tried again, until it answers.
      startWaiting(id, hostAwayNow(computer))
      void connect(computer).catch(report)
    },
    watch: (id, channels, keys) => {
      const client = connections.current.get(id)?.client
      const off = watches.add(id, channels, keys, client && ((wanted, only) => client.watch(wanted, only)))
      // Threads other than the ones on screen arrive in brief, so a thread just asked for is read up to date, from where
      // its last read left off, as the periodic refresh does.
      const shown = (channels.includes('agent:event') && keys?.['agent:event']) || []
      for (const sessionId of shown) {
        const key = scoped(id, sessionId)
        shownSessions.current.add(key)
        shownBy.current.set(key, (shownBy.current.get(key) ?? 0) + 1)
        openedSessions.current.delete(key)
        openedSessions.current.add(key)
        // A rebuild put off while the thread was not open is due now.
        if (rebuilds.current.has(key)) rebuild(id, sessionId)
      }
      // Without a connection yet, connecting reads every thread on screen.
      if (client && channels.includes('agent:event')) {
        if (!keys?.['agent:event']) void refresh(id, true).catch(report)
        for (const sessionId of shown) {
          const key = scoped(id, sessionId)
          // What was written between a read begun at the tap and the host streaming the thread is read after it.
          const begun = readAtTap.current.delete(key) && threadsReading.current.has(key)
          const read = readOpened(id, sessionId)
          if (begun)
            void read?.then(() => {
              if (shownSessions.current.has(key)) void readOpened(id, sessionId)
            })
        }
      }
      return () => {
        off()
        for (const sessionId of shown) {
          const key = scoped(id, sessionId)
          const left = (shownBy.current.get(key) ?? 1) - 1
          if (left > 0) shownBy.current.set(key, left)
          else {
            shownBy.current.delete(key)
            shownSessions.current.delete(key)
          }
        }
        for (const sessionId of shown) savePage(scoped(id, sessionId))
        if (shown.length) letThreadsGo()
      }
    },
    changeChat: (id, patch, call, key) => changeRow(pending, id, patch, call, key),
    caughtUp: (id, sessionId) => catchUps.current.get(scoped(id, sessionId)) ?? Promise.resolve(null),
    transcriptRead: (id, sessionId) => changeCursors.current.has(scoped(id, sessionId)),
    rereadThread: (id, sessionId) => readOpened(id, sessionId) ?? Promise.resolve(null),
    openingThread: (chatId) => {
      const chat = ref.current.chats.find((c) => c.id === chatId)
      if (!chat?.sessionId) return
      const key = scoped(chat.computerId, chat.sessionId)
      if (shownSessions.current.has(key) || !readOpened(chat.computerId, chat.sessionId)) return
      readAtTap.current.add(key)
    },
    earlierLeft: (id, sessionId) => heldPages.current.get(scoped(id, sessionId))?.complete === false,
    readEarlier,
    loadRequests: (chatId) => latestCalls.current.readRequests(chatId),
    subscribe: stableCalls.subscribe,
    isOnline: (id) => ref.current.computers.find((c) => c.id === id)?.status === 'online',
    threadsHeld,
    eventsOf: (computerId, sessionId) =>
      [...(eventRows.current.get(scoped(computerId, sessionId))?.entries() ?? [])]
        .sort((a, b) => a[0] - b[0])
        .map((entry) => entry[1]),
    openQuotedWork: async (computerId, sessionId, quote) => {
      const key = scoped(computerId, sessionId)
      const markers = transcriptRows(eventRows.current.get(key) ?? new Map()).flatMap(({ event }) =>
        event.kind === 'earlier-work' ? [event as EarlierWork] : [],
      )
      await readWork(
        markers,
        (from, to) => invoke(computerId, 'agent.work', sessionId, from, to),
        (part) => {
          // Read again: the thread may have been replaced by a refresh meanwhile.
          const rows = eventRows.current.get(key)
          if (!rows) return false
          let opened = false
          for (const marker of markers) {
            const work = part.get(workKey(marker))
            if (!work || !workHolds(work, quote)) continue
            opened = true
            openWork(
              rows,
              marker,
              work,
              (event) => event,
              (row) => row.event,
            )
          }
          if (opened) {
            written.current.delete(key)
            // At once: what asked for it looks through the rows as soon as this answers.
            rebuild(computerId, sessionId, undefined, true)
          }
          return true
        },
      )
    },
    send: async (id, text, mode, attachments, context, configure) => {
      const chat = ref.current.chats.find((c) => c.id === id)
      if (!chat) throw new Error('Thread not found')
      if (ref.current.computers.find((computer) => computer.id === chat.computerId)?.access === 'viewer')
        throw new Error(VIEW_ONLY_WRITE_NOTICE[ref.current.language])
      if (ref.current.computers.find((c) => c.id === chat.computerId)?.status === 'revoked')
        throw new Error('Pair this host again before sending.')
      const item: OutboxItem = {
        // A UUID, as the host keeps it: it names the message from here to the thread, on every device.
        id: correlationId(),
        chatId: id,
        computerId: chat.computerId,
        kind: 'message',
        text,
        mode,
        createdAt: Date.now(),
        attachments,
        ...filesOf(attachments),
        context,
        state: 'waiting',
        ...(configure && chat.sessionId ? { configure } : {}),
        // A thread not started yet starts on the pick, which a later read of the host's list does not know.
        ...(configure && !chat.sessionId
          ? {
              settings: {
                ...settingsFor(configure.provider, configure.model, configure.effort),
                ...pickedOptions(configure.settings),
              },
            }
          : {}),
      }
      if (configure && chat.sessionId) modelHolds.current.set(item.id, pending.add(id, pickedPatch(chat, configure)))
      change((s) => ({ ...s, outbox: [...s.outbox, item] }))
      try {
        await rewinds.current.get(id)
      } catch (error) {
        // The thread is as it was, so a changed message would follow the one it was to replace.
        change((s) => ({ ...s, outbox: s.outbox.filter((o) => o.id !== item.id) }))
        releaseModel(item.id, 'fail')
        throw error
      }
      void flush(chat.computerId)
    },
    createChat: async (input) => {
      const computerId = newChatHost(
        input.computerId,
        input.projectId,
        ref.current.computers,
        ref.current.projects,
        STANDALONE,
      )
      if (ref.current.computers.find((computer) => computer.id === computerId)?.access === 'viewer')
        throw new Error(VIEW_ONLY_WRITE_NOTICE[ref.current.language])
      const id = startedId(computerId, uid())
      const settings = { ...settingsFor(input.provider, input.model, input.effort), ...input.settings }
      const item: OutboxItem = {
        id: correlationId(),
        chatId: id,
        computerId,
        kind: 'chat',
        text: input.text,
        mode: 'send',
        createdAt: Date.now(),
        projectId: input.projectId,
        checkout: input.mode,
        // Everything it does on the host may be done again, so one in doubt goes on by itself.
        ...(input.project ? { project: input.project, once: true } : {}),
        ...(input.later ? { later: input.later } : {}),
        ...(input.issue ? { issue: input.issue } : {}),
        ...(input.trackedIssue ? { trackedIssue: input.trackedIssue } : {}),
        ...(input.issueToLink ? { issueToLink: input.issueToLink } : {}),
        workspaceId: input.workspaceId,
        branchNaming:
          input.mode === 'worktree' && !input.workspaceId
            ? {
                ...(input.branchNaming ?? {
                  strategy: appPreferences[computerId]?.worktreeBranchNaming ?? 'fixed',
                  instructions: appPreferences[computerId]?.worktreeBranchInstructions ?? '',
                  prompt: input.text.slice(0, 6000),
                }),
              }
            : undefined,
        branchChoice:
          input.mode === 'worktree' && !input.workspaceId && input.branchChoice ? { ...input.branchChoice } : undefined,
        reviewedPlan:
          input.mode === 'worktree' && !input.workspaceId
            ? input.reviewedPlan?.map((entry) => ({ ...entry }))
            : undefined,
        branchPrefix:
          input.mode === 'worktree' && !input.workspaceId
            ? (input.branchPrefix ?? appPreferences[computerId]?.worktreeBranchPrefix ?? 'ramu/')
            : undefined,
        settings,
        attachments: input.attachments,
        ...filesOf(input.attachments),
        context: input.context,
        state: 'waiting',
      }
      const chat = startingChat({ ...item, settings }, startTitle(item, ref.current.language))
      change((s) => ({ ...s, chats: [chat, ...s.chats], outbox: [...s.outbox, item] }))
      void flush(computerId)
      return id
    },
    previewOutbox: async (id) => {
      const item = ref.current.outbox.find((o) => o.id === id)
      if (
        !item ||
        item.state !== 'review' ||
        !item.projectId ||
        item.workspaceId ||
        item.checkout !== 'worktree' ||
        ref.current.chats.find((c) => c.id === item.chatId)?.taskId
      )
        throw new Error('This item is not awaiting base review')
      const projectId = raw(item.projectId)
      const repos = await invoke(item.computerId, 'repos.list', projectId)
      return invoke(
        item.computerId,
        'tasks.plan',
        projectId,
        item.text.split('\n')[0]!.slice(0, 60) || translate(ref.current.language, 'Discuss attachments'),
        repos.map((r) => r.id),
        item.branchChoice,
        { branchPrefix: item.branchPrefix ?? 'ramu/', strategy: item.branchNaming?.strategy ?? 'fixed' },
      )
    },
    resumeOutbox: async (id, plan) => {
      const item = ref.current.outbox.find((o) => o.id === id)
      if (
        !item ||
        item.state !== 'review' ||
        ref.current.chats.find((c) => c.id === item.chatId)?.taskId ||
        !plan.length ||
        plan.some((entry) => !entry.baseOid)
      )
        throw new Error('This item is not awaiting base review')
      const next: State = {
        ...ref.current,
        outbox: ref.current.outbox.map((o) =>
          o.id === id
            ? { ...o, reviewedPlan: plan.map((entry) => ({ ...entry })), state: 'waiting', error: undefined }
            : o,
        ),
      }
      // Commit approval before changing visible state or retrying. Storage failure leaves review intact.
      await saveProfile({ ...next, ready: undefined, error: undefined, usage: undefined, catalogs: undefined })
      change((latest) => ({
        ...latest,
        outbox: latest.outbox.map((entry) =>
          entry.id === id ? next.outbox.find((updated) => updated.id === id)! : entry,
        ),
      }))
      void flush(item.computerId)
    },
    cancelOutbox: (id) => {
      const item = ref.current.outbox.find((o) => o.id === id)
      if (!item || item.state === 'sending' || item.state === 'accepted') return
      change((s) => ({
        ...s,
        outbox: s.outbox.filter((o) => o.id !== id),
        chats:
          item.kind === 'chat' && !s.chats.find((c) => c.id === item.chatId)?.taskId
            ? s.chats.filter((c) => c.id !== item.chatId)
            : s.chats,
      }))
      forgetUploads(item.attachments)
      releaseModel(id, 'fail')
      // A project exists only with its first message: one made for this leaves no empty row.
      const made = item.project?.taskId
      if (made && !ref.current.chats.some((c) => c.computerId === item.computerId && c.taskId === made))
        void invoke(item.computerId, 'tasks.delete', made, false).catch(() => {})
      // It may have been holding back the rest of its thread.
      void flush(item.computerId)
      return item.text
    },
    resendOutbox: (id) => {
      const item = ref.current.outbox.find((o) => o.id === id)
      if (!item) return
      change((s) => ({ ...s, outbox: sendOutboxNow(s.outbox, id) ?? s.outbox }))
      void flush(item.computerId)
    },
    sendWithoutFiles: (id) => {
      const item = ref.current.outbox.find((o) => o.id === id)
      if (!item) return
      const left = uploadsLeft(item)
      change((s) => {
        const outbox = left.reduce((list, file) => withArrival(list, id, file, null), s.outbox)
        return { ...s, outbox: sendOutboxNow(outbox, id) ?? outbox }
      })
      forgetUploads(left)
      void flush(item.computerId)
    },
    holdOutbox: (id, held) => {
      const item = ref.current.outbox.find((o) => o.id === id)
      if (!item) return
      change((s) => ({ ...s, outbox: holdOutboxItem(s.outbox, id, held) }))
      if (!held) void flush(item.computerId)
    },
    editOutbox: (id, text, edited) => {
      // One that arrived while the message was open is the host's by now.
      const attachments = edited?.map((file) => arrivedAs(file)?.id ?? file)
      const item = ref.current.outbox.find((o) => o.id === id)
      const chat = item && ref.current.chats.find((c) => c.id === item.chatId)
      if (!item || !chat) return
      const files = attachments && {
        attachments,
        sources: { ...item.sources, ...uploadSources(attachments) },
        uploads: attachments.filter(isUploading).length || undefined,
        files: attachments.flatMap((file) => attachmentsOf([file])[0] ?? item.files?.find((f) => f.id === file) ?? []),
      }
      change((s) => ({ ...s, outbox: editOutboxItem(s.outbox, id, chat, text, files) ?? s.outbox }))
      void flush(item.computerId)
    },
    // The desktop's Stop: the turn and its helpers, keeping the agent for the next message.
    stop: (id) =>
      void sessionAction(id, (pc, session) => invoke(pc, 'agent.interrupt', session), {
        stopping: { turn: ref.current.chats.find((c) => c.id === id)?.turnStartedAt },
      }),
    answer: (id, request, answers) => {
      const dismissed = answers._ === 'Dismissed'
      void sessionAction(
        id,
        (pc, session) =>
          dismissed
            ? invoke(pc, 'agent.dismissQuestion', session, request)
            : invoke(pc, 'agent.replyQuestion', session, request, answers),
        { answered: request, resolve: dismissed ? answeredWith('dismissed') : answeredWith('answered', answers) },
      )
    },
    decide: (id, request, decision, scope = 'once', pattern) => {
      const allowed = scope === 'once' ? 'allowed' : `allowed-${scope}`
      void sessionAction(
        id,
        (pc, session) =>
          invoke(pc, 'agent.replyPermission', session, request, decision === 'allow', undefined, scope, pattern),
        { answered: request, resolve: answeredWith(decision === 'allow' ? allowed : 'denied') },
      )
    },
    forgetApproval: (id, request, scope) =>
      void sessionAction(id, (pc, session) => invoke(pc, 'agent.forgetPermission', session, request, scope)),
    elicitation: (id, request, action, answers) =>
      void sessionAction(id, (pc, session) => invoke(pc, 'agent.replyElicitation', session, request, action, answers), {
        answered: request,
        resolve: answeredWith({ accept: 'answered', decline: 'declined', cancel: 'cancelled' }[action], answers),
      }),
    answerSecret: (id, request, answer) =>
      sessionAction(id, (pc, session) => invoke(pc, 'agent.answerSecret', session, request, answer), {
        answered: request,
        resolve: answeredWith(answer.type === 'save' ? 'saved' : 'declined'),
      }),
    removeQueued: (id, message) =>
      void sessionAction(id, (pc, session) => invoke(pc, 'agent.removeQueued', session, message), {
        queueAfter: (queue) => queue.filter((entry) => entry.id !== message),
      }),
    holdQueued: (id, message, held) =>
      void sessionAction(id, (pc, session) => invoke(pc, 'agent.holdQueued', session, message, held), {
        queueAfter: (queue) =>
          queue.map(({ held: _held, ...entry }) =>
            entry.id === message
              ? { ...entry, ...(held ? { held: true as const } : {}) }
              : { ...entry, ...(_held ? { held: _held } : {}) },
          ),
      }),
    rewindThread: async (id, seq, work) => {
      const chat = ref.current.chats.find((c) => c.id === id)
      const message = chat?.items.find((item) => item.kind === 'user' && item.seq === seq)
      if (!chat) return
      const rewind = changeRow(
        pending,
        id,
        { rewoundTo: { seq, at: message?.kind === 'user' ? message.at : 0 }, stopping: { turn: chat.turnStartedAt } },
        async () => void (await work()),
      )
      rewinds.current.set(id, rewind)
      try {
        await rewind
      } finally {
        if (rewinds.current.get(id) === rewind) rewinds.current.delete(id)
        // Its flush sends the rest after a refusal, once `send` has taken back what was meant to follow the rewind.
        void refresh(chat.computerId).catch(report)
      }
    },
    reorderProjects: async (computerId, order) => {
      await changeRow(projectOrders, computerId, order, () => invoke(computerId, 'projects.reorder', order))
      void refresh(computerId).catch(report)
    },
    reorderQueued: (id, order) =>
      void sessionAction(id, (pc, session) => invoke(pc, 'agent.reorderQueued', session, order), {
        queueAfter: (queue) => inOrder(queue, order),
      }),
    editQueued: async (id, message, text, attachments) => {
      const chat = ref.current.chats.find((c) => c.id === id)
      if (!chat?.sessionId) return false
      try {
        // Held on the host as it was until its new files are there.
        const files = attachments && (await arrivedIds(attachments))
        const { computerId, sessionId } = chat
        await changeRow(
          pending,
          id,
          {
            queueAfter: (queue) =>
              queue.map((entry) => {
                if (entry.id !== message) return entry
                const { held: _held, ...rest } = entry
                return { ...rest, text }
              }),
          },
          () =>
            invoke(
              computerId,
              'agent.editQueued',
              sessionId,
              message,
              text,
              // Left out when unchanged, so the host keeps the message's own attachments.
              ...(files ? ([files] as const) : []),
            ),
        )
      } catch (error) {
        report(error)
        return false
      }
      void refresh(chat.computerId).catch(report)
      return true
    },
    queueActions,
    sendQueuedNow: (id, message) => actOnQueued(id, message, 'send'),
    sendAllQueued: sendAll,
    steerQueued: (id, message) => actOnQueued(id, message, 'steer'),
    deferQueued: (id, message) => actOnQueued(id, message, 'queue'),
    // Like the desktop: a goal that is not continuing (paused, blocked or at its turn limit) is resumed.
    toggleGoal: (id) => controlGoal(id, goalContinues(shownGoal(id)) ? 'pause' : 'resume'),
    clearGoal: (id) => controlGoal(id, 'clear'),
    retryLimitNow: async (id) => {
      const chat = ref.current.chats.find((c) => c.id === id)
      if (!chat?.sessionId) return null
      try {
        const result = (await invoke(chat.computerId, 'agent.retryLimitNow', chat.sessionId)) as LimitRetryResult
        void refresh(chat.computerId).catch(report)
        return result
      } catch (error) {
        report(error)
        return null
      }
    },
    setAutoResume: (id, autoResume) => {
      const chat = ref.current.chats.find((c) => c.id === id)
      if (!chat?.sessionId) return
      // Show the choice at once; the computer clears or re-arms the thread's timer, and the refresh confirms it.
      change((s) => ({
        ...s,
        chats: s.chats.map((c) => {
          if (c.id !== id || !c.settings) return c
          const { autoResume: _previous, ...rest } = c.settings
          return { ...c, settings: autoResume === null ? rest : { ...rest, autoResume } }
        }),
      }))
      void invoke(chat.computerId, 'agent.setAutoResume', chat.sessionId, autoResume)
        .then(() => refresh(chat.computerId))
        .catch((error) => {
          report(error)
          void refresh(chat.computerId)
        })
    },
    setModel: (id, provider, model, effort, extra) => {
      const picked: ModelChange = { provider, model, effort, ...(extra ? { settings: extra } : {}) }
      const chat = ref.current.chats.find((c) => c.id === id)
      if (!chat) return Promise.resolve()
      if (!chat.sessionId) {
        const settings = { ...settingsFor(provider, model, effort), ...pickedOptions(extra) }
        change((s) => ({
          ...s,
          chats: s.chats.map((c) => (c.id === id ? { ...c, provider, model, effort, settings } : c)),
          outbox: s.outbox.map((o) => (o.chatId === id && (o.kind === 'chat' || o.settings) ? { ...o, settings } : o)),
        }))
        return Promise.resolve()
      }
      // Shown at once and kept over any read that started before the host answered, so a refresh that was already on its
      // way never puts the old model back; a refusal takes it away again and says why.
      return changeRow(pending, id, pickedPatch(chat, picked), () =>
        configureSession(chat.computerId, chat.sessionId!, picked),
      )
        .then(() => refresh(chat.computerId, true))
        .catch((error) => report(error))
    },
    clearComposerDraft: (key, expected) => {
      if (!ref.current.computers.some((host) => key.startsWith(`${host.id}:`))) return false
      const drafts = consumeComposerDraft(ref.current.drafts, key, expected)
      if (!drafts) return false
      change((s) => ({ ...s, drafts }))
      // A sent message's words leave the saved drafts at once, as the outbox saves: closing the app before the usual
      // pause would bring them back in the message box, one tap from sending them twice.
      try {
        writeDrafts(ref.current.drafts)
      } catch (error) {
        report(
          new Error(
            translate(ref.current.language, 'Could not save drafts. {0}', {
              0: error instanceof Error ? error.message : String(error),
            }),
          ),
        )
      }
      return true
    },
    addExplorerFile: async (input) => {
      const originalDrafts = ref.current.drafts
      const next = addExplorerFile(ref.current, input)
      // Persist before navigating. Storage failure leaves the original composer and navigation intact.
      await saveProfile({
        computers: ref.current.computers,
        projects: ref.current.projects,
        chats: ref.current.chats,
        selected: ref.current.selected,
        language: ref.current.language,
        outbox: ref.current.outbox,
        drafts: next.drafts,
      })
      if (!ref.current.computers.some((host) => host.id === input.computerId))
        throw new Error('This host was forgotten while saving. Pair it again to add the file.')
      const changedKeys = Object.keys(next.drafts).filter((key) => next.drafts[key] !== originalDrafts[key])
      if (changedKeys.some((key) => ref.current.drafts[key] !== originalDrafts[key]))
        throw new Error('The draft changed while saving. Try adding the file again.')
      change((s) => ({
        ...s,
        drafts: { ...s.drafts, ...Object.fromEntries(changedKeys.map((key) => [key, next.drafts[key]!])) },
      }))
      return next.destination
    },
    setDraft: (key, text) => change((s) => ({ ...s, drafts: { ...s.drafts, [key]: text } })),
    addDraftAttachment: (key, attachment) =>
      change((s) => ({ ...s, drafts: withDraftAttachment(s.drafts, key, attachment) })),
    rememberExplorer: (host, context, navigation) =>
      change((s) => ({ ...s, drafts: rememberExplorerNavigation(s.drafts, host, context, navigation) })),
    dismissError: () => change((s) => ({ ...s, error: null })),
    dismissNotification: (index) => setNotifications((n) => n.filter((_, i) => i !== index)),
  }
  forgetLatest.current = store.forget
  return <ProvideStore store={store}>{children}</ProvideStore>
}
/**
 * Screens that another screen covers still re-rendered on every store change, which while a thread streams is several
 * times a second: the thread list and its tabs under an open thread did that work unseen, and the phone ran warm. While
 * `hold` is set they keep the store as it was; they take the current one again the moment it clears.
 */
export function HoldStore({ hold, children }: { hold: boolean; children: ReactNode }) {
  const store = useStore()
  const held = useRef(store)
  if (!hold) held.current = store
  return <ProvideStore store={held.current}>{children}</ProvideStore>
}
const SourceContext = createContext<Source<Store> | null>(null)
/** Gives the store to everything below: whole for `useStore`, and as a source `useStoreValue` follows one value of. */
function ProvideStore({ store, children }: { store: Store; children: ReactNode }) {
  const [source] = useState(() => createSource(store))
  useLayoutEffect(() => source.set(store), [source, store])
  return (
    <SourceContext.Provider value={source}>
      <Context.Provider value={store}>{children}</Context.Provider>
    </SourceContext.Provider>
  )
}
export function useStore() {
  const store = useContext(Context)
  if (!store) throw new Error('StoreProvider missing')
  return store
}
/**
 * One value of the store, redrawn only when that value changes. Anything drawn many times over (a row, a label) reads
 * this way: the whole store changes several times a second while a thread works. `select` returns a plain value or an
 * object the store holds, never a new one.
 */
export function useStoreValue<T>(select: (store: Store) => T): T {
  const source = useContext(SourceContext)
  if (!source) throw new Error('StoreProvider missing')
  return useSyncExternalStore(source.subscribe, () => select(source.get()))
}
/**
 * Several values of the store, redrawn only when one of them changes. `select` returns an object whose fields are plain
 * values or objects the store holds; while every field is the same, the object from before comes back, so a screen
 * that reads what it shows this way is not drawn again for changes elsewhere (another thread streaming, a keystroke).
 */
export function useStoreFields<T extends object>(select: (store: Store) => T): T {
  const source = useContext(SourceContext)
  if (!source) throw new Error('StoreProvider missing')
  const last = useRef<T | null>(null)
  return useSyncExternalStore(source.subscribe, () => {
    const next = select(source.get())
    const previous = last.current
    if (previous && sameFields(previous, next)) return previous
    last.current = next
    return next
  })
}
/** The store as it is when called, for what a tap does; it never redraws. */
export function useLatestStore(): () => Store {
  const source = useContext(SourceContext)
  if (!source) throw new Error('StoreProvider missing')
  return source.get
}
const noSource = () => () => {}
/** The app's language; English for app chrome shown before startup finishes. */
export function useAppLanguage(): Store['language'] {
  const source = useContext(SourceContext)
  return useSyncExternalStore(source?.subscribe ?? noSource, () => source?.get().language ?? 'en')
}
/** A thread as this device shows it, with what was just done to its queue. */
export function useChat(id?: string) {
  // The thread and the queue changes, not the whole store: another thread streaming leaves this one's screen alone.
  const chat = useStoreValue((store) => threadAt(store, id))
  const queueActions = useStoreValue((store) => store.queueActions)
  return useMemo(() => {
    if (!chat?.queue) return chat
    const queue = withQueueActions(chat.queue, queueActions)
    return queue === chat.queue ? chat : { ...chat, queue }
  }, [chat, queueActions])
}
export function counts(chats: Chat[], computerId: string) {
  const mine = chats.filter((c) => c.computerId === computerId && !c.pending)
  return {
    running: mine.filter((c) => c.status === 'running' && !c.inputSummary?.count).length,
    waiting: mine.filter((c) => c.status === 'needs-input' || !!c.inputSummary?.count).length,
  }
}
