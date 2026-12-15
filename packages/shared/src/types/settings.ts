import { DEFAULT_SCRATCHPAD_CAP_MB } from '@ramu/shared/workspace/scratchpad'
import { DEFAULT_WORKSPACE_PREFERENCES, type WorkspaceDefaults } from '../workspaceDefaults'
import type { ProviderConfiguration } from '../providers/providers'
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../chat/noticeRouting'
import type { WorkModelChoice } from '../providers/workModel'
import { DEFAULT_REPORTS_TOGETHER_SECONDS } from '../reportGathering'
import { DEFAULT_STARTED_THREAD_RULES } from '../startedThreads'
import type { AgentProvider, AgentSettings, ReasoningEffort } from './agent'
import {
  DEFAULT_ADVISOR_PREFERENCES,
  DEFAULT_FALLBACK_PREFERENCES,
  DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES,
} from './fallback'
import type { AdvisorPreferences, FallbackPreferences, PullRequestReviewPreferences } from './fallback'
import type { CommitAction, CommitStyle, PullMode } from './git'
import { DEFAULT_GOAL_PREFERENCES } from './goal'
import type { GoalPreferences } from './goal'
import { DEFAULT_INTELLIGENCE_PREFERENCES } from './intelligence'
import type { IntelligencePreferences } from './intelligence'
import { DEFAULT_MEMORY_PREFERENCES } from './memory'
import type { MemoryPreferences } from './memory'

/** How big a thread's task is: design, security and debugging; routine changes; renames, docs and lookups. */
export type TaskSize = 'strong' | 'mid' | 'small'

/** One model a rule picks for a task size. */
export interface StartedThreadModel {
  provider: AgentProvider
  model: string
  effort: ReasoningEffort | null
  /** The login it runs on; none leaves it to the project's identity, as for any started thread. */
  accountId?: string
}

/**
 * When a started thread may go to another provider than its starter's: `room` when another has clearly more room
 * before its reset, `limit` only when the starter's is at its limit, `never` to stay on it.
 */
export type ProviderSwitch = 'room' | 'limit' | 'never'

/** The person's rules for threads agents start: which providers, which model for each task size, when to switch. */
export interface StartedThreadRules {
  /** Providers started threads may run on; empty allows every signed-in provider. */
  providers: AgentProvider[]
  /** The model for each task size; null is Automatic (sized and placed by Ramu). */
  strong: StartedThreadModel | null
  mid: StartedThreadModel | null
  small: StartedThreadModel | null
  switchProviders: ProviderSwitch
  /**
   * Models Ramu may not pick by itself, as `provider:model-id`; every other model listed in Providers stays in Models
   * Ramu may pick, including ones added later. A model an agent or the person names is never filtered.
   */
  excludedModels: string[]
}

export interface ModelStep {
  id: string
  name: string
  provider: AgentProvider
  model: string
  effort: ReasoningEffort | null
  /** The login to run on, for a provider with several; absent uses the provider's first login that is on. */
  accountId?: string
}
export interface ModelSet {
  id: string
  name: string
  steps: ModelStep[]
  /** Snapshot identity for safe catalog refresh. Editing any generated content makes it user-owned. */
  generated?: { fingerprint: string; defaultStepId: string }
}
export interface ModelPreferences {
  defaultBarMode?: 'effort' | 'model'
  /** Overrides defaultBarMode for phones and tablets using this host; absent follows defaultBarMode. */
  mobileBarMode?: 'effort' | 'model'
  sets: ModelSet[]
  defaultSetId: string
  defaultStepId: string
  /**
   * The model, effort and login new threads start on, chosen directly where the bar picks a model then its effort.
   * Absent, new threads start on the default set's default step.
   */
  defaultModel?: { provider: AgentProvider; model: string; effort: ReasoningEffort | null; accountId?: string }
}

