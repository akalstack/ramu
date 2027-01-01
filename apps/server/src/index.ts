import { WAIT_SHOW_DELAY_MS } from '@ramu/shared/chat/delayedStatus'
import { managedByServiceManager, RESTART_EXIT_CODE } from './serviceManager'
import { streamTurns } from './agent/streamShare'
import { resolveWorkModel, upkeepChoice, withWorkModel } from '@ramu/shared/providers/workModel'
import { ReadPool } from './agent/readPool'
import { ranIn, ShellPushes } from './agent/shellPushes'
import { ToolTokens } from './agent/toolTokens'
import { followPush } from './workspace/followPush'
import {
  createRepoHook,
  deleteRepoHook,
  forgeRemoteOf,
  forgetPullRequestStatus,
  githubReadToken,
  listOpened,
  pullRequestStatus,
  updateRepoHook,
  viewerLogin,
  branchCiRuns,
  ciRunLogs,
  listPullRequests as listForgePullRequests,
} from './workspace/forge'
import { finishedWorkInstruction } from './workspace/finishedWork'
import { NO_PROJECT_GUIDE, projectFactsText } from './workspace/projectCreate'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import { SimlockUpdates } from './testDevice/simlockUpdate'
import { TEST_DEVICE_GUIDE, TestDevices, testDeviceList } from './testDevice/testDevices'
import { mergeNoteText } from '@ramu/shared/mergeWait'
import { ramuMessage } from '@ramu/shared/chat/visibleMessage'
import { commitBranchInfo, currentBranch, git } from './workspace/git'
import { TEST_DEVICE_ORIENTATIONS } from '@ramu/shared/testDevices'
import {
  ResourceService,
  readHostMemory,
  readMemoryPressure,
  readProcesses,
  readPrograms,
} from './background/resources'
import { diskOf } from './background/disks'
import { RoomWatch } from './background/roomWatch'
import { commandTrees, PressurePauser } from './background/pressurePause'
import { resumeLeftSuspended } from './background/leftSuspended'
import { eventWrites } from './agent/eventWrites'
import { AdmissionQueue, threadsAtWork } from './background/admission'
import { CLOSE_RESTED_MS, stopRestingAgents, type IdleStop } from './agent/idleAgents'
import { CommandQueue, IDLE_HOLD_GRACE_MS } from './background/commandQueue'
import { HeavyRecognition, type LearnedCommands } from './background/heavyRecognition'
import { CommandWatch } from './background/commandWatch'
import { processReader } from './background/processUse'
import { commandsHeld, heavyCommand, longRunningCommand } from '@ramu/shared/heavyCommands'
import { desktopAppOf } from './background/appUpdates'
import type { InstallReport } from './background/hostUpdate'
import { serviceIsIdle } from '@ramu/shared/serviceIdle'
import {
  installedRuntime as installedAppRuntime,
  prepareRestart,
  type PreparedRestart,
} from './background/serviceRestart'
import { ServerService } from './background/servers'
import { memorySize, type HostWaits, type ProcessRoot, type RunningWork } from '@ramu/shared/resources'
import {
  answersAsker,
  askerPlaceOf,
  conversationPlace,
  isAskerThread,
  isConversationThread,
  isInAppChat,
  threadChatApp,
} from './workspace/channelThreads'
import { ChatContextService } from './workspace/chatContext'
import { ProjectWork } from './workspace/projectWork'
import { ChatInstructionsService } from './workspace/chatInstructions'
import { ChatPause } from './background/chatPause'
import { recoverRepositoryRename } from './workspace/repositoryFolder'
import { ChatFolderNames } from './workspace/chatFolderNames'
import { InAppChat } from './connectors/channels/inAppChat'
import { AGENT_DAEMON_IDLE_MS, processRoots } from './agent/processOwners'
import { agentThreadOf, terminalCalls } from './background/terminalCalls'
import { eventMessages, writeEvent } from './remote/eventStream'
import { DEFAULT_AGENT_BROWSER_PREFERENCES } from '@ramu/shared/browser'
import { providerAdapter } from './providers/adapters'
import { claudeConfigHome } from './providers/adapters/claude-code'
import { LocalDiagnostics } from './background/diagnostics'
import { ProblemLog } from './background/problems'
import { PROBLEMS_GUIDE, registerProblemTools } from './background/problemTools'
import { TelemetryService } from './background/telemetry'
import { telemetryKey } from '@ramu/shared/telemetry'
import { canEnterChatId, chatTargetKey } from '@ramu/shared/chat/chatTargets'
import { CHANNEL_APP_NAMES } from '@ramu/shared/types/channels'
import {
  accountEnvironment,
  configureMcpReplacements,
  configureMcpSharing,
  MCP_SHARING_KEY,
  nativeServers,
  SKILL_SHARING_KEY,
  sharedSessionSkills,
  type Declared,
  type McpSharing,
  type SkillSharing,
} from './agent/projectSetup'
import {
  createLinkLiveActivitySender,
  createLiveActivitySender,
  liveActivityApnsConfig,
  MobileLiveActivities,
} from './remote/mobileLiveActivity'
import { failedStartId, MobilePush } from './remote/mobilePush'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AppPreferences,
  type ModelPreferences,
} from '@ramu/shared/types'
import { InteractiveStore } from './interactive/store'
import { HeldFiles } from './agent/heldFiles'
import { AttachmentStore } from './attachments'
import { serveAttachmentStream } from './attachmentStream'
import { serveFileStream } from './workspace/fileStreams'
import { ARTIFACT_TOOL_GUIDE, registerInteractiveTools } from './interactive/tools'
import { BROWSER_SUMMARY, COMPUTER_SUMMARY, registerToolGuides, TEST_DEVICE_SUMMARY } from './agent/toolGuides'
import { RESOURCES_TOOL_GUIDE, THREADS_GUIDE } from './agent/threadGuide'
import { PageStore } from './interactive/pages'
import { ArtifactExports } from './interactive/exports'
import { hostExportFormats } from '@ramu/shared/interactiveExport'
import { PageAi, webSearch, type PageExternal, type PageExternalTool } from './interactive/pageAi'
import type { JsonValue } from '@ramu/shared/interactive'
import { PublicPages } from './interactive/publicPages'
import { ArtifactFolders } from './interactive/folders'
import { artifactKind, type ArtifactInfo } from '@ramu/shared/artifacts'
import type {
  AgentSessionState,
  ForgeStatus,
  PairingOffer,
  PortHolder,
  PullRequestDraft,
  ReviewVerdict,
  TunnelChoice,
} from '@ramu/shared/types'
import type { InstalledApp } from '@ramu/shared/updates'
import { readPicture, registerThemeTools } from './themeTools'
import { RepositorySettings } from './settings/repositorySettings'
import { SettingsChanges } from './settings/settingsChanges'
import { registerSettingsTools } from './settings/settingsTools'
import type { SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import { registerBackgroundTerminalTools } from './agent/backgroundTerminalTools'
import { ResourceTools } from './agent/resourceTools'
import { CommandWakes } from './agent/commandWakes'
import { registerBackgroundWaitTools } from './agent/backgroundWaitTools'
import { registerUserTerminalTools } from './agent/userTerminalTools'
import { projectRemoteKeys } from './toolSync'
import { takeOffer } from './awayChanges'
import { startToolDelivery } from './toolDelivery'
import { toolOfferSchema } from '@ramu/shared/toolSync'
import { setAcpTerminalService } from './providers/acpTerminals'
import { SqliteBackgroundTerminalHistory } from './workspace/backgroundTerminalHistory'
import { ToolRegistry, type ToolCallHooks } from './agent/toolRegistry'
import { capToolResult, toolOutputFiles } from './agent/toolOutputCap'
import { AutonomyActivity } from './agent/autonomyActivity'
import { autonomyTier, overridesFor, stricterThanDefault } from '@ramu/shared/autonomy'
import { ExternalSkills } from './memory/externalSkills'
import { LearningService } from './memory/learning'
import { folderHelperSkill, helperFields } from './memory/skillFiles'
import { discoverSkills } from './context'
import { SettingsStore } from './settings/settingsStore'
import { McpConnectorStorage } from './connectors/mcp/storage'
import { McpConnectorService } from './connectors/mcp/service'
import { ExternalSessionTools, hasExternalConnections, type ExternalSessionSource } from './connectors/mcp/sessionTools'
import {
  allowedConnections,
  DUPLICATE_CHOICE_KEY,
  duplicateConnectionIds,
  hiddenConnections,
  type DuplicateChoices,
} from './connectors/mcp/duplicates'
import { besideOwnCopy, mcpReplacements, recordSharedBefore } from './connectors/mcp/declared'
// Independent Node process. Electron windows are clients, never owners of agent lifetimes.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import type { PullRequestRead } from '@ramu/shared/threadCleanup'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { readFile } from 'node:fs/promises'
import { availableParallelism, homedir, totalmem, uptime as systemUptime } from 'node:os'
import { NeedsYouNotices } from './background/notices'
import { NoticeRouter, type Outgoing } from './background/noticeRouter'
import { DeskBanners } from './background/deskBanners'
import { NoticeClaims } from './background/noticeClaims'
import { providerName } from '@ramu/shared/providers/providers'
import { PullRequestAlerts } from './background/pullRequestAlerts'
import type { PushMessage } from '@ramu/shared/pushChannels'
import { failedStartNotice } from '@ramu/shared/reminders'
import { DEFAULT_NOTIFICATION_PREFERENCES, noticeSwitches } from '@ramu/shared/chat/noticeRouting'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { prewarm, query } from '@anthropic-ai/claude-agent-sdk'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerQuestionTools } from './agent/questionTools'
import { registerInlineUiTools } from './agent/inlineUiTools'
import { registerSecretTools } from './agent/secretTools'
import { registerScratchpadTools } from './agent/scratchpadTools'
import { usesScratchpad } from '@ramu/shared/workspace/scratchpad'
import { SecretFiles } from './agent/secretFiles'
import { tracksBackgroundCommands, usesRamuQuestionTools, usesRamuToolSearch } from './agent/nativeFeatures'
import { registerGoalTools } from './agent/goals'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { isNamedPipe, runtimeInvoke, runtimeNetwork } from '@ramu/client-runtime'
import { HostPresence } from './remote/presence'
import { completeOAuthCallback, HOSTED_CALLBACK_PATH, oauthPage } from './connectors/mcp/oauth'
import { sendToBrowserPage } from './remote/browserPage'
import { serveSockets, type EventSink, type SocketHost, type SocketInvokeResult } from './remote/socket'
import { hostSealKey } from './remote/sealKey'
import { systemErrorCode } from '@ramu/shared/systemErrors'
import {
  BANNERS_HEADER,
  CAPABILITIES,
  MAX_REQUEST_BYTES,
  OPERATION_KEY_PATTERN,
  PROTOCOL_VERSION,
  decodeInvoke,
  type Capability,
  type InvokeRequest,
} from '@ramu/contracts'
import { defaultUserData, developmentProfileRefusal, loadConfig } from './config'
import {
  describeOwner,
  developmentCheckout,
  ownerOf,
  portHolder,
  stopProcess,
  stopStaleDaemons,
  type OwnerRecord,
} from './ramuDaemons'
import { newerVersion } from '@ramu/shared/version'
import { DeviceStore, isHostAccess, validLifetime, type DeviceInfo } from './remote/devices'
import {
  RemoteAccess,
  accessOf,
  administerBlock,
  encryptedConnection,
  mayAdministerIntegrations,
  trustedNetworkConnection,
  remoteRefusal,
  terminalEventGate,
} from './remote/access'
import { PermissionRequests } from './remote/permissionRequests'
import { DeviceChanges, RemoteDeviceManagement, othersOf } from './remote/deviceManagement'
import { deviceChangeText, deviceRefusalText } from '@ramu/shared/deviceChanges'
import { translate } from '@ramu/shared/i18n'
import { PairBackInvites } from './remote/pairBackInvites'
import { deviceOsSchema, readHostOs } from './remote/hostOs'
import {
  DEVICE_MANAGEMENT_METHODS,
  DEVICE_PERMISSIONS,
  REQUEST_ANSWERS,
  PERMISSION_SETTINGS,
  grantFor,
  isDevicePermission,
} from '@ramu/shared/devicePermissions'
import { PairingError, PairingRequests } from './remote/pairingRequests'
import { createPairingNotice } from './remote/pairingNotice'
import { clientAddress, type PublicTunnel } from './remote/clientAddress'
import { PhoneForwards, phoneForwardPeer, phoneForwardTarget } from './remote/phoneForward'
import { parseTunnelChoice, TunnelManager } from './remote/tunnel'
import { LinkClient } from './remote/ramuLink'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { LINK_URL } from '@ramu/shared/ramuLink'
import { HostAdvertiser, advertisedInterfaces, discoveryName, readDiscoveryHostId } from './remote/discovery'
import { HostName, hostNameInput, useHostName } from './remote/hostName'
import { cleanDiscoveryName } from '@ramu/shared/discovery/contract'
import {
  candidateUrls,
  localAddresses,
  parsePublicUrl,
  readNetworkSetting,
  validateNetworkSetting,
  writeNetworkSetting,
  type NetworkSetting,
} from './remote/network'
import { openDb } from './db'
import { FreePageReturner, convertAtStop } from './dbCompaction'
import { Workspace } from './workspace/workspace'
import type { HostSignIn } from '@ramu/shared/hostAsks'
import { LOGIN_SEEN_KEY, signedOutLogins } from './background/signedOutLogins'
import { systemTrash } from './workspace/systemTrash'
import { AgentService } from './agent'
import { ThreadTitles } from './agent/threadTitles'
import { DesktopBrowserBroker } from './browser/desktopBroker'
import { INTEGRATED_BROWSER_GUIDE, registerBrowserTools } from './browser/tools'
import { AskedPages } from './browser/askedPages'
import { HostBrowser } from './browser/hostBrowser'
import { MacosComputerBackend } from './computer/macos'
import { OcuBackend } from './computer/ocu'
import { OcuUpdates } from './computer/ocuUpdates'
import { SckDisplayBackend } from './computer/sck'
import { RtcViewers } from './computer/rtc'
import { VideoFeed } from './computer/video'
import { ComputerRouter } from './computer/router'
import { ComputerService, TEST_DEVICE_GENERATIONS } from './computer/service'
import { ThreadScreens } from './computer/screens'
import { deviceRefusal, registerDeviceActionTools } from './testDevice/actionTools'
import { Recordings, type RecordingSource } from './recording/recorder'
import { browserSource, deviceSource, FinishedRecordings, registerRecordingTools } from './recording/tools'
import { computerScreen, testDeviceScreen } from '@ramu/shared/computerStatus'
import { COMPUTER_GUIDE, registerComputerTools } from './computer/tools'
import { TerminalService } from './workspace/pty'
import { createDispatcher } from './ipc'
import { OperationLog, runOnce } from './ipc/operationLog'
import { threadHolds } from './ipc/threadOps'
import { RoutineService, routineMatches, routineSchema } from './background/routines'
import { signalKey } from './providers/modelSignals'
import { tokenCost } from '@ramu/shared/usageCost'
import { RoutineFailover } from './background/routineFailover'
import { inAgentWords } from './agent/agentWords'
import {
  createdRoutine,
  routineOf,
  routineToolInput,
  updatedRoutine,
  type ToolPlace,
} from './background/routineToolTarget'
import {
  LinkedThreads,
  linkedThreadRead,
  ThreadReadsForHosts,
  THREADS_CLOSED,
  type ThreadReader,
} from './background/linkedThreads'
import { ThreadCheckpoints } from './background/threadCheckpoints'
import { ForgeTriggers } from './background/forgeTriggers'
import { CheckTriggers, projectCheckRepositories } from './background/checkTriggers'
import { assignedIssues, ConnectorTriggers } from './background/connectorTriggers'
import { ISSUE_PAGE_MAX } from '@ramu/shared/issues'
import { clipText } from '@ramu/shared/text'
import { githubCheckouts } from './background/webhookSetup'
import { WEBHOOK_PATH, WebhookReceiver, readWebhookBody } from './background/webhookReceiver'
import { PullRequestWork } from './background/pullRequestWork'
import { PullRequestReader } from './background/pullRequestReader'
import { PullRequestWatchService } from './background/pullRequestWatches'
import { checkoutTurnEnded, checkoutTurnStarted } from './background/checkoutWork'
import { WorkSplits } from './background/workSplits'
import { ChannelService } from './connectors/channels/service'
import { ChatBridge } from './connectors/channels/chatBridge'
import { adoptSharedServers, askOwnerAboutCall } from './connectors/channels/ownerCalls'
import { ASKER_PROVIDERS } from '@ramu/shared/providers/askers'
import { VoiceNotes } from './voice/voiceNotes'
import { repositoryServer, type ReadableRepository } from './connectors/channels/repositoryTools'
import { ACCESS_NOTICE } from '@ramu/shared/chatRepositories'
import { chatClearedKey, ThreadClear } from './background/threadClear'
import { workNote } from '@ramu/shared/chat/workNote'
import { HistoryTrim } from './agent/historyTrim'
import { SubmittedRequests } from './agent/submittedRequests'
import { TelegramTransport } from './connectors/channels/telegram'
import { DiscordTransport } from './connectors/channels/discord'
import { SlackTransport } from './connectors/channels/slack'
import { WhatsAppTransport } from './connectors/channels/whatsapp'
import { registerChoreTools } from './background/choreTrash'
import { isChoreThread, profileRamuFolder, profileWorktreesRoot, ramuFolder } from './workspace/ramuFolder'
import { StorageService } from './background/storage'
import { attachmentsInUse } from './background/attachmentsInUse'
import { scratchpadUses } from './background/scratchpadUses'
import { worktreeMakers, worktreeUses } from './background/worktreeOwners'
import { describeDisks, registerStorageTools } from './background/storageTools'
import { removalCommands } from '@ramu/shared/chat/taskRemoval'
import { actsForOthers, isHelperThread, isReadOnlyThread } from './agent/readOnlyThreads'
import { LIVE_PULL_REQUEST_PATH, LivePullRequests } from './background/livePullRequests'
import { GithubAppEvents } from './background/githubAppEvents'
import { kindOfOrigin } from './workspace/forge/route'
import { LifecycleFactsService } from './background/lifecycleFacts'
import { PullRequestIndex } from './background/pullRequestIndex'
import { SleepWatch } from './background/sleepWatch'
import { WakeSweep } from './background/wakeSweep'
import { IssueIndex, hostIssueSources, trackerIssueOf } from './background/issueIndex'
import { IssueWriteBack, writeChoice } from './background/issueWriteBack'
import { PullRequestDrafts } from './background/pullRequestDrafts'
import { PullRequestWrites } from './background/pullRequestWrites'
import { linkPastWork } from './background/pullRequestPastWork'
import { MergeWaits } from './background/mergeWaits'
import { ChecksReruns } from './background/checksReruns'
import { registerPullRequestTools } from './background/pullRequestTools'
import { guardForge } from './ipc/identityGuard'
import { ThreadService, hostThreadRequest } from './background/threads'
import { queueRequest } from './background/threadQueue'
import { ThreadForks } from './background/threadForks'
import { Delegation, helpersAtWork } from './background/delegation'
import { SubagentGate } from './background/subagentGate'
import { ownReadings, peakFor } from '@ramu/shared/providers/routing'
import { describeValidationError } from './validation'
import { RemoteThreads } from './background/remoteThreads'
import { AgentHostService } from './remote/agentHosts'
import { runtimeBuild, runtimeVersion, startFailurePath } from './build'
import { claimSocketPath } from './socketClaim'
import { endTestService, watchParent } from './parentWatch'
import { ownerIsLive } from './runtimeOwner'
import { ReviewService } from './review/reviews'
import { MemoryService, registerMemoryTools } from './memory/memory'
import { repositoryReach } from './workspace/agentRepositories'
import { RuleStore } from './rules/rules'
import { RuleFiles } from './rules/ruleFiles'
import { CONNECTOR_ACCOUNT_PREFIX, ConnectorService } from './connectors/service'
import { ToolSuggestions, registerSuggestTool } from './toolSuggestions'
import { PluginService } from './plugins/service'
import { registerPluginTools } from './plugins/tools'
import { registerPluginCliTools } from './plugins/cli'
import { SkillDirectory } from './memory/skillDirectory'
import { projectOwnCommands } from './workspace/projectConfig'
import { AccountService } from './account/service'
import { exportSettings } from './ipc/handlers/settingsTransfer'
import { TRANSFER_GROUP_IDS } from '@ramu/shared/settingsTransfer'
import { PAIR_REQUEST_PATH, PAIR_REVEAL_PATH } from '@ramu/shared/pairRequest'
import { githubAvailability, githubToken } from './workspace/forge/github'
import { listInvolvedPullRequests } from './workspace/forge/githubPulls'
import { gitlabReviewRequests, gitlabSignedIn } from './workspace/forge/gitlab'
import { CALENDAR_SERVERS, MAIL_SERVERS, meetingsSoon, newMail } from './connectors/suites/watch'
import { IdentityService } from './identities/service'
import { ProjectPlaces } from './identities/places'
import { setFolderEnvironment } from './userEnvironment'
import { RunningCalls, watchCollections, watchResponsiveness } from './stallWatch'
import { onSlowStatement } from './preparedStatements'
import { limitLog } from './background/logLimit'
import { ensureToolsOnPath, setAccountRestriction } from './providers/providerBinaries'
import { accountKey } from '@ramu/shared/identities'
import { outsideProjects, setConnectionIdentityScope, setPersonServers } from './connectors/mcp/policy'
import { isBuiltInTracker } from '@ramu/shared/builtInConnectors'
import {
  NO_PROJECT,
  type AgentSessionInfo,
  type Routine,
  type RoutineInput,
  type SetupOmission,
} from '@ramu/shared/types'

const daemonPath = process.argv[1] ?? ''
const checkout = developmentCheckout(daemonPath)
const config = loadConfig(process.env, checkout !== null)
const { userData, socketPath } = config
{
  const refusal = developmentProfileRefusal(userData, checkout !== null)
  if (refusal) {
    console.error(refusal)
    process.exit(0)
  }
}
// What this service starts (agents, the `ramu` command, tools that find the profile) uses the profile it chose.
process.env.RAMU_USER_DATA = userData
{
  // A sandbox, test or development profile keeps its own Ramu folder, so it never fills the person's real ~/Ramu.
  const own = profileRamuFolder(userData, defaultUserData(), process.env)
  if (own) process.env.RAMU_FOLDER = own
}
mkdirSync(userData, { recursive: true })
// Network clients present their own device token (see `ramu pair`).
const devices = new DeviceStore(config.devicesPath, config.deviceLifetimeMs)
const hostId = readDiscoveryHostId(join(userData, 'discovery.json'))
const hostNames = new HostName(join(userData, 'host-name.json'))
useHostName(hostNames)
const sealKeys = hostSealKey(
  (key, fallback) => workspace.getAppState(key, fallback),
  (key, value) => workspace.setAppState(key, value),
)
const pairingRequests: PairingRequests = new PairingRequests({
  devices,
  hostId,
  sealKey: () => sealKeys.publicKey(),
  // Nearby devices may ask while this host lets itself be found, or while Pair a device is open. A request the Ramu
  // account relayed comes from the same person's signed-in device, to a host they listed; it needs approval here unless
  // the person here chose to let the account's devices in.
  accepting: (peer) => peer.startsWith('account:') || network.discoverable || devices.offers().length > 0,
  addresses: () =>
    [
      ...publicCandidates(),
      ...(network.enabled ? candidateUrls(network.host, network.port, Boolean(config.tls)) : []),
    ].map((candidate) => candidate.url),
  // Another host on the same account may ask to link itself for its agents unless the person here turned that off.
  hostLinkRefusal: (peer) => account.hostLinkRefusal(peer),
  changed: () => {
    const requests = pairingRequests.list()
    pairingNotice(requests)
    // A phone paired here can answer, which is how a computer with no screen gets its approval.
    for (const request of requests)
      void mobilePush
        .deliverDevice(
          `pairing:${request.id}`,
          'A device is asking to pair with a computer of yours. Compare its code under Hosts and phones → Devices.',
        )
        .catch(console.error)
  },
})
// Every new device is announced here and to the phones already paired, whichever way it joined, so one the person did
// not mean to let in is noticed and removed.
devices.joined = (device) => {
  console.log(
    device.kind === 'host'
      ? `${device.name} linked to this computer; its agents can start threads here.`
      : `${device.name} paired with this computer with ${device.role} access.`,
  )
  const message = `data: ${JSON.stringify({
    channel: 'pairing:joined',
    payload: {
      deviceId: device.id,
      name: device.name,
      role: device.role,
      ...(device.kind === 'host' ? { kind: device.kind } : {}),
    },
  })}\n\n`
  for (const client of hostClients) if (!client.destroyed) writeEvent(client, message)
  syncDiscovery()
  void mobilePush
    .deliverDevice(
      `paired:${device.id}`,
      'A new device was paired with a computer of yours. Not you? Remove it in Hosts and phones.',
    )
    .catch(console.error)
}
// Only the desktop apps on this machine answer permission requests; paired devices never see them.
/** What this host runs on; it does not change while the service runs. */
const hostOs = readHostOs()
const permissionRequests = new PermissionRequests(Date.now, (requests) => {
  const message = `data: ${JSON.stringify({ channel: 'permission:requests', payload: { requests } })}\n\n`
  for (const client of hostClients) if (!client.destroyed) writeEvent(client, message)
})
const pairBackInvites = new PairBackInvites(Date.now, (invites) => {
  const message = `data: ${JSON.stringify({ channel: 'pairBack:invites', payload: { invites } })}\n\n`
  for (const client of hostClients) if (!client.destroyed) writeEvent(client, message)
})
const remoteAccess = new RemoteAccess({
  devices,
  hostId,
  pairingOpen: () => network.discoverable || pairingOpen(),
  sealKey: sealKeys.publicKey,
  pairing: pairingRequests,
  paired: () => syncDiscovery(),
  peer: (req) => clientAddress(req, publicTunnel()),
  // The addresses the listener really serves, for a paired device to try when its saved one stops answering.
  routes: () => [
    ...publicCandidates().map((candidate) => candidate.url),
    ...(network.enabled
      ? advertisedInterfaces(network.host).flatMap((entry) =>
          entry.addresses.map(
            (address) =>
              `${config.tls ? 'https' : 'http'}://${address.includes(':') ? `[${address}]` : address}:${network.port}`,
          ),
        )
      : []),
  ],
  browserOrigins: config.browserOrigins,
})
const presence = new HostPresence(join(userData, 'presence.json'), (id) => devices.presenceKey(id))
const stopPresenceNetwork = runtimeNetwork.subscribe(() => {
  if (network.enabled) presence.announce()
  // A changed network or a wake may add or remove an interface to advertise on.
  void advertiser.refresh().catch(() => {})
})
// Nearby discovery: advertises the bound listener only while access and Discoverable are both on.
const advertiser = new HostAdvertiser({ hostId, name: () => hostNames.display() })
// `--listen` / RAMU_LISTEN wins and cannot be changed from Settings. Otherwise Settings decides, and applies without a restart.
let network: NetworkSetting = config.listen
  ? {
      enabled: true,
      host: config.listen.host,
      port: config.listen.port,
      acceptUnencrypted: true,
      discoverable: config.discoverable,
      publicUrl: null,
      tunnel: null,
    }
  : readNetworkSetting(config.networkPath, Boolean(config.tls))
// Ramu Link's client, made once the account is ready; the tunnel asks it for the relay's token.
let ramuLink: LinkClient | null = null
// A tunnel Ramu runs itself (Ramu Link, Cloudflare quick tunnel, Tailscale Funnel, ngrok), while the listener is up.
const tunnels = new TunnelManager({
  lease: (relay, target) => ramuLink?.lease(relay ?? LINK_URL, target) ?? Promise.resolve(null),
  link: () => ({ status: ramuLink?.status() ?? null, pool: ramuLink?.cachedPool() ?? null }),
})
/** Tells the relay this host is going away, briefly: shutting down never waits long on the network. */
const linkOffline = () =>
  network.tunnel?.kind === 'link' && ramuLink
    ? Promise.race([ramuLink.offline(), new Promise<void>((resolve) => setTimeout(resolve, 3_000).unref())])
    : Promise.resolve()
/** Where a tunnel reaches this host's listener on this computer. */
const tunnelTarget = () => {
  const scheme = config.tls ? 'https' : 'http'
  const local = network.host === '0.0.0.0' || network.host === '::' || /^127\.|^::1$/.test(network.host)
  return `${scheme}://${local ? '127.0.0.1' : network.host.includes(':') ? `[${network.host}]` : network.host}:${network.port}`
}
const syncTunnel = () => tunnels.use(network.tunnel, network.enabled && remote?.listening ? tunnelTarget() : null)
/** A tunnel's address from the command line wins over the one saved in Settings. */
const publicUrl = () => config.publicUrl ?? (network.tunnel ? tunnels.address() : network.publicUrl)
/** What delivers requests to the public address, which decides the header that names a visitor (see `clientAddress`). */
const publicTunnel = (): PublicTunnel =>
  publicUrl() === null
    ? null
    : !config.publicUrl && (network.tunnel?.kind === 'link' || network.tunnel?.kind === 'quick')
      ? 'cloudflare'
      : 'proxy'