export interface AppPreferences extends WorkspaceDefaults {
  language: 'system' | 'en' | 'id'
  /** What Ramu calls the person in chats and prompts; empty means their full name. */
  nickname: string
  accent: 'blue' | 'violet' | 'teal'
  /** `theme` uses the theme's interface font, or the system font when the theme names none. */
  fontFamily: 'theme' | 'system' | 'geist'
  fontSize: number
  /** Opening mode for Markdown files without a requested source selection. */
  defaultMarkdownView: 'source' | 'edit' | 'preview'
  editorFontSize: number
  terminalFontSize: number
  previewTabs: boolean
  /** How Pull and Sync integrate incoming commits. */
  pullMode: PullMode
  autoPull: boolean
  /** Keep agents' Co-authored-by trailers and "Generated with" footers out of commits and pull requests. */
  removeAgentCredits: boolean
  /** A watched pull request's failing checks are fixed and pushed until they pass. */
  fixChecksUntilGreen: boolean
  /** New review comments on a watched pull request go to its thread, which drafts replies. */
  addressReviewComments: boolean
  localCrashReports: boolean
  /** Send anonymous usage counts once a day (`telemetry.ts` lists every value); off until the person turns it on. */
  shareUsage: boolean
  /** Wording rules for AI-drafted commit messages. */
  commitStyle: CommitStyle
  /** Used when commitStyle is custom. */
  commitInstructions: string
  /** Last reusable action selected in Source Control's commit menu. */
  defaultCommitAction: CommitAction
  /** Primary choice when committing from the default branch. */
  defaultCommitBranch: 'new-branch' | 'current'
  /** Model that drafts commit messages and pull requests; null follows the thread's model. */
  commitModel: WorkModelChoice
  /** Model that answers asides; null follows the model chosen in the thread the aside is about. */
  asideModel: WorkModelChoice
  /** Name new threads automatically from their first exchange; off keeps the first message as the title. */
  autoTitles: boolean
  /** The model and login thread titles are written with; null uses the thread's own. */
  titleModel: WorkModelChoice
  /** Done threads nobody opened for this many days are archived; 0 leaves them in Done. */
  doneArchiveDays: number
  /** Threads archived this many days are deleted automatically; 0 keeps them forever. */
  cleanupArchivedDays: number
  /** A finished thread's pushed or merged worktree is removed after this many quiet days; 0 keeps it. */
  worktreeCleanupDays: number
  /** A finished thread's build caches are cleared after this many quiet hours; 0 keeps them. */
  cacheCleanupHours: number
  /** How much each thread's scratchpad may hold, in MB; 0 is no cap. */
  scratchpadCapMb: number
  /** Deletes Ramu's local thread branches once the default branch holds their commits. */
  deleteMergedBranches: boolean
  /** Screenshots and recordings of finished threads are deleted after this many days; 0 keeps them. */
  mediaCleanupDays: number
  /** Old app updates, background runtimes and rotated logs are deleted after this many days; 0 keeps them. */
  appFilesCleanupDays: number
  /** Files in Ramu's trash are removed for good after this many days; 0 keeps them. */
  trashDays: number
  terminalTabPosition: 'top' | 'right'
  /** Default dock for terminals without a saved checkout position. */
  defaultTerminalDock: 'right' | 'bottom'
  defaultAccess: AgentSettings['access']
  defaultAutoFallback: boolean
  busyMessageAction: 'queue' | 'steer'
  /** Send the files open in editor tabs along with each message. */
  includeTabContext: boolean
  /** Agents may start threads the person owns, here and on other hosts, and a paired host's agents may start them here. */
  threadsStartThreads: boolean
  /** Chats with Ramu inside the app, listed first under Chats, to orchestrate threads as a chat app does; on by default. */
  inAppChat: boolean
  /** Days a chat's history is kept (in the app or a chat app's conversation); older rows are deleted. 0 keeps it. */
  chatHistoryDays: number
  /** Days a thread's tool calls, tool output and thinking are kept before they are deleted; 0 keeps them. */
  toolDetailsDays: number
  /** How many threads agents start for one message of the person's before asking; 0 never asks. */
  threadsPerRequest: number
  /**
   * Keep one idle helper process per provider started for the next `@model` helper, let go after a few minutes unused
   * or when the host runs low on memory.
   */
  warmHelpers: boolean
  /** Threads an agent starts without naming a model run on one sized to the task. */
  modelPerTask: boolean
  /**
   * That model may come from another signed-in provider with more room before its window resets. Superseded by
   * `startedThreads.switchProviders`; still read when that is unset, and kept for older clients.
   */
  balanceProviders: boolean
  /** Models for started threads: the person's rules for the provider, model and effort of threads agents start. */
  startedThreads: StartedThreadRules
  /** Balancing never moves a thread onto a provider whose login pays per token. */
  neverPaidOverage: boolean
  /**
   * A project's changes to the autonomy policy (`autonomy.ts`), by project id: a group may ask more or drop its Undo,
   * never loosen what always asks. Only the person changes it.
   */
  autonomy: Record<string, import('../autonomy').AutonomyOverrides>
  /** The host reads public model catalogs (models.dev, LiteLLM) daily for release and retirement dates. */
  modelCatalogLookups: boolean
  /** Every device is told once when a provider starts offering a model the host has not seen it offer before. */
  newModelNotices: boolean
  /** ISO 3166 country whose public holidays working-day routines skip; null follows the host's locale. */
  holidayCountry: string | null
  /** Float, the small live view of a thread's Browser, Computer or test device on the desktop. */
  liveViewDesktop: boolean
  /** Opt-in until integrated runtime/provider acceptance passes; website identities stay on the runtime's desktop. */
  agentBrowser?: import('../browser').AgentBrowserPreferences
  /** Dragged width of the sidebar, in px. */
  sidebarWidth: number
  /** Starred models, as `provider:model-id`; they get their own tab and ⌘1–⌘9 shortcuts in the model picker. */
  favoriteModels: string[]
  /** Models listed per provider in pickers and dropdowns; a provider with no entry lists all of its models. */
  visibleModels: Partial<Record<AgentProvider, string[]>>
  /** Where notices reach the person when they are away, quiet hours, the second try and muted kinds. */
  notifications: import('../chat/noticeRouting').NotificationPreferences
  /** Resume interrupted chats when the background service starts again. */
  resumeChatsOnRestart: boolean
  asyncQuestions: boolean
  /** Show a predicted next message in the empty composer after a turn. Off unless the person turns it on. */
  suggestNextMessage: boolean
  /** Suggest a tool in a thread when what it does clearly matches one that isn't on. */
  suggestTools: boolean
  providerBinaries: ProviderConfiguration
  providerUpdateChecks: boolean
  appUpdateChecks: boolean
  /** Offer a provider CLI or Ramu release only once it has been out a day (`UPDATE_WAIT_MS`). */
  updateWait: boolean
  appAutoUpdate: boolean
  /** Render text with thin grayscale antialiasing instead of the macOS default. */
  fontSmoothing: boolean
  /** Disable interface animations in addition to the system motion preference. */
  reduceMotion: boolean
  /** Keep working while I'm away: the host stays awake while plugged in, and on battery while agents work. */
  keepAwake: boolean
  /**
   * How many agents may run at once before turns nobody started just now wait for room; null follows this host's
   * memory. Turns the person starts always start.
   */
  agentsAtOnce: number | null
  /**
   * How many heavy commands agents start (installs, test suites, builds) run at once before the rest wait for room;
   * null is a quarter of this host's cores.
   */
  heavyCommandsAtOnce: number | null
  /**
   * How many seconds a finished thread's report waits for the others before the thread that started them is woken
   * once with all of them; 0 wakes it for each. A thread that needs the person never waits.
   */
  reportsTogetherSeconds: number
  testDevices: TestDevicePreferences
  fallback: FallbackPreferences
  advisor: AdvisorPreferences
  pullRequestReview: PullRequestReviewPreferences
  goals: GoalPreferences
  intelligence: IntelligencePreferences
  memory: MemoryPreferences
}