/** The tunnel's address, first: it answers from anywhere, while the listener's own addresses answer only nearby. */
const publicCandidates = () => (network.enabled && publicUrl() ? [{ url: publicUrl()!, interface: 'tunnel' }] : [])
// A launchd instance can supervise a daemon that was started by the UI without interrupting it.
// Intentional stops exit successfully; crashes let launchd restart or take over execution.
const stoppedPath = join(userData, 'background.stopped')
const serviceBuild = runtimeBuild(daemonPath)
const serviceVersion = runtimeVersion(daemonPath)
const serviceManaged = managedByServiceManager(process.env)
/** The service in the Ramu app installed here, which may be newer than this one after an update. */
const installedService = () => installedAppRuntime(process.env, process.execPath, daemonPath, process.platform)
if (process.env.RAMU_SUPERVISOR === '1') {
  try {
    unlinkSync(stoppedPath)
  } catch {}
  for (;;) {
    try {
      await runtimeInvoke(socketPath, 'background.status')
    } catch {
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
    try {
      readFileSync(stoppedPath)
      process.exit(0)
    } catch {}
  }
}
// One service per profile. The lock names its holder (pid, version, path, socket) so a second one can say which process
// holds the profile, and the installed runtime can tell a stray it should replace from a service it must leave alone.
const ownerPath = join(userData, 'runtime-owner')
const ownerRecord: OwnerRecord = {
  pid: process.pid,
  startedAt: Date.now(),
  version: serviceVersion,
  daemonPath,
  socketPath,
  development: checkout !== null,
}
/** The installed app's own service, as opposed to a development build or an end-to-end run's. */
const installedRuntime = !checkout && process.env.RAMU_E2E_HEADLESS !== '1'
let owned = false
for (let attempts = 0; attempts < 20 && !owned; attempts++) {
  try {
    mkdirSync(ownerPath, { mode: 0o700 })
    writeFileSync(join(ownerPath, 'pid'), String(process.pid))
    writeFileSync(join(ownerPath, 'owner.json'), JSON.stringify(ownerRecord))
    owned = true
  } catch {
    try {
      const pidPath = join(ownerPath, 'pid')
      const pid = Number(readFileSync(pidPath, 'utf8'))
      if (!Number.isInteger(pid) || pid < 1) throw new Error('Invalid owner')
      const alive = (pid: number) => {
        try {
          process.kill(pid, 0)
          return true
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
          return false
        }
      }
      if (ownerIsLive(pid, statSync(pidPath).mtimeMs, { alive, bootedAtMs: Date.now() - systemUptime() * 1000 })) {
        const holder = await ownerOf(ownerPath, pid)
        // A holder that answers on another socket is invisible to this profile's app: it serves the same database
        // and port while the app finds no service. The installed runtime takes the profile back from a development
        // copy or an older version doing that; anything else is named and left running.
        const stray = Boolean(holder?.socketPath) && holder!.socketPath !== socketPath
        if (
          installedRuntime &&
          holder &&
          stray &&
          (holder.development || newerVersion(serviceVersion, holder.version))
        ) {
          console.error(
            `Stopping the Ramu service holding this profile on another socket (${describeOwner(holder, pid)}).`,
          )
          await stopProcess(pid, 15_000)
          continue
        }
        const message = `Ramu is already running for ${userData} (${describeOwner(holder, pid)}).`
        console.error(message)
        // The app starting this copy finds no service on its socket; it shows this instead of a log path.
        if (stray)
          try {
            writeFileSync(
              startFailurePath(userData),
              `${message} Quit that copy, or give this one a profile of its own with RAMU_USER_DATA.`,
            )
          } catch {}
        process.exit(0)
      }
      rmSync(ownerPath, { recursive: true, force: true })
    } catch {
      let stale = false
      try {
        stale = Date.now() - statSync(ownerPath).mtimeMs > 10000
      } catch {}
      if (stale) rmSync(ownerPath, { recursive: true, force: true })
      else await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
}
if (!owned) throw new Error('Another service is starting; try again shortly')
// Services left on this profile by an older version, by a development checkout whose app is gone, or by a test run
// would share this database and hold its port; the installed runtime stops them before it listens.
if (installedRuntime)
  for (const { daemon, reason } of await stopStaleDaemons({
    version: serviceVersion,
    userData,
    pid: process.pid,
  }).catch(() => []))
    console.error(
      `Stopped a ${reason === 'older' ? `Ramu ${daemon.version}` : reason === 'development' ? 'development copy of Ramu' : 'test run of Ramu'} on this profile (pid ${daemon.pid}, ${daemon.checkout ?? daemon.daemonPath}).`,
    )
// The person's tools (npm, `gh`, provider CLIs) and the Node their scripts need; see `ensureToolsOnPath`. Not awaited:
// asking the login shell can take seconds, and each install asks again before it needs them.
void ensureToolsOnPath()
process.once('exit', () => {
  try {
    if (readFileSync(join(ownerPath, 'pid'), 'utf8') === String(process.pid))
      rmSync(ownerPath, { recursive: true, force: true })
  } catch {}
})
try {
  await claimSocketPath(
    socketPath,
    (path) => runtimeInvoke(path, 'background.status', [], { timeoutMs: 3000 }),
    unlinkSync,
    { tries: 10, pauseMs: 500 },
  )
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
const clients = new Set<EventSink>()
// The WebSocket is one more transport for the same calls and events: it registers for the same broadcast as an SSE
// stream and runs every call through `performInvoke`, so authorization and keyed-mutation recovery are shared.
const streamDevices = new Map<object, string>()
// Only clients on the local socket can answer native dialogs; a remote client's folder picker would open on the wrong machine.
const hostClients = new Set<EventSink>()
const desktopClients = new Map<string, EventSink>()
/** The update service hears here what a desktop app on this computer reports about the installed app. */
let installedAppReported: (app: InstalledApp) => void = () => {}
/** And here how an install goes that the closed app was opened for. */
let installReported: (report: InstallReport) => void = () => {}
const installReportSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.enum(['installing', 'busy']) }),
  z.object({ outcome: z.literal('failed'), message: z.string().max(1000) }),
])
let installWhileClosed: (idle: () => Promise<boolean>) => Promise<boolean> = () => Promise.resolve(true)
const installedAppSchema = z.object({
  version: z
    .string()
    .max(64)
    .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/),
  canInstall: z.boolean(),
  kind: z.enum(['zip', 'squirrel', 'appimage', 'package']).optional(),
})
const hostBrowser = new HostBrowser(
  join(userData, 'host-browser'),
  () => {
    for (const client of clients)
      if (!client.destroyed && client.writableLength < 1024 * 1024)
        writeEvent(client, `data: ${JSON.stringify({ channel: 'hostBrowser:changed', payload: {} })}\n\n`)
  },
  (tab) => {
    for (const client of clients)
      if (!client.destroyed && client.writableLength < 1024 * 1024)
        writeEvent(client, `data: ${JSON.stringify({ channel: 'hostBrowser:present', payload: tab })}\n\n`)
  },
  (id) => devices.list().some((device) => device.id === id && device.role !== 'viewer'),
)
const browserBroker = new DesktopBrowserBroker(
  (clientId, request) => {
    const client = desktopClients.get(clientId)
    if (!client || client.destroyed || client.writableLength > 1024 * 1024) return false
    return writeEvent(client, `data: ${JSON.stringify({ channel: 'browser:operation', payload: request })}\n\n`)
  },
  30000,
  hostBrowser,
  () => hostBrowser.announce(),
)
const askedPages = new AskedPages(
  browserBroker,
  (sessionId, requestId) => agents.questionStatus(sessionId, requestId),
  (sessionId) => agents.get(sessionId).taskId,
)
hostBrowser.useNativeWhen(() => browserBroker.isReady())
const nativeRequests = new Map<
  string,
  { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
>()
/** Changes that alter which tools travel to the hosts this host added for agents. */
const TOOL_CHANNELS = new Set(['toolSync:changed', 'connectors:changed', 'mcp:changed', 'memory:changed'])
const toolDelivery: { changed?: () => void } = {}
const deviceMaySee = terminalEventGate((id) => devices.allows(id, 'terminal'))
/**
 * Background work changed (a held start or report saved, a delivery): the threads pass looks. Workspace changes come
 * too often to follow; the pass's sweep catches a thread marked done.
 */
const threadWake: { changed?: () => void } = {}
const send = (channel: string, payload: unknown) => {
  if (TOOL_CHANNELS.has(channel)) toolDelivery.changed?.()
  if (channel === 'background:changed') threadWake.changed?.()
  const { message, later, streamed } = eventMessages(channel, payload)
  for (const client of clients) {
    if (!deviceMaySee(streamDevices.get(client), channel)) continue
    if (client.writableLength > 8 * 1024 * 1024) {
      console.error(
        `A client fell ${Math.round(client.writableLength / 1024)} KB behind on events; it was disconnected.`,
      )
      client.destroy()
      clients.delete(client)
      hostClients.delete(client)
    } else writeEvent(client, message, later, streamed)
  }
}
const changed = () => send('background:changed', {})
/** Something a thread's own row shows changed: clients read the thread list again, not every project and repository. */
const threadRowsChanged = () => send('workspace:changed', { scope: 'threads' })
/** What threads wait for on this host changed, which their rows show and their turns' clocks stand still for. */
const holdsMoved = () => {
  agents.holdsChanged()
  threadRowsChanged()
  // A wait only just begun still reads as work, so the lists are read once more when it is worth saying.
  clearTimeout(waitSaid)
  waitSaid = setTimeout(threadRowsChanged, WAIT_SHOW_DELAY_MS + 100).unref()
}
let waitSaid: NodeJS.Timeout | undefined
const newInstall = !existsSync(join(userData, 'ramu.db'))
const db = (() => {
  const failure = startFailurePath(userData)
  rmSync(failure, { force: true })
  try {
    return openDb(join(userData, 'ramu.db'))
  } catch (error) {
    writeFileSync(failure, error instanceof Error ? error.message : String(error), { mode: 0o600 })
    throw error
  }
})()
// Before anything reads where a repository is: a folder rename that was cut short is put back.
recoverRepositoryRename(db)
const ownRoot = profileWorktreesRoot(userData, process.env)
const root = process.env.RAMU_WORKTREES ?? ownRoot ?? join(homedir(), '.ramu', 'worktrees')
mkdirSync(root, { recursive: true })
// A folder the person chose holds every worktree; by default a project on another volume gets them on that volume.
const workspace = new Workspace(db, root, !process.env.RAMU_WORKTREES && !ownRoot, userData)
// Read once the workspace that keeps it exists; earlier, its state is not there to read.
void sealKeys.secret().catch((error: unknown) => console.error(`The sealing key could not be read: ${String(error)}`))
// Finished threads whose turn was still running when they were marked done or archived left their empty folder.
try {
  workspace.removeEmptyFinishedThreadFolders()
} catch (error) {
  console.warn('Could not tidy empty thread folders:', error)
}
const places = new ProjectPlaces(workspace, join(root, '..', 'chats'))
const identities = new IdentityService({
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
  places: () => places.places(),
  projectOf: (cwd) => places.projectOf(cwd),
  changed: () => send('identities:changed', null),
  mismatched: (mismatch) => send('identities:mismatch', mismatch),
  gitUser: (() => {
    // Unset keys exit non-zero, and a host without Git has no user to offer.
    const read = (key: string) =>
      git(homedir(), ['config', '--global', key], { timeoutMs: 3000 }).then(
        (value) => value.trim() || null,
        () => null,
      )
    // Read once at startup without blocking the server; until Git answers, there is no host user to offer yet.
    let known: { name: string | null; email: string | null } = { name: null, email: null }
    void Promise.all([read('user.name'), read('user.email')]).then(([name, email]) => (known = { name, email }))
    return () => known
  })(),
})
void places.refresh().catch(() => {})
// A MCP connector or built-in connector put in one identity reaches only that identity's projects.
setConnectionIdentityScope((connectionId, projectId) => {
  const connections = getMcpConnector().policy.snapshot().connections
  const connection = connections.find((entry) => entry.id === connectionId)
  const identity = identities.settings().identities.length >= 2 ? identities.forProject(projectId)?.id : undefined
  // One identity's own account on a server reaches only that identity's projects, in place of the base connection.
  if (connection?.split) return connection.split.identityId === identity
  if (
    identity &&
    connections.some((entry) => entry.split?.base === connectionId && entry.split.identityId === identity)
  )
    return false
  if (!identities.allowed(projectId, accountKey('mcp', connectionId))) return false
  // A plugin turned off in this project keeps its servers from it.
  if (!plugins.reaches(connection?.split?.base ?? connectionId, projectId)) return false
  // A connector's servers follow the identity the connector was put in.
  const account = connection?.serviceAccountId
  return (
    !account?.startsWith(CONNECTOR_ACCOUNT_PREFIX) ||
    identities.allowed(projectId, accountKey('plugin', account.slice(CONNECTOR_ACCOUNT_PREFIX.length).split('@')[0]!))
  )
})
/** The project a task acts in, or null for No project, whose threads use the default identity. */
const identityProject = (taskId: string) => {
  try {
    const projectId = workspace.getTask(taskId).projectId
    return projectId === NO_PROJECT ? null : projectId
  } catch {
    return null
  }
}
// A thread uses its identity's own logins of a provider, else those for every identity; never another identity's.
setAccountRestriction((provider, accountId, taskId) => {
  const config =
    workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).providerBinaries?.[provider] ?? undefined
  const keys = [
    ...(config?.defaultAccountEnabled === false ? [] : ['default']),
    ...(config?.accounts ?? []).map((account) => account.id),
  ].map((id) => accountKey('provider', provider, id))
  return identities
    .choose(identityProject(taskId), keys, (key) => key)
    .includes(accountKey('provider', provider, accountId))
})
// Agents, terminals and Ramu's own Git calls in a project commit as its identity.
setFolderEnvironment((cwd) => {
  const projectId = places.projectOf(cwd)
  return projectId ? identities.environment(projectId) : {}
})
workspace.settingsStore = new SettingsStore(userData, undefined, newInstall)
const fake = process.env.RAMU_FAKE_AGENT === '1' ? await import('./providers/fakeAgent') : null
const browserAccessEpochs = new Map<string, number>()
/** A thread whose outcome goes to the chat that started or follows it; that chat's reply is what tells the person. */
const reportsToChat = (taskId: string) => {
  try {
    return !!workspace.getTask(taskId).reportsTo
  } catch {
    return false
  }
}
const mobilePush = new MobilePush(
  join(userData, 'mobile-push.json'),
  () => devices.list(),
  fetch,
  // Phones compare their pushes again whenever the list arrives.
  () => send('notices:changed', notices.list()),
)
/** The person using this host's own desktop, or an owner's device: not a viewer, who is somebody else. */
const isOwn = (device: DeviceInfo | undefined) => !device || (device.role !== 'viewer' && device.kind !== 'host')
const deskBanners = new DeskBanners<EventSink>({
  send: (client, payload) =>
    writeEvent(client, `data: ${JSON.stringify({ channel: 'notices:ask', payload } satisfies PushMessage)}\n\n`),
  left: (ids) => noticeRouter.left(ids),
  opened: (ids) => noticeRouter.opened(ids),
})
const noticeRouter = new NoticeRouter({
  preferences: () => {
    const saved = workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).notifications ?? {}
    return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...saved, ...noticeSwitches(saved) }
  },
  push: (notices, audience) => mobilePush.push(notices, audience),
  viewers: () => mobilePush.hasViewers(),
  askDesk: (ids, told) => deskBanners.ask(ids, told),
  // Channels and linked hosts are set up further down; nothing is routed before start-up ends.
  // A push keeps its text generic for the push service; the person's own channel also names what it is about.
  toChannel: async (channelId, routed) =>
    channels.notify(
      channelId,
      routed.map((notice) => ({
        ...notice,
        title: notice.title ?? notices.list().find((entry) => entry.id === notice.key)?.title,
      })),
    ),
  channel: () => channels.owned()[0]?.id ?? null,
  claim: async (id) => noticeClaims.claim(id),
  remembered: () => workspace.getAppState<string[]>('notice-events', []),
  remember: (ids) => workspace.setAppState('notice-events', ids),
  waiting: () => workspace.getAppState<Outgoing[]>('notice-waiting', []),
  wait: (entries) => {
    try {
      workspace.setAppState('notice-waiting', entries)
    } catch (error) {
      // A full disk, or a service that already closed its database: the notice still goes out from memory.
      console.error('Could not keep a waiting notice:', error)
    }
  },
})
mobilePush.route = (notice) =>
  noticeRouter.notify({ ...notice, chat: !!notice.taskId && isConversationThread(db, notice.taskId) })
mobilePush.reported = (taskId) => reportsToChat(taskId)
mobilePush.titleOf = (taskId) => {
  try {
    return workspace.getTask(taskId).title
  } catch {
    return null
  }
}
mobilePush.dealtWith = (matches) => {
  noticeRouter.settle(matches)
  void channels.handled(matches).catch(console.error)
}
// Video goes to the host itself, or to a paired owner device holding Computer use, as every other computer call does.
const computerVideo = new RtcViewers(new VideoFeed(), async (threadId, deviceId) => {
  // The very screen the video started on, never the thread's other one.
  const session = screens.exact(threadId)
  const allowed =
    !!session &&
    (deviceId === 'local' ||
      (devices.list().some((device) => device.id === deviceId && device.role !== 'viewer') &&
        devices.allows(deviceId, 'computer')))
  // A window's video goes blank behind the lock screen; ending it sends the viewer back to snapshots, which still work.
  if (allowed && session.runtime.id !== 'local') return true
  if (!allowed || (session.target.kind === 'app' && (await computer.backend.locked?.()))) return false
  // With the login window on the screen, display video would show this session's hidden desktop, which takes no input.
  return session.target.kind !== 'display' || !(await computer.backend.awayFromScreen?.())
})
const ocuBackend = new OcuBackend(
  undefined,
  undefined,
  () => workspace.getAppState<boolean>('computer:globalPointer', false) === true,
)
const computerUpdates = new OcuUpdates({
  read: () => workspace.getAppState('computer:appUpdates', {}),
  write: (saved) => workspace.setAppState('computer:appUpdates', saved),
  automatic: () => workspace.getAppState<boolean>('computer:appAutoUpdate', true) !== false,
  checks: () => appPreferences().providerUpdateChecks,
  waits: () => appPreferences().updateWait !== false,
  busy: async () => {
    if (await computer.backend.locked?.()) return 'Unlock this Mac first, then update.'
    const used = computer.sessionThreads().some((id) => computer.session(id)?.state.controller.kind !== 'none')
    return used ? 'Stop computer use in every thread before updating.' : null
  },
  close: () => ocuBackend.close(),
  start: () => ocuBackend.apps(),
  warm: () => ocuBackend.warm(),
  changed: () => send('settings:changed', appPreferences()),
})
const computer = new ComputerService(new ComputerRouter(new SckDisplayBackend(new MacosComputerBackend()), ocuBackend))
/** Threads' own test devices, apart from their computers: control, refusals and Stop on one never touch the other. */
const testDeviceScreens = new ComputerService(computer.backend, Date.now, TEST_DEVICE_GENERATIONS)
// With no app open here nobody can hand control back from this computer, so an idle hold ends by itself.
computer.localViewer = testDeviceScreens.localViewer = () => hostClients.size > 0
const screens = new ThreadScreens(computer, testDeviceScreens)
computer.pointerChanged = (threadId, pointer, doing) =>
  send('agent:pointer', { id: computerScreen(threadId), pointer, doing })
testDeviceScreens.pointerChanged = (threadId, pointer, doing) =>
  send('agent:pointer', { id: testDeviceScreen(threadId), pointer, doing })
const attachmentStore = new AttachmentStore(join(userData, 'attachments'))
const finishedRecordings = new FinishedRecordings(
  (name, data) => attachmentStore.save(name, data),
  (video) => readFile(attachmentStore.get(video.id).path),
)
/** A run's recording is shown in its thread, also when a helper made it. */
const recordings = new Recordings({
  changed: (taskId) => send('recording:changed', { taskId }),
  finished: async (ended, result) => {
    try {
      const recording = await finishedRecordings.save(ended, result)
      const run = agents.get(ended.runId)
      agents.recordingFinished(run.parentId ?? run.id, recording)
    } catch {
      // The thread was deleted meanwhile, and its recording with it.
    }
  },
})
// Once a host has used computer use, its native helpers are ready before the next first frame or click needs them.
// Hosts that never did are left alone: building the helpers can ask macOS to install developer tools. A host that
// had the retired Computer use switch on has used it too.
if (['computer:used', 'computer:enabled'].some((key) => workspace.getAppState<boolean>(key, false) === true))
  computer.backend.warm?.()
// A test service must not change the tools of the person whose Mac it runs on.
if (!process.env.RAMU_FAKE_AGENT) computerUpdates.start()
// Made once connectors and MCP connector are, below; events from before then suggest nothing.
const suggestions: { service?: ToolSuggestions } = {}
/**
 * Build daemons a thread's work started (Gradle, Kotlin, Nx…) are stopped once the thread and the daemon have rested ten
 * minutes, as the person would from Resources; the next build starts them again. A long build keeps them: while the
 * thread works, runs a background command, or a daemon used CPU, it looks again ten minutes later. A new turn calls
 * it off.
 */
const daemonSweeps = new Map<string, NodeJS.Timeout>()
function sweepDaemonsLater(taskId: string, state: AgentSessionState) {
  clearTimeout(daemonSweeps.get(taskId))
  daemonSweeps.delete(taskId)
  if (!['idle', 'failed', 'stopped'].includes(state)) return
  const look = () => {
    const timer = setTimeout(async () => {
      daemonSweeps.delete(taskId)
      const working =
        agents.list(taskId).some((session) => ['starting', 'running', 'needs-input'].includes(session.state)) ||
        commandRuns(taskId)
      const { busy } = working ? { busy: 1 } : await servers.stopDaemons(taskId).catch(() => ({ busy: 0 }))
      if (busy && !daemonSweeps.has(taskId)) look()
    }, AGENT_DAEMON_IDLE_MS)
    timer.unref()
    daemonSweeps.set(taskId, timer)
  }
  look()
}
function releaseDoneAgent(taskId: string) {
  try {
    if (workspace.getTask(taskId).doneAt) agents.releaseIdle(taskId)
  } catch {
    // Deleted meanwhile, which stopped everything already.
  }
}
let admissionReady = false
/** Measures the commands agents run; made once the agents and terminals it reads exist. */
const measuring: { commands?: CommandWatch } = {}
/** The folder a thread's agent works in, or will once its worktree is made; null where there is none. */
const folderOfThread = (taskId: string): string | null => {
  try {
    return workspace.agentScope(taskId).cwd
  } catch {
    // Its worktree is still to be made: the disk it goes to is the one that needs the room.
    try {
      return workspace.listBindings(taskId)[0]?.cwd ?? null
    } catch {
      return null
    }
  }
}
/** Whether this host has room for one more start or heavy command; both lines below ask it. */
const roomWatch = new RoomWatch({
  memory: () => readHostMemory(),
  memoryLevel: () => readMemoryPressure(),
  cpu: () => resources.cpuNow(),
  disk: (folder) => diskOf(folder ?? userData),
  folders: () => [
    ...workspace.worktreeRoots(),
    ...new Set(
      [...agents.atWork().map((session) => session.taskId), ...admission.queued()].flatMap(
        (taskId) => folderOfThread(taskId) ?? [],
      ),
    ),
  ],
  busy: () => agents.atWork().length > 0 || admission.queued().length > 0 || commandQueue.waiting().length > 0,
  // What is safe to remove goes at once, so work held for a full disk may not need the person at all.
  diskFull: () =>
    void storage.reclaim(true).catch((error: unknown) => console.error('Freeing space on a full disk:', error)),
  changed: () => {
    commandQueue.pump()
    if (admissionReady) admission.pump()
    send('workspace:changed', {})
  },
})
// Heavy commands agents start wait here while the host is short of something.
const commandQueue = new CommandQueue(roomWatch, holdsMoved, Date.now, {
  isChat: (taskId) => isConversationThread(db, taskId),
  folderOf: folderOfThread,
})
const recognition = new HeavyRecognition({
  projectOf: (taskId) => {
    try {
      return workspace.getTask(taskId).projectId
    } catch {
      return null
    }
  },
  scratchOf: (taskId) => workspace.scratchpads.pathOf(taskId),
  load: () => workspace.getAppState<LearnedCommands>('heavy-learned', {}),
  save: (learned) => workspace.setAppState('heavy-learned', learned),
})
/** When each thread became idle, stopped or limit-reached, for releasing its abandoned command/server room holds. */
const threadIdleAt = new Map<string, number>()
const idleReclaimTimers = new Map<string, NodeJS.Timeout>()
const scheduleIdleReclaim = (taskId: string) => {
  clearTimeout(idleReclaimTimers.get(taskId))
  const timer = setTimeout(() => {
    idleReclaimTimers.delete(taskId)
    commandQueue.reclaimIdle()
    if (admissionReady) admission.pump()
  }, IDLE_HOLD_GRACE_MS + 250)
  timer.unref?.()
  idleReclaimTimers.set(taskId, timer)
}
// Its host is read lazily: the agent service and the terminals are made below.
const commandWakes = new CommandWakes({
  commands: (taskId) => terminals.listBackground(taskId),
  mark: (id, waiting) => terminals.markAwaited(id, waiting),
  wake: (sessionId, text, from) =>
    void agents
      .submit(sessionId, text, 'queue', [], undefined, false, from, true)
      .catch((error) => console.error('Command wake:', error)),
})
/** Whether a routine's run is under way in a session; the routine service, made below, answers. */
let inRoutineRun: (sessionId: string) => boolean = () => false
const agents = new AgentService(
  db,
  (sessionId, event, seq, revision) => {
    const routineRun = event.kind === 'state' && event.state === 'idle' && inRoutineRun(sessionId)
    send('agent:event', { sessionId, event, seq, revision, ...(routineRun ? { routineRun } : {}) })
    measuring.commands?.heard(sessionId, event)
    // Events during boot come before the chat apps exist.
    try {
      channels.heard(sessionId, event)
    } catch {}
    // A turn that ends makes room for a start waiting in line; events during boot come before the line exists.
    if (event.kind === 'state') {
      try {
        const session = agents.get(sessionId)
        if (!session.parentId) {
          if (['starting', 'running'].includes(event.state)) {
            threadIdleAt.delete(session.taskId)
            clearTimeout(idleReclaimTimers.get(session.taskId))
            idleReclaimTimers.delete(session.taskId)
          } else if (['idle', 'failed', 'stopped'].includes(event.state)) {
            if (!threadIdleAt.has(session.taskId)) threadIdleAt.set(session.taskId, Date.now())
            scheduleIdleReclaim(session.taskId)
          }
        }
      } catch {}
    }
    if (event.kind === 'state' && !['starting', 'running'].includes(event.state))
      queueMicrotask(() => {
        if (admissionReady) admission.pump()
      })
    if (event.kind === 'state')
      try {
        const session = agents.get(sessionId)
        if (!session.parentId) sweepDaemonsLater(session.taskId, event.state)
        // A thread that marked itself done in the turn that just ended closes its agent once the turn's tail is over.
        if (!session.parentId && event.state === 'idle' && workspace.getTask(session.taskId).doneAt)
          setTimeout(() => releaseDoneAgent(session.taskId), 5000).unref()
      } catch {}
    if (event.kind === 'state')
      queueMicrotask(() => {
        try {
          threads.stateChanged()
        } catch {}
        // Events during boot come before the session work exists.
        try {
          sessionWork.wake()
          threadWork.wake()
          handledChanged(agents.get(sessionId).taskId)
        } catch {}
      })
    // A helper's answer goes back to the thread that asked as soon as its turn ends. Events during boot come before
    // the thread service exists.
    if (event.kind === 'state' && ['idle', 'failed', 'stopped'].includes(event.state))
      queueMicrotask(() => {
        try {
          threads.settled(sessionId)
        } catch {}
      })
    // A stopped or failed chat (deletion stops it first) keeps no external MCP session or local server running.
    if (event.kind === 'state' && ['failed', 'stopped'].includes(event.state))
      void externalTools.closeSession(sessionId)
    ownServers.delete(sessionId)
    // Commands the turn said it waits on are held at its end (see CommandWakes); a stopped turn holds none.
    if (event.kind === 'state' && ['starting', 'running'].includes(event.state)) commandWakes.turnStarted(sessionId)
    // The commits a thread makes in the project's own checkout, so its report names them after the checkout moves on.
    if (event.kind === 'state' && ['starting', 'running', 'idle', 'failed', 'stopped'].includes(event.state))
      try {
        const session = agents.get(sessionId)
        if (!session.parentId)
          void (['starting', 'running'].includes(event.state) ? checkoutTurnStarted : checkoutTurnEnded)(
            workspace,
            session.taskId,
          )
        if (!session.parentId && event.state === 'idle') learning.countUse(sessionId)
      } catch {}
    if (event.kind === 'state' && ['failed', 'stopped'].includes(event.state)) commandWakes.release(sessionId)
    // A turn that ended gives back the room its heavy calls held, except for background commands still running.
    if (event.kind === 'state' && event.state === 'idle')
      commandQueue.turnEnded(
        sessionId,
        ({ agentId }) => !!agentId && agents.task(sessionId, agentId)?.status === 'running',
      )
    if (event.kind === 'state' && ['failed', 'stopped'].includes(event.state)) commandQueue.leave(sessionId)
    // A turn that ended or was stopped leaves no desktop app or browser open behind it.
    if (event.kind === 'state' && ['idle', 'failed', 'stopped'].includes(event.state))
      try {
        closeAppsSoon(agents.get(sessionId).taskId)
      } catch {}
    // A turn that waits for the person leaves the pages and screens it was using free for them.
    if (event.kind === 'question' || (event.kind === 'state' && event.state === 'needs-input'))
      try {
        const { taskId } = agents.get(sessionId)
        browserBroker.rest(taskId, sessionId)
        screens.rest(taskId, sessionId)
      } catch (error) {
        console.warn('[control] A page stays with its agent for a moment more:', error)
      }
    // A page the person was asked to act in is theirs until they answer, not only until they pause.
    if (event.kind === 'question' || event.kind === 'question-state' || event.kind === 'request-resolved')
      try {
        askedPages.observe(sessionId, event)
      } catch (error) {
        console.warn('[control] Could not keep a page for the person who was asked to act in it:', error)
      }
    if (event.kind === 'state' && ['idle', 'failed', 'stopped'].includes(event.state)) {
      browserAccessEpochs.set(sessionId, (browserAccessEpochs.get(sessionId) ?? 0) + 1)
      try {
        browserBroker.endRun(agents.get(sessionId).taskId, sessionId)
      } catch {}
      try {
        screens.endRun(agents.get(sessionId).taskId, sessionId)
      } catch {}
      try {
        recordings.endRun(agents.get(sessionId).taskId, sessionId)
      } catch {}
    }
    // A thread keeps its test device across turns; stopping it gives the device back.
    if (event.kind === 'state' && ['failed', 'stopped'].includes(event.state))
      try {
        const session = agents.get(sessionId)
        if (!session.parentId) void testDevices.releaseThread(session.taskId)
      } catch {}
    threadTitles?.observe(sessionId, event)
    if (event.kind === 'state')
      try {
        void threadCheckpoints.observe(agents.get(sessionId), event.state)
      } catch {}
    suggestions.service?.observe(sessionId, event)
    shellPushes?.observe(sessionId, event)
    queueMicrotask(() => {
      try {
        const session = agents.get(sessionId)
        // Only a state change can finish a thread, so the goal and helper lookups are skipped for every other event.
        const goal = event.kind === 'state' ? agents.getGoal(sessionId) : undefined
        const helpers =
          event.kind === 'state' ? (agents.helperSummaries(session.taskId).get(session.taskId)?.active ?? 0) : 0
        notices.observe(session, event, { goal, helpers, routineRun })
        mobilePush.observe(session, event, goal, helpers, routineRun)
        if (['state', 'permission', 'question', 'goal'].includes(event.kind)) mobileLiveActivities.observe()
      } catch {}
    })
  },
  fake?.fakeQuery ?? query,
  fake?.fakeCodex,
)
// A repository added to a project (cloned into its folder, or added by hand) is reached by threads already working
// there, so their pull request, review and checkout tools see it without starting a new thread.
workspace.repositoryAdded = (repo) => {
  for (const task of workspace.listTasks(repo.projectId)) agents.coverRepository(task.id, repo.root)
}
// Threads that were already open when one of their project's repositories was added catch up once at startup.
for (const project of workspace.listProjects())
  for (const repo of workspace.listRepositories(project.id)) workspace.repositoryAdded(repo)
// A `git push` an agent runs itself is followed from the checkout it ran in, as Source Control's push is; after it, or
// after a `gh pr` command, the checkout's pull request is read again and every client shows the change at once. A pull
// request the agent opened is followed by its thread, as one created in Source Control is.
const shellPushes = new ShellPushes((sessionId, change, command) => {
  const session = agents.get(sessionId)
  for (const binding of workspace.listBindings(session.taskId))
    if (!binding.folderOnly && ranIn(command, binding.cwd, session.cwd)) {
      if (change === 'push') {
        followPush(pullRequestWatches, session.taskId, binding.cwd, binding.repoId)
      }
      forgetPullRequestStatus(binding.cwd)
      send('forge:changed', { cwd: binding.cwd })
      if (change === 'opened') {
        void pullRequestStatus(binding.cwd)
          .then(({ pullRequest }) =>
            pullRequestWatches.watchCreated(session.taskId, binding.cwd, binding.repoId, pullRequest),
          )
          .catch((error: unknown) => console.error('Could not follow the opened pull request:', error))
      }
    }
})
const threadTitles = new ThreadTitles(
  db,
  workspace,
  agents,
  () => send('workspace:changed', {}),
  undefined,
  (session) => providerAdapter(session.provider).native?.titles === true,
)
threadTitles.automatic = () =>
  workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).autoTitles !== false
// Titles follow Title model: the thread's own model and login unless another is chosen in Models.
threadTitles.titleSettings = (thread) =>
  withWorkModel(
    thread,
    resolveWorkModel(workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).titleModel ?? null, {
      thread,
      models: workspace.getAppState<ModelPreferences | null>('model-preferences', null),
    }),
  )
agents.providerTitle = (sessionId, title) => void threadTitles.acceptProviderTitle(sessionId, title)
agents.onProviderTitle = agents.providerTitle
agents.onMcpChanged = (sessionId) => send('agent:mcp', { sessionId })
// Helpers on Claude Code take a parked process when one matches; the fake agent mode starts every helper cold.
if (!fake) agents.prewarm = (options) => prewarm({ options })
// Live Activities update while Ramu is closed through this host's own Apple key when it has one, else through Ramu Link
// with the host's Ramu account; signed out with no key, the phone updates them only while Ramu is open.
const ownApnsKey = !!liveActivityApnsConfig()
// The account service starts further down; a push asked for before it exists has no session yet.
const linkBearer = async () => {
  try {
    return await account.bearer()
  } catch {
    return null
  }
}
const mobileLiveActivities = new MobileLiveActivities(
  join(userData, 'mobile-live-activities.json'),
  () => devices.list(),
  // A chat's reply is read in the chat: only the work it starts, or a question it waits on, shows on the Lock Screen.
  () => {
    const quiet = (taskId: string) => isConversationThread(db, taskId)
    return { ...agents.counts(quiet), clocks: agents.workClocks(quiet) }
  },
  ownApnsKey ? createLiveActivitySender() : createLinkLiveActivitySender(() => linkBearer()),
  async () => ownApnsKey || !!(await linkBearer()),
)
if (fake) agents.helperHistory = async () => []
agents.markRestoredOnBoot()
const terminals = new TerminalService(
  (id, data, cursor) => send('term:data', { id, data, cursor }),
  (id, code) => {
    send('term:exit', { id, code })
    commandWakes.exited(id, code)
    commandQueue.terminalExited(id)
    queueMicrotask(() => {
      if (admissionReady) admission.pump()
    })
    // A command a thread waited on ended: if nothing picks the work up again, the Live Activity says it is done.
    mobileLiveActivities.observe()
  },
  (taskId) => send('term:changed', { taskId }),
  new SqliteBackgroundTerminalHistory(db),
)
setAcpTerminalService(terminals, { queue: commandQueue, kindOf: (asked) => recognition.kindOf(asked) })
// A chat's folder takes the chat's title once it has one; agents, terminals and every device follow it.
const chatFolders = new ChatFolderNames(db, workspace, {
  followAgents: (taskId, realFrom, move) => agents.followFolder(taskId, realFrom, move),
  commandsRunning: (taskId) => terminals.commandsRunning(taskId),
  followTerminals: (taskId, move) => terminals.followFolder(taskId, move.realFrom, move.realTo),
  moved: (taskId, move) => {
    dispatcher.releaseWatchers(taskId)
    send('workspace:changed', {})
    // Devices that watch the old folder (the phone's Explorer and file viewer, open files) read their folder again.
    send('fs:changed', { cwd: move.realFrom, path: '' })
    send('term:changed', { taskId })
  },
})
workspace.runningInRamuFolder = () => {
  const folder = ramuFolder()
  return terminals.runningIn([folder, ...(existsSync(folder) ? [realpathSync(folder)] : [])])
}
workspace.folderMade = () => send('workspace:changed', {})
workspace.titled = (taskId, kind) => {
  if (chatFolders.titled(taskId, kind)) threadWork.wake()
}
agents.commandWakes = commandWakes
agents.commandQueue = commandQueue
agents.heavyKind = (asked) => recognition.kindOf(asked)
const testDevices = new TestDevices(() => workspace.getAppState<boolean>('test-devices:enabled', false) === true, {
  projectName: (id) => workspace.listProjects().find((project) => project.id === id)?.name ?? null,
  projectOf: (taskId) => {
    try {
      const project = workspace.getTask(taskId).projectId
      return project && project !== NO_PROJECT ? project : null
    } catch {
      return null
    }
  },
  defaults: () => {
    const chosen = workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).testDevices
    return {
      ...(chosen?.iosModel ? { ios: chosen.iosModel } : {}),
      ...(chosen?.androidModel ? { android: chosen.androidModel } : {}),
    }
  },
  choices: () => {
    const chosen = workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).testDevices
    return { keepWarm: chosen?.keepWarm === true, maxRunning: chosen?.maxRunning ?? null, slim: chosen?.slim === true }
  },
  // A restarted or lost device reaches the thread's lead through its durable queue, so the agent relaunches the app.
  notify: (taskId, what, text) =>
    void (async () => {
      const session = agents.list(taskId).findLast((entry) => !entry.parentId && entry.state !== 'stopped')
      const branch = session ? await currentBranch(session.cwd).catch(() => null) : null
      if (session && branch)
        agents.enqueueBackground(
          session.id,
          text,
          { cwd: session.cwd, branch },
          ramuMessage(what === 'lost' ? 'The test device was given back' : 'The test device restarted'),
          true,
          'test-device',
        )
    })(),
  released: (taskId) => {
    recordings.endSource(taskId, 'device')
    testDeviceScreens.end(taskId)
    // A card asking the person to act on the device has nothing left to act on.
    for (const session of agents.list(taskId))
      if (!session.parentId)
        agents.endActions(session.id, 'The test device was closed.', (place) => place.kind === 'device')
  },
})
testDevices.start()
const testDevicesInUse = 'A thread is using a test device. Update once every device is given back.'
const simlockUpdates = new SimlockUpdates({
  read: () => workspace.getAppState('test-devices:updates', {}),
  write: (saved) => workspace.setAppState('test-devices:updates', saved),
  automatic: () => workspace.getAppState<boolean>('test-devices:autoUpdate', true) !== false,
  checks: () => appPreferences().providerUpdateChecks,
  waits: () => appPreferences().updateWait !== false,
  busy: async () => (testDevices.inUse ? testDevicesInUse : null),
  changed: () => testDevices.statusChanged(),
  simlock: testDevices.host,
  enabled: () => workspace.getAppState<boolean>('test-devices:enabled', false) === true,
  inUse: () => testDevices.inUse,
})
simlockUpdates.start()
const refreshTestPlatforms = () =>
  void testDevices.readyPlatforms().then(
    (platforms) => (resources.testDevices = platforms),
    () => {},
  )
setTimeout(refreshTestPlatforms, 5000).unref?.()
setInterval(refreshTestPlatforms, 10 * 60_000).unref?.()
const readPool = new ReadPool(join(userData, 'ramu.db'), {
  log: (message) => console.error(`Read workers: ${message}`),
})
agents.useReadPool(readPool)
const terminalCall = terminalCalls({
  threads: () => threads,
  agentThread: (caller) => agentThreadOf(caller, { roots: threadRoots, taskOf: sessionTask }),
  replyPermission: (sessionId, requestId, allow) =>
    Promise.resolve(dispatcher.invoke('agent.replyPermission', [sessionId, requestId, allow])),
})
/** The thread a session belongs to, read by itself: the full agent list reads every session's history. */
const sessionTask = (sessionId: string) =>
  (
    db.prepare('SELECT task_id AS taskId FROM agent_sessions WHERE id = ?').get(sessionId) as
      { taskId: string } | undefined
  )?.taskId ?? null
/** Everything still running that this service started and a thread owns: agents, terminals, commands and test devices. */
const threadRoots = (): ProcessRoot[] => {
  return [
    ...terminals.processes().map(({ pid, taskId, id, kind, name }) => ({ pid, taskId, item: { kind, id, name } })),
    ...testDevices
      .processes()
      .map(({ pid, taskId, id, name }) => ({ pid, taskId, item: { kind: 'device' as const, id, name } })),
    ...[...processRoots()].flatMap(([pid, sessionId]) => {
      // One at a time: the full agent list reads every session's history. A session that is gone owns nothing.
      let session: AgentSessionInfo
      try {
        session = agents.get(sessionId)
      } catch {
        return []
      }
      return [
        {
          pid,
          taskId: session.taskId,
          item: {
            kind: 'agent' as const,
            id: sessionId,
            name: session.title || session.provider,
            provider: session.provider,
          },
        },
      ]
    }),
  ]
}
const servers = new ServerService(threadRoots)
// Containers are told apart by the worktree they were started from; a project's own checkout is the person's.
servers.worktrees = () => workspace.threadWorktrees()
// A leftover names the session that started it; the session's thread is read from the host's records, which outlive
// this service's memory of what it started.
servers.taskOf = sessionTask
/**
 * Whether a command of the thread still runs: one Ramu runs, or one in the background of a provider's own process, as
 * sub-agents are. What it started, and the agent whose process it lives in, are then in use however quiet they look.
 */
const commandRuns = (taskId: string) =>
  terminals.listBackground(taskId).some(({ state }) => state === 'running' || state === 'stopping') ||
  agents.list(taskId).some((session) => agents.hasRunningTasks(session.id))
servers.commandRuns = commandRuns
/** Threads whose turn just ended, whose leftover apps and browsers are closed together a moment later. */
const closingApps = new Set<string>()
let closingAppsTimer: ReturnType<typeof setTimeout> | undefined
const closeAppsSoon = (taskId: string) => {
  closingApps.add(taskId)
  // One read of the process table for every turn that ended in these few seconds.
  closingAppsTimer ??= setTimeout(() => {
    closingAppsTimer = undefined
    const taskIds = [...closingApps]
    closingApps.clear()
    void (async () => {
      for (const id of taskIds) {
        // A thread working again, or still running a background command, may be using what it opened.
        const busy =
          agents.list(id).some((session) => ['starting', 'running'].includes(session.state)) || commandRuns(id)
        if (!busy) await servers.closeApps(id).catch(() => 0)
      }
    })()
  }, 5000)
  closingAppsTimer.unref?.()
}
// Only agents resting between turns with nothing waiting on them: stopping pauses a goal and holds the queue, so a
// thread whose goal carries on or that has messages queued keeps its agent, and so does one whose agent still runs
// something in the background, which would end with it. The check may be a minute old.
const stopIdleAgents = async (taskIds: string[]): Promise<IdleStop> => {
  const result = await stopRestingAgents(
    {
      sessions: () => agents.all(),
      keeps: (session) =>
        agents.hasRunningTasks(session.id) ||
        goalContinues(agents.getGoal(session.id)) ||
        agents.queued(session.id).length > 0 ||
        agents.queuePaused(session.id) ||
        admission.waiting(session.taskId),
      stop: (id) => agents.stopAndWait(id),
    },
    taskIds,
  )
  for (const taskId of taskIds) await servers.stopDaemons(taskId).catch(() => null)
  return result
}
/** The threads whose commands stand still while memory is short, for Resources. */
const pausedThreads = () =>
  [...new Set((pauser?.all() ?? []).map((entry) => entry.taskId))].flatMap((taskId) => {
    const hold = pauser!.holdOf(taskId)
    if (!hold) return []
    let title = 'Thread'
    try {
      title = workspace.getTask(taskId).title
    } catch {
      // A thread deleted while its command stood still keeps its line until the command is gone.
    }
    return [{ taskId, title, commands: hold.commands, why: hold.why, ...(hold.names ? { names: hold.names } : {}) }]
  })
/** How long ago a thread last moved, in milliseconds; 0 for one that is gone. */
const threadIdleFor = (taskId: string): number => {
  try {
    return Date.now() - workspace.getTask(taskId).lastActiveAt
  } catch {
    return 0
  }
}
const resources: ResourceService = new ResourceService({
  roots: threadRoots,
  waits: (): HostWaits => {
    return {
      running: runningWork(),
      ...(pausedThreads().length ? { paused: pausedThreads() } : {}),
      unheld: [
        ...new Set(
          agents
            .all()
            .filter(
              (session) =>
                !session.parentId &&
                ['starting', 'running'].includes(session.state) &&
                !commandsHeld(session.provider, session.settings.access),
            )
            .map((session) => providerName(session.provider)),
        ),
      ],
      waiting: admission.queued().flatMap((taskId) => {
        const wait = admission.waitOf(taskId)
        if (!wait) return []
        try {
          return [
            {
              taskId,
              title: workspace.getTask(taskId).title,
              position: wait.position,
              why: wait.why,
              ...(wait.disk ? { disk: wait.disk } : {}),
              since: wait.since,
            },
          ]
        } catch {
          return []
        }
      }),
    }
  },
  idleThreads: (): Set<string> => {
    const sessions = agents.all()
    // A thread waiting for room is about to work, and one whose queue is held is paused, not idle.
    const busy = new Set(
      sessions
        .filter(
          ({ id, state, taskId }) =>
            ['starting', 'running', 'needs-input'].includes(state) ||
            admission.waiting(taskId) ||
            agents.queuePaused(id),
        )
        .map(({ taskId }) => taskId),
    )
    return new Set(sessions.map(({ taskId }) => taskId).filter((taskId) => !busy.has(taskId)))
  },
  idleFor: (taskId) => threadIdleFor(taskId),
  stopAgents: async (taskIds) => (await stopIdleAgents(taskIds)).stopped,
  // A long-idle thread's dev server or bundler keeps a saturated processor busy for everyone; its agent may start it
  // again. A person's own terminals are never touched.
  stopServers: async (taskIds) => {
    for (const taskId of taskIds)
      for (const command of terminals.listBackground(taskId))
        if ((command.state === 'running' || command.state === 'stopping') && longRunningCommand(command.command))
          terminals.stopBackground(taskId, command.id)
  },
})
/** The threads whose own agent works now. */
const workingThreads = () => threadsAtWork(agents.atWork(), (taskId) => isConversationThread(db, taskId))
/**
 * When `taskId` became idle, stopped or waiting on a usage limit, or null while it is actively working (or waiting on
 * its own background checks). Used so abandoned Electron apps, heavy commands and dev servers stop blocking the host
 * after a short grace period.
 */
const threadIdleSince = (taskId: string): number | null => {
  const sessions = agents.list(taskId)
  if (sessions.some((session) => ['starting', 'running'].includes(session.state))) return null
  const main = sessions.filter((session) => !session.parentId).at(-1)
  let task: ReturnType<Workspace['getTask']>
  try {
    task = workspace.getTask(taskId)
  } catch {
    return 0
  }
  const goal = main ? agents.goalOf(main.id) : null
  const limitWaiting = task.waitingUntil != null || goal?.pausedBy === 'provider-limit'
  const stoppedOrFailed = !main || main.state === 'stopped' || main.state === 'failed'
  // A thread resting specifically while its background checks run (CommandWakes) is still active unless stopped/limited.
  if (
    !limitWaiting &&
    !stoppedOrFailed &&
    terminals.listBackground(taskId).some((command) => command.state === 'running' && command.agentWaiting)
  )
    return null
  return threadIdleAt.get(taskId) ?? task.lastActiveAt
}
commandQueue.setIdlePolicy({
  idleSince: threadIdleSince,
  graceMs: IDLE_HOLD_GRACE_MS,
  onIdleRelease: ({ taskId, app, terminalId }) => {
    // An idle, stopped or limit-reached thread's abandoned Electron/browser terminal holds ~1 GB and blocks app lanes.
    if (app && terminalId) {
      try {
        terminals.stopBackground(taskId, terminalId)
      } catch {
        // Already stopped or exited.
      }
    }
  },
})
const activeBackgroundServers = () => {
  const now = Date.now()
  return terminals.liveBackgroundByTask().filter((entry) => {
    if (!longRunningCommand(entry.command) || heavyCommand(entry.command)) return false
    const idleAt = threadIdleSince(entry.taskId)
    return idleAt === null || now - idleAt < IDLE_HOLD_GRACE_MS
  })
}
/** What runs on this host now, for Resources. */
const runningWork = (): RunningWork => {
  const working = workingThreads()
  const helpers = working.filter((taskId) => isHelperThread(db, taskId)).length
  return {
    agents: working.length - helpers,
    subagents: helpers + agents.runningSubagents().length,
    devices: new Set(testDevices.processes().map((device) => device.id)).size,
    heavyCommands: commandQueue.runningCount(),
    // Heavy ones are already counted by the queue.
    servers: activeBackgroundServers().length,
  }
}
/** Removes a worktree whose changes are already kept in Git, keeping its branch and the commits on it. */
const removeKeptWorktree = (repoRoot: string, cwd: string) => workspace.removeCheckout(repoRoot, cwd, true)
const removeCleanWorktree = (root: string, cwd: string) => workspace.removeCheckout(root, cwd)
/** Removes a thread's own worktrees, and moves its agent to read the project's checkout; false when they stay. */
const releaseThreadWorktrees = async (taskId: string, force: boolean) => {
  if (!(await workspace.releaseWorktrees(taskId, force ? removeKeptWorktree : removeCleanWorktree, force))) return false
  // Its worktree is gone, so its agent reads the project's checkout from now on.
  for (const session of agents.list(taskId))
    if (!session.parentId)
      await agents
        .relocate(session.id, workspace.agentScope(taskId), 'Its worktree was removed to free up space')
        .catch((error: unknown) => console.error('Moving a thread whose worktree was removed:', error))
  send('workspace:changed', {})
  return true
}
const cleanupPreferences = () => ({
  ...DEFAULT_APP_PREFERENCES,
  ...workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}),
})
const keptThreads = () => new Set(workspace.getAppState<{ kept?: string[] }>('thread-cleanup', {}).kept)
const threadBusy = (taskId: string) =>
  agents
    .list(taskId)
    .some((session) => ['starting', 'running', 'needs-input'].includes(session.state) || admission.waiting(taskId)) ||
  removalCommands(terminals.listBackground(taskId)).length > 0
workspace.trash.keepDays = () => cleanupPreferences().trashDays
// A test or development copy, which has a Ramu folder of its own, leaves the person's Trash alone.
if (!process.env.RAMU_FOLDER) workspace.trash.system = systemTrash()
/** Which thread made a worktree, once looked up: a transcript of the past does not change. */
const knownMakers = new Map<string, string | null>()
const openThreadsNow = () =>
  workspace
    .listTasks()
    .filter((task) => task.status !== 'archived' && task.doneAt == null)
    .map((task) => ({ taskId: task.id, title: task.title }))
/** What Ramu holds on this host's disks, measured in the background, and Free up space. */
const storage = new StorageService({
  userData,
  worktreesRoot: root,
  worktreeRoots: () => workspace.worktreeRoots(),
  repositories: () =>
    workspace
      .listProjects()
      .flatMap((project) => workspace.listRepositories(project.id).map((repository) => repository.root)),
  worktreeMakers: (folders) => worktreeMakers(db, folders, knownMakers),
  worktreeUses: (paths) => worktreeUses(db, paths, openThreadsNow(), Date.now()),
  trashRoot: join(ramuFolder(), '.trash'),
  unlinkedFolders: () => workspace.unlinkedFolders(),
  trashUnlinked: (folders) => workspace.trashUnlinked(folders),
  otherCaches: () => workspace.landerRoots(),
  threads: () => {
    const tasks = workspace.listTasks()
    const projects = new Map(workspace.listProjects().map((project) => [project.id, project.name]))
    const kept = keptThreads()
    return tasks.flatMap((task) => {
      if (!task.workspaceId) return []
      const worktrees = workspace
        .listBindings(task.id)
        .filter((binding) => binding.mode === 'worktree')
        .map((binding) => ({ cwd: binding.cwd }))
      if (!worktrees.length) return []
      return [
        {
          taskId: task.id,
          title: task.title,
          projectId: task.projectId,
          projectName: projects.get(task.projectId) ?? '',
          archived: task.status === 'archived',
          done: task.doneAt != null,
          busy: threadBusy(task.id),
          shared: tasks.some((other) => other.id !== task.id && other.workspaceId === task.workspaceId),
          lastActiveAt: task.lastActiveAt,
          pinned: task.pinnedAt !== null,
          kept: kept.has(task.id),
          pullRequestOpen: pullRequestIndex.forTask(task)?.state === 'open',
          worktrees,
        },
      ]
    })
  },
  releaseWorktrees: releaseThreadWorktrees,
  worktreeClaim: (cwd) => workspace.worktreeClaim(cwd),
  scratchpadClaim: (name) => workspace.scratchpadClaim(name),
  scratchpadRoot: workspace.scratchpads.root,
  scratchpadThreads: () => {
    const projects = new Map(workspace.listProjects().map((project) => [project.id, project.name]))
    const kept = keptThreads()
    return new Map(
      workspace.listTasks().map((task) => [
        task.id,
        {
          title: task.title,
          projectId: task.projectId,
          projectName: projects.get(task.projectId) ?? '',
          state:
            task.status === 'archived'
              ? ('archived' as const)
              : pullRequestIndex.forTask(task)?.state === 'open'
                ? ('active' as const)
                : task.doneAt != null
                  ? ('done' as const)
                  : ('active' as const),
          busy: threadBusy(task.id),
          held: task.pinnedAt !== null || kept.has(task.id),
          lastActiveAt: task.lastActiveAt,
        },
      ]),
    )
  },
  scratchpadInUse: (taskId) => {
    const path = workspace.scratchpads.pathOf(taskId)
    return terminals
      .listBackground(taskId)
      .some((command) => (command.state === 'running' || command.state === 'stopping') && usesScratchpad(command, path))
  },
  removeScratchpad: (taskId) => workspace.scratchpads.remove(taskId),
  scratchpadUses: () => scratchpadUses(db, workspace.scratchpads.root, openThreadsNow(), Date.now()),
  emptyTrash: () => workspace.trash.sweep(Date.now() + 10 * 365 * 86_400_000, 1),
  limits: () => {
    const { worktreeCleanupDays, cacheCleanupHours, appFilesCleanupDays, mediaCleanupDays } = cleanupPreferences()
    return {
      worktreeDays: worktreeCleanupDays,
      cacheHours: cacheCleanupHours,
      appFilesDays: appFilesCleanupDays,
      mediaDays: mediaCleanupDays,
    }
  },
  attachmentsInUse: () => {
    const kept = keptThreads()
    const shown = workspace
      .listTasks()
      .filter(
        (task) =>
          (task.status !== 'archived' && task.doneAt == null) ||
          task.pinnedAt !== null ||
          kept.has(task.id) ||
          threadBusy(task.id),
      )
    return attachmentsInUse(
      db,
      shown.map((task) => task.id),
    )
  },
  changed: () => send('workspace:changed', {}),
})
resources.lowDisk = () => storage.lowDisk()
/** Turns nobody started just now wait here while the host is short of memory, processor or disk. */
const admission: AdmissionQueue = new AdmissionQueue(
  {
    room: roomWatch,
    folderOf: folderOfThread,
    makeRoom: () => void resources.makeRoom(),
    working: workingThreads,
  },
  holdsMoved,
)
commandQueue.setSlotFreed(() =>
  queueMicrotask(() => {
    if (admissionReady) admission.pump()
  }),
)
agents.admission = admission
/** Which subagents and helpers may start: the person's setting, and one at a time per thread while something is short. */
const subagentGate = new SubagentGate({
  mode: () => workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).subagents ?? 'auto',
  asked: (sessionId) => agents.askedForSubagents(sessionId),
  native: (taskId) => agents.runningSubagents().filter((agent) => agent.taskId === taskId),
  helpers: (taskId) => helpersAtWork(db, agents, taskId).length,
  lowMemory: () => resources.pressure()?.memory === true,
  planUsed: (settings) =>
    peakFor(
      ownReadings(
        agents.usage?.all?.() ?? [],
        settings,
        workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).providerBinaries,
      ),
      settings.provider,
      settings.model,
    )?.usedPercent ?? null,
  busy: () => !!roomWatch.short(),
  held: (sessionId, why) => agents.subagentHeld(sessionId, why),
})
agents.subagents = subagentGate
agents.subagentFreed = () =>
  queueMicrotask(() => {
    if (admissionReady) admission.pump()
  })
// Under load, the threads nobody has on screen write their streamed replies to disk less often.
eventWrites(db).offScreen = {
  busy: () => admission.heavyLoad(),
  onScreen: (sessionId) => mobilePush.onScreen(sessionId),
}
// When several threads' streams have more queued than one slice, a thread on some device's screen goes first.
streamTurns.onScreen = (sessionId) => mobilePush.onScreen(sessionId)
/**
 * While memory stays short although starts wait and idle agents were stopped, the heavy commands of the least important
 * threads stand still until some is free. Windows has no way to suspend a process tree from here.
 */
const pauser: PressurePauser | null =
  process.platform === 'win32'
    ? null
    : new PressurePauser({
        short: () => resources.memoryCritical(),
        work: async () => {
          const holding = commandQueue.runningTasks()
          if (!holding.size) return []
          const roots = threadRoots().filter((root) => holding.has(root.taskId))
          const [rows, programs] = await Promise.all([readProcesses(), readPrograms()])
          // A command that was only found to be heavy while it ran was never asked to wait, and is not paused either.
          const found = measuring.commands?.found() ?? new Set<number>()
          const works = commandTrees(rows, roots, (pid) => programs.get(pid)).filter(
            (work) => !work.pids.some((pid) => found.has(pid)),
          )
          return works.map((work) => ({
            ...work,
            // The person's own turn, or a thread they are looking at, is never paused.
            priority: agents.list(work.taskId).some((session) => mobilePush.onScreen(session.id))
              ? ('person' as const)
              : (admission.classOf(work.taskId) ?? ('person' as const)),
          }))
        },
        signal: (pid, signal) => {
          try {
            return process.kill(pid, signal)
          } catch {
            return false
          }
        },
        commands: (taskId) => commandQueue.commandsOf(taskId),
        changed: () => {
          agents.holdsChanged()
          send('workspace:changed', {})
        },
      })
if (pauser)
  void resumeLeftSuspended((owner) => !!sessionTask(owner)).catch((error: unknown) =>
    console.error('Resuming commands an earlier run left suspended:', error),
  )
measuring.commands = new CommandWatch({
  queue: commandQueue,
  recognition,
  size: { cores: availableParallelism(), totalBytes: totalmem() },
  processes: processReader(),
  roots: threadRoots,
  terminals: () => terminals.liveBackgroundByTask(),
  folderOf: (taskId, sessionId) => {
    try {
      return sessionId ? agents.get(sessionId).cwd : (agents.list(taskId).at(-1)?.cwd ?? null)
    } catch {
      return null
    }
  },
  taskOf: sessionTask,
  suspended: () => new Set((pauser?.all() ?? []).flatMap((entry) => entry.pids)),
})
measuring.commands.start()
admissionReady = true
computer.waitingChanged = holdsMoved
resources.checked = () => {
  commandQueue.reclaimIdle()
  commandQueue.pump()
  admission.pump()
  void pauser?.check().catch((error: unknown) => console.error('Pausing commands under pressure:', error))
  hostBrowser.setLowMemory(resources.pressure()?.memory === true)
  // A thread on some device's screen keeps its agent: the person may be about to write.
  agents.closeRested(
    (session) =>
      threadIdleFor(session.taskId) >= CLOSE_RESTED_MS &&
      !mobilePush.onScreen(session.id) &&
      !admission.waiting(session.taskId),
  )
}
resources.start()
roomWatch.start()
storage.start()
// Cut tool outputs of threads idle for a week; a deleted thread's go with it.
setTimeout(() => toolOutputFiles().prune(), 60_000).unref()
const notices = new NeedsYouNotices(
  (items) => send('notices:changed', items),
  (taskId) => {
    try {
      return workspace.getTask(taskId).title
    } catch {
      return 'Thread'
    }
  },
  (ids) => {
    mobilePush.settleNotices(ids)
    // A notice read or cleared is a result someone looked at, which keeps its routine from pausing as unread.
    for (const id of ids) {
      if (id === ACCESS_NOTICE) workspace.setAppState(ACCESS_NOTICE, 'read')
      else if (id.startsWith('agent:')) routines.openedSession(id.slice('agent:'.length))
      else if (id.startsWith('reminder:')) routines.opened(id.slice('reminder:'.length))
    }
  },
  (taskId) => mobilePush.forgetTask(taskId),
  (taskId) => reportsToChat(taskId),
)
const diagnostics = new LocalDiagnostics(workspace)
process.on('uncaughtExceptionMonitor', (error) => diagnostics.record('service-crash', error))
const RUNNING_STATES = new Set(['starting', 'running', 'needs-input'])
const threadTitleOf = (taskId: string) => {
  try {
    return workspace.getTask(taskId).title
  } catch {
    return undefined
  }
}
limitLog(join(userData, 'background.log'))
const problems = new ProblemLog({
  dir: join(userData, 'problems'),
  logPath: join(userData, 'background.log'),
  versions: () => ({
    server: serviceVersion,
    serverBuild: serviceBuild,
    platform: process.platform,
    arch: process.arch,
  }),
  threadTitle: threadTitleOf,
  // Each reader runs when a report is made, long after every service here has started.
  readers: {
    resources: () => resourceTools.diagnostic(),
    disk: async () => {
      const snapshot = await storage.snapshot()
      return {
        disks: describeDisks(snapshot),
        measuredAt: snapshot.measuredAt ? new Date(snapshot.measuredAt).toISOString() : null,
        biggest: snapshot.items.slice(0, 20).map((item) => ({
          kind: item.category,
          label: item.label,
          size: memorySize(item.bytes),
          ...(item.taskId ? { threadId: item.taskId } : {}),
        })),
      }
    },
    thread: (taskId) => {
      const task = workspace.getTask(taskId)
      const sessions = agents.list(taskId)
      const main = sessions.find((session) => !session.parentId) ?? sessions[0]
      // The transcript's end only: a long thread's whole transcript is read synchronously and would stall the service.
      const tail = main ? agents.tail(main.id, 200, 400_000).events : []
      const lastPrompt = tail.findLastIndex((row) => row.event.kind === 'user')
      return {
        task,
        sessions: sessions.map((session) => ({
          id: session.id,
          state: session.state,
          provider: session.provider,
          model: session.settings.model,
          ...(session.parentId ? { parentId: session.parentId } : {}),
          createdAt: new Date(session.createdAt).toISOString(),
        })),
        goal: main ? agents.getGoal(main.id) : null,
        lastTurn: (lastPrompt >= 0 ? tail.slice(lastPrompt) : tail).slice(-80),
      }
    },
    runningThreads: () =>
      agents
        .all()
        .filter((session) => RUNNING_STATES.has(session.state))
        .map((session) => ({
          threadId: session.taskId,
          title: threadTitleOf(session.taskId),
          state: session.state,
          provider: session.provider,
          ...(session.parentId ? { helper: true } : {}),
        })),
    queuedCommands: () => ({
      running: commandQueue.runningCommands(),
      waiting: commandQueue.waiting(),
    }),
  },
})
problems.watchConsole()
process.on('uncaughtExceptionMonitor', (error) => problems.serviceCrash(error))
// One forgotten promise must not end every running agent, so it is recorded like a crash while the service carries on.
process.on('unhandledRejection', (error) => {
  console.error('Unhandled rejection:', error)
  diagnostics.record('service-crash', error)
  problems.serviceCrash(error)
})
const telemetry = new TelemetryService({
  getAppState: (key, fallback) => workspace.getAppState(key, fallback),
  setAppState: (key, value) => workspace.setAppState(key, value),
  preferences: () => ({
    ...DEFAULT_APP_PREFERENCES,
    ...workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}),
  }),
  apiKey: telemetryKey(process.env.RAMU_POSTHOG_KEY),
  version: serviceVersion,
})
telemetry.start()
const routines = new RoutineService(db, workspace, agents, changed, (run) => {
  // Listed for the desktop, which announces it from there; the phone is pushed to.
  notices.raise({
    id: failedStartNotice(run.routineId),
    toldAs: failedStartId(run.id),
    taskId: '',
    sessionId: '',
    routineId: run.routineId,
    kind: 'reminder',
    title: routines.find(run.routineId)?.name ?? 'Routine',
    body: 'A run could not start.',
    at: Date.now(),
  })
  void mobilePush.deliverRoutineFailure(run.id, failedStartNotice(run.routineId)).catch(() => {})
})
inRoutineRun = (sessionId) => routines.running(sessionId)
routines.runEnded = ({ runId, routineId, sessionId, outcome, reminded }) => {
  const failedStart = failedStartNotice(routineId)
  if (notices.list().some((notice) => notice.id === failedStart)) notices.dismiss(failedStart)
  const session = agents.get(sessionId)
  // A turn that failed was already told by its thread; a check that never passed leaves the thread idle.
  if (outcome === 'failed' && session.state === 'failed') return
  // Told once: by the routine's own message at its time, or in the chat app where the run answers.
  const told = (outcome === 'done' && reminded) || !!mobilePush.originOf(sessionId, outcome)
  notices.runEnded(session, outcome, told ? undefined : runId)
  if (!told) void mobilePush.deliverRunEnd(session, runId, outcome).catch(() => {})
}
routines.identityOf = (projectId) => identities.forProject(projectId)?.id ?? null
// A reminder is a notice in Needs you and a push to the phone, written by the host with no model call.
routines.remind = (routine, { occurrence, headsUp }) => {
  const message = routine.message ?? routine.name
  const body = headsUp
    ? `${message} (${new Date(occurrence).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })})`
    : message
  notices.raise({
    id: `reminder:${routine.id}`,
    taskId: routine.targetTaskId ?? routine.sourceTaskId ?? '',
    sessionId: '',
    routineId: routine.id,
    kind: 'reminder',
    title: routine.name,
    body,
    at: Date.now(),
  })
  // The time the person set: a reminder keeps it through quiet hours, and each occurrence (or heads-up) is one event.
  void mobilePush
    .deliverReminder({
      id: `reminder:${routine.id}:${occurrence}${headsUp ? `:${headsUp}` : ''}`,
      title: routine.name,
      body,
      at: occurrence - (headsUp ?? 0) * 60_000,
    })
    .catch(() => {})
}
// A wait that ended is a reminder in Needs you with nothing to finish or snooze: the routine is gone, so it only opens
// the thread that asked.
routines.waitEnded = (routine, { day }) => {
  const body = day ? `Not by ${day}` : (routine.message ?? 'It happened')
  notices.raise({
    id: `wait:${routine.id}`,
    taskId: routine.targetTaskId ?? routine.sourceTaskId ?? '',
    sessionId: '',
    kind: 'reminder',
    title: routine.name,
    body,
    at: Date.now(),
  })
  void mobilePush
    .deliverReminder({ id: `wait:${routine.id}`, key: `wait:${routine.id}`, title: routine.name, body })
    .catch(() => {})
}
routines.unreadPaused = (routine) =>
  notices.raise({
    id: `routine-paused:${routine.id}`,
    taskId: '',
    sessionId: '',
    routineId: routine.id,
    kind: 'reminder',
    title: routine.name,
    body: routine.pausedReason ?? 'Paused',
    at: Date.now(),
  })
routines.targetLost = (routine) =>
  notices.raise({
    id: `routine-paused:${routine.id}`,
    taskId: '',
    sessionId: '',
    routineId: routine.id,
    kind: 'reminder',
    title: routine.name,
    body: routine.pausedReason ?? 'Paused',
    at: Date.now(),
  })