/** Test devices on this host: the model a thread gets when it names none, and whether a spare stays ready. */
export interface TestDevicePreferences {
  /** null: the platform's own default phone. */
  iosModel: string | null
  androidModel: string | null
  /** A spare device of the kind last used stays booted, so the next thread starts sooner; it holds memory. */
  keepWarm: boolean
  /** How many devices may run at once; null leaves it to this host's memory. */
  maxRunning: number | null
  /** iOS Simulators boot with fewer system services: quicker and lighter, without some system apps. */
  slim: boolean
}

export const DEFAULT_TEST_DEVICE_PREFERENCES: TestDevicePreferences = {
  iosModel: null,
  androidModel: null,
  keepWarm: false,
  maxRunning: null,
  slim: false,
}

export const DEFAULT_SIDEBAR_WIDTH = 340
export const SIDEBAR_WIDTH_RANGE = [252, 560] as const
export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  ...DEFAULT_WORKSPACE_PREFERENCES,
  agentBrowser: { agentBrowser: 'integrated', providerOverrides: {}, defaultProfileId: 'default' },
  language: 'system',
  nickname: '',
  accent: 'violet',
  fontFamily: 'theme',
  fontSize: 14,
  fontSmoothing: true,
  reduceMotion: false,
  defaultMarkdownView: 'preview',
  editorFontSize: 13,
  terminalFontSize: 12,
  previewTabs: true,
  pullMode: 'rebase',
  autoPull: true,
  removeAgentCredits: true,
  fixChecksUntilGreen: true,
  addressReviewComments: true,
  localCrashReports: false,
  shareUsage: false,
  commitStyle: 'conventional',
  commitInstructions: '',
  defaultCommitAction: 'commit',
  defaultCommitBranch: 'new-branch',
  commitModel: null,
  asideModel: null,
  autoTitles: true,
  titleModel: null,
  doneArchiveDays: 7,
  cleanupArchivedDays: 30,
  worktreeCleanupDays: 1,
  cacheCleanupHours: 1,
  scratchpadCapMb: DEFAULT_SCRATCHPAD_CAP_MB,
  deleteMergedBranches: false,
  mediaCleanupDays: 0,
  appFilesCleanupDays: 0,
  trashDays: 30,
  terminalTabPosition: 'top',
  defaultTerminalDock: 'bottom',
  defaultAccess: 'full',
  defaultAutoFallback: true,
  favoriteModels: [],
  visibleModels: {},
  notifications: DEFAULT_NOTIFICATION_PREFERENCES,
  resumeChatsOnRestart: true,
  asyncQuestions: true,
  suggestNextMessage: false,
  suggestTools: true,
  providerBinaries: {},
  providerUpdateChecks: true,
  appUpdateChecks: true,
  updateWait: true,
  appAutoUpdate: true,
  keepAwake: false,
  agentsAtOnce: null,
  heavyCommandsAtOnce: null,
  reportsTogetherSeconds: DEFAULT_REPORTS_TOGETHER_SECONDS,
  testDevices: DEFAULT_TEST_DEVICE_PREFERENCES,
  fallback: DEFAULT_FALLBACK_PREFERENCES,
  advisor: DEFAULT_ADVISOR_PREFERENCES,
  pullRequestReview: DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES,
  goals: DEFAULT_GOAL_PREFERENCES,
  memory: DEFAULT_MEMORY_PREFERENCES,
  intelligence: DEFAULT_INTELLIGENCE_PREFERENCES,
  includeTabContext: true,
  threadsStartThreads: true,
  inAppChat: true,
  chatHistoryDays: 30,
  toolDetailsDays: 7,
  threadsPerRequest: 12,
  warmHelpers: true,
  modelPerTask: true,
  balanceProviders: true,
  startedThreads: DEFAULT_STARTED_THREAD_RULES,
  neverPaidOverage: true,
  autonomy: {},
  modelCatalogLookups: true,
  newModelNotices: true,
  holidayCountry: null,
  liveViewDesktop: true,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  busyMessageAction: 'steer',
}