// A routine's limit reads its threads' turns at API prices, and its share of the plan from the login's weekly window.
routines.meter = {
  usd: (sessions, since) => {
    const signals = agents.modelSignals?.() ?? {}
    return agents.costRows(since, sessions).reduce((sum, row) => {
      const price = row.model ? (signals[signalKey(row.model)]?.price ?? null) : null
      return sum + ((price ? tokenCost(row, price) : row.reportedUsd) ?? 0)
    }, 0)
  },
  billed: (provider, accountId) => agents.apiKeyLogins?.().has(`${provider}:${accountId ?? 'default'}`) ?? false,
  planPercent: (provider, accountId) => {
    const readings = (agents.usage?.all?.() ?? []).filter(
      (reading) =>
        reading.provider === provider &&
        (reading.accountId ?? 'default') === (accountId ?? 'default') &&
        reading.window === 'weekly' &&
        !reading.scope &&
        reading.source !== 'notice',
    )
    return readings.length ? Math.max(...readings.map((reading) => reading.usedPercent)) : null
  },
}
routines.limitReached = (routine) =>
  notices.raise({
    id: `routine-limit:${routine.id}`,
    taskId: '',
    sessionId: '',
    routineId: routine.id,
    kind: 'reminder',
    title: routine.name,
    body: routine.pausedReason ?? 'Paused at its monthly limit',
    at: Date.now(),
  })
const webhooks = new WebhookReceiver(routines)
// Where a sender can reach this host: every address the listener serves.
routines.webhookBases = () =>
  [
    ...publicCandidates(),
    ...(network.enabled ? candidateUrls(network.host, network.port, Boolean(config.tls)) : []),
  ].map((candidate) => ({ url: candidate.url, via: candidate.interface }))
const pullRequestWatches = new PullRequestWatchService(db, workspace, agents, changed)
// One push sends GitHub's events in a burst (the push, each check, each status); they are read again once per burst.
const liveRoots = new Set<string>()
let liveFlush: ReturnType<typeof setTimeout> | undefined
const liveChanged = (root: string) => {
  liveRoots.add(root)
  liveFlush ??= setTimeout(() => {
    liveFlush = undefined
    const roots = [...liveRoots]
    liveRoots.clear()
    // Every checkout of the repository (its worktrees too) may show one of its pull requests.
    forgetPullRequestStatus()
    for (const root of roots) send('forge:changed', { cwd: root })
    // Everything that otherwise polls pull requests and checks looks now: watches, new-item routines and the list.
    void pullRequestWatches.pollNow(roots).catch(console.error)
    void forgeTriggers.pollNow(roots).catch(console.error)
    void pullRequestIndex.repositoriesChanged(roots).catch(console.error)
  }, 1_500)
  liveFlush.unref?.()
}
// The Ramu GitHub App's events arrive through Ramu Link on one socket; the live updates below decide what it watches.
const githubAppEvents: GithubAppEvents = new GithubAppEvents({
  relay: () => network.tunnel?.relay ?? LINK_URL,
  // Read when it connects, after start-up has set the account service up.
  bearer: () => account.bearer(),
  watched: () => livePullRequests.watched(),
  stateChanged: () => {
    // Off is what a sync or shutdown asked for; syncing again would only reconnect it.
    if (githubAppEvents.state() !== 'off') void livePullRequests.sync().catch(console.error)
    send('forge:changed', { cwd: '' })
  },
  changed: (repo) => livePullRequests.appEvent(repo),
  resync: () => livePullRequests.appReconnected(),
})
const livePullRequests: LivePullRequests = new LivePullRequests({
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
  repositories: () =>
    workspace
      .listProjects()
      .flatMap((project) =>
        workspace.listRepositories(project.id).map((repo) => ({ name: repo.name, root: repo.root })),
      ),
  githubRepository: async (root) => {
    const remote = await forgeRemoteOf(root)
    return remote && (await kindOfOrigin(remote.origin)) === 'github' ? remote : null
  },
  publicUrl: () => publicCandidates()[0]?.url ?? null,
  create: createRepoHook,
  update: updateRepoHook,
  remove: deleteRepoHook,
  readToken: githubReadToken,
  app: githubAppEvents,
  changed: liveChanged,
  // The settings list reads its status through the forge reads, which this refreshes on screen.
  statusChanged: () => send('forge:changed', { cwd: '' }),
})
// Thread rows show their pull request, so a change there refreshes the thread lists.
const pullRequestIndex = new PullRequestIndex(workspace, agents, threadRowsChanged, join(userData, 'forge-stand-ins'))
const lifecycleFacts = new LifecycleFactsService({
  workspace,
  agents,
  pullRequest: (cwd) => pullRequestStatus(cwd),
  mergedPullRequests: (taskId, repoId) => pullRequestIndex.mergedOf(taskId, repoId),
  changed: () => send('workspace:changed', {}),
})
const pullRequestAlerts = new PullRequestAlerts({
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
  raise: (notice) => notices.raise(notice),
  notify: (alert) => void mobilePush.deliverAlert(alert).catch(() => {}),
  clear: (id) => notices.dismiss(id),
})
pullRequestIndex.onList = (repoId, list) => pullRequestAlerts.observe(repoId, list)
// New issue and pull request routines read GitHub through the same accounts as everything else; the pull request
// list already knows who the person is there, so asking GitHub again is only for repositories it has not read.
const forgeTriggers = new ForgeTriggers(routines, {
  repositories: (projectId) => githubCheckouts(workspace, projectId),
  opened: (repo, event) => listOpened(repo.root, repo.slug, event === 'issue-opened' ? 'issues' : 'pulls'),
  viewer: async (repo) => pullRequestIndex.viewer(repo.repoId) ?? viewerLogin(repo.root),
})
// "Check failed" routines read CI through the same adapters pull request checks use, and wait while the host is under pressure.
const checkTriggers = new CheckTriggers(routines, {
  repositories: (projectId) => projectCheckRepositories(workspace, projectId),
  defaultBranch: async (repo) => (await commitBranchInfo(repo.root)).defaultBranch,
  myBranches: async (repo) => {
    const list = await listForgePullRequests(repo.root, { includeClosed: false })
    const me = list.viewer?.toLowerCase()
    if (!me) return []
    return list.pullRequests
      .filter((pr) => pr.state === 'open' && !pr.fork && pr.author?.toLowerCase() === me)
      .map((pr) => pr.headBranch)
  },
  runs: (repo, branch) => branchCiRuns(repo.root, branch),
  logs: (repo, run) => ciRunLogs(repo.root, run),
  busy: () => admission.heavyLoad(),
})
const pullRequestDrafts = new PullRequestDrafts(workspace, agents, threadRowsChanged, (repoId) =>
  pullRequestIndex.viewer(repoId),
)
const pullRequestWrites = new PullRequestWrites(
  workspace,
  agents,
  () => send('workspace:changed', {}),
  (taskId, cwd, action) => guardForge({ identities, workspace, agents }, taskId, cwd, action),
)
const mergeWaits = new MergeWaits(workspace, threadRowsChanged, (taskId, cwd, action) =>
  guardForge({ identities, workspace, agents }, taskId, cwd, action),
)
pullRequestWrites.merges = mergeWaits
const conflictWork = new PullRequestWork(workspace, agents)
const fixWork = new PullRequestWork(workspace, agents, Date.now, 'pull-request-fix-work')
pullRequestIndex.resolvingConflicts = (url, pr) => conflictWork.of(url, pr)
pullRequestIndex.heldMerge = (url) => mergeWaits.current(url)
pullRequestIndex.handled = (pr) =>
  conflictWork.handles(pr.url, pr) ||
  fixWork.handles(pr.url, pr) ||
  (pr.mergeable !== 'conflicts' && checksReruns.expected(pr.url))
// The Pull requests page asks nobody to fix what a thread is at, so it is read again when one starts, stops or asks.
const handledBefore = new Map<string, string>()
const handledChanged = (taskId: string) => {
  const now = [...conflictWork.handledBy(taskId), ...fixWork.handledBy(taskId)].join('\n')
  if (now === (handledBefore.get(taskId) ?? '')) return
  if (now) handledBefore.set(taskId, now)
  else handledBefore.delete(taskId)
  send('forge:changed', { cwd: '' })
}
conflictWork.changed = handledChanged
fixWork.changed = handledChanged
mergeWaits.worker = (url, hold, head, since) => {
  const at = { ...(head ? { headCommit: head } : {}) }
  if (hold.reason === 'conflicts') return conflictWork.of(url, at)
  return fixWork.of(url, at) ?? (hold.reason === 'checks' ? pullRequestWatches.aboutToFix(url, since) : null)
}
mergeWaits.checksFailed = (url) => pullRequestWatches.lookAt(url)
mergeWaits.updated = (wait) => pullRequestWrites.held(wait)
const checksReruns = new ChecksReruns(
  workspace,
  () => send('workspace:changed', {}),
  (taskId, cwd, action) => guardForge({ identities, workspace, agents }, taskId, cwd, action),
)
pullRequestWrites.reruns = checksReruns
pullRequestWatches.reader = mergeWaits.reader = checksReruns.reader = new PullRequestReader()
checksReruns.updated = (rerun) => pullRequestWrites.rerunChanged(rerun)
checksReruns.asked = (url) => void mergeWaits.recheck(url).catch(console.error)
checksReruns.restarted = (place) => {
  pullRequestIndex.invalidate(place.repoId)
  void pullRequestIndex.tick()
}
pullRequestWrites.followFailedReruns()
mergeWaits.rerunning = (url) => checksReruns.expected(url)
agents.awaitsMerge = (taskId) => mergeWaits.holdsFor(taskId) || checksReruns.holdsFor(taskId)
pullRequestWatches.holdsMerge = (url) => mergeWaits.current(url)?.state === 'waiting'
mergeWaits.gaveUp = (place, url, note, hold) => {
  const reason = mergeNoteText(note).replace(/^./, (c) => c.toLowerCase())
  const number = /(\d+)\/?$/.exec(url)?.[1] ?? ''
  pullRequestWatches.mergeGaveUp(place.cwd, url, number, reason.replace(/\.?$/, '.'), hold)
}
agents.awaitsWatchedChecks = (id) => pullRequestWatches.awaitsChecks(id)
agents.checksToWaitFor = (id) => pullRequestWatches.checksToWaitFor(id)
agents.readWatchedChecks = (id) => pullRequestWatches.readChecks(id)
agents.deliversWatchedChecks = (id) => pullRequestWatches.deliversChecks(id)
agents.feedbackStale = (message) => pullRequestWatches.isStale(message)
agents.ownsCheckout = (id, cwd) =>
  workspace.listBindings(agents.get(id).taskId).some((binding) => binding.mode === 'worktree' && binding.cwd === cwd)
mergeWaits.merged = (place, url, base) => {
  pullRequestIndex.announce(place.repoId)
  void pullRequestIndex.tick()
  // As a merge by hand does: the thread working on the pull request hears how the merge commit's CI went.
  const thread = pullRequestIndex.threadsFor(url).at(-1)
  if (!thread) return
  try {
    const checkout = workspace.getBinding(thread, place.repoId).cwd
    void pullRequestWatches
      .watchMerge(thread, checkout, place.repoId, base)
      .catch((error: unknown) => console.error('Could not follow CI on the merge:', error))
  } catch {
    // The linked thread no longer has this repository; nothing to wake.
  }
}
const settingsChanges = new SettingsChanges(
  workspace,
  agents,
  {
    snapshot: () =>
      origin.run({ network: false }, () => dispatcher.invoke('settings.app.snapshot', [])) as Promise<SettingsSnapshot>,
    patch: (edits) =>
      origin.run({ network: false }, () =>
        dispatcher.invoke('settings.app.patch', [edits]),
      ) as Promise<SettingsSnapshot>,
  },
  (taskId) => workspace.getTask(taskId).title,
  () => send('workspace:changed', {}),
  new RepositorySettings(workspace),
)
let announcing: ReturnType<typeof setTimeout> | undefined
pullRequestIndex.onAnnounced = () => {
  // Opening one links it too, and a merge can end several; the apps read again once.
  announcing ??= setTimeout(() => {
    announcing = undefined
    send('forge:changed', { cwd: '' })
  }, 300)
  announcing.unref?.()
}
pullRequestIndex.drafts = () => pullRequestDrafts.list()
pullRequestIndex.watched = () => clients.size > 0
pullRequestIndex.liveRoot = (root) => livePullRequests.isLive(root)
forgeTriggers.liveRoot = (root) => livePullRequests.isLive(root)
pullRequestWatches.liveRoot = (root) => livePullRequests.isLive(root)
pullRequestWatches.drafts = pullRequestDrafts
pullRequestWatches.index = pullRequestIndex
pullRequestWatches.conflictWork = conflictWork
pullRequestWatches.fixWork = fixWork
pullRequestWrites.linked = (taskId) =>
  pullRequestIndex
    .linksOf(workspace.getTask(taskId))
    .filter((pr) => pr.state === 'open')
    .map((pr) => pr.url)
pullRequestDrafts.locate = (sessionId, reference) => pullRequestWrites.place(sessionId, reference)
// After a review goes out, the thread that wrote it hears the author's answers and later pushes, unless another
// thread already follows that pull request or its branch is not checked out there.
const followReview = (sessionId: string, cwd: string, repoId: string, url: string, verdict?: ReviewVerdict) => {
  try {
    pullRequestIndex.recordReview(url, { verdict, taskId: agents.get(sessionId).taskId })
  } catch {
    pullRequestIndex.recordReview(url, { verdict })
  }
  if (pullRequestWatches.following(cwd, url)) return
  void pullRequestWatches.watch(cwd, repoId, url, sessionId, 'reviewer').catch(() => {})
}
pullRequestWrites.reviewed = followReview
// An author's work on a pull request makes it the thread's: its row, its header, and what it hears about it.
pullRequestWrites.worked = (sessionId, cwd, repoId, url) =>
  pullRequestWatches.work(agents.get(sessionId).taskId, cwd, repoId, url)
pullRequestDrafts.reviewed = followReview
// The author answered from Ramu: every row of the pull request says so now, not at the next look.
pullRequestDrafts.answered = (repoId, url, threads, author) =>
  pullRequestIndex.sawThreads(repoId, url, threads, Date.now(), author)
pullRequestWrites.answered = (repoId, cwd, url) => void pullRequestIndex.rereadThreads(repoId, cwd, url)
pullRequestWrites.rowChanged = (cwd, url) => void pullRequestIndex.reread(cwd, url)
const secretFiles = new SecretFiles(join(userData, 'secret-files'))
agents.secretFiles = secretFiles
secretFiles.start()
routines.recover()
const reviews = new ReviewService(db, workspace, agents, join(userData, 'reviews'), () =>
  send('background:changed', { scope: 'reviews' }),
)
void reviews.recover()
// Space the review sweep and deleted threads free goes back to the disk a little at a time while no thread is running.
const freePages = new FreePageReturner(db, () => !workspace.listTasks().some((task) => task.status === 'running'))
freePages.start()
agents.reviewHooks = {
  begin: (taskId, scope) => reviews.begin(taskId, scope),
  bind: (id, sessionId) => reviews.bind(id, sessionId),
  abandon: (id, error) => reviews.abandon(id, error),
  followup: (sessionId) => reviews.beforeFollowup(sessionId),
  complete: (sessionId) => reviews.complete(sessionId),
  validateFeedback: (reviewId) => reviews.requireOriginalCheckout(reviewId),
  observe: (sessionId, event) => {
    reviews.observe(sessionId, event)
    projectWork.observe(sessionId, event)
  },
}
const memory = new MemoryService(db, workspace, agents, () => send('memory:changed', {}), join(userData, 'memory'))
// Once a second identity exists, notes also have an identity level between a project and everywhere.
memory.identityOf = (projectId) =>
  identities.settings().identities.length >= 2 ? (identities.forProject(projectId)?.id ?? null) : null
memory.start()
const learning = new LearningService(db, workspace, agents, memory, join(userData, 'skills'), () =>
  send('memory:changed', {}),
)
learning.identityOf = memory.identityOf
learning.sameIdentity = (projectId) => {
  if (identities.settings().identities.length < 2) return null
  const identity = identities.forProject(projectId)?.id
  return identities
    .projects()
    .filter((entry) => entry.identityId === identity)
    .map((entry) => entry.projectId)
}
const externalSkills = new ExternalSkills(learning, workspace)
const autonomyActivity = new AutonomyActivity(workspace, () => send('autonomy:changed', null))
autonomyActivity.undoable('routine_create', async ({ id }) => {
  if (typeof id === 'string' && routines.list().some((routine) => routine.id === id))
    await dispatcher.invoke('routines.delete', [id])
})
autonomyActivity.undoable('routine_update', ({ id, before }) => {
  if (typeof id !== 'string' || !before || typeof before !== 'object') return
  routines.save(routineSchema.parse(before), id)
  routines.pause(id, (before as Routine).state === 'paused')
})
autonomyActivity.undoable('repository_rename', async ({ projectId, name, before, folderName, folder }) => {
  if (typeof projectId !== 'string' || typeof before !== 'string') return
  const project = workspace.getProject(projectId)
  if (project.name !== name || (typeof folder === 'string' && basename(project.root ?? '') !== folder))
    throw new Error('The repository was renamed again since. Rename it from its menu.')
  await dispatcher.invoke('projects.rename', [
    projectId,
    before,
    ...(typeof folderName === 'string' ? [{ folder: true, folderName }] : []),
  ])
})
autonomyActivity.undoable('thread_update', ({ threadId, before, source, name }) => {
  if (typeof threadId !== 'string' || typeof before !== 'string' || typeof name !== 'string') return
  workspace.undoRename(threadId, before, source as ReturnType<Workspace['titleSource']>, name)
  changed()
})
/**
 * The autonomy policy around every Ramu tool call of one session: a group the person set to ask waits for the
 * person before what the table would run by itself, and what the Undo tier did is kept in the activity list.
 */
function autonomyHooks(source: AgentSessionInfo): ToolCallHooks {
  const projectOf = () => {
    const projectId = workspace.getTask(source.taskId).projectId
    return projectId === NO_PROJECT ? null : projectId
  }
  const overrides = () =>
    overridesFor(workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).autonomy, projectOf())
  const snapshots = new Map<string, Routine>()
  return {
    before: async (name, args, signal) => {
      if (stricterThanDefault(name, args, overrides())) {
        const allowed = await agents.requestPermission(
          source.id,
          'Ask first',
          `Your permissions ask before ${name}. Run it now?`,
          signal,
        )
        if (!allowed) throw new Error('The person declined this call. Do not retry it without a new request.')
      }
      const id = (args as { id?: unknown } | null)?.id
      if (name === 'routine_update' && typeof id === 'string') {
        const before = routines.list().find((routine) => routine.id === id)
        if (before) snapshots.set(id, before)
      }
    },
    after: (name, args, result) => {
      // The tab a card asks the person to use is gone once the agent closes it.
      const closedTab = name === 'browser_close' ? (args as { tabId?: unknown } | null)?.tabId : undefined
      if (typeof closedTab === 'string')
        agents.endActions(
          source.id,
          'The browser tab was closed.',
          (place) => place.kind === 'browser' && place.tabId === closedTab,
        )
      // It keeps its own entry once it has run, which may be after the person approved it.
      if (name === 'repository_rename') return
      if (autonomyTier(name, args, overrides()) !== 'undo') return
      const text = result.content.find((part) => part.type === 'text')
      let value: Record<string, unknown> = {}
      try {
        value = text && text.type === 'text' ? (JSON.parse(text.text) as Record<string, unknown>) : {}
      } catch {
        // A reply in words still lands in the list, without Undo.
      }
      const routineId = typeof value.id === 'string' ? value.id : undefined
      const before = routineId ? snapshots.get(routineId) : undefined
      if (routineId) snapshots.delete(routineId)
      const named = typeof value.name === 'string' ? value.name : typeof value.title === 'string' ? value.title : ''
      autonomyActivity.record({
        tool: name,
        taskId: source.taskId,
        projectId: projectOf(),
        summary: named,
        ...(name === 'routine_create' && routineId ? { data: { id: routineId } } : {}),
        ...(name === 'routine_update' && routineId && before ? { data: { id: routineId, before } } : {}),
      })
    },
  }
}
externalSkills.toolsChanged = () => send('toolSync:changed', null)
// Skills a person shares from their own provider folders reach every provider and account through the same export.
learning.sharedSkills = ({ projectId, provider, accountId, cwd }) => {
  const sharing = workspace.getAppState<SkillSharing>(SKILL_SHARING_KEY, {})
  if (!Object.values(sharing).some(Boolean)) return []
  const project = projectId ? workspace.listProjects().find((entry) => entry.id === projectId) : undefined
  const dirs = [
    cwd,
    ...(project?.root ? [project.root] : []),
    ...(projectId ? workspace.listRepositories(projectId).map((repo) => repo.root) : []),
  ]
  return sharedSessionSkills([...new Set(dirs)], provider, accountEnvironment(provider, accountId), sharing, {
    projectId,
  })
}
agents.onRewound = (sessionId, seq) => {
  reviews.conversationCut(sessionId)
  learning.conversationCut(sessionId)
  threads.conversationCut(sessionId)
  send('agent:rewound', { sessionId, seq })
}
agents.loadsLearned = (call) => learning.loadsLearned(call)
agents.learningInstructions = (session) => learning.instructions(!isReadOnlyThread(db, session.taskId))
const projectOf = (session: AgentSessionInfo) => {
  try {
    return workspace.getTask(session.taskId).projectId
  } catch {
    return null
  }
}
/** The repositories a session's tools may name, and those they work on unasked. */
const reachOf = (session: AgentSessionInfo) =>
  repositoryReach(
    db,
    workspace,
    {
      identityOf: (projectId) =>
        identities.settings().identities.length >= 2 ? identities.forProject(projectId) : null,
      loginAllowed: (projectId, { provider, settings }) =>
        identities.allowed(projectId, accountKey('provider', provider, settings.accountId ?? 'default')),
    },
    session,
  )
/** A project's Context, whose notes its agent has at hand; a thread has its own repository's instead. */
const contextOf = (session: AgentSessionInfo) => {
  try {
    const { own, usual } = reachOf(session)
    return own ? [] : usual
  } catch {
    return []
  }
}
pullRequestWrites.reach = reachOf
learning.reach = externalSkills.reach = (sessionId) => reachOf(agents.get(sessionId))
memory.contextOf = (taskId) => {
  const session = agents.list(taskId).at(-1)
  return session ? contextOf(session) : []
}
agents.memoryInstructions = (session) => memory.instructions(session, projectOf(session), contextOf(session))
const rules = new RuleStore(db)
const ruleFiles = new RuleFiles({
  rules: () => rules.list(),
  repositories: () =>
    workspace
      .listProjects()
      .flatMap((project) =>
        workspace.listRepositories(project.id).map((repo) => ({ projectId: project.id, root: repo.root })),
      ),
  claudeHome: claudeConfigHome,
  written: () => workspace.getAppState<string[]>('rule-files-written', []),
  wrote: (ids) => workspace.setAppState('rule-files-written', ids),
  identityOf: (projectId) => identities.forProject(projectId)?.id ?? null,
})
rules.identityOf = (projectId) =>
  identities.settings().identities.length >= 2 ? (identities.forProject(projectId)?.id ?? null) : null
// Brings Claude's path-rule files in line with rules saved or repositories changed while Ramu was not running.
ruleFiles.sync()
// The person's rules, then what the project's ramu.json says about its stack, or what a thread with No project can do.
agents.rulesInstructions = (session) => {
  const project = projectOf(session)
  const facts =
    !project || session.parentId
      ? undefined
      : project === NO_PROJECT
        ? NO_PROJECT_GUIDE
        : projectFactsText(workspace.projectConfiguration(project).config)
  return [rules.instructions(project, session.provider), facts].filter(Boolean).join('\n\n') || undefined
}
agents.finishedWorkInstructions = (session) => {
  const project = projectOf(session)
  return project && project !== NO_PROJECT ? finishedWorkInstruction(workspace, project) : undefined
}
agents.mcpDestination = (session, settings) => {
  const project = projectOf(session)
  return getMcpConnector().destinationAttention(
    settings.provider,
    settings.accountId ?? 'default',
    project && project !== NO_PROJECT ? project : null,
    threadChatApp(db, session.taskId) ?? undefined,
  )
}
// Calls that arrive over the network are marked, so a desktop dialog is never opened on this computer for someone else.
const origin = new AsyncLocalStorage<{
  network: boolean
  deviceId?: string
  device?: DeviceInfo
  encrypted?: boolean
  /** Unencrypted, but from this network after its owner chose to trust it. */
  trustedNetwork?: boolean
}>()
const interactive = new InteractiveStore(db, new ArtifactFolders(join(userData, 'artifacts')), (session, ref) =>
  agents.interactivePublished(session, ref),
)
/** The model a page's AI uses: the maintenance model for fast work, the default model for smart work. */
const pageSettings = (quality: 'fast' | 'smart') => {
  const preferences = workspace.getAppState<Partial<AppPreferences>>('app-preferences', {})
  const models = workspace.getAppState<ModelPreferences | null>('model-preferences', null)
  const choice = quality === 'fast' ? upkeepChoice(preferences.intelligence) : { use: 'default' as const }
  return withWorkModel(DEFAULT_AGENT_SETTINGS, resolveWorkModel(choice, { models }))
}
const pages = new PageStore(db, interactive, (artifactId, run) =>
  send('artifacts:changed', { artifactId, ...(run ? { run } : {}) }),
)
/**
 * Page runs reach the web through a keyless search and MCP connectors through their own gateway, bound to the
 * page's model login and project and limited to the servers the person granted the page by name. Each call is also
 * confirmed in the page before it is made.
 */
const pageExternal: PageExternal = {
  search: (query, signal) => webSearch(query, signal),
  open: async (page, settings, servers, signal) => {
    const service = getMcpConnector()
    const connections = service.policy
      .snapshot()
      .connections.filter((item) => item.enabled && servers.includes(item.name))
    const gateway = service.gateway(
      `artifact:${page.id}`,
      {
        hostId: service.storage.hostId,
        provider: settings.provider,
        accountId: settings.accountId ?? 'default',
        projectId: page.projectId,
        role: 'background',
        externalToolsAllowed: true,
        connectionIds: connections.map((item) => item.id),
      },
      // The run already asked the person in the page before this call.
      async () => true,
    )
    const tools: PageExternalTool[] = []
    for (const connection of connections) {
      try {
        const found = await gateway.discover(connection.id, signal)
        for (const tool of found.tools)
          tools.push({
            name: tool.name,
            server: connection.name,
            description: tool.description ?? tool.name,
            inputSchema: tool.inputSchema,
            readOnly: tool.annotations?.readOnlyHint === true,
            call: async (args, callSignal) => {
              const result = await gateway.invoke(connection.id, tool.name, args, callSignal)
              return JSON.parse(JSON.stringify(result.content ?? [])).slice(0, 20) as JsonValue
            },
          })
      } catch {
        // A server not approved for this login or project offers nothing.
      }
    }
    return { tools, close: () => gateway.close() }
  },
}
const pageAi = new PageAi(
  pages,
  (prompt, settings, maxLength, options) =>
    agents.analyze(prompt, settings, maxLength, { ...options, purpose: 'page' }),
  pageSettings,
  pageExternal,
)
const appPreferences = (): AppPreferences => ({
  ...DEFAULT_APP_PREFERENCES,
  ...workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}),
  // An earlier version could turn it off.
  inAppChat: true,
})
const heldFiles = new HeldFiles((sessionId) => agents.eventsOfKinds(sessionId, ['user', 'files-sent']), attachmentStore)
const notifyPage = (page: ArtifactInfo, title: string, body: string) => {
  const id = `artifact:${page.id}:${Date.now()}`
  send('artifacts:changed', {
    artifactId: page.id,
    notice: { id, title: title.slice(0, 80), body: body.slice(0, 240) },
  })
  void mobilePush.deliverArtifact(id, page.id, title, body).catch(() => {})
}
/** The tunnel a public page uses: the host's ngrok when it has no fixed domain, else a Cloudflare quick tunnel. */
const publicPageTunnel = (): TunnelChoice =>
  network.tunnel?.kind === 'ngrok' && !network.tunnel.domain ? { kind: 'ngrok' } : { kind: 'quick' }
const publicPages = new PublicPages(
  pages,
  {
    read: () => workspace.getAppState<string[]>('public-artifacts', []),
    write: (ids) => workspace.setAppState('public-artifacts', ids),
  },
  undefined,
  (artifactId) => send('artifacts:changed', { artifactId }),
)
void publicPages.restore(publicPageTunnel())
let mcpConnector: McpConnectorService | undefined
/** Moves servers shared with everyone in a chat app to the people there; set once chat apps are loaded. */
let adoptShared = () => {}
const getMcpConnector = (): McpConnectorService => {
  try {
    return (mcpConnector ??= new McpConnectorService(
      new McpConnectorStorage(workspace),
      undefined,
      () => {
        adoptShared()
        send('mcp:changed', {})
      },
      undefined,
      (connection, session): Promise<Client | null> => connectors.suiteClient(connection, session.projectId),
    ))
  } catch {
    throw new Error('MCP connector configuration could not be loaded. Restore valid configuration on this host.')
  }
}
const recordShared = () => {
  try {
    recordSharedBefore(workspace, {
      connectionIds: () =>
        getMcpConnector()
          .policy.snapshot()
          .connections.map((connection) => connection.id),
      threadFolders: () =>
        (
          db
            .prepare(
              `SELECT DISTINCT t.project_id AS projectId, s.cwd AS path FROM agent_sessions s
               JOIN tasks t ON t.id = s.task_id WHERE t.status != 'archived'`,
            )
            .all() as { projectId: string; path: string }[]
        ).map((row) => ({ projectId: row.projectId === NO_PROJECT ? null : row.projectId, path: row.path })),
    })
  } catch (error) {
    // Tried again at the next launch; the choices already written down keep applying.
    console.error('Servers shared before the update could not be recorded:', error)
  }
}
recordShared()
configureMcpSharing(() => {
  // A drive that was away at the update may be connected by now.
  recordShared()
  return workspace.getAppState<McpSharing>(MCP_SHARING_KEY, {})
})
configureMcpReplacements(() => {
  try {
    return mcpReplacements(workspace, getMcpConnector())
  } catch {
    // Unreadable policy gives out no managed server either, so the declared copies stay.
    return []
  }
})
const connectors: ConnectorService = new ConnectorService({
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
  skills: {
    list: () => learning.skills(),
    write: (skill) => learning.write(skill),
    remove: (id) => learning.remove(id),
  },
  mcp: {
    connections: () => getMcpConnector().policy.snapshot().connections,
    save: (input, id) => getMcpConnector().save(input, id),
    remove: (id) => getMcpConnector().remove(id),
    setSecret: (id, kind, name, value) => getMcpConnector().setSecret(id, kind, name, value),
    splitFor: (id, identity) => getMcpConnector().splitFor(id, identity),
    needsSignIn: (id) => getMcpConnector().needsSignIn(id),
  },
  identityOf: (projectId) =>
    identities.settings().identities.length >= 2 && projectId ? (identities.forProject(projectId)?.id ?? null) : null,
  changed: () => {
    send('memory:changed', {})
    send('connectors:changed', null)
  },
  pluginConnectors: () => plugins.connectorDefinitions(),
})
const plugins: PluginService = new PluginService({
  // Apart from the removed plugin system's folder, whose copies the person's own servers may still run from.
  dir: join(userData, 'plugin-bundles'),
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
  connectors,
  skills: {
    list: () => learning.skills(),
    write: (skill) => learning.write(skill),
    remove: (id) => learning.remove(id),
  },
  mcp: {
    connections: () => getMcpConnector().policy.snapshot().connections,
    save: (input, id) => getMcpConnector().save(input, id),
    remove: (id) => getMcpConnector().remove(id),
    setSecret: (id, kind, name, value) => getMcpConnector().setSecret(id, kind, name, value),
    setUse: (id, use, options) => getMcpConnector().setUse(id, use, options),
    revokeConnection: (id) => getMcpConnector().revokeConnection(id),
  },
  projects: () => workspace.listProjects().map((project) => project.id),
  changed: () => {
    send('memory:changed', {})
    send('connectors:changed', null)
  },
})
learning.skillReaches = (skillId, projectId, target) => plugins.reaches(skillId, projectId, target)
connectors.start()
plugins.start()
/** The file names at the root of a project's repositories, for the plugins they point to. */
const projectRootFiles = async (projectId: string) => {
  const { readdir } = await import('node:fs/promises')
  const roots = workspace.listRepositories(projectId).map((repo) => repo.root)
  return [...new Set((await Promise.all(roots.map((root) => readdir(root).catch(() => [] as string[])))).flat())]
}
const issues = new IssueIndex(workspace, hostIssueSources(connectors), pullRequestIndex)
const issueWriteBack = new IssueWriteBack({
  issueOf: (taskId) => trackerIssueOf(workspace, taskId),
  ready: (tracker) => connectors.issueLinkReady(tracker),
  choice: (tracker) => {
    // Only built-in trackers are ever ready to link; anything else asks rather than follow a choice it has none of.
    if (!isBuiltInTracker(tracker)) return 'ask'
    const servers = connectors.list().find((entry) => entry.name === tracker)
    return writeChoice(
      getMcpConnector().policy.snapshot().grants,
      (servers?.mcpConnections ?? []).map((server) => server.id),
    )
  },
  ask: (taskId, subject, detail) => {
    const session = agents.list(taskId).findLast((entry) => !entry.parentId)
    if (!session || !['starting', 'running'].includes(session.state)) return null
    return agents.askUnlessFree(session.id, subject, detail)
  },
  link: (tracker, issue, pr) => connectors.linkPullRequest(tracker, issue, pr),
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
  failed: (message) => console.warn(message),
})
pullRequestIndex.onLinked = (taskId, links) => void issueWriteBack.linked(taskId, links)
const suggestedSkills = new SkillDirectory()
suggestions.service = new ToolSuggestions({
  getAppState: (key, fallback) => workspace.getAppState(key, fallback),
  setAppState: (key, value) => workspace.setAppState(key, value),
  enabled: () => agents.preferences?.().suggestTools !== false,
  session: (sessionId) => {
    try {
      const session = agents.get(sessionId)
      if (session.parentId) return null
      return { taskId: session.taskId, projectId: workspace.getTask(session.taskId).projectId, cwd: session.cwd }
    } catch {
      return null
    }
  },
  connections: () => {
    try {
      return getMcpConnector()
        .list()
        .connections.map((entry) => ({
          id: entry.connection.id,
          url: entry.connection.transport.type === 'http' ? entry.connection.transport.url : null,
          status: entry.status,
          granted: (entry.granted?.length ?? 0) > 0,
        }))
    } catch {
      return []
    }
  },
  skills: () =>
    learning
      .skills()
      .filter((skill) => skill.status !== 'archived')
      .map((skill) => ({
        name: skill.name,
        source: skill.installation?.source ?? null,
        skill: skill.installation?.skill ?? null,
      })),
  findSkill: async (source, name) =>
    (await suggestedSkills.search(name)).some((skill) => skill.source === source && skill.skill === name),
  plugin: (name) => {
    const listing = plugins.cachedListing(name)
    return listing
      ? {
          title: listing.name,
          description: listing.description,
          signIn: !!listing.adds.connectors?.length,
          installed: listing.installed,
        }
      : null
  },
  projectSignals: async (projectId) =>
    projectId === NO_PROJECT
      ? []
      : (await plugins.suggestFor(projectId, await projectRootFiles(projectId), false)).map((entry) => ({
          name: entry.listing.name,
          file: entry.file,
        })),
  markOffered: (projectId, name) => plugins.markOffered(projectId, name),
  // After the event that matched has been handled, so the card follows it in the thread.
  show: (sessionId, cardId) =>
    queueMicrotask(() => {
      try {
        agents.toolSuggestionShown(sessionId, cardId)
      } catch {}
    }),
  changed: () => send('workspace:changed', {}),
})
const account: AccountService = new AccountService({
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
  hostName: () => hostNames.display(),
  hostId,
  // A backup carries every portable group but the notes, which stay where they were written.
  exportSettings: () =>
    exportSettings(
      {
        loadPreferences: appPreferences,
        workspace,
        rules,
        identities,
        memory,
        getMcpConnector,
        connectors,
        hostBrowser,
        learning,
      },
      TRANSFER_GROUP_IDS.filter((group) => group !== 'memories'),
    ),
  githubToken,
  pairing: async (peer, path, body) => {
    try {
      if (path === PAIR_REQUEST_PATH) return { status: 200, body: pairingRequests.begin(peer, body) }
      if (path === PAIR_REVEAL_PATH) return { status: 200, body: pairingRequests.reveal(peer, body) }
      return { status: 200, body: await pairingRequests.wait(peer, body) }
    } catch (error) {
      return {
        status: error instanceof PairingError ? error.status : 400,
        body: { error: error instanceof Error ? error.message : 'Invalid pairing request' },
      }
    }
  },
  changed: () => {
    send('account:changed', null)
    ramuLink?.accountChanged()
  },
})
account.start()
resources.accountEndedAt = () => account.endedAt()
resources.accountEndedByCopy = () => account.endedByCopy()
const signedOutHere = signedOutLogins({
  db,
  session: (taskId) => agents.list(taskId).findLast((session) => !session.parentId),
  failure: (sessionId) => {
    const text = agents.failureReason(sessionId)
    return text ? { text, at: agents.failedAt(sessionId) } : null
  },
  changedAt: (login) => workspace.getAppState<Record<string, number>>(LOGIN_SEEN_KEY, {})[login] ?? 0,
  signedOut: () => agents.signedOutLogins?.() ?? new Set<string>(),
  signedIn: () => agents.signedInLogins?.() ?? new Set<string>(),
  preferences: appPreferences,
})
resources.asks = () => {
  const signIns = [
    ...channels.signedOut().map(({ id, kind }): HostSignIn => ({ kind: 'chat-app', id, app: kind })),
    ...signedOutHere(),
  ]
  const pairAsks = pairingRequests.list().map(({ id, name, kind }) => ({ id, name, ...(kind ? { kind } : {}) }))
  return { ...(signIns.length ? { signIns } : {}), ...(pairAsks.length ? { pairAsks } : {}) }
}
ramuLink = new LinkClient({
  hostId,
  hostName: () => hostNames.display(),
  bearer: () => account.bearer(),
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
  changed: () => {},
  wanted: () => network.enabled && network.tunnel?.kind === 'link',
})
ramuLink.onLease = (lease) => tunnels.relinked(lease)
workspace.settingsStore?.subscribe(() => account.settingsChanged())
const externalTools = new ExternalSessionTools(
  getMcpConnector,
  (sessionId, title, detail, signal, options) => agents.requestPermission(sessionId, title, detail, signal, options),
  (sessionId, title, detail, signal) => agents.approveProductionDeploy(sessionId, title, detail, signal),
  {
    // The same setting that lets the agent go on while a question waits.
    // Someone else's call waits with their request, so what comes of it is in the answer they get.
    allowed: (sessionId) =>
      agents.launchSettings(sessionId).asyncQuestions && !answersAsker(db, agents.get(sessionId).taskId),
    deliver: (sessionId, text, from) => agents.deliverUpdate(sessionId, text, from),
  },
  // A thread that works for someone else asks as Allow edits does, whatever its own access.
  (sessionId) => {
    const { taskId, settings } = agents.get(sessionId)
    return actsForOthers(db, taskId) ? 'edits' : settings.access
  },
  (call) =>
    askOwnerAboutCall(
      {
        requestPermission: (...args) => agents.requestPermission(...args),
        askerSaid: (sessionId) => channelBridge.askerSaid(sessionId),
        channels,
      },
      call,
    ),
)
/** The repositories the owner opened to the sender a read-only thread answers; none for any other thread. */
const askerRepositories = (taskId: string): ReadableRepository[] => {
  const place = answersAsker(db, taskId) ? askerPlaceOf(db, taskId) : null
  return place ? channels.repositoriesFor(place) : []
}
/** Whether each session's process started with the tools that read them, which it gets or loses only at a start. */
const readsRepositories = new Map<string, boolean>()
agents.connectorCalls = (sessionId) => ({
  setReviewed: (reviewed) => externalTools.setReviewed(sessionId, reviewed),
  escalate: (tool, input) => externalTools.escalate(sessionId, tool, input),
  // An agent's own files that cannot be read must not keep it from starting or from its next message.
  launched: () => {
    readsRepositories.set(sessionId, askerRepositories(agents.get(sessionId).taskId).length > 0)
    try {
      externalTools.launched(externalSource(agents.get(sessionId)))
    } catch (error) {
      console.error('Reading a thread’s MCP servers:', error)
    }
  },
  outdated: () => {
    try {
      const { taskId } = agents.get(sessionId)
      if ((readsRepositories.get(sessionId) ?? false) !== askerRepositories(taskId).length > 0) return true
      return externalTools.outdated(externalSource(agents.get(sessionId)))
    } catch {
      return false
    }
  },
})
/** What each session's agent loads from its own files, read when it launches, since that is when the agent reads them. */
const ownServers = new Map<string, { login: string; servers: Declared[] }>()
const mcpConfigDirsOf = (session: AgentSessionInfo) => {
  const projectId = projectOf(session)
  if (!projectId || projectId === NO_PROJECT) return []
  const root = workspace.listProjects().find((project) => project.id === projectId)?.root
  return [
    ...(root ? [root] : []),
    ...workspace.listBindings(session.taskId).map((binding) => workspace.getRepository(binding.repoId).root),
  ]
}
const mcpDuplicates = (session: AgentSessionInfo, launching = false) => {
  const accountId = session.settings.accountId ?? 'default'
  const login = `${session.provider}:${accountId}`
  let own = ownServers.get(session.id)
  if (!own || own.login !== login || launching) {
    const dirs = [...new Set([session.cwd, ...session.additionalDirs, ...session.covers, ...mcpConfigDirsOf(session)])]
    // A thread that answers someone who may only ask loads none of the agent's own servers.
    const servers = answersAsker(db, session.taskId)
      ? []
      : nativeServers(session.provider, dirs, accountEnvironment(session.provider, accountId))
    own = { login, servers }
    ownServers.set(session.id, own)
  }
  const duplicates = duplicateConnectionIds(getMcpConnector().policy.snapshot().connections, own.servers)
  const choices = workspace.getAppState<DuplicateChoices>(DUPLICATE_CHOICE_KEY, {})
  return { duplicates, hidden: hiddenConnections(choices, session.id, duplicates, besideOwnCopy(workspace)) }
}
const externalSource = (session: AgentSessionInfo): ExternalSessionSource => {
  const project = projectOf(session)
  const chatApp = threadChatApp(db, session.taskId)
  return {
    sessionId: session.id,
    hostId: getMcpConnector().storage.hostId,
    provider: session.provider,
    accountId: session.settings.accountId ?? 'default',
    projectId: project && project !== NO_PROJECT ? project : null,
    // Sub-agents are helpers and never inherit external access by default.
    role: 'interactive',
    externalToolsAllowed: !session.parentId,
    // Who the thread answers decides what a chat app's servers give it, whatever the thread's own prompt says.
    ...(chatApp ? { chatApp } : {}),
    // A server the agent loads itself is not offered a second time, unless the thread chose both copies.
    connectionIds: allowedConnections(mcpDuplicates(session).hidden, getMcpConnector().policy.snapshot().connections),
  }
}
// Before a switch or fallback launches, say what the destination login lacks from the thread's setup.
agents.setupOmissions = (session, settings) => {
  const projectId = projectOf(session)
  const omitted: SetupOmission[] = []
  try {
    for (const connection of getMcpConnector().leftBehind(
      settings.provider,
      settings.accountId ?? 'default',
      projectId,
      threadChatApp(db, session.taskId) ?? undefined,
    ))
      omitted.push({ kind: 'mcp-connector', ...connection })
  } catch {
    // Unreadable MCP connector configuration is reported in Settings; it must not stop a switch.
  }
  try {
    rules.instructions(projectId, settings.provider)
  } catch {
    omitted.push({ kind: 'rule', name: 'Rules', status: 'too-large' })
  }
  return omitted
}
// Agent-started threads go through the same methods a person's client calls, with the host's own authority. The
// dispatcher is read only when a thread starts, after it exists.
// Signed in to the Ramu account, an agent naming a host listed there links it through the account, if that host allows.
const agentHosts = new AgentHostService(
  workspace,
  undefined,
  account,
  (listedId, code) => send('network:linking', { listedId, code }),
  () => send('agentHosts:changed', null),
)
toolDelivery.changed = startToolDelivery({ workspace, connectors, getMcpConnector, learning }, agentHosts, () =>
  send('toolSync:changed', null),
).changed
// Routines fail over between linked hosts: this host keeps copies of the routines it stands by for, and takes one over
// only when it and another linked host both cannot reach the host running it.
const routineFailover = new RoutineFailover(
  db,
  workspace,
  routines,
  agentHosts,
  {
    hostId,
    name: () => hostNames.display(),
    keepsWorking: () =>
      serviceManaged || workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).keepAwake === true,
  },
  changed,
)
const remoteThreads = new RemoteThreads(db, agents, agentHosts, changed)
const threads = new ThreadService(
  db,
  workspace,
  agents,
  async (method, args) => await origin.run({ network: false }, () => dispatcher.invoke(method, args)),
  changed,
  remoteThreads,
)
// An agent given a link to a thread on a linked host reads it there; that host answers by its own rules.
const threadReader = (projectId: string): ThreadReader => {
  const identity = identities.forProject(projectId === NO_PROJECT ? null : projectId)
  return {
    remotes: projectId === NO_PROJECT ? [] : projectRemoteKeys(workspace, projectId).slice(0, 20),
    identity: identity && { id: identity.id, name: identity.name, email: identity.gitAuthor.email },
    separate: identities.settings().identities.length >= 2,
  }
}
const linkedThreads = new LinkedThreads(agentHosts, threadReader, (threadId) => remoteThreads.startedOn(threadId))
learning.linkedThreads = threads.linked = linkedThreads
const readsForHosts = new ThreadReadsForHosts({
  projectOf: (threadId) => workspace.tasksById([threadId])[0]?.projectId ?? null,
  readerOf: threadReader,
  status: (threadId) => threads.statusForReader(threadId),
  history: learning.sessionSearch(),
})
const chatPause = new ChatPause(db, {
  agents,
  workspace,
  leaveLine: (taskId) => admission.leave(taskId),
  resumeStarts: () => threads.resumeWaitingStarts(),
  invoke: (hostId, method, args) => agentHosts.invoke(hostId, method as 'hostThreads.pause', args),
  hostName: (hostId) => agentHosts.list().find((entry) => entry.id === hostId)?.name ?? hostId,
  changed,
})
threads.pause = chatPause
routines.reopen = (taskId) => {
  workspace.setDone(taskId, false)
  threads.rejoin(taskId)
  agents.reopenThread(taskId)
  changed()
}
agents.continueNativeTask = (sessionId, work, settings) => threads.continueNative(sessionId, work, settings)
agents.waitsOnOthers = (taskId) => threads.waitsOnOthers(taskId)
agents.awaitsReports = (taskId) => threads.awaitsReports(taskId)
agents.awaitedThread = (taskId) => threads.awaitedThread(taskId)
threads.admission = admission
agents.folderDue = (sessionId) => threads.folderDue(sessionId)
threads.repositoryRenamed = (sessionId, { projectId, before, name, folder }) => {
  const entry = autonomyActivity.record({
    tool: 'repository_rename',
    taskId: agents.get(sessionId).taskId,
    projectId,
    summary: `${before} → ${name}`,
    data: {
      projectId,
      before,
      name,
      // Names, not paths: a later rename of the folder must not rewrite what this one did.
      ...(folder ? { folderName: basename(folder.from), folder: basename(folder.to) } : {}),
    },
  })
  agents.repositoryRenamed(sessionId, { activityId: entry.id, before, name, ...(folder ? { folder } : {}) })
}
threads.threadRenamed = (sessionId, { threadId, projectId, of, before, source, name }) => {
  const entry = autonomyActivity.record({
    tool: 'thread_update',
    taskId: agents.get(sessionId).taskId,
    projectId,
    summary: `${before} → ${name}`,
    data: { threadId, before, source, name },
  })
  agents.repositoryRenamed(sessionId, { activityId: entry.id, before, name, of })
}
threads.folderChanged = (taskId) => {
  dispatcher.releaseWatchers(taskId)
  send('workspace:changed', {})
  send('term:changed', { taskId })
}
threads.resolveAttachments = (ids) => attachmentStore.resolve(ids)
threads.subagents = subagentGate
threads.hostResources = () => resources.host()
// The skills a thread can run with @name are the ones its composer offers: Ramu's own first, then its folders'.
threads.skillNamed = (taskId, name) => {
  const last = agents.list(taskId).at(-1)
  const target = last ? { provider: last.provider, accountId: last.settings.accountId ?? 'default' } : undefined
  const managed = learning.helperSkill(
    workspace.projectIdOf(taskId),
    name,
    threadChatApp(db, taskId)?.id ?? null,
    target,
  )
  if (managed) return { name: managed.name, content: managed.content, ...helperFields(managed) }
  const found = discoverSkills(workspace.readScope(taskId)).find((skill) => skill.name === name)
  return found ? folderHelperSkill(found.path, found.name) : null
}
threads.lifecycleFacts = lifecycleFacts
threads.quiet.waits = {
  held: (taskId) =>
    admission.waiting(taskId) || !!threadHolds({ computer, admission, agents, commandQueue, pauser })(taskId),
  runningHeavy: (taskId) => commandQueue.runningTasks().has(taskId),
  commands: (taskId) => terminals.listBackground(taskId),
}
threads.startedOn = async (taskId, subject) => {
  const place = await pullRequestWrites.placeOfSubject(taskId, subject)
  if (place?.role === 'author') await pullRequestWatches.work(taskId, place.cwd, place.repoId, place.url)
}
threads.followsPullRequest = (sessionId) => pullRequestWatches.follows(sessionId)
pullRequestWatches.settlesMerged = (sessionId) => threads.idleAfterMerge(sessionId)
pullRequestWatches.settleMerged = (sessionId, pr) => threads.doneAfterMerge(sessionId, pr)
threads.mergedHeads = (taskId, repoId) =>
  pullRequestIndex.mergedOf(taskId, repoId).flatMap(({ headCommit }) => headCommit ?? [])
threads.readPullRequest = async (taskId, fresh) => {
  try {
    if (fresh) await pullRequestIndex.rereadOpen(taskId)
    const known = pullRequestIndex.forTask(workspace.getTask(taskId))
    if (known?.state === 'open') return 'open'
    // What the index read of a thread's own pull requests decides; a delivery noted before a merge says nothing then.
    if (!known && lifecycleFacts.read(taskId)?.delivered?.via === 'pull-request') return 'open'
    if (known) return known.state
    // Nothing linked yet: the pushed branch may still have one the forge knows.
    let read: PullRequestRead = 'none'
    for (const binding of workspace.listBindings(taskId)) {
      if (!binding.taskBranch || !existsSync(binding.cwd)) continue
      const status = await pullRequestStatus(binding.cwd).catch(() => null)
      if (!status || ['no-cli', 'signed-out', 'choose-account'].includes(status.availability)) return 'unreadable'
      if (status.pullRequest?.state === 'open') return 'open'
      if (status.pullRequest) read = status.pullRequest.state
    }
    return read
  } catch {
    return 'unreadable'
  }
}
threads.releaseWorktree = (taskId) => releaseThreadWorktrees(taskId, false)
threads.routinesInto = (taskId) => routines.namesInto(taskId)
threads.deliveries = {
  delivered: (taskId) => {
    if (lifecycleFacts.read(taskId)?.delivered) return true
    try {
      const pullRequest = pullRequestIndex.forTask(workspace.getTask(taskId))
      return !!pullRequest && pullRequest.state !== 'closed'
    } catch {
      return false
    }
  },
}
const threadForks = new ThreadForks({
  agents,
  workspace,
  threads,
  invoke: async (method, args) => await origin.run({ network: false }, () => dispatcher.invoke(method, args)),
})
const delegation = new Delegation({ db, agents, workspace, threads, subagents: subagentGate, reach: reachOf })
routines.admission = admission
// A thread's checkout goes to a private ref on its remote at checkpoints, and linked hosts with the project learn of it,
// so the thread can continue there when this host goes offline.
const threadCheckpoints = new ThreadCheckpoints(
  db,
  workspace,
  agents,
  threads,
  agentHosts,
  { hostId, name: () => hostNames.display() },
  changed,
)
const workSplits = new WorkSplits({
  workspace,
  agents,
  threads,
  remote: {
    start: (...args) => remoteThreads.start(...args),
    whereIs: (threadId) => remoteThreads.whereIs(threadId),
    invoke: (id, method, args) => agentHosts.invoke(id, method, args),
  },
  checks: (task) => pullRequestIndex.checksOf(task),
  pullRequest: (task) => pullRequestIndex.forTask(task),
  // The thread's own pull-request writes decide: posted at once in Full access, otherwise waiting for the person.
  comment: async (taskId, url, body) => {
    const session = agents
      .list(taskId)
      .filter((entry) => !entry.parentId)
      .at(-1)
    if (!session) throw new Error('That thread has no agent.')
    await pullRequestWrites.request(session.id, url, { kind: 'comment', body })
  },
  owns: (deviceId, taskId) => threads.ownedByHost(deviceId, taskId),
  projectPlace: (...args) => projectWork.placeFor(...args),
  changed,
})
threads.useSplits(workSplits)
// Channels reach their conversations' threads through the same methods a person's client calls; Can ask senders' work is priced as
// routines' is, so a channel's limit reads like a routine's.
const channelLanguage = () =>
  workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).language === 'id' ? 'id' : 'en'
// `/clear` from a thread's message box or a chat app starts the thread over, as a coding agent's own CLI does.
const threadClear = new ThreadClear(
  workspace,
  agents,
  () => send('workspace:changed', {}),
  (taskId) => isInAppChat(db, taskId),
  {
    isConversation: (taskId) => isConversationThread(db, taskId) || isAskerThread(db, taskId),
    removeAttachment: (id) => attachmentStore.remove(id),
  },
)
const chatInstructions = new ChatInstructionsService(db, () => send('workspace:changed', {}))
const chatContext = new ChatContextService(db, (taskId) => {
  send('workspace:changed', {})
  threadTitles.look(taskId)
})
const projectWork = new ProjectWork({
  db,
  workspace,
  session: (id) => agents.get(id),
  context: chatContext,
  reach: reachOf,
  // After the event that caused it, so the line follows the call it is about.
  record: (id, event) => queueMicrotask(() => agents.recordProjectContext(id, event)),
  alsoWrites: (id, root) => reviews.alsoWrites(id, root),
  ask: async (sessionId, question, signal) => {
    const reply = await agents.askQuestion(
      sessionId,
      {
        blocking: true,
        questions: [
          {
            id: 'choice',
            question,
            header: 'Context',
            multiSelect: false,
            options: ['Use it', 'Cancel'].map((label) => ({ label, description: '' })),
          },
        ],
      },
      signal,
    )
    return reply.answers.choice === 'Use it'
  },
})
threads.projectWork = projectWork
threads.reach = (sessionId) => reachOf(agents.get(sessionId))
agents.writesElsewhere = (id, cwd) => projectWork.writesAt(id, cwd)
// Old tool details in every thread, and old messages in chats, are cleared in the hourly cleanup sweep.
const historyTrim = new HistoryTrim(db, {
  isConversation: (taskId) => isConversationThread(db, taskId),
  threadOpen: (taskId) => {
    try {
      const task = workspace.getTask(taskId)
      return task.status !== 'archived' && !task.doneAt
    } catch {
      return false
    }
  },
  removeAttachment: (id) => attachmentStore.remove(id),
  removingMessages: (sessionId) => agents.keepLoginRecord(sessionId),
  messagesRemoved: (sessionId, seq) => reviews.messagesCleared(sessionId, seq),
  rewound: (sessionId) => agents.historyTrimmed(sessionId),
  getState: (key, fallback) => workspace.getAppState(key, fallback),
  setState: (key, value) => workspace.setAppState(key, value),
})
// A chat's agent is told with each message which work it already has going, so it continues that work there.
// Each thread carries its agent's state, goal and wait for room, so one queued for a host slot never reads as finished.
agents.scratchpad = (taskId) => workspace.scratchpads.ensure(taskId)
agents.worktreeMissing = (taskId) => workspace.worktreeMissing(taskId)
agents.restoreFolder = async (taskId) => {
  const restored = await workspace.bringWorktreesBack(taskId)
  if (restored.length) send('workspace:changed', {})
  return restored
}
agents.scratchpadFull = (taskId) => workspace.scratchpads.fullMessage(taskId)
agents.threadHold = (taskId) => threadHolds({ computer, admission, agents, commandQueue, pauser })(taskId)
agents.turnNote = (session) => {
  if (!isConversationThread(db, session.taskId)) return null
  const holdOf = threadHolds({ computer, admission, agents, commandQueue, pauser })
  return workNote(
    workspace.chatWork(session.taskId, workspace.getAppState<number>(chatClearedKey(session.taskId), 0)).map((task) => {
      const main = agents
        .list(task.id)
        .filter((agent) => !agent.parentId)
        .at(-1)
      const goal = main ? agents.goalOf(main.id) : null
      return {
        ...task,
        executionState: main?.state,
        hold: holdOf(task.id),
        goalState:
          goal && goal.status !== 'completed' && !goal.closed
            ? {
                status: goal.status,
                objective: goal.objective,
                ...(goal.pausedBy ? { pausedBy: goal.pausedBy } : {}),
                ...(goal.waiting ? { waiting: goal.waiting } : {}),
              }
            : null,
        pullRequest: pullRequestIndex.forTask(task),
      }
    }),
  )
}
// Chat in Ramu: the person's chats inside the app, made as a chat app's conversations are.
const inAppChat = new InAppChat(db, workspace, channelLanguage, () => send('workspace:changed', {}))
agents.threadCommand = (sessionId, text) =>
  threadClear.command(sessionId, text, (error) => console.error('Clearing a thread:', error))
const artifactExports = new ArtifactExports(db)
const channelBridge = new ChatBridge(
  db,
  workspace,
  agents,
  async (method, args) => await origin.run({ network: false }, () => dispatcher.invoke(method, args)),
  notices,
  (sessions, since) => routines.meter.usd(sessions, since),
  threadClear,
  {
    dataDir: userData,
    attachments: attachmentStore,
    folderOf: (taskId) => workspace.scratchpads.pathOf(taskId),
    exportArtifact: async (sessionId, id, format) => {
      const document = pages.has(id)
        ? pages.document(id)
        : interactive.get(sessionId, id, interactive.latest(sessionId, id).version)
      const formats = hostExportFormats(artifactKind(document.reference.kind))
      return artifactExports.make(document, formats.includes(format) ? format : 'pdf')
    },
  },
)
const voiceNotes = new VoiceNotes(
  join(userData, 'voice-notes'),
  (key, fallback) => workspace.getAppState(key, fallback),
  (key, value) => workspace.setAppState(key, value),
  () => send('channels:changed', null),
)
const channels = new ChannelService(
  channelBridge,
  (key, fallback) => workspace.getAppState(key, fallback),
  (key, value) => workspace.setAppState(key, value),
  (kind, secret, channel) => {
    if (kind === 'whatsapp')
      // The linked device's keys stay in the profile, apart from app state and settings, and go when it is unlinked.
      return new WhatsAppTransport(join(userData, 'whatsapp', channel.id), channel.pairing, channelLanguage)
    const token = secret?.token ?? ''
    if (kind === 'slack') return new SlackTransport(token, secret?.appToken ?? '')
    return kind === 'discord'
      ? new DiscordTransport(token)
      : new TelegramTransport(token, fetch, undefined, channelLanguage)
  },
  () => {
    void externalTools.peopleChanged()
    send('channels:changed', null)
  },
  channelLanguage,
  undefined,
  undefined,
  (name, bytes) => attachmentStore.save(name, bytes),
  voiceNotes,
)
// People allowed before could have repositories read for them and now can't, so the owner hears it once, until it is read.
if (workspace.getAppState<string | null>(ACCESS_NOTICE, null) === null)
  workspace.setAppState(ACCESS_NOTICE, channels.answersOthers() ? 'due' : 'read')
if (workspace.getAppState<string | null>(ACCESS_NOTICE, null) === 'due')
  notices.raise({
    id: ACCESS_NOTICE,
    taskId: '',
    sessionId: '',
    kind: 'reminder',
    title: translate(channelLanguage(), 'People who can ask in your chat apps no longer read your repositories'),
    body: translate(
      channelLanguage(),
      'To let someone read one, open Settings → Hosts and devices → Chat apps and their entry in People.',
    ),
    at: Date.now(),
  })
setPersonServers((chatApp) => channels.serversFor(chatApp))
adoptShared = () => adoptSharedServers(getMcpConnector(), channels)
try {
  adoptShared()
} catch (error) {
  console.error('Moving servers shared in chat apps to their people:', error)
}
// Work asked in a channel conversation gets its answer there, which is its notice.
mobilePush.originOf = (sessionId, kind) => {
  // A call by someone who can ask is put to the owner in their direct messages; their own chat only hears it waits.
  if (kind === 'input' && answersAsker(db, agents.get(sessionId).taskId))
    return channels.ownerPlace(threadChatApp(db, agents.get(sessionId).taskId)!.id)
  const origin = channels.originOf(sessionId)
  // A routine's run posts its result to the conversation that asked, which is the notice that it ended. A question in it
  // still reaches the person the usual way, as nothing is said there until the end.
  const asked = !origin && kind !== 'input' ? routines.answersTo(sessionId) : null
  const place = asked ? conversationPlace(db, asked) : null
  return origin ?? (place ? { channel: place.channelId, conversation: place.conversationId } : undefined)
}
// Every linked host that sees the same event agrees which of them tells the person.
const noticeClaims = new NoticeClaims(
  {
    getState: (key, fallback) => workspace.getAppState(key, fallback),
    setState: (key, value) => workspace.setAppState(key, value),
  },
  agentHosts,
  hostId,
)
// Routines started by a connected service's events read it with the saved sign-in and no model.
const connectorTriggers = new ConnectorTriggers(routines, {
  connected: async (need) => {
    if (need === 'issues') return (await issues.list({ limit: 1 })).available
    if (need === 'github')
      return (await githubAvailability(homedir())) === 'ready' || (await gitlabSignedIn().catch(() => false))
    if (need === 'slack') return channels.list().some((channel) => channel.kind === 'slack')
    const servers = need === 'mail' ? MAIL_SERVERS : CALENDAR_SERVERS
    return connectors
      .list()
      .some(
        (connector) =>
          connector.enabled &&
          connector.credentials.some((slot) => slot.state === 'saved') &&
          !!connector.parts?.some((part) => part.on && servers.includes(part.server)),
      )
  },
  watches: () => true,
  items: async (rule, routine) => {
    // Reactions arrive over the Slack channel as they happen; the routine starts once for each message it has not seen.
    if (rule.event === 'slack-reaction')
      return {
        items: channels
          .slackReactions()
          .filter((reaction) => reaction.name === rule.emoji)
          .map((reaction) => ({
            key: `slack-reaction:${reaction.key}`,
            summary: clipText(`:${reaction.name}: on ${reaction.sender || 'a message'}: ${reaction.text}`, 200),
            fields: {
              emoji: reaction.name,
              workspace: reaction.channel,
              channel: reaction.conversation,
              ts: reaction.messageId,
              author: reaction.sender,
              text: clipText(reaction.text, 4000),
            },
          })),
      }
    const projectId = routine.projectId === NO_PROJECT ? null : routine.projectId
    if (rule.event === 'mail-received')
      return newMail(await connectors.suiteParts(MAIL_SERVERS, projectId), rule.match, Date.now())
    if (rule.event === 'meeting-soon')
      return meetingsSoon(
        await connectors.suiteParts(CALENDAR_SERVERS, projectId),
        rule.minutesBefore ?? 15,
        Date.now(),
      )
    if (rule.event === 'issue-assigned')
      return assignedIssues(
        await issues.list({ mine: true, state: 'open', tracker: rule.tracker, limit: ISSUE_PAGE_MAX }),
        rule.tracker,
      )
    if (rule.event !== 'review-requested') return { items: [] }
    // The project's checkout signs in to GitHub as the project's account; without a project, the host's own sign-in.
    const checkout =
      routine.projectId === NO_PROJECT ? undefined : (await githubCheckouts(workspace, routine.projectId))[0]
    const cwd = checkout?.root ?? homedir()
    const githubReady = (await githubAvailability(cwd)) === 'ready'
    const [involved, gitlab] = await Promise.all([
      githubReady ? listInvolvedPullRequests(cwd) : [],
      gitlabReviewRequests(),
    ])
    // GitHub's reviews carry no account, as they did before GitLab joined, so routines already watching keep their place.
    const github = involved
      .filter(({ pr }) => pr.group === 'review')
      .map(({ repository, pr }) => ({
        key: `review:${pr.url}`,
        summary: `Review ${repository}#${pr.number} · ${pr.title}`,
        fields: {
          repository,
          number: pr.number,
          title: pr.title,
          url: pr.url,
          author: pr.author,
          branch: pr.headBranch,
        },
      }))
    const merges = gitlab.requests.map(({ origin, project, pr }) => ({
      key: `review:${pr.url}`,
      source: `gitlab:${origin}`,
      summary: `Review ${project}!${pr.number} · ${pr.title}`,
      fields: {
        repository: project,
        number: pr.number,
        title: pr.title,
        url: pr.url,
        author: pr.author,
        branch: pr.headBranch,
      },
    }))
    return {
      items: [...github, ...merges],
      sources: [...(githubReady ? [''] : []), ...gitlab.origins.map((origin) => `gitlab:${origin}`)],
    }
  },
})
threads.identity = () => ({ id: hostId, name: hostNames.display() })
threads.gitEmail = (place) =>
  place.projectId !== undefined
    ? identities.email(place.projectId === NO_PROJECT ? null : place.projectId)
    : identities.email({
        id: 'new',
        folders: place.folder ? [place.folder] : [],
        remotes: place.remote ? [place.remote] : [],
      })
/** Asks this host's own desktop app to do something only it can: a native dialog, or installing an update. */
function askDesktop(method: string, path?: string): Promise<unknown> {
  const closed = () => new Error(`This opens a window, so open the Ramu app on ${hostNames.display()} first.`)
  if (!hostClients.size) return Promise.reject(closed())
  const requestId = randomUUID()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      nativeRequests.delete(requestId)
      reject(new Error('Desktop action timed out'))
    }, 120000)
    nativeRequests.set(requestId, { resolve, reject, timer })
    // Exactly one UI owns a desktop dialog/action.
    const client = hostClients.values().next().value
    if (
      !client ||
      !writeEvent(
        client,
        `data: ${JSON.stringify({ channel: 'host:request', payload: { requestId, method, path } })}\n\n`,
      )
    ) {
      clearTimeout(timer)
      nativeRequests.delete(requestId)
      reject(closed())
    }
  })
}

const dispatcher = createDispatcher(
  {
    userData,
    canAdministerIntegrations: () => {
      const caller = origin.getStore()
      return mayAdministerIntegrations(
        {
          network: caller?.network === true,
          device: caller?.device,
          encrypted: caller?.encrypted,
          trustedNetwork: caller?.trustedNetwork,
        },
        (id, permission) => devices.allows(id, permission),
      )
    },
    administerBlock: () => {
      const caller = origin.getStore()
      return administerBlock(
        {
          network: caller?.network === true,
          device: caller?.device,
          encrypted: caller?.encrypted,
          trustedNetwork: caller?.trustedNetwork,
        },
        (id, permission) => devices.allows(id, permission),
      )
    },
    callerIsLocal: () => origin.getStore()?.network !== true,
    // Only a caller on this computer can reach the loopback server.
    loopbackPort: () => {
      if (origin.getStore()?.network === true) return undefined
      try {
        return (mcpHttp.address() as import('node:net').AddressInfo | null)?.port
      } catch {
        return undefined
      }
    },
    browserDevice: () => (origin.getStore()?.network ? origin.getStore()?.deviceId : 'local'),
    callerName: () => {
      const caller = origin.getStore()
      if (!caller?.network) return hostNames.display()
      return devices.list().find((device) => device.id === caller.deviceId)?.name
    },
    browserGrantEligible: (id) => devices.list().some((device) => device.id === id && device.role !== 'viewer'),
    callerIsViewer: () => {
      const caller = origin.getStore()
      return (
        !!caller?.network && devices.list().some((device) => device.id === caller.deviceId && device.role === 'viewer')
      )
    },
    send,
    native: (method, path) => {
      if (origin.getStore()?.network)
        return Promise.reject(
          new Error(
            'This opens a window on the host that runs Ramu, so it is not available from another host yet. Do it on that host.',
          ),
        )
      return askDesktop(method, path)
    },
    // Installing an update the person asked for from any device; the desktop app itself checks the build may install.
    desktopApp: {
      attached: () => hostClients.size > 0,
      installUpdate: async (version) => void (await askDesktop('installUpdate', version)),
      onInstalled: (listener) => {
        installedAppReported = listener
      },
      onInstallReport: (listener) => {
        installReported = listener
      },
      whileClosed: (install) => {
        installWhileClosed = install
      },
    },
    // 75 (try again): a service manager set to restart only on failure still starts the new build.
    restartService: () => void stop('restart to run the new build', false, 75),
  },
  {
    workspace,
    getMcpConnector,
    mcpDuplicates: (session) => mcpDuplicates(session),
    threadChatApp: (taskId) => threadChatApp(db, taskId),
    connectors,
    plugins,
    linkedHosts: () => agentHosts.list().flatMap((host) => host.hostId ?? []),
    identities,
    account,
    browser: browserBroker,
    hostBrowser,
    computer,
    testDeviceScreens,
    recordings,
    computerVideo,
    computerUpdates,
    terminals,
    resources,
    storage,
    admission,
    commandQueue,
    servers,
    testDevices,
    simlockUpdates,
    agents,
    threadTitles,
    interactive,
    pages,
    artifactExports,
    pageAi,
    notifyPage,
    publicPages,
    publicPageTunnel,
    routines,
    routineFailover,
    linkedThreads,
    threadCheckpoints,
    connectorTriggers,
    pullRequestWatches,
    conflictWork,
    fixWork,
    livePullRequests,
    pullRequestIndex,
    lifecycleFacts,
    issues,
    pullRequestDrafts,
    pullRequestWrites,
    mergeWaits,
    checksReruns,
    settingsChanges,
    toolSuggestions: suggestions.service,
    reviews,
    memory,
    learning,
    externalSkills,
    autonomyActivity,
    diagnostics,
    problems,
    telemetry,
    rules,
    ruleFiles,
    notices,
    pauser,
    threads,
    threadForks,
    remoteThreads,
    workSplits,
    channels,
    voiceNotes,
    personServers: () => {
      const { policy } = getMcpConnector()
      return policy
        .snapshot()
        .connections.filter((connection) => !connection.split && outsideProjects(connection.id))
        .map(({ id, name, enabled }) => {
          // Only an agent the host can hold to a person's limit answers them.
          const tools = [...ASKER_PROVIDERS].flatMap((provider) => policy.toolsFor(id, provider))
          return { id, name, tools, ...(enabled && tools.length ? {} : { off: true as const }) }
        })
    },
    inAppChat,
    chatInstructions,
    chatContext,
    chatPause,
    threadClear,
    historyTrim,
    submittedRequests: new SubmittedRequests(db),
  },
)
// After the dispatcher exists: a message that arrives at once goes through it.
routines.post = (target, text) => channels.post(target, text)
routines.chatAppOf = (taskId) => {
  const place = conversationPlace(db, taskId)
  return place && channels.kindOf(place.channelId)
}
routines.answer = async (taskId, answer) => {
  const place = conversationPlace(db, taskId)
  if (!place) throw new Error('The chat app conversation this routine answers in is gone.')
  await channels.answerIn(place, taskId, answer)
}
routines.answerLost = ({ runId, name, sessionId, error }) =>
  notices.raise({
    id: `routine-answer:${runId}`,
    taskId: sessionId ? agents.get(sessionId).taskId : '',
    sessionId: sessionId ?? '',
    kind: 'reminder',
    title: name,
    body: `Its result did not reach the chat app. ${error}`,
    at: Date.now(),
  })
channels.start()
noticeRouter.resume()
const startedAt = Date.now()
let stopping = false
async function stop(reason: string, intentional = false, exitCode = 0, restart?: PreparedRestart) {
  // A profile that cannot be written, being deleted or on a full disk, must not keep the service running.
  if (intentional)
    try {
      writeFileSync(stoppedPath, String(Date.now()))
    } catch (error) {
      console.error('Could not record that the service was stopped:', error)
    }
  if (stopping) return
  stopping = true
  // Every ending says why, or a restart nobody asked for cannot be told from one somebody did.
  console.log(`${new Date().toISOString()} Ramu service ${process.pid} stopping: ${reason}`)
  // First, so an agent the shutdown ends while the rest winds down is recovered, not recorded as failed.
  agents.beginShutdown()
  // While the push service and the linked channels can still be reached.
  await noticeRouter.stop()
  clearInterval(tick)
  sleepWatch.stop()
  measuring.commands?.stop()
  // Nothing this service suspended may stay suspended once it is gone.
  pauser?.stop()
  sessionWork.stop()
  threadWork.stop()
  clearInterval(failoverTick)
  clearInterval(closedInstallTick)
  clearInterval(checkpointTick)
  clearInterval(pauseTick)
  githubAppEvents.stop()
  await linkOffline()
  tunnels.stop()
  publicPages.close()
  phoneForwards.closeAll()
  await forgeTriggers.stop()
  await connectorTriggers.stop()
  await checkTriggers.stop()
  await routines.stop()
  await pullRequestWatches.stop()
  await pullRequestIndex.stop()
  secretFiles.stop()
  await threads.stop()
  await channels.stop()
  await voiceNotes.stop()
  // Capture after the scheduler drains, so a chat that finished during that wait is not resumed.
  if (!intentional) agents.prepareForRestart()
  reviews.stop()
  telemetry.close()
  await threadTitles?.stop()
  computerVideo.closeAll()
  // The app-control helper is a child process; end it with the server.
  computerUpdates.close()
  simlockUpdates.close()
  void ocuBackend.close()
  agents.stopAll(!intentional)
  await Promise.all(workspace.listTasks().flatMap((task) => agents.list(task.id).map((s) => agents.stopAndWait(s.id))))
  await Promise.all(workspace.listTasks().flatMap((task) => agents.list(task.id).map((s) => reviews.complete(s.id))))
  await Promise.all([reviews.settle(), memory.settle(), learning.settle()])
  terminals.closeAll()
  await externalTools.close()
  await mcpConnector?.close()
  await hostBrowser.close()
  dispatcher.close()
  for (const c of clients) c.end()
  for (const r of nativeRequests.values()) {
    clearTimeout(r.timer)
    r.reject(new Error('Service stopping'))
  }
  clearInterval(heartbeat)
  clearInterval(pushReceipts)
  mobileLiveActivities.dispose()
  stopPresenceNetwork()
  void advertiser.stop()
  presence.close()
  clearTimeout(remoteRetry)
  mcpHttp.close()
  localSockets.close()
  runtime.close()
  sockets?.close()
  try {
    remote?.close()
  } catch {}
  await readPool.close()
  freePages.stop()
  // Once, for a profile made before incremental vacuum: the VACUUM that converts it runs here, where nothing waits on it.
  try {
    if (convertAtStop(db)) console.log('Converted ramu.db to return free space in steps')
  } catch (error) {
    console.error('Could not convert ramu.db to incremental vacuum:', error)
  }
  db.close()
  try {
    unlinkSync(socketPath)
  } catch {}
  // The replacement starts only now, once the socket and database are free for it.
  try {
    restart?.beforeExit?.()
  } catch (error) {
    console.error('[ramu] could not start the restarted service', error)
    // A failure exit at least lets a service manager, if any, start it again.
    exitCode = RESTART_EXIT_CODE
  }
  process.exit(exitCode)
}
async function rawBody(req: import('node:http').IncomingMessage, limit = MAX_REQUEST_BYTES): Promise<string> {
  let bytes = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > limit) throw new Error('Request is too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}
// An MCP request body as JSON; its own transport validates it.
const body = async (req: import('node:http').IncomingMessage): Promise<unknown> => decodeInvoke(await rawBody(req))
const capabilities = (): Capability[] => [
  CAPABILITIES.invoke,
  CAPABILITIES.events,
  CAPABILITIES.mobileCompanion,
  CAPABILITIES.liveActivities,
  CAPABILITIES.hostBrowser,
  CAPABILITIES.hostRequests,
  CAPABILITIES.operationKeys,
  CAPABILITIES.bulkConfigure,
  ...(reachable() ? [CAPABILITIES.remote, CAPABILITIES.pairing, CAPABILITIES.renewal, CAPABILITIES.webSocket] : []),
]
// Event streams of network clients stay open, so a revoked device must be cut off here, not only refused on its next request.
const remoteStreams = new Map<EventSink, string | undefined>()
const stillAuthorized = (header: string | undefined) => remoteAccess.authorized(header)
// A phone's dev-server forwards: one listener each, closed by its viewer, after 30 minutes or when the device goes.
const phoneForwards = new PhoneForwards()
const dropRevoked = () => {
  for (const [stream, header] of remoteStreams) if (!stillAuthorized(header)) stream.end()
  phoneForwards.keepOnly((id) => devices.list().some((device) => device.id === id && device.role !== 'viewer'))
}
const json = { 'Content-Type': 'application/json' }
// Results of keyed mutations, kept briefly so a retry after a lost reply returns the first outcome instead of running twice.
const operations = new OperationLog<unknown>(10 * 60_000, 500)
// Identifies this server run; a client that sees it change knows the host restarted and every cursor it held is void.
const runEpoch = randomUUID()
/** A call the device may not make: answered as a refusal, not as a failure of the call. */
class InvokeRefused extends Error {}
/** Grants Agents to a device already holding Terminals, without asking; false when the person here must decide. */
function grantAgentsOnItsOwn(deviceId: string): boolean {
  if (!devices.agentsFollowTerminal(deviceId)) return false
  devices.setPermission(deviceId, 'agents', { until: null })
  permissionRequests.clear(deviceId, 'agents')
  send('device:permissions', {})
  return true
}
/**
 * Why a paired host's agents may not act here now. Agents switched off asks the person here, once while a request
 * waits, so the agents there can try again when it is allowed; only Blocked reads as turned off.
 */
function hostAgentsRefusal(device: DeviceInfo): string | null {
  const owner = devices.agentsOwner(device)
  if (!owner || devices.blocked(owner.id).includes('agents'))
    return 'The person on this host turned off Agents for that computer.'
  if (grantAgentsOnItsOwn(owner.id)) return null
  if (!permissionRequests.pendingFor(owner.id).includes('agents')) permissionRequests.ask(owner, 'agents')
  if (permissionRequests.declinedUntil(owner.id, 'agents') !== null)
    return 'The person on this host declined Agents for that computer a moment ago. Try again later.'
  return 'Agents for that computer is off here, so the person on this host was asked to allow it. Try again once they have.'
}
/**
 * Runs one named call for a client of either transport. `after` is work to start once the answer has been sent, for a
 * call that stops this process. Both the HTTP route and the WebSocket go through here, so they share authorization,
 * local-only restrictions and keyed-mutation recovery.
 */
async function performInvoke(
  remote: boolean,
  device: DeviceInfo | undefined,
  { method, args, operationKey }: InvokeRequest,
  /** The connection the call arrived on, for calls that answer the device where it is. */
  req?: import('node:http').IncomingMessage,
): Promise<{ value: unknown; after?: () => void }> {
  const deviceId = device?.id
  if (operationKey !== undefined && !(typeof operationKey === 'string' && OPERATION_KEY_PATTERN.test(operationKey)))
    throw new Error('Invalid operation key.')
  const refused = remote ? remoteRefusal(device, method, (id, permission) => devices.allows(id, permission)) : null
  if (refused) throw new InvokeRefused(refused)
  if (remote && device?.kind === 'host' && !devices.hostPairingActive(device)) {
    const refusal = hostAgentsRefusal(device)
    if (refusal) throw new InvokeRefused(refusal)
  }
  let value: unknown
  if (method === 'device.permissions') {
    value = device
      ? {
          permissions: devices.permissionsOf(device.id),
          pending: permissionRequests.pendingFor(device.id),
          blocked: devices.blocked(device.id),
        }
      : {
          permissions: Object.fromEntries(DEVICE_PERMISSIONS.map((permission) => [permission, { until: null }])),
          pending: [],
          blocked: [],
        }
  } else if (method === 'device.agentPairing') {
    if (!device) throw new Error('This computer’s agents are already here.')
    value = { code: devices.agentPairingCode(device.id) }
  } else if (method === 'device.rename') {
    // A paired device names itself as this host lists it; this computer has its own name instead.
    if (!device) throw new Error('Rename this host under Settings → Hosts and phones.')
    devices.rename(device.id, hostNameInput.parse(args?.[0] ?? null))
    value = undefined
  } else if (method === 'host.name') {
    const self = device ? devices.list().find((entry) => entry.id === device.id) : undefined
    value = { ...hostNames.info(), ...(self ? { device: { name: self.name, renamed: !!self.pairedName } } : {}) }
  } else if (method === 'device.describe') {
    // This computer itself needs no description; a paired device tells what it runs on, bounded and checked.
    if (device)
      devices.describe(device.id, deviceOsSchema.parse(args?.[0]), z.string().max(200).optional().parse(args?.[1]))
    value = undefined
  } else if (method === 'device.requestPermission') {
    if (!device) throw new Error('This computer already has every permission.')
    if (!isDevicePermission(args?.[0])) throw new Error('Invalid permission')
    if (devices.allows(device.id, args[0])) throw new Error('This device already has that permission.')
    if (devices.blocked(device.id).includes(args[0]))
      throw new Error(
        'The host declined this permission. Ask the person there to allow it in Settings → Hosts and phones.',
      )
    if (permissionRequests.declinedUntil(device.id, args[0]) !== null)
      throw new Error(
        'The host declined this a moment ago. Try again later, or ask the person there to turn it on in Settings → Hosts and phones.',
      )
    if (args[0] !== 'agents' || !grantAgentsOnItsOwn(device.id)) permissionRequests.ask(device, args[0])
  } else if (method === 'device.inviteBack') {
    if (!device) throw new Error('This computer is already here.')
    pairBackInvites.invite(device, args?.[0])
  } else if (method === 'browser.bridge.attach') {
    if (remote || typeof args?.[0] !== 'string' || !desktopClients.has(args[0]))
      throw new Error('A local desktop event stream is required.')
    // A desktop that is gone (quit, crashed) must not keep the browser from a new one that is connected.
    const owner = browserBroker.owner()
    if (owner && owner !== args[0] && !desktopClients.has(owner)) browserBroker.detach(owner)
    value = browserBroker.attach(args[0])
  } else if (method === 'updates.installedApp') {
    // Desktop-only, outside the shared table: a paired device must not decide which release this host has.
    if (remote) throw new Error('Only the desktop app on this host reports which release is installed.')
    installedAppReported(installedAppSchema.parse(args?.[0]))
    value = undefined
  } else if (method === 'updates.installReport') {
    if (remote) throw new Error('Only the desktop app on this host reports how its install goes.')
    installReported(installReportSchema.parse(args?.[0]))
    value = undefined
  } else if (method === 'browser.bridge.ready') {
    if (remote || typeof args?.[0] !== 'string' || typeof args?.[1] !== 'string')
      throw new Error('Invalid local browser connection.')
    browserBroker.ready(args[0], args[1])
  } else if (method === 'browser.bridge.reply') {
    if (
      remote ||
      !Array.isArray(args) ||
      !args.slice(0, 3).every((item) => typeof item === 'string' && item.length <= 100)
    )
      throw new Error('Invalid local browser response.')
    const [clientId, token, requestId] = args as [string, string, string]
    browserBroker.reply(clientId, token, requestId, args[3], typeof args[4] === 'string' ? args[4] : undefined)
  } else if (method === 'host.reply') {
    if (remote) throw new Error('Desktop actions are only available on this host')
    const requestId = args[0]
    const request = typeof requestId === 'string' ? nativeRequests.get(requestId) : undefined
    if (request) {
      clearTimeout(request.timer)
      nativeRequests.delete(requestId as string)
      args[2] ? request.reject(new Error(String(args[2]))) : request.resolve(args[1])
    }
  } else if (method === 'notifications.register') {
    if (!deviceId || typeof args?.[0] !== 'string' || typeof args?.[1] !== 'string')
      throw new Error('Push registration requires a paired phone')
    mobilePush.register(deviceId, args[0], args[1], args[2])
  } else if (method === 'notifications.viewing') {
    const sessionIds = z.array(z.string().min(1).max(200)).max(20).parse(args?.[0])
    // This host's own desktop reaches it with no device; every other caller is a paired device.
    mobilePush.viewing(deviceId ?? 'local', sessionIds, args?.[1] === true)
    if (isOwn(device)) noticeRouter.viewed(sessionIds)
    // A thread on screen counts as opened, so cleanup does not archive what the person still looks at.
    workspace.markOpened(
      sessionIds.flatMap((sessionId) => {
        try {
          return [agents.get(sessionId).taskId]
        } catch {
          return []
        }
      }),
    )
  } else if (method === 'notifications.settled') {
    value = mobilePush.settled()
  } else if (method === 'notifications.elsewhere') {
    value = mobilePush.presentElsewhere(deviceId ?? 'local')
  } else if (method === 'notifications.banner') {
    if (!isOwn(device)) throw new InvokeRefused('Only your own computer can say what you saw.')
    deskBanners.answer(deviceId ?? 'local', args?.[0])
  } else if (method === 'notifications.unregister') {
    if (!deviceId) throw new Error('Push registration requires a paired phone')
    mobilePush.remove(deviceId)
  } else if (method === 'liveActivity.status') {
    if (!deviceId) throw new Error('Live Activities require a paired phone')
    value = { enabled: await mobileLiveActivities.available() }
  } else if (method === 'liveActivity.register') {
    if (!deviceId) throw new Error('Live Activities require a paired phone')
    value = await mobileLiveActivities.register(deviceId, args?.[0])
  } else if (method === 'liveActivity.unregister') {
    if (!deviceId || typeof args?.[0] !== 'string') throw new Error('Live Activities require a paired phone')
    mobileLiveActivities.remove(deviceId, args[0])
  } else if (method.startsWith('terminalThreads.')) {
    // Any process of this OS user can reach the local socket and is trusted like the person; nothing else can.
    if (remote) throw new InvokeRefused('Only a terminal on this host can make this call.')
    value = await terminalCall(method, args)
  } else if (method === 'hostBrowser.phoneForward') {
    // A dev server listening only on loopback, opened in this phone's own browser through a port only it can use.
    if (!remote || !device || device.kind === 'host' || device.role === 'viewer' || !req)
      throw new InvokeRefused('Only a paired owner phone can open a page from the host this way.')
    const [page] = z.tuple([z.string().min(1).max(4000)]).parse(args)
    const target = phoneForwardTarget(page, [network.port, address.port])
    const from = clientAddress(req, publicTunnel())
    const peer = phoneForwardPeer(req.socket.remoteAddress, req.socket.localAddress, from.tunneled)
    value = await phoneForwards.open({ deviceId: device.id, ...peer, target })
  } else if (method === 'hostBrowser.phoneForwardClose') {
    if (!remote || !device) throw new InvokeRefused('Only the phone that opened a forward can close it.')
    phoneForwards.close(device.id, z.tuple([z.string().uuid()]).parse(args)[0])
    value = undefined
  } else if (method === 'hostTools.offer') {
    // Another host's tools only wait here for a review by the person on this host; nothing installs or is removed.
    if (!remote || device?.kind !== 'host') throw new InvokeRefused('Only a paired host can make this call.')
    const parsed = toolOfferSchema.safeParse(args?.[0])
    if (!parsed.success) throw new Error(describeValidationError(parsed.error))
    const accepted = takeOffer({ workspace, connectors, getMcpConnector, learning }, parsed.data)
    if (accepted.received || accepted.changes.length) send('toolSync:changed', null)
    value = accepted
  } else if (method.startsWith('hostRoutines.')) {
    // Routine copies, moves and reachability between linked hosts; what arrives runs with this host's own sign-ins and
    // never above the access this host allows that pairing.
    if (!remote || device?.kind !== 'host') throw new InvokeRefused('Only a paired host can make this call.')
    if (method === 'hostRoutines.hello') value = routineFailover.hello()
    else if (method === 'hostRoutines.sync') value = routineFailover.receive(device, args?.[0])
    else if (method === 'hostRoutines.adopt') value = routineFailover.adopt(device, args?.[0])
    else if (method === 'hostRoutines.reachable')
      value = await routineFailover.reachable(z.string().min(1).max(100).parse(args?.[0]))
    else throw new Error(`Unknown method ${method}`)
  } else if (method === 'hostNotices.claim') {
    // A linked host saw an event worth a notice; it tells the person only if no host here saw it first.
    if (!remote || device?.kind !== 'host') throw new InvokeRefused('Only a paired host can make this call.')
    value = noticeClaims.receive(args?.[0])
  } else if (method.startsWith('hostThreads.')) {
    // A paired host's calls reach the thread service directly, with that host's own identity and limits; they never
    // run with this host's local authority.
    if (!remote || device?.kind !== 'host') throw new InvokeRefused('Only a paired host can make this call.')
    if (method === 'hostThreads.start') {
      const parsed = hostThreadRequest.safeParse(args?.[0])
      if (!parsed.success) throw new Error(describeValidationError(parsed.error))
      const request = parsed.data
      const start = () => threads.startForHost(device, request, operationKey)
      value = operationKey ? await runOnce(operations, device.id, operationKey, method, args, start) : await start()
    } else if (method === 'hostThreads.status')
      value = threads.statusForHost(device, z.string().max(100).nullish().parse(args?.[0]))
    // One thread named by its whole id, for an agent there that was given a link to it.
    else if ((method === 'hostThreads.find' || method === 'hostThreads.read') && !devices.readsThreads(device.id))
      throw new InvokeRefused(THREADS_CLOSED)
    else if (method === 'hostThreads.find') value = readsForHosts.has(z.string().min(1).max(100).parse(args?.[0]))
    else if (method === 'hostThreads.read') value = readsForHosts.read(linkedThreadRead.parse(args?.[0]))
    // A linked host's thread, kept so this host can continue it if that host goes offline.
    else if (method === 'hostThreads.checkpoint') value = await threadCheckpoints.receive(device, args?.[0])
    // The host's name and durable id ride along, so a host that starts threads here calls it what it calls itself.
    else if (method === 'hostThreads.projects')
      value = {
        ...threads.projectsForHost(device),
        hostName: hostNames.display(),
        hostId,
        room: admission.spare(),
        instructions: true,
      }
    else if (method === 'hostThreads.models')
      value = await threads.modelsForHost(device, z.string().max(80).nullish().parse(args?.[0]))
    // What the host is using, with only the threads that host started here named.
    else if (method === 'hostThreads.resources')
      value = await resourceTools.forHost(
        device.id,
        z
          .object({ detail: z.boolean().optional(), threadId: z.string().min(1).max(100).optional() })
          .parse(args?.[0] ?? {}),
      )
    else if (method === 'hostThreads.pause' || method === 'hostThreads.resume')
      value = await threads.pauseForHost(
        device,
        z.string().min(1).max(100).parse(args?.[0]),
        method === 'hostThreads.pause',
      )
    else if (method === 'hostThreads.stop')
      value = await threads.stopForHost(device, z.string().min(1).max(100).parse(args?.[0]))
    else if (method === 'hostThreads.message') {
      const [taskId, text, mode] = z
        .tuple([z.string().min(1).max(100), z.string().min(1).max(20_000), z.enum(['queue', 'steer'])])
        .parse(args)
      value = await threads.messageForHost(device, taskId, text, mode)
    } else if (method === 'hostThreads.queue') {
      const [taskId, request] = z.tuple([z.string().min(1).max(100), queueRequest]).parse(args)
      value = await threads.queueForHost(device, taskId, request)
    }
    // A part of a request across projects that the paired host started here: how it stands, whether two of its parts
    // merge, and the comment linking its pull request to the others.
    else if (method === 'hostThreads.part') {
      const [taskId, job, shares] = z
        .tuple([z.string().min(1).max(100), z.string().min(1).max(200), z.array(z.string().min(1).max(500)).max(20)])
        .parse(args)
      value = await workSplits.reportForHost(device.id, taskId, job, shares)
    } else if (method === 'hostThreads.compare') {
      const [a, b] = z.tuple([z.string().min(1).max(100), z.string().min(1).max(100)]).parse(args)
      value = await workSplits.compareForHost(device.id, a, b)
    } else if (method === 'hostThreads.comment') {
      const [taskId, body] = z.tuple([z.string().min(1).max(100), z.string().min(1).max(10_000)]).parse(args)
      value = await workSplits.commentForHost(device.id, taskId, body)
    } else throw new Error(`Unknown method ${method}`)
  } else if (method === 'background.status')
    value = {
      hostId,
      running: true,
      hostname: hostNames.display(),
      platform: process.platform,
      pid: process.pid,
      startedAt,
      build: serviceBuild,
      version: serviceVersion,
      // A service restarted from another device starts its replacement itself when no service manager does.
      restartable: serviceManaged || Boolean(daemonPath),
      installedVersion: (() => {
        const installed = installedService()
        return installed ? runtimeVersion(installed.daemonPath) : undefined
      })(),
      protocol: PROTOCOL_VERSION,
      capabilities: capabilities(),
      access: accessOf(device),
      os: hostOs,
      ...(network.enabled ? { listening: `${network.host}:${network.port}`, tls: Boolean(config.tls) } : {}),
      // For this computer's own command, which SSH runs here: whoever reads it is already signed in to this computer.
      ...(!device && sealKeys.publicKey() ? { sealKey: sealKeys.publicKey()! } : {}),
    }
  // A paired phone may see how this host is reached from anywhere and turn on Ramu Link, and manage the devices paired
  // here (each with the settings permission); how the host is reached and what each device may do stay on the host.
  else if (method === 'network.link') value = { tunnel: networkStatus().tunnel ?? null }
  else if (method === 'network.useLink') {
    await networkMethod('network.setTunnel', [{ kind: 'link' }])
    value = { tunnel: networkStatus().tunnel ?? null }
  } else if (method.startsWith('network.')) {
    if (!remote) value = await networkMethod(method, args)
    else if (device && DEVICE_MANAGEMENT_METHODS.has(method))
      return await deviceManagement.invoke(device, method, Array.isArray(args) ? args : [])
    else throw new Error('Network access is managed from the host running Ramu')
  } else if (method === 'background.stop') {
    return { value: undefined, after: () => void stop(`background.stop from ${deviceId ?? 'this computer'}`, true) }
  } else if (method === 'background.restart') {
    // The desktop app on this computer starts the service again itself; from another device the service does.
    if (!remote) return { value: undefined, after: () => void stop('background.restart from this computer', false, 0) }
    const restart = await prepareRestart(
      {
        userData,
        env: process.env,
        current: { executable: process.execPath, daemonPath },
        home: homedir(),
        platform: process.platform,
        facts: () => {
          const installed = installedService()
          return {
            managed: serviceManaged,
            build: serviceBuild,
            installed: installed
              ? {
                  ...installed,
                  build: runtimeBuild(installed.daemonPath),
                  version: runtimeVersion(installed.daemonPath),
                }
              : null,
            self: { executable: process.execPath, execArgv: process.execArgv, argv: process.argv.slice(1) },
          }
        },
      },
      RESTART_EXIT_CODE,
    )
    const reason = `background.restart from ${deviceId ?? 'a paired device'}`
    return { value: undefined, after: () => void stop(reason, false, restart.exitCode, restart) }
  } else {
    const encrypted = remote
      ? encryptedConnection(
          req?.socket as { encrypted?: boolean; remoteAddress?: string; localAddress?: string } | undefined,
        )
      : true
    const trustedNetwork = remote && !encrypted && trustedNetworkConnection(req?.socket, network)
    const dispatch = async () =>
      await origin.run({ network: remote, deviceId, device, encrypted, trustedNetwork }, () =>
        dispatcher.invoke(method, args),
      )
    value = operationKey
      ? await runOnce(operations, deviceId ?? 'local', operationKey, method, args, dispatch)
      : await dispatch()
  }
  return { value }
}
// Requests over TCP must present the bearer token.
const handle = () => async (req: import('node:http').IncomingMessage, res: ServerResponse) => {
  try {
    // A player on a paired device streams a video attachment by its single-file address, which is its own permission.
    // From outside, whoever carries it could read the address and the file, so apps ask for files over their sealed connection.
    if (!clientAddress(req, publicTunnel()).tunneled) {
      if (serveAttachmentStream(req, res, attachmentStore) || serveFileStream(req, res)) return
    }
    if (sendToBrowserPage(req, res, { page: config.browserPage, address: publicCandidates()[0]?.url })) return
    // A service's redirect after sign-in arrives from a browser with no device token; the transaction's state is the proof.
    if (req.method === 'GET' && (req.url ?? '').split('?')[0] === HOSTED_CALLBACK_PATH) {
      const outcome = await completeOAuthCallback(new URL(req.url ?? '/', 'http://host'))
      res
        .writeHead(outcome.ok ? 200 : 400, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
        .end(oauthPage(outcome.message))
      return
    }
    // A webhook carries no device token: its unguessable address and the routine's signature check stand in for one.
    const hookPath = (req.url ?? '').split('?')[0] ?? ''
    if (req.method === 'POST' && hookPath.startsWith(LIVE_PULL_REQUEST_PATH)) {
      const raw = await readWebhookBody(req)
      const answer = raw
        ? livePullRequests.receive(decodeURIComponent(hookPath.slice(LIVE_PULL_REQUEST_PATH.length)), req.headers, raw)
        : { status: 413 }
      res.writeHead(answer.status).end()
      return
    }
    if (req.method === 'POST' && hookPath.startsWith(WEBHOOK_PATH)) {
      const raw = await readWebhookBody(req)
      const answer = raw
        ? webhooks.receive(decodeURIComponent(hookPath.slice(WEBHOOK_PATH.length)), req.headers, raw)
        : ({ status: 413, error: 'The request is too large' } as const)
      res
        .writeHead(answer.status, json)
        .end(JSON.stringify('delivery' in answer ? { outcome: answer.delivery.outcome } : { error: answer.error }))
      return
    }
    const device = await remoteAccess.accept(req, res)
    if (device === undefined) return
    const path = (req.url ?? '/').split('?')[0]
    // Calls and events travel only on the WebSocket (`/socket`); HTTP here is for pairing, renewal and health, which
    // happen before a socket can be authenticated, and for this one check that a token is still accepted.
    if (path === '/session' && req.method === 'GET') {
      res
        .writeHead(200, { ...json, 'Cache-Control': 'no-store' })
        .end(JSON.stringify({ access: accessOf(device), protocol: PROTOCOL_VERSION }))
      return
    }
    res.writeHead(404).end()
  } catch (error) {
    if (!res.headersSent) res.writeHead(400, json)
    res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
  }
}
// The local service speaks only the WebSocket, over its unix socket: every other request is refused.
const runtime = createServer((_req, res) => res.writeHead(404).end())
let remote: ReturnType<typeof createServer> | null = null
let remoteError: string | null = null
/** Who holds the port while `remoteError` is EADDRINUSE, when it could be found. */
let remoteHolder: PortHolder | null = null
let remoteRetry: NodeJS.Timeout | undefined
// What agents read and free of this host's resources, each stop through the path the person's own Stop takes.
const resourceTools = new ResourceTools({
  snapshot: (fresh) => resources.snapshot(fresh),
  host: () => resources.host(),
  servers: () => servers.list(),
  stopServer: (taskId, pid, port) => servers.stop(taskId, pid, port),
  stopDaemons: (taskId) => servers.stopDaemons(taskId),
  stopIdleAgents,
  stopAgent: async (sessionId) => {
    pullRequestWatches.stopForSession(sessionId)
    await agents.stopForResources(sessionId)
  },
  stopCommand: (taskId, id) => void terminals.stopBackground(taskId, id),
  closeTerminal: (id) => terminals.close(id),
  stopDevice: async (taskId) => {
    testDeviceScreens.revoke(taskId)
    await testDevices.releaseThread(taskId)
  },
  sessions: () => agents.all(),
  task: (taskId) => workspace.getTask(taskId),
  projectName: (projectId) => workspace.listProjects().find((project) => project.id === projectId)?.name,
  related: (taskId) => threads.related(taskId),
  manages: (taskId) => !isReadOnlyThread(db, taskId),
  ownedByHost: (deviceId, taskId) => threads.ownedByHost(deviceId, taskId),
  hostName: () => hostNames.display(),
  remotes: () => agentHosts.list().map(({ id, name }) => ({ id, name })),
  remote: (id, method, args) => agentHosts.invoke(id, method, args),
})
// Per-agent bearer credentials bind tool calls to their originating chat, including no-project chats.
const toolTokens = new ToolTokens()
const sessions = new Map<
  string,
  { session: AgentSessionInfo; toolSearch: boolean; browser?: import('@ramu/shared/browser').AgentBrowserPreferences }
>()
/** Answers one request of a session's tool server. */
async function serveMcp(
  server: McpServer,
  source: Pick<AgentSessionInfo, 'provider'>,
  req: IncomingMessage,
  res: ServerResponse,
) {
  // Claude Code gives up on a call that sends nothing for five minutes, and Ramu never hears it did. Its calls are
  // answered as a stream so a long wait (a question, a command) can send progress; other clients keep plain JSON.
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: source.provider !== 'claude-code',
  })
  res.on('close', () => {
    void transport.close()
    void server.close()
  })
  try {
    await server.connect(transport)
    await transport.handleRequest(req, res, await body(req))
  } catch {
    if (!res.headersSent) res.writeHead(500).end()
  }
}
const mcpHttp = createServer(async (req, res) => {
  // A player on this computer (the desktop app) streams a video attachment by its single-file address.
  if (serveAttachmentStream(req, res, attachmentStore)) return
  const token = req.headers.authorization?.replace(/^Bearer /, '')
  const connection = token ? sessions.get(token) : undefined
  const source = connection?.session
  const [mcpPath, mcpQuery] = (req.url ?? '').split('?')
  if (!source || (mcpPath !== '/mcp' && mcpPath !== '/mcp/external' && mcpPath !== '/mcp/repositories') || stopping) {
    res.writeHead(401).end()
    return
  }
  if (req.method !== 'POST') {
    res.writeHead(405).end()
    return
  }
  if (mcpPath === '/mcp/external') {
    // External tools stay off the trusted Ramu registry: a separate endpoint and server name, gated by MCP connector policy.
    try {
      await externalTools.serve(externalSource(source), req, res, await body(req))
    } catch {
      if (!res.headersSent) res.writeHead(500).end()
    }
    return
  }
  // Someone who may only ask gets none of Ramu's tools, whatever their thread was started with (see askerLimit.ts):
  // only the few that read the repositories the owner opened to them.
  const asks = answersAsker(db, source.taskId)
  if (asks !== (mcpPath === '/mcp/repositories')) {
    res.writeHead(403).end()
    return
  }
  if (asks)
    return serveMcp(
      repositoryServer(() => askerRepositories(source.taskId)),
      source,
      req,
      res,
    )
  const target = new McpServer({ name: 'ramu', version: '0.1.0' })
  // OpenCode lists the always-loaded tools from one entry and reaches the rest through execute from another.
  const subset = new URLSearchParams(mcpQuery ?? '').get('tools')
  const registry = new ToolRegistry(
    target,
    connection!.toolSearch,
    subset === 'always' || subset === 'deferred' ? subset : undefined,
    {
      ...autonomyHooks(source),
      // Every provider reads Ramu's tool results the same way, so the cap is applied here rather than per runtime.
      deliver: (name, result) => capToolResult(result, (text) => toolOutputFiles().save(source.taskId, name, text)),
    },
  )
  const server = registry.server
  const browser = connection!.browser ?? DEFAULT_AGENT_BROWSER_PREFERENCES
  registerToolGuides(server, {
    artifacts: ARTIFACT_TOOL_GUIDE,
    ...((browser.providerOverrides[source.provider] ?? browser.agentBrowser) === 'integrated'
      ? { browser: INTEGRATED_BROWSER_GUIDE }
      : {}),
    computer: COMPUTER_GUIDE,
    // The test_device tools are always listed and open after the person approves when the setting is off, so the guide is too.
    'test-device': TEST_DEVICE_GUIDE,
    threads: THREADS_GUIDE,
    resources: RESOURCES_TOOL_GUIDE,
    problems: PROBLEMS_GUIDE,
  })
  registerProblemTools(server, problems)
  registerInteractiveTools(server, interactive, source.id, {
    pages,
    ai: pageAi,
    attachment: async (id) => readFileSync(heldFiles.file(source.id, id).path),
    projectId: () => {
      const projectId = workspace.getTask(source.taskId).projectId
      return projectId === NO_PROJECT ? null : projectId
    },
    projectNamed: (name) => {
      const wanted = name.trim().toLowerCase()
      const project = workspace.listProjects().find((entry) => entry.id === name || entry.name.toLowerCase() === wanted)
      if (!project) throw new Error(`There is no repository named ${name}. Check the name with repository_list.`)
      return project.id
    },
    folder: () => agents.get(source.id).cwd,
  })
  registerBackgroundTerminalTools(
    server,
    terminals,
    source,
    () => agents.get(source.id),
    (detail, signal) => agents.requestPermission(source.id, 'Background command', detail, signal),
    {
      queue: commandQueue,
      kindOf: (command, root) => recognition.kindOf({ command, taskId: source.taskId, root }),
    },
    (cwd) => projectOwnCommands(cwd),
    (ids) => commandWakes.watch(ids),
    (repository) => {
      const { id, name } = reachOf(source).named(repository)
      // The thread's own repository is its checkout, which may be a worktree.
      if (id === projectOf(source)) return { name, cwd: agents.get(source.id).cwd }
      const project = workspace.listProjects().find((entry) => entry.id === id)
      const cwd = project && workspace.projectFolder(project)
      if (!cwd) throw new Error(`${name} has no folder on this host.`)
      return { name, cwd }
    },
  )
  if (tracksBackgroundCommands(source))
    registerBackgroundWaitTools(server, (taskIds, waiting) => agents.awaitCommands(source.id, taskIds, waiting))
  registerUserTerminalTools(server, terminals, source, () => agents.get(source.id))
  registerThemeTools(
    server,
    (theme, assets) => agents.themeProposed(source.id, theme, assets),
    async (ref) => {
      const found = await heldFiles.image(source, ref)
      // An attachment the thread holds is fetched by the device as is; a file in its folder becomes one.
      if (/^[a-f0-9-]{36}$/.test(ref)) return readPicture(found.path, found.name, ref)
      const read = readPicture(found.path, found.name)
      return { ...read, attachment: (await attachmentStore.save(found.name, read.bytes)).id }
    },
  )
  registerSettingsTools(server, source.id, settingsChanges, () => reachOf(source))
  registerBrowserTools(
    server,
    browserBroker,
    source,
    () => agents.get(source.id),
    connection!.browser,
    () => toolTokens.active(source.id, token),
    (detail, signal) => agents.requestPermission(source.id, 'Ramu integrated browser', detail, signal),
    () => browserAccessEpochs.get(source.id) ?? 0,
    (run, name, next) =>
      startRecording(
        run,
        browserSource(name, next, () => recordings.endSource(run.taskId, 'browser')),
      ),
  )
  registerComputerTools(
    server,
    computer,
    source,
    () => agents.get(source.id),
    () => toolTokens.active(source.id, token),
    {
      request: (detail, signal) => agents.requestPermission(source.id, 'Computer use', detail, signal),
      grant: async (app) => {
        await origin.run({ network: false }, () =>
          dispatcher.invoke('computer.grant', [source.taskId, { observe: true, input: true, ...(app ? { app } : {}) }]),
        )
      },
    },
    testDeviceScreens,
  )
  registerTestDeviceTools(
    server,
    source,
    () => agents.get(source.id),
    () => toolTokens.active(source.id, token),
  )
  externalSkills.register(server, agents, source.id)
  pullRequestWatches.register(server, source.id)
  registerPullRequestTools(
    server,
    source.id,
    pullRequestWrites,
    agents,
    workspace,
    pullRequestIndex,
    pullRequestWatches,
    {
      draft: (taskId, repoId) =>
        origin.run({ network: false }, () =>
          dispatcher.invoke('forge.pullRequestDraft', [taskId, repoId]),
        ) as Promise<PullRequestDraft>,
      availability: async (taskId, repoId) =>
        (
          (await origin.run({ network: false }, () =>
            dispatcher.invoke('forge.pullRequest', [taskId, repoId]),
          )) as ForgeStatus
        ).availability,
      create: (taskId, repoId, input) =>
        origin.run({ network: false }, () =>
          dispatcher.invoke('forge.createPullRequest', [taskId, repoId, input]),
        ) as Promise<ForgeStatus & { setupError?: string }>,
      revert: (taskId, repoId, url, projectId, settings) =>
        dispatcher.invoke('thread.beginRevert', [taskId, repoId, url, projectId, settings]) as Promise<
          import('@ramu/shared/types').PullRequestRevert
        >,
      stack: (taskId, repoId, url) =>
        dispatcher.invoke('forge.pullRequestStack', [taskId, repoId, url]) as Promise<
          import('@ramu/shared/types').PullRequestStackView
        >,
      rebaseStack: (taskId, repoId, url, projectId, settings) =>
        dispatcher.invoke('thread.beginStackRebase', [taskId, repoId, url, projectId, settings]) as Promise<
          import('@ramu/shared/types').PullRequestStackRebase
        >,
      mergeStack: (taskId, repoId, url, method) =>
        dispatcher.invoke('forge.mergeStack', [taskId, repoId, url, method]) as Promise<
          import('@ramu/shared/types').PullRequestStackOperation
        >,
    },
  )
  threads.register(server, source.id)
  delegation.register(server, source.id)
  resourceTools.register(
    server,
    () => agents.get(source.id),
    (detail, signal) => agents.askUnlessFree(source.id, 'Stopping resources', detail, signal),
  )
  const chore = isChoreThread(db, source.taskId)
  // Cards belong to the thread the person reads, not to a helper's own transcript.
  if (!source.parentId && !isReadOnlyThread(db, source.taskId))
    registerStorageTools(server, storage, {
      caller: () => ({
        taskId: source.taskId,
        related: new Set(
          threads
            .related(source.taskId)
            .filter((entry) => entry.relation === 'started' || entry.relation === 'following')
            .map((entry) => entry.taskId),
        ),
      }),
      ask: (detail, signal) => agents.requestPermission(source.id, 'Free up space', detail, signal),
      actsFreely: () => agents.actsFreely(source.id),
    })
  if (chore && !isReadOnlyThread(db, source.taskId))
    registerChoreTools(server, workspace.trash, {
      taskId: source.taskId,
      cwd: () => agents.get(source.id).cwd,
      ask: (detail, signal) => agents.askUnlessFree(source.id, 'Moving files to the trash', detail, signal),
    })
  // Cards belong to the thread the person reads, not to a helper's own transcript.
  if (!source.parentId && suggestions.service) registerSuggestTool(server, suggestions.service, source.id)
  {
    const projectId = workspace.getTask(source.taskId).projectId
    const pluginProject = projectId && projectId !== NO_PROJECT ? projectId : null
    registerPluginCliTools(
      server,
      {
        clis: () =>
          plugins.clis(pluginProject, { provider: source.provider, accountId: source.settings.accountId ?? 'default' }),
        environment: (connector) => connectors.environment(connector, pluginProject),
      },
      source,
      () => agents.get(source.id),
      (detail, signal) => agents.requestPermission(source.id, 'Platform CLI', detail, signal),
      (detail, signal) => agents.approveProductionDeploy(source.id, 'Platform CLI', detail, signal),
    )
    if (!source.parentId)
      registerPluginTools(server, plugins, (detail, signal) =>
        agents.requestPermission(source.id, 'Plugin', detail, signal),
      )
  }
  if (!source.parentId) registerSecretTools(server, agents, source.id)
  if (!isReadOnlyThread(db, source.taskId)) registerScratchpadTools(server, workspace.scratchpads, source.taskId)
  // Cards belong to the thread the person reads, not to a helper's own transcript.
  if (!source.parentId) registerInlineUiTools(server, agents, source.id)
  // A chat keeps the settings it launched with, so its tools match its instructions until it relaunches. Turning a
  // setting off mid-thread keeps its tools listed, and their handlers refuse.
  const launched = agents.launchSettings(source.id)
  learning.register(server, source.id, launched.crossThreadRecall)
  // With async questions off, Claude and Codex ask through their own blocking question tools instead.
  if (usesRamuQuestionTools(launched.asyncQuestions, source)) registerQuestionTools(server, agents, source.id)
  // A chat hands work to threads and their goals; it keeps its goal tools only while it still has a goal of its own.
  if (agents.offersGoals(source.id)) registerGoalTools(server, agents, source.id)
  if (launched.memory) registerMemoryTools(server, memory, source, () => reachOf(source))
  const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  const scope = workspace.getTask(source.taskId)
  const createInput = routineToolInput.extend({
    startPaused: z
      .boolean()
      .optional()
      .describe(
        'true when Ramu noticed the need and the person did not ask: the routine waits, paused, for them to turn it on.',
      ),
  })
  const place = (): ToolPlace => ({
    taskId: scope.id,
    projectId: scope.projectId,
    workspaceId: scope.workspaceId,
    settings: agents.get(source.id).settings,
    conversation: isConversationThread(db, scope.id),
    chatApp: !!conversationPlace(db, scope.id),
  })
  const descriptions = {
    routine_create:
      "Create a routine when the person asks for something standing: a reminder, a repeating job or one that starts on an event. 'Tell me when X' or 'remind me if not by Y' is one wait: routine_create with once and by, with the narrowest trigger. Call routine_list first for the current time and timezone, with context false unless you need repository or workspace ids, or a chat to post in. A routine has a message for the person (sent as written at each time, with no model call), a prompt (work for a thread), or both. To post the message into a chat app's group or direct chat instead of reminding the person, add deliver {channel:'whatsapp'|'telegram'|'slack'|'discord', chatId, kind:'group'|'direct', name} copied from routine_list's chatTargets, with a message and no prompt. Telegram, Discord direct messages and WhatsApp contacts cannot all be listed: for one that is missing, ask the person for its id (WhatsApp: the number with country code as '<digits>@s.whatsapp.net'). For any timing the person says, use the rule {kind:'timing', every:{unit:'minute'|'hour'|'day'|'week'|'month'|'year', count}, start (ISO with offset), times ['HH:mm'], weekdays [{day 1-7 (Monday is 1), times?}], monthDays (-1 last), nthWeekdays [{nth 1-5 or -1, day}], lastWorkingDay, months, workingDays (skips weekends), exceptWeekdays, exceptDates ['yyyy-MM-dd'], limit (times in all), end, untilDone (repeats until Done, 24 hours at most), headsUp [minutes before]}. Repeating more often than hourly needs the person to confirm first. Ask once when the time is missing. Defaults to the current thread's repository: each run with a prompt starts a new thread there. Set inThisThread to send the prompt into this thread instead. In a project (this conversation has no repository), a routine with a prompt sends into this conversation, where its replies reach the person, unless you name a repositoryId or set inThisThread false for a new thread each run. In a chat app conversation everything asked for there comes back there: such a routine runs in the conversation, work in a repository or with inThisThread false (long work) runs in its own thread and its final answer is posted here, and a message is posted here instead of as a reminder; leave deliver out for this chat, and set replyHere false only when the person wants it kept in Ramu. To start a run for each new issue or pull request on its GitHub repositories, use the rule {kind:'forge', event:'issue-opened' or 'pull-request-opened'}, optionally with labels, skipOwn and skipDrafts. To start a run for each CI run that fails (GitHub Actions, GitLab, Bitbucket Pipelines or Azure Pipelines) on their default branches and the person's open pull requests, use {kind:'checks'}; targets [{repo:'owner/repo', branch}] (branch null for the default branch) keeps it to those branches, and myPullRequests false leaves pull requests out. A run the CI host never ran (no runner) does not count as a failure. To start one when an issue is assigned to the person in any connected tracker (Jira, Linear, GitHub or GitLab), use {kind:'connector', event:'issue-assigned'}, with tracker:'jira', 'linear', 'github' or 'gitlab' to keep it to one; when their review is requested on GitHub or GitLab, {kind:'connector', event:'review-requested'}; for new mail from a sender or with a subject, {kind:'connector', event:'mail-received', match}. The result says the timing back in words with the next times, and in arrives where it reaches the person: confirm both in one line, such as 'every Sat and Sun 18:00, here on WhatsApp', from the result and never from what you meant to save.",
    routine_update:
      'Change a routine by its ID. Pass input for a full replacement ("all from now"; where it runs and answers stays unless you set inThisThread, replyHere, deliver or another repositoryId; arrives in the result says where), skipNext to skip only its next time, moveNextTo (ISO) to move only its next time (routines with only a message), paused to pause or resume, done when the person marked a reminder done, or snoozeUntil (ISO) to send its message again later. When several routines match what the person said, list them numbered and let the person pick.',
  }
  const stepsHelp =
    ' steps (optional, at most 10) run in order after the prompt in the same thread, each once the one before has finished: {kind:"ask",prompt} sends another message, {kind:"check",command} runs a shell command in the thread\'s folder (a failure goes back to the agent to fix, twice at most, then the run fails), {kind:"approve",question} waits until the person approves; declining ends the run.'
  // A check runs its command on every run without asking, so one the person has not seen yet needs their approval,
  // except where this agent may already run commands without it.
  const approveChecks = async (steps: RoutineInput['steps'], previous: RoutineInput['steps'] = []) => {
    const known = new Set(previous.flatMap((step) => (step.kind === 'check' ? [step.command.trim()] : [])))
    const added = (steps ?? []).flatMap((step) =>
      step.kind === 'check' && !known.has(step.command.trim()) ? [step.command.trim()] : [],
    )
    if (!added.length || agents.get(source.id).settings.access === 'full') return
    const allowed = await agents.requestPermission(
      source.id,
      'Routine check',
      `Run on each run of this routine, without asking:\n${added.join('\n')}`,
    )
    if (!allowed) throw new Error('The person declined the check command. Save the routine without it.')
  }
  // Posting to a chat is heard by other people, so a new chat or wording needs the person's approval, except where this
  // agent may already act without it. A listed chat's name is the app's own, never the agent's.
  const approvePost = async (value: RoutineInput, previous?: RoutineInput): Promise<RoutineInput> => {
    const { deliver, message } = value
    if (!deliver) return value
    if (previous?.deliver && chatTargetKey(previous.deliver) === chatTargetKey(deliver) && previous.message === message)
      return { ...value, deliver: previous.deliver }
    const listed = (await channels.chatTargets()).find((entry) => chatTargetKey(entry) === chatTargetKey(deliver))
    const app = CHANNEL_APP_NAMES[deliver.channel]
    if (!listed && !canEnterChatId(deliver.channel, deliver.kind))
      throw new Error(`${app} cannot post in that chat now. routine_list names the chats it can post in.`)
    const target = listed ?? deliver
    const where = target.kind === 'group' ? `the group “${target.name}”` : `the direct chat with “${target.name}”`
    const unseen = listed ? '' : ` (chat id ${deliver.chatId}, which Ramu has not seen)`
    if (
      agents.get(source.id).settings.access !== 'full' &&
      !(await agents.requestPermission(
        source.id,
        `${app} message`,
        `Post to ${where}${unseen} at each of this routine’s times:\n${message ?? ''}`,
      ))
    )
      throw new Error('The person declined posting to that chat.')
    return { ...value, deliver: target }
  }
  const checkReview = (reviewId: string) => {
    const review = reviews.get(reviewId)
    if (review.sessionId !== source.id) throw new Error('This review belongs to another agent session')
    return review
  }
  server.registerTool(
    'change_review_reply',
    {
      description:
        'Reply to a selected review discussion of Ramu’s change review (the reviewId given with the comments) after fixing or investigating it. Pull request threads use review_reply instead. Explain the change and any remaining limitations. suggestResolved only suggests closure; the human must resolve the thread. Never edit human comments.',
      inputSchema: {
        reviewId: z.string(),
        threadId: z.string(),
        text: z.string().min(1).max(10000),
        suggestResolved: z.boolean().default(false),
      },
    },
    async ({ reviewId, threadId, text, suggestResolved }) => {
      checkReview(reviewId)
      return result(reviews.agentReply(reviewId, threadId, text, suggestResolved))
    },
  )
  server.registerTool(
    'routine_create',
    { description: descriptions.routine_create + stepsHelp, inputSchema: createInput.shape },
    async ({ startPaused, ...input }) => {
      const value = routineOf(input)
      await approveChecks(value.steps)
      // Where its results go was settled as it was made, so its page has nothing to ask.
      let saved = routines.settleChatOffer(routines.save(await approvePost(createdRoutine(value, place()))).id)
      // Something Ramu noticed and the person did not ask for waits for them to turn it on.
      if (startPaused) saved = routines.pause(saved.id, true)
      agents.routineSaved(source.id, saved)
      return result(inAgentWords(routines.said(saved, Date.now(), source.taskId)))
    },
  )
  server.registerTool(
    'routine_update',
    {
      description: descriptions.routine_update + stepsHelp,
      inputSchema: {
        id: z.string().max(100),
        input: routineToolInput.optional(),
        skipNext: z.boolean().optional(),
        moveNextTo: z.string().max(40).optional(),
        paused: z.boolean().optional(),
        done: z.boolean().optional(),
        snoozeUntil: z.string().max(40).optional(),
      },
    },
    async ({ id, input, skipNext, moveNextTo, paused, done, snoozeUntil }) => {
      const at = (iso: string) => {
        const ms = Date.parse(iso)
        if (!Number.isFinite(ms)) throw new Error('Use an ISO time with an offset')
        return ms
      }
      const replacement = input && routineOf(input)
      if (replacement) {
        await approveChecks(replacement.steps, routines.get(id).steps)
        const old = routines.get(id)
        const value = updatedRoutine(replacement, old, place(), (taskId) => !!conversationPlace(db, taskId))
        const next = routines.save(await approvePost(value, old), id)
        agents.routineSaved(source.id, replacement.replyHere === undefined ? next : routines.settleChatOffer(next.id))
      }
      if (moveNextTo) routines.moveNext(id, at(moveNextTo))
      else if (skipNext) routines.skipNext(id)
      if (paused !== undefined) routines.pause(id, paused)
      if (done) routines.markDone(id)
      if (snoozeUntil) routines.snooze(id, at(snoozeUntil))
      return result(inAgentWords(routines.said(routines.get(id), Date.now(), source.taskId)))
    },
  )
  server.registerTool(
    'agent_models',
    {
      description:
        "List this host's providers, their current models (with the handles thread_start's model takes, at most eight per provider, default first), and their enabled logins (id, display name, current for the login this thread is on now, which threads you start use by themselves, default for the provider's selected one, apiKey, and remaining usage room per window when known) for thread_start's login; subagent is what your own sub-agent tool takes for a model delegate runs natively. query narrows models by name, handle or provider. A provider marked unavailable cannot run a thread now. host lists another host's models instead, for model on thread_start with that host.",
      inputSchema: { query: z.string().max(80).optional(), host: z.string().min(1).max(100).optional() },
    },
    async ({ query, host }, extra) => {
      try {
        return result(
          host
            ? await threads.modelsOn(host, query, { sessionId: source.id, signal: extra.signal })
            : await agents.agentModels(query, source.taskId, threads.currentSettings(agents.get(source.id))),
        )
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
        }
      }
    },
  )
  server.registerTool(
    'routine_list',
    {
      description:
        "List routines and reminders with their timing in words and next times, plus the current time, timezone, this thread's repository and settings, and the repositories, workspaces and chat app chats a routine can use.",
      inputSchema: {
        query: z.string().trim().min(1).max(200).optional().describe('Words in the name, prompt or message.'),
        repository: z.string().min(1).max(200).optional().describe('A repository id or name.'),
        enabled: z.boolean().optional().describe('true for active routines only, false for paused or finished ones.'),
        context: z
          .boolean()
          .optional()
          .describe('false leaves out the repositories, workspaces and settings: only routines, time and timezone.'),
      },
    },
    async ({ query, repository, enabled, context }) => {
      const wanted = repository?.toLowerCase()
      const projectIds = repository
        ? new Set(
            workspace
              .listProjects()
              .filter((entry) => entry.id === repository || entry.name.toLowerCase() === wanted)
              .map((entry) => entry.id),
          )
        : undefined
      const listed = routines
        .list()
        .filter((routine) => routineMatches(routine, { query, projectIds, enabled }))
        .map((routine) => inAgentWords(routines.said(routine, Date.now(), source.taskId)))
      const time = { now: new Date().toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
      return result(
        context !== false
          ? {
              ...time,
              currentRepositoryId: scope.projectId,
              currentWorkspaceId: scope.workspaceId,
              currentSettings: source.settings,
              repositories: inAgentWords(workspace.listProjects()),
              workspaces: inAgentWords(workspace.listWorkspaces()),
              chatTargets: await channels.chatTargets(),
              routines: listed,
            }
          : { ...time, routines: listed },
      )
    },
  )
  server.registerTool(
    'routine_run_now',
    { description: 'Run a routine now without changing its timing.', inputSchema: { id: z.string().max(100) } },
    async ({ id }) => result(routines.runNow(id)),
  )
  server.registerTool(
    'routine_delete',
    {
      description: 'Delete a routine or reminder when the person asks. Threads its runs started stay.',
      inputSchema: { id: z.string().max(100) },
    },
    async ({ id }) => {
      routines.delete(id)
      return result({ deleted: id })
    },
  )
  registry.expose()
  await serveMcp(server, source, req, res)
})
await new Promise<void>((resolve, reject) => {
  mcpHttp.once('error', reject)
  mcpHttp.listen(0, '127.0.0.1', resolve)
})
const address = mcpHttp.address() as import('node:net').AddressInfo
agents.toolConnection = (session) => {
  const token = toolTokens.issue(session.id)
  const browserPreferences = structuredClone(
    workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).agentBrowser ??
      DEFAULT_AGENT_BROWSER_PREFERENCES,
  )
  // An agent browsing in a work project opens the browser profile put in Work, with its sign-ins.
  const identityProfile = identities.ownAccount(identityProject(session.taskId), accountKey('browser', 'default'))
  if (identityProfile) browserPreferences.defaultProfileId = identityProfile.slice('browser:'.length)
  sessions.set(token, {
    session,
    browser: browserPreferences,
    toolSearch: usesRamuToolSearch(
      workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).intelligence?.toolSearch ?? true,
      session,
    ),
  })
  const projectId = projectOf(session)
  const mcpConfigDirs = mcpConfigDirsOf(session)
  const skillsDir = learning.exportDir(
    projectOf(session),
    session.provider,
    session.cwd,
    session.settings.accountId ?? 'default',
    threadChatApp(db, session.taskId)?.id ?? null,
  )
  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    token,
    ...(() => {
      const integrated =
        (browserPreferences?.providerOverrides[session.provider] ?? browserPreferences?.agentBrowser) === 'integrated'
      const parts = [
        ...(integrated ? [BROWSER_SUMMARY] : []),
        COMPUTER_SUMMARY,
        ...(workspace.getAppState<boolean>('test-devices:enabled', false) ? [TEST_DEVICE_SUMMARY] : []),
      ]
      return parts.length ? { browserInstructions: parts.join('\n\n') } : {}
    })(),
    ...(mcpConfigDirs.length ? { mcpConfigDirs } : {}),
    ...(projectId && projectId !== NO_PROJECT ? { sharingProjectId: projectId } : {}),
    ...(skillsDir ? { skillsDir } : {}),
    ...(askerRepositories(session.taskId).length
      ? { repositoriesUrl: `http://127.0.0.1:${address.port}/mcp/repositories` }
      : {}),
    ...(() => {
      try {
        mcpDuplicates(session, true)
        return hasExternalConnections(getMcpConnector(), externalSource(session))
          ? { externalUrl: `http://127.0.0.1:${address.port}/mcp/external` }
          : {}
      } catch {
        return {}
      }
    })(),
  }
}
// Never unlink a socket owned by another live service. The launcher removes stale sockets first.
await new Promise<void>((resolve, reject) => {
  runtime.once('error', reject)
  // The socket file is created inside listen(); a private umask keeps other accounts out before the chmod below.
  const umask = isNamedPipe(socketPath) ? null : process.umask(0o177)
  try {
    runtime.listen(socketPath, resolve)
  } finally {
    if (umask !== null) process.umask(umask)
  }
})
// A named pipe has no file mode: Windows lets only its creator and administrators write to it, and a request is a write.
if (!isNamedPipe(socketPath)) chmodSync(socketPath, 0o600)
// Once the app can reach this host: a host already set up says nothing, and one still in its first-run setup waits for
// onboarding.complete.
// A VPN address can be missing at boot (the interface comes up after this service). Keep the local socket and agents
// running and retry the network listener rather than exiting into a restart loop.
function listenRemote(server: NonNullable<typeof remote>, attempt = 0) {
  const { host, port } = network
  const failed = (error: NodeJS.ErrnoException) => {
    if (remote !== server) return
    remoteError = error.code ?? error.message
    const delay = Math.min(30000, 1000 * 2 ** attempt)
    // The holder is looked up once per conflict, not on every retry: it rarely changes while the port stays taken.
    if (error.code === 'EADDRINUSE' && (attempt === 0 || remoteHolder === null))
      void portHolder(port, { version: serviceVersion, userData })
        .then((holder) => {
          if (remote !== server || remoteError !== 'EADDRINUSE') return
          remoteHolder = holder
          if (holder)
            console.error(
              `Port ${port} is held by ${holder.ramu ? `Ramu ${holder.ramu.version} (pid ${holder.pid}, ${holder.ramu.path})` : `${holder.name || 'another program'} (pid ${holder.pid})`}.`,
            )
        })
        .catch(() => {})
    else if (error.code !== 'EADDRINUSE') remoteHolder = null
    if (attempt === 0 || delay < 30000)
      console.error(
        `Ramu cannot listen on ${host}:${port} (${remoteError}). Local clients still work; retrying in ${Math.round(delay / 1000)}s.`,
      )
    remoteRetry = setTimeout(() => {
      if (remote === server && !stopping) listenRemote(server, attempt + 1)
    }, delay)
  }
  server.once('error', failed)
  server.listen(port, host, () => {
    server.off('error', failed)
    remoteError = null
    remoteHolder = null
    presence.announce()
    // Listening again after a network change must not add a second logger for the same server.
    server.removeAllListeners('error')
    server.on('error', (error) => console.error(`Ramu network listener error: ${error.message}`))
    syncDiscovery()
    syncTunnel()
    console.log(
      `${new Date().toISOString()} Ramu server ${process.pid} listening on ${config.tls ? 'https' : 'http'}://${host}:${port}; pair a device with \`ramu pair\``,
    )
  })
}
let sockets: ReturnType<typeof serveSockets> | null = null
/** A failed call's answer; a system error's code travels beside the message so clients can word it plainly. */
const refusedCall = (error: unknown): SocketInvokeResult => {
  const code = systemErrorCode(error)
  return {
    ok: false,
    status: error instanceof InvokeRefused ? 403 : 400,
    error: error instanceof Error ? error.message : String(error),
    ...(code ? { code } : {}),
  }
}
/** Streams that arrived through Ramu Link, and their device, for the count Settings shows. */
const linkStreams = new Map<object, string>()
const answerRemote = handle()
/** What a device may ask over a sealed connection besides the socket: what has to happen before there is one. */
const SEALED_REQUESTS = new Set(['/health', '/identity', '/pair', '/renew', '/session'])
const socketHost: SocketHost = {
  sealed: {
    secret: sealKeys.secret,
    browserOrigins: config.browserOrigins,
    request: async (req, res) => {
      if (SEALED_REQUESTS.has((req.url ?? '').split('?')[0]!)) await answerRemote(req, res)
      else res.writeHead(404).end()
    },
  },
  accept: async (req, res) => {
    const device = await remoteAccess.accept(req, res)
    if (device && ramuLink?.routed(req.headers.host)) ramuLink.arrived(device.id)
    return device
  },
  invoke: async (device, request, req) => {
    try {
      const result = await performInvoke(true, device, request, req)
      return { ok: true, value: result.value, ...(result.after ? { after: result.after } : {}) }
    } catch (error) {
      return refusedCall(error)
    }
  },
  epoch: runEpoch,
  attach: (sink, req, device) => {
    // A device reached through a tunnel is not on this network, so a reconnect announcement could not reach it.
    const from = clientAddress(req, publicTunnel())
    if (device && req.socket.remoteAddress && !from.tunneled)
      presence.register(device.id, from.address, Number(req.headers['x-ramu-presence-port']))
    clients.add(sink)
    remoteStreams.set(sink, req.headers.authorization)
    if (device) streamDevices.set(sink, device.id)
    if (device && ramuLink?.routed(req.headers.host)) linkStreams.set(sink, device.id)
    if (device && isOwn(device) && req.headers[BANNERS_HEADER] === '1') deskBanners.connect(sink, device.id)
  },
  away: (sink) => deskBanners.disconnect(sink),
  detach: (sink) => {
    deskBanners.disconnect(sink)
    clients.delete(sink)
    remoteStreams.delete(sink)
    // A device's last connection closing ends what it was allowed "this time".
    const id = streamDevices.get(sink)
    streamDevices.delete(sink)
    const linked = linkStreams.get(sink)
    linkStreams.delete(sink)
    if (linked && ![...linkStreams.values()].includes(linked)) ramuLink?.leave(linked)
    if (id && ![...streamDevices.values()].includes(id)) devices.endSession(id)
  },
}
// The desktop and the command line reach this service over its unix socket with the same frames a phone uses over the
// network: no token (the socket file is owner-only), and the private desktop identity travels in a header.
const localClientId = (req: import('node:http').IncomingMessage) => {
  const header = req.headers['x-ramu-desktop-client']
  return typeof header === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(header) ? header : null
}
const localSocketHost: SocketHost = {
  accept: async () => null,
  invoke: async (_device, request) => {
    try {
      const result = await performInvoke(false, undefined, request)
      return { ok: true, value: result.value, ...(result.after ? { after: result.after } : {}) }
    } catch (error) {
      return refusedCall(error)
    }
  },
  epoch: runEpoch,
  attach: (sink, req) => {
    clients.add(sink)
    // Only a desktop (which names itself) can answer a native dialog; a command-line call must never be chosen for one.
    const clientId = localClientId(req)
    if (clientId) {
      hostClients.add(sink)
      if (desktopClients.has(clientId)) browserBroker.detach(clientId)
      desktopClients.set(clientId, sink)
      if (req.headers[BANNERS_HEADER] === '1') deskBanners.connect(sink, 'local')
    }
  },
  away: (sink) => deskBanners.disconnect(sink),
  detach: (sink) => {
    deskBanners.disconnect(sink)
    clients.delete(sink)
    hostClients.delete(sink)
    for (const [clientId, client] of desktopClients)
      if (client === sink) {
        desktopClients.delete(clientId)
        browserBroker.detach(clientId)
      }
  },
}
const runningCalls = new RunningCalls()
const socketOptions = {
  log: (message: string) => console.error(message),
  track: (method: string) => runningCalls.start(method),
  held: (what: string, ms: number) => runningCalls.held(what, ms),
}
watchCollections((what, ms) => runningCalls.held(what, ms))
onSlowStatement((what, ms) => runningCalls.held(what, ms))
const responsiveness = watchResponsiveness(runningCalls, (message) => console.error(message))
resources.responsiveness = () => responsiveness.summary()
resources.memoryLevel = () => readMemoryPressure()
const localSockets = serveSockets(runtime, localSocketHost, socketOptions)
/** Any way a device can reach this host right now, beyond this computer. */
function reachable() {
  return network.enabled
}
const pairingNotice = createPairingNotice({
  // Pairing requests are pushed only to the desktop apps on this machine; a device managing devices reads them in
  // `network.status`.
  push: (requests) => {
    const message = `data: ${JSON.stringify({ channel: 'pairing:requests', payload: { requests } })}\n\n`
    for (const client of hostClients) if (!client.destroyed) writeEvent(client, message)
  },
  desktopConnected: () => desktopClients.size > 0,
  desktopApp: desktopAppOf(process.env, process.execPath, process.platform),
})
function startRemote() {
  if (!network.enabled || stopping) return
  remoteError = null
  remoteHolder = null
  const server = (remote = config.tls
    ? createHttpsServer({ cert: readFileSync(config.tls.cert), key: readFileSync(config.tls.key) }, answerRemote)
    : createServer(answerRemote))
  sockets = serveSockets(server, socketHost, socketOptions)
  listenRemote(server)
}
/** Advertises the address the listener bound, and only while both settings allow it. Never affects the listener. */
/** While Pair a device is open (an unused offer exists), nearby devices can find this host even if it is not discoverable. */
const pairingOpen = () => devices.offers().length > 0
function syncDiscovery() {
  if (network.enabled && (network.discoverable || pairingOpen()) && remote?.listening)
    void advertiser.start({ host: network.host, port: network.port, tls: Boolean(config.tls) }).catch(() => {})
  else void advertiser.stop()
}
function stopRemote() {
  clearTimeout(remoteRetry)
  void linkOffline()
  tunnels.use(null, null)
  void advertiser.stop()
  const old = remote
  remote = null
  remoteError = null
  remoteHolder = null
  sockets?.close()
  sockets = null
  // Event streams from paired devices would keep a closing server open; they reconnect (or are refused) afterwards.
  if (old) {
    try {
      old.close()
    } catch {}
    old.closeAllConnections()
  }
}
/** Counts active threads started on this host by each incoming host pairing device id. */
function incomingHostActiveThreads(): Map<string, number> {
  const rows = db
    .prepare(
      `SELECT tl.source_device AS deviceId, COUNT(DISTINCT tl.target_task_id) AS count
       FROM thread_links tl
       JOIN agent_sessions s ON s.task_id = tl.target_task_id
       WHERE tl.source_device IS NOT NULL AND s.state IN ('starting', 'running', 'needs-input')
       GROUP BY tl.source_device`,
    )
    .all() as { deviceId: string; count: number }[]
  return new Map(rows.map((row) => [row.deviceId, row.count]))
}
function agentHostsList() {
  return agentHosts.list().map((host) => {
    const activeThreads = remoteThreads.activeForHost(host.id)
    return activeThreads ? { ...host, activeThreads } : host
  })
}
function networkStatus() {
  const activeByDevice = incomingHostActiveThreads()
  const panel = devices.panel().map((device) => {
    const count =
      (activeByDevice.get(device.id) ?? 0) + (device.agentHost ? (activeByDevice.get(device.agentHost.id) ?? 0) : 0)
    return count ? { ...device, activeThreads: count } : device
  })
  return {
    enabled: network.enabled,
    listening: Boolean(remote?.listening),
    discovery: {
      discoverable: network.discoverable,
      ...advertiser.status(),
      name: cleanDiscoveryName(hostNames.display()) || discoveryName(),
    },
    host: network.host,
    port: network.port,
    source: config.listen ? ('command-line' as const) : ('settings' as const),
    tls: Boolean(config.tls),
    sealedOnly: true,
    error: remoteError,
    errorHolder: remoteHolder,
    addresses: localAddresses(),
    devices: panel,
    deviceLifetime: devices.lifetime(),
    offers: devices.offers(),
    requests: pairingRequests.list(),
    defaultPermissions: devices.defaultPermissions(),
    permissionRequests: permissionRequests.list(),
    reachable: reachable(),
    publicAddress: { url: publicUrl(), source: config.publicUrl ? ('command-line' as const) : ('settings' as const) },
    tunnel: tunnels.status(),
    changes: deviceChanges.list().slice(0, 10),
  }
}
// Changes paired devices make to the devices here: kept, logged for a headless host, and shown on this host's desktop.
const deviceChanges = new DeviceChanges(join(userData, 'device-changes.json'), (change) => {
  console.log(`${deviceChangeText(change, (text, values) => translate('en', text, values))}.`)
  const message = `data: ${JSON.stringify({ channel: 'devices:changed', payload: change })}\n\n`
  for (const client of hostClients) if (!client.destroyed) writeEvent(client, message)
})
devices.agentsPaired = () => {
  // The earlier agent pairing it replaced must not keep an open connection.
  dropRevoked()
  send('agentHosts:changed', null)
}
devices.turnedAway = (device) => {
  if (device.refused) console.log(translate('en', deviceRefusalText(device.refused), { 0: device.name }))
  // The device lists on this host and its paired phones show it at once.
  send('device:permissions', {})
}
/** Ends what lets another host's agents start threads here, and what they asked for. */
function revokeIncoming(deviceId: string) {
  devices.stopAgentHost(deviceId)
  dropRevoked()
  permissionRequests.clear(deviceId, 'agents')
  send('device:permissions', {})
  send('agentHosts:changed', null)
  return networkStatus()
}
const deviceManagement = new RemoteDeviceManagement({
  devices,
  status: networkStatus,
  pair: async (role, owner, ceiling) => (await networkMethod('network.pair', [role, owner, ceiling])) as PairingOffer,
  cancelOffer: (offerId) => {
    const cancelled = devices.cancelOffer(offerId)
    syncDiscovery()
    return cancelled
  },
  requests: () => pairingRequests.list(),
  approve: (requestId, access, ceiling, readsThreads) => {
    const device = pairingRequests.approve(requestId, access, ceiling, readsThreads)
    syncDiscovery()
    return device
  },
  deny: (requestId) => pairingRequests.deny(requestId),
  removed: (ids) => {
    for (const id of ids) pairBackInvites.forget(id)
    dropRevoked()
    send('agentHosts:changed', null)
  },
  changes: deviceChanges,
  agentHosts: {
    list: () => agentHostsList(),
    add: async (address, code, name) => {
      await agentHosts.add(address, code, name)
      return agentHostsList()
    },
    forget: async (id) => {
      await agentHosts.forget(id)
      return agentHostsList()
    },
    linkAccount: async (listedId) => {
      await agentHosts.addViaAccount(listedId)
      return agentHostsList()
    },
    revokeIncoming,
  },
})
async function networkMethod(method: string, args: unknown[]) {
  if (method === 'network.status') {
    // The pool is cached for minutes; asking here keeps Settings' "a slot is free" fresh without a timer.
    if (ramuLink) void ramuLink.pool(network.tunnel?.relay ?? LINK_URL)
    return networkStatus()
  }
  if (method === 'network.releaseLink') {
    await ramuLink?.release()
    if (network.tunnel?.kind === 'link') {
      network = { ...network, tunnel: null }
      writeNetworkSetting(config.networkPath, network)
      syncTunnel()
    }
    return networkStatus()
  }
  if (method === 'network.releaseOtherLink') {
    const hostId = z.string().min(1).max(100).parse(args[0])
    await ramuLink?.releaseOther(hostId)
    return networkStatus()
  }
  if (method === 'network.setHostAccess') {
    const [deviceId, access] = args
    if (typeof deviceId !== 'string' || !isHostAccess(access)) throw new Error('Invalid access')
    devices.setMaxAccess(deviceId, access)
    send('agentHosts:changed', null)
    return networkStatus()
  }
  if (method === 'network.setHostReadsThreads') {
    const [deviceId, readsThreads] = z.tuple([z.string().min(1).max(100), z.boolean()]).parse(args)
    devices.setReadsThreads(deviceId, readsThreads)
    send('agentHosts:changed', null)
    return networkStatus()
  }
  if (method === 'network.agentHosts') return agentHostsList()
  if (method === 'network.addAgentHost') {
    const [address, code, name] = z
      .tuple([z.string().min(1).max(4096), z.string().max(40), z.string().max(80).optional()])
      .parse(args)
    await agentHosts.add(address, code, name)
    return agentHostsList()
  }
  if (method === 'network.linkAccountHost') {
    await agentHosts.addViaAccount(z.uuid().parse(args[0]))
    return agentHostsList()
  }
  if (method === 'network.forgetAgentHost') {
    await agentHosts.forget(z.string().max(100).parse(args[0]))
    return agentHostsList()
  }
  if (method === 'network.revokeAgentHost') {
    return revokeIncoming(z.string().min(1).max(100).parse(args[0]))
  }
  if (method === 'network.setDevicePermission') {
    const [deviceId, permission, setting] = z
      .tuple([z.string().min(1).max(100), z.enum(DEVICE_PERMISSIONS), z.enum(PERMISSION_SETTINGS)])
      .parse(args)
    devices.setState(deviceId, permission, setting)
    permissionRequests.clear(deviceId, permission)
    send('device:permissions', {})
    if (permission === 'agents') send('agentHosts:changed', null)
    return networkStatus()
  }
  if (method === 'network.decidePermission') {
    const [requestId, answer] = z.tuple([z.string().min(1).max(100), z.enum(REQUEST_ANSWERS)]).parse(args)
    const request = permissionRequests.take(requestId)
    if (!request) throw new Error('That request was already answered or expired.')
    if (answer === 'deny') {
      permissionRequests.decline(request.deviceId, request.permission)
      if (request.permission === 'agents') devices.agentsSwitchedOff(request.deviceId)
    } else devices.setPermission(request.deviceId, request.permission, grantFor(answer))
    send('device:permissions', {})
    if (request.permission === 'agents') send('agentHosts:changed', null)
    return networkStatus()
  }
  if (method === 'network.setDefaultPermissions') {
    if (!Array.isArray(args[0]) || !args[0].every(isDevicePermission)) throw new Error('Invalid permissions')
    devices.setDefaultPermissions(args[0])
    return networkStatus()
  }
  if (method === 'network.configure') {
    if (config.listen) throw new Error('Network access was set with --listen; change it there')
    const input = args[0] as { discoverable?: unknown; publicUrl?: unknown; tunnel?: unknown } | null
    // A request that leaves a choice out keeps the saved one rather than clearing it.
    const next = validateNetworkSetting(
      input && typeof input === 'object'
        ? {
            ...input,
            discoverable: input.discoverable ?? network.discoverable,
            publicUrl: input.publicUrl === undefined ? network.publicUrl : input.publicUrl,
            tunnel: input.tunnel === undefined ? network.tunnel : input.tunnel,
          }
        : args[0],
      Boolean(config.tls),
    )
    writeNetworkSetting(config.networkPath, next)
    const moved = next.enabled !== network.enabled || next.host !== network.host || next.port !== network.port
    network = next
    if (moved || (next.enabled && !remote)) {
      stopRemote()
      startRemote()
    } else syncDiscovery()
    // Turning access off also drops every connected device: their tokens stay valid but nothing is listening for them.
    return networkStatus()
  }
  if (method === 'network.setPublicUrl') {
    if (config.publicUrl) throw new Error('The tunnel address was set with --public-url; change it there')
    if (config.listen) throw new Error('Network access was set with --listen; pass --public-url there')
    network = { ...network, publicUrl: parsePublicUrl(args[0]) }
    writeNetworkSetting(config.networkPath, network)
    return networkStatus()
  }
  if (method === 'network.setTunnel') {
    if (config.publicUrl) throw new Error('The tunnel address was set with --public-url; change it there')
    if (config.listen)
      throw new Error('Network access was set with --listen; run the tunnel yourself and pass --public-url')
    const tunnel = parseTunnelChoice(args[0])
    // Leaving Ramu Link frees its tunnel at once; the address stays reserved until released or unused.
    if (network.tunnel?.kind === 'link' && tunnel?.kind !== 'link') void linkOffline()
    // A tunnel needs the listener; turned on for this computer only, nothing else on the network can reach it.
    const enable = tunnel && !network.enabled ? { enabled: true, host: '127.0.0.1' } : {}
    network = { ...network, ...enable, tunnel }
    writeNetworkSetting(config.networkPath, network)
    if (enable.enabled) startRemote()
    else syncTunnel()
    return networkStatus()
  }
  if (method === 'network.pair') {
    if (!reachable()) throw new Error('Turn on network access first')
    const role = args[0] ?? 'owner'
    if (role !== 'owner' && role !== 'viewer') throw new Error('Invalid device role')
    const owner = typeof args[1] === 'string' && args[1].length > 0 && args[1].length <= 80 ? args[1] : undefined
    const ceiling = z.array(z.enum(DEVICE_PERMISSIONS)).optional().parse(args[2])
    const { code, expiresAt, offerId } = devices.createCode(Date.now(), role, owner, ceiling)
    // Advertise for as long as the offer lasts; closing or using it stops that.
    syncDiscovery()
    setTimeout(syncDiscovery, expiresAt - Date.now() + 1000).unref()
    const direct = [
      ...publicCandidates(),
      ...(network.enabled ? candidateUrls(network.host, network.port, Boolean(config.tls)) : []),
    ]
    return {
      offerId,
      code,
      expiresAt,
      urls: direct,
      ...(sealKeys.publicKey() ? { sealKey: sealKeys.publicKey()! } : {}),
      browserPage: config.browserPage,
    }
  }
  if (method === 'network.cancelOffer') {
    if (typeof args[0] !== 'string') throw new Error('Invalid offer')
    const cancelled = devices.cancelOffer(args[0])
    syncDiscovery()
    return cancelled
  }
  if (method === 'network.approveRequest') {
    if (typeof args[0] !== 'string') throw new Error('Invalid pairing request')
    if (args[1] !== 'owner' && args[1] !== 'viewer') throw new Error('Invalid device access')
    pairingRequests.approve(args[0], args[1], undefined, args[2] === true)
    syncDiscovery()
    return networkStatus()
  }
  if (method === 'network.stopPortHolder') {
    const pid = z.number().int().positive().parse(args[0])
    // Checked again now: only the process still holding this port, and only one Settings offered to stop.
    const holder = network.enabled ? await portHolder(network.port, { version: serviceVersion, userData }) : null
    if (!holder || holder.pid !== pid || !holder.stoppable || pid === process.pid)
      throw new Error('That process no longer holds the port, or it is not a Ramu service Ramu may stop.')
    await stopProcess(pid, 15_000)
    clearTimeout(remoteRetry)
    if (remote && !remote.listening && !stopping) listenRemote(remote)
    await new Promise((resolve) => setTimeout(resolve, 300))
    return networkStatus()
  }
  if (method === 'network.denyRequest') {
    if (typeof args[0] !== 'string') throw new Error('Invalid pairing request')
    pairingRequests.deny(args[0])
    return networkStatus()
  }
  if (method === 'network.offer') {
    if (typeof args[0] !== 'string') throw new Error('Invalid offer')
    return devices.offerStatus(args[0])
  }
  if (method === 'network.setDeviceExpiry') {
    const [deviceId, days] = args
    if (typeof deviceId !== 'string') throw new Error('Invalid device')
    if (days !== 'default' && !validLifetime(days)) throw new Error('Choose 1 to 3650 days, or never')
    devices.setDeviceLifetime(deviceId, days === 'default' ? undefined : (days as number | 'never'))
    return networkStatus()
  }
  if (method === 'network.renameDevice') {
    const deviceId = z.string().min(1).max(100).parse(args[0])
    devices.rename(deviceId, hostNameInput.parse(args[1] ?? null))
    return networkStatus()
  }
  if (method === 'network.renameHost') {
    hostNames.set(hostNameInput.parse(args[0] ?? null))
    // Devices nearby and the Ramu account learn the new name at once.
    void advertiser.refresh().catch(() => {})
    void account
      .status()
      .then((listing) => (listing.listed ? account.setListed(true) : undefined))
      .catch(() => {})
    return hostNames.info()
  }
  if (method === 'network.setDeviceLifetime') {
    const days = args[0]
    if (days !== null && !validLifetime(days)) throw new Error('Choose 1 to 3650 days, or never')
    devices.setLifetime(days)
    return networkStatus()
  }
  if (method === 'network.pairBackInvites') return pairBackInvites.list()
  if (method === 'network.dismissPairBack') {
    pairBackInvites.dismiss(z.string().max(100).parse(args[0]))
    return
  }
  if (method === 'network.revoke') {
    if (typeof args[0] !== 'string') throw new Error('Invalid device')
    devices.revoke(args[0])
    pairBackInvites.forget(args[0])
    dropRevoked()
    return networkStatus()
  }
  if (method === 'network.revokeOthers') {
    for (const device of othersOf(devices.list())) {
      devices.revoke(device.id)
      pairBackInvites.forget(device.id)
    }
    dropRevoked()
    return networkStatus()
  }
  throw new Error(`Unknown method ${method}`)
}
startRemote()
// Proxies and mobile networks drop idle event streams; a comment line every 20 s keeps them open.
const pushReceipts = setInterval(() => {
  void mobilePush.checkReceipts().catch(() => {})
}, 15 * 60_000)
const heartbeat = setInterval(() => {
  try {
    dropRevoked()
    deviceManagement.sweep()
    mobilePush.prune()
    void mobileLiveActivities.flush().catch(() => {})
  } catch {
    /* Revocation sweeps and push cleanup must not interrupt host agents. */
  }
  for (const client of clients) writeEvent(client, ': ping\n\n')
}, 20000)
/**
 * After the host wakes, a routine that came due while it slept runs only once its standby host has been asked who runs
 * it now: a standby that took over while this one slept keeps it, and it does not run twice.
 */
let afterWake: Promise<unknown> = Promise.resolve()
const sleepWatch = new SleepWatch((from, to) => {
  console.error(`Host slept from ${new Date(from).toISOString()} to ${new Date(to).toISOString()}.`)
  afterWake = routineFailover.tick().catch(console.error)
  try {
    agents.hostSlept(from, to)
  } catch (error) {
    console.error('Recording sleep:', error)
  }
})
sleepWatch.start()
// Not in the way of the first minute, when every window and thread is read.
setTimeout(
  () => void linkPastWork(workspace, agents, pullRequestWrites, pullRequestWatches).catch(console.error),
  60_000,
).unref()
const tick = setInterval(() => {
  void agents.resumeInterruptedChats().catch(console.error)
  void afterWake.then(() => routines.tick()).catch(console.error)
  void forgeTriggers.tick().catch(console.error)
  void connectorTriggers.tick().catch(console.error)
  void checkTriggers.tick().catch(console.error)
  void pullRequestWatches.tick().catch(console.error)
  void checksReruns.tick().catch(console.error)
  void mergeWaits.tick().catch(console.error)
  void pullRequestIndex.tick().catch(console.error)
  threads.tickRemote()
  void channels.tick().catch(console.error)
}, 5000)
/**
 * Work that follows sessions rather than the clock: work splits' parts, memory upkeep and learning, which waits for
 * every session to be idle. It runs when a session changes state, and once a minute for anything time alone settles.
 */
/**
 * The threads pass (held starts and messages, reports to linked and following threads, moves, archive and deliver
 * after a turn) follows sessions and background work, so it runs when one of them changes, at most once a second; the
 * sweep covers anything that changes without saying so.
 */
const threadWork = new WakeSweep(
  () =>
    Promise.all([
      threads.tick(),
      chatFolders.tick().catch((error: unknown) => console.error('Chat folder names:', error)),
    ]).then(() => {}),
  1_000,
  15_000,
)
threadWake.changed = () => threadWork.wake()
const sessionWork = new WakeSweep(async () => {
  learning.tick()
  await Promise.all([workSplits.tick().catch(console.error), memory.tick().catch(console.error)])
})
// A downloaded update installs with the app closed too. Somebody using the computer, or a failure, puts it off a while.
let closedInstallAfter = 0
const closedInstallTick = setInterval(() => {
  if (Date.now() < closedInstallAfter) return
  const idle = () => serviceIsIdle({ counts: async () => agents.counts(), resources: async () => resources.snapshot() })
  void installWhileClosed(idle).then((settled) => {
    if (!settled) closedInstallAfter = Date.now() + 30 * 60_000
  }, console.error)
}, 5 * 60_000)
// Each look asks every linked host who it is, so it runs once a minute rather than with the routine tick.
const failoverTick = setInterval(() => void routineFailover.tick().catch(console.error), 60_000)
const checkpointTick = setInterval(() => void threadCheckpoints.tick().catch(console.error), 60_000)
const pauseTick = setInterval(() => void chatPause.tick().catch(console.error), 60_000)
// Restore helpers, resume interrupted chats and re-arm goals and usage-limit waits; tests pin this one call.
threadTitles.recover()
await agents.recoverOnBoot()
void routines.tick().catch(console.error)
// Threads whose agents were waiting for room when the service stopped take their places in line again.
threads.resumeWaitingStarts()
// Live pull request webhooks follow new projects and a changed public address; a sync with them off removes leftovers.
void livePullRequests.sync().catch(console.error)
const liveSync = setInterval(() => void livePullRequests.sync().catch(console.error), 30 * 60_000)
liveSync.unref()
process.on('SIGTERM', () => void stop('SIGTERM'))
process.on('SIGINT', () => void stop('SIGINT'))
watchParent(() => {
  console.error('The run that started this test service has ended; stopping.')
  endTestService(() => stop('the run that started this test service ended', true))
})

/** test_device_* tools for one session. Opening a device follows computer use's approval and then grants it as the thread's computer. */
async function startRecording(run: AgentSessionInfo, source: RecordingSource) {
  const { id } = await recordings.start(run.taskId, run.id, source)
  return { recording: true, recordingId: id, next: 'Act, then call recording_stop. It stops by itself after a minute.' }
}

function registerTestDeviceTools(
  server: McpServer,
  source: AgentSessionInfo,
  current: () => AgentSessionInfo,
  activeConnection: () => boolean,
) {
  const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  const refuse = (error: unknown) => ({
    isError: true,
    content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
  })
  const live = () => {
    const session = current()
    if (
      !activeConnection() ||
      session.id !== source.id ||
      session.taskId !== source.taskId ||
      !['starting', 'running'].includes(session.state)
    )
      throw new Error('This run is no longer active.')
    return session
  }
  registerDeviceActionTools(server, testDeviceScreens, live)
  registerRecordingTools(server, recordings, finishedRecordings, live, (run) =>
    startRecording(
      run,
      deviceSource(
        testDeviceScreens,
        () => testDevices.video(run.taskId),
        run.taskId,
        run.id,
        () => recordings.endSource(run.taskId, 'device'),
      ),
    ),
  )
  const guard = (work: () => Promise<unknown>) => work().then(result, refuse)
  const platform = z.enum(['ios', 'android'])
  server.registerTool(
    'test_device_list',
    {
      description:
        'Which platforms this host can run, the models and systems a device can be opened with (each model lists the systems it pairs with), the model a thread gets when it names none, and whether this thread holds a device.',
      inputSchema: {
        platform: platform.optional().describe('Only this platform.'),
        query: z.string().trim().min(1).max(100).optional().describe('Words in the model name.'),
      },
    },
    ({ platform: only, query }) =>
      guard(async () => testDeviceList(await testDevices.status(), live().taskId, { platform: only, query })),
  )
  server.registerTool(
    'test_device_open',
    {
      description:
        'Give this thread a fresh test device of its own, beside any computer and browser it uses; test_device_observe and the other test_device tools then work on it. Waits in line while the host is full. Name a model and system from test_device_list only when one matters. For a sub-agent the person is asked first.',
      inputSchema: {
        platform,
        model: z.string().min(1).max(120).optional(),
        os: z.string().min(1).max(40).optional(),
        fresh: z
          .boolean()
          .optional()
          .describe("A new device even when the repository has a starting point, such as to test the app's first run."),
        reason: z.string().max(1000).optional(),
      },
    },
    ({ platform: chosen, model, os, fresh, reason }) =>
      guard(async () => {
        const session = live()
        // Before asking: allowing it could not open a device either.
        const refused = deviceRefusal(testDeviceScreens, session.id) ?? testDevices.refusal(chosen)
        if (refused) throw new Error(refused)
        // The host's own setting lets threads open one, in every access mode. Helpers ask, as for the computer.
        const what = model ?? (chosen === 'ios' ? 'an iPhone' : 'an Android phone')
        if (
          session.parentId &&
          !(await agents.requestPermission(
            source.id,
            'Test device',
            `Allow this thread to start and control ${what} as a test device?${fresh ? '' : " It opens as a copy of this repository's starting point if one is saved, with any accounts signed in there."}${reason ? `\n\n${reason}` : ''}`,
          ))
        )
          throw new Error('Test device access was denied for this run. Respect that decision.')
        // From now, so Stop while it opens counts for this run too.
        testDeviceScreens.rememberAccessRun(session.taskId, session.id)
        const opened = await testDevices.open(session.taskId, {
          platform: chosen,
          ...(model ? { model } : {}),
          ...(os ? { os } : {}),
          ...(fresh ? { fresh } : {}),
        })
        // Stopped while it opened: the device is already on its way back.
        const stopped = deviceRefusal(testDeviceScreens, session.id)
        if (stopped) {
          await testDevices.releaseThread(session.taskId)
          throw new Error(stopped)
        }
        testDeviceScreens
          .grant(
            session.taskId,
            { target: testDevices.target(session.taskId), observe: true, input: true },
            {
              id: testDeviceScreen(session.taskId),
              name: opened.name,
              backend: testDevices.backend(session.taskId),
            },
          )
          .open(session.id)
        return { opened: true, ...opened, next: 'Call test_device_observe to see the screen and its elements.' }
      }),
  )
  server.registerTool(
    'test_device_install',
    {
      description:
        "Install a built app on this thread's test device. path is relative to the workspace: a .app bundle for iOS, an .apk for Android.",
      inputSchema: { path: z.string().min(1).max(1000) },
    },
    ({ path }) => guard(() => testDevices.install(live().taskId, workspace.agentScope(live().taskId).cwd, path)),
  )
  server.registerTool(
    'test_device_launch',
    {
      description:
        "Start an installed app on this thread's test device by bundle identifier (iOS) or package name (Android), relaunching it when it runs.",
      inputSchema: { app: z.string().min(1).max(200) },
    },
    ({ app }) => guard(() => testDevices.launch(live().taskId, app)),
  )
  server.registerTool(
    'test_device_open_link',
    {
      description: "Open a deep link or web address on this thread's test device.",
      inputSchema: { url: z.string().min(3).max(2000) },
    },
    ({ url }) => guard(() => testDevices.openUrl(live().taskId, url)),
  )
  server.registerTool(
    'test_device_logs',
    {
      description: "Read the launched app's recent log lines, filtered to that app, with known secrets removed.",
      inputSchema: { app: z.string().min(1).max(200), lines: z.number().int().min(1).max(500).optional() },
    },
    ({ app, lines }) => guard(() => testDevices.logs(live().taskId, app, lines)),
  )
  server.registerTool(
    'test_device_rotate',
    {
      description: "Turn this thread's iOS Simulator or Android emulator to portrait or landscape.",
      inputSchema: { orientation: z.enum(TEST_DEVICE_ORIENTATIONS) },
    },
    ({ orientation }) => guard(() => testDevices.rotate(live().taskId, orientation)),
  )
  server.registerTool(
    'test_device_stop',
    {
      description: "Give this thread's test device back. It is deleted, and the next one is fresh.",
      inputSchema: {},
    },
    () =>
      guard(async () => {
        const session = live()
        await testDevices.releaseThread(session.taskId)
        return { stopped: true }
      }),
  )
}
