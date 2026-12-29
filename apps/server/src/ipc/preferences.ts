import { DEFAULT_WORKSPACE_PREFERENCES } from '@ramu/shared/workspaceDefaults'
import { z } from 'zod'
import { cleanAutonomy } from '@ramu/shared/autonomy'
import { DEFAULT_REPORTS_TOGETHER_SECONDS } from '@ramu/shared/reportGathering'
import { DEFAULT_STARTED_THREAD_RULES } from '@ramu/shared/startedThreads'
import { SUBAGENT_MODES } from '@ramu/shared/subagents'
import {
  branchInstructionsSchema,
  branchNamingSchema,
  branchPrefixSchema,
  branchTypesSchema,
  checkoutModeSchema,
  commitInstructionsSchema,
  commitStyleSchema,
} from '@ramu/shared/projectConfig'
import { intelligenceSchema } from '../intelligence'
import { goalPreferencesSchema } from '../agent/goals'
import {
  DEFAULT_APP_PREFERENCES,
  DEFAULT_TEST_DEVICE_PREFERENCES,
  DEFAULT_GOAL_PREFERENCES,
  DEFAULT_MEMORY_PREFERENCES,
  DEFAULT_FALLBACK_PREFERENCES,
  DEFAULT_SIDEBAR_WIDTH,
  DEFAULT_ADVISOR_PREFERENCES,
  DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES,
  SIDEBAR_WIDTH_RANGE,
} from '@ramu/shared/types'
import { agentSettings, id, pullMode, providerId, workModelChoice } from './schemas'
import { PERSON_ONLY, type SettingSchema } from '@ramu/shared/settingsCompatibility'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  REACH_ME_ON,
  noticeSwitches,
  type ReachMeOn,
} from '@ramu/shared/chat/noticeRouting'

/** `HH:MM` on a 24-hour clock. */
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

/** Only the person may change it: it widens what agents may do or who can reach the host (see `PERSON_ONLY`). */
const personOnly = { [PERSON_ONLY]: true }

/** A name the person gave a login. Longer than the apps let in, so a name saved by an earlier release still loads. */
const accountNameSchema = z.string().trim().max(80).optional()

export const providerBinaries = z
  .object(
    Object.fromEntries(
      ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'].map((provider) => [
        provider,
        z
          .object({
            // An entry may hold only settings such as auto-update or enabled before any path was chosen: find the CLI.
            binary: z
              .preprocess(
                (path) => path ?? '',
                z
                  .string()
                  .trim()
                  .max(4096)
                  .refine((path) => !path.includes('\0'), 'Invalid binary path'),
              )
              .meta(personOnly),
            accounts: z
              .array(
                z.object({
                  id: z
                    .string()
                    .regex(/^[a-zA-Z0-9_-]{1,80}$/)
                    .refine((id) => id !== 'default'),
                  name: accountNameSchema,
                  enabled: z.boolean().optional(),
                }),
              )
              .max(20)
              .optional()
              .meta(personOnly),
            accountId: z
              .string()
              .regex(/^[a-zA-Z0-9_-]{1,80}$/)
              .optional()
              .meta(personOnly),
            accountOrder: z
              .array(z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/))
              .max(21)
              .optional()
              .meta(personOnly),
            autoUpdate: z.boolean().optional().meta(personOnly),
            enabled: z.boolean().optional().meta(personOnly),
            defaultAccountEnabled: z.boolean().optional().meta(personOnly),
            defaultAccountRemoved: z.boolean().optional().meta(personOnly),
            defaultAccountName: accountNameSchema.meta(personOnly),
          })
          .optional(),
      ]),
    ),
  )
  .refine(
    (config) =>
      ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'].some(
        (provider) => (config as Record<string, { enabled?: boolean } | undefined>)[provider]?.enabled !== false,
      ),
    'Keep at least one provider turned on',
  )
export const fallbackStep = z.object({
  id: z.string().min(1).max(100),
  provider: providerId,
  model: z.string().max(200),
  effort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']).nullable(),
  serviceTier: z.enum(['standard', 'fast']).optional(),
  accountId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,80}$/)
    .optional(),
})
const threshold = z.union([z.literal(80), z.literal(90), z.literal(95), z.null()])
const order = z.array(fallbackStep).max(10)
const fallbackPreferences = z.object({
  switchAt: threshold.default(DEFAULT_FALLBACK_PREFERENCES.switchAt),
  order: order.optional(),
  autoResume: z.boolean().default(true),
})
/** A model the person picked for one task size of threads agents start; null is Automatic. */
const startedThreadModel = fallbackStep
  .pick({ provider: true, model: true, effort: true })
  .extend({
    accountId: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,80}$/)
      .optional(),
  })
  .nullable()
  .default(null)
const advisorPreferences = z.object({
  enabled: z.boolean().default(false),
  step: fallbackStep.nullable().default(null),
})
const pullRequestReviewPreferences = z.object({
  enabled: z.boolean().default(false),
  step: fallbackStep.nullable().default(null),
})
export const appPreferences = z.object({
  defaultCheckoutMode: checkoutModeSchema.default('current'),
  worktreeBranchNaming: branchNamingSchema.default('fixed'),
  worktreeBranchPrefix: branchPrefixSchema.default('ramu/'),
  worktreeBranchInstructions: branchInstructionsSchema.default(''),
  worktreeBranchTypes: branchTypesSchema.default(DEFAULT_WORKSPACE_PREFERENCES.worktreeBranchTypes),
  intelligence: intelligenceSchema.default(() => intelligenceSchema.parse({})),
  language: z.enum(['system', 'en', 'id']).default('system'),
  nickname: z.string().trim().max(40).default(''),
  accent: z.enum(['blue', 'violet', 'teal']).default(DEFAULT_APP_PREFERENCES.accent),
  fontFamily: z.enum(['theme', 'system', 'geist']).default(DEFAULT_APP_PREFERENCES.fontFamily),
  fontSize: z.number().int().min(12).max(18).default(DEFAULT_APP_PREFERENCES.fontSize),
  fontSmoothing: z.boolean().default(true),
  reduceMotion: z.boolean().default(false),
  defaultMarkdownView: z.enum(['source', 'edit', 'preview']).default(DEFAULT_APP_PREFERENCES.defaultMarkdownView),
  editorFontSize: z.number().int().min(10).max(22).default(DEFAULT_APP_PREFERENCES.editorFontSize),
  terminalFontSize: z.number().int().min(8).max(22).default(DEFAULT_APP_PREFERENCES.terminalFontSize),
  previewTabs: z.boolean().default(DEFAULT_APP_PREFERENCES.previewTabs),
  pullMode: pullMode.default('rebase'),
  autoPull: z.boolean().default(true),
  removeAgentCredits: z.boolean().default(true),
  fixChecksUntilGreen: z.boolean().default(true),
  addressReviewComments: z.boolean().default(true),
  localCrashReports: z.boolean().default(false),
  shareUsage: z.boolean().default(false).meta(personOnly),
  commitStyle: commitStyleSchema.default('conventional'),
  commitInstructions: commitInstructionsSchema.default(''),
  defaultCommitAction: z.enum(['commit', 'push', 'sync']).default('commit'),
  defaultCommitBranch: z.enum(['new-branch', 'current']).default('new-branch'),
  commitModel: workModelChoice.default(null),
  asideModel: workModelChoice.default(null),
  autoTitles: z.boolean().default(true),
  titleModel: workModelChoice.default(null),
  doneArchiveDays: z.number().int().min(0).max(3650).default(DEFAULT_APP_PREFERENCES.doneArchiveDays),
  cleanupArchivedDays: z.number().int().min(0).max(3650).default(DEFAULT_APP_PREFERENCES.cleanupArchivedDays),
  worktreeCleanupDays: z.number().int().min(0).max(3650).default(DEFAULT_APP_PREFERENCES.worktreeCleanupDays),
  cacheCleanupHours: z.number().int().min(0).max(87600).default(DEFAULT_APP_PREFERENCES.cacheCleanupHours),
  scratchpadCapMb: z.number().int().min(0).max(1_000_000).default(DEFAULT_APP_PREFERENCES.scratchpadCapMb),
  deleteMergedBranches: z.boolean().default(DEFAULT_APP_PREFERENCES.deleteMergedBranches),
  mediaCleanupDays: z.number().int().min(0).max(3650).default(DEFAULT_APP_PREFERENCES.mediaCleanupDays),
  appFilesCleanupDays: z.number().int().min(0).max(3650).default(DEFAULT_APP_PREFERENCES.appFilesCleanupDays),
  trashDays: z.number().int().min(0).max(3650).default(DEFAULT_APP_PREFERENCES.trashDays),
  terminalTabPosition: z.enum(['top', 'right']).default(DEFAULT_APP_PREFERENCES.terminalTabPosition),
  defaultTerminalDock: z.enum(['right', 'bottom']).default(DEFAULT_APP_PREFERENCES.defaultTerminalDock),
  defaultAccess: agentSettings.shape.access.default(DEFAULT_APP_PREFERENCES.defaultAccess).meta(personOnly),
  defaultAutoFallback: z.boolean().default(DEFAULT_APP_PREFERENCES.defaultAutoFallback),
  busyMessageAction: z.enum(['queue', 'steer']).default('steer'),
  threadsStartThreads: z.boolean().default(true).meta(personOnly),
  // Always on; an older app can still save it off, and an earlier version may have.
  inAppChat: z
    .boolean()
    .default(true)
    .transform(() => true),
  chatHistoryDays: z.number().int().min(0).max(3650).default(DEFAULT_APP_PREFERENCES.chatHistoryDays),
  toolDetailsDays: z.number().int().min(0).max(3650).default(DEFAULT_APP_PREFERENCES.toolDetailsDays),
  threadsPerRequest: z.number().int().min(0).max(100).default(12).meta(personOnly),
  warmHelpers: z.boolean().default(true),
  modelPerTask: z.boolean().default(true),
  balanceProviders: z.boolean().default(true),
  startedThreads: z
    .object({
      providers: z.array(providerId).max(10).default([]),
      strong: startedThreadModel,
      mid: startedThreadModel,
      small: startedThreadModel,
      switchProviders: z.enum(['room', 'limit', 'never']).default(DEFAULT_STARTED_THREAD_RULES.switchProviders),
      excludedModels: z.array(z.string().max(250)).max(2000).default([]),
    })
    .default(() => ({ ...DEFAULT_STARTED_THREAD_RULES })),
  neverPaidOverage: z.boolean().default(true).meta(personOnly),
  autonomy: z
    .record(id, z.record(z.string().max(40), z.string().max(20)))
    .transform(cleanAutonomy)
    .default({})
    .meta(personOnly),
  modelCatalogLookups: z.boolean().default(true),
  liveViewDesktop: z.boolean().default(true),
  agentBrowser: z
    .object({
      agentBrowser: z.enum(['integrated', 'provider']).default('integrated'),
      providerOverrides: z
        .partialRecord(providerId, z.enum(['integrated', 'provider']))
        .default({})
        .meta(personOnly),
      defaultProfileId: z
        .string()
        .regex(/^[a-z0-9][a-z0-9-]{0,63}$/)
        .default('default'),
    })
    .default({ agentBrowser: 'integrated', providerOverrides: {}, defaultProfileId: 'default' }),
  sidebarWidth: z.number().int().min(SIDEBAR_WIDTH_RANGE[0]).max(SIDEBAR_WIDTH_RANGE[1]).default(DEFAULT_SIDEBAR_WIDTH),
  favoriteModels: z.array(z.string().max(200)).max(100).default([]),
  visibleModels: z.record(z.string().max(40), z.array(z.string().max(200)).max(5000)).default({}),
  notifications: z
    .preprocess(
      (value) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? {
              ...value,
              ...noticeSwitches(value),
            }
          : value,
      // Keys an earlier release saved (muted kinds, the second try, Quiet until needed) are read above and then dropped.
      z.object({
        // A channel unlinked later falls back to the phone where notices are sent.
        reachMeOn: z
          .string()
          .regex(REACH_ME_ON)
          .transform((value) => value as ReachMeOn)
          .default('phone'),
        quietHours: z
          .object({
            enabled: z.boolean().default(false),
            start: clockTime.default(DEFAULT_NOTIFICATION_PREFERENCES.quietHours.start),
            end: clockTime.default(DEFAULT_NOTIFICATION_PREFERENCES.quietHours.end),
          })
          .default(DEFAULT_NOTIFICATION_PREFERENCES.quietHours),
        notifyApprovals: z.boolean().default(DEFAULT_NOTIFICATION_PREFERENCES.notifyApprovals),
        notifyQuestions: z.boolean().default(DEFAULT_NOTIFICATION_PREFERENCES.notifyQuestions),
        notifyFinished: z.boolean().default(DEFAULT_NOTIFICATION_PREFERENCES.notifyFinished),
        notifyFailures: z.boolean().default(DEFAULT_NOTIFICATION_PREFERENCES.notifyFailures),
        notifyRoutines: z.boolean().default(DEFAULT_NOTIFICATION_PREFERENCES.notifyRoutines),
        notifyReviews: z.boolean().default(DEFAULT_NOTIFICATION_PREFERENCES.notifyReviews),
        notifyArtifacts: z.boolean().default(DEFAULT_NOTIFICATION_PREFERENCES.notifyArtifacts),
      }),
    )
    .default(DEFAULT_NOTIFICATION_PREFERENCES),
  resumeChatsOnRestart: z.boolean().default(true),
  asyncQuestions: z.boolean().default(true),
  suggestNextMessage: z.boolean().default(false),
  suggestTools: z.boolean().default(true),
  providerBinaries: providerBinaries.default({}),
  providerUpdateChecks: z.boolean().default(true),
  appUpdateChecks: z.boolean().default(true),
  updateWait: z.boolean().default(true),
  appAutoUpdate: z.boolean().default(true),
  keepAwake: z.boolean().default(false),
  subagents: z.enum(SUBAGENT_MODES).default('auto').meta(personOnly),
  reportsTogetherSeconds: z.number().int().min(0).max(600).default(DEFAULT_REPORTS_TOGETHER_SECONDS),
  testDevices: z
    .object({
      iosModel: z.string().trim().min(1).max(120).nullable().default(null),
      androidModel: z.string().trim().min(1).max(120).nullable().default(null),
      keepWarm: z.boolean().default(false),
      maxRunning: z.number().int().min(1).max(16).nullable().default(null),
      slim: z.boolean().default(false),
    })
    .default(DEFAULT_TEST_DEVICE_PREFERENCES),
  fallback: fallbackPreferences.default(DEFAULT_FALLBACK_PREFERENCES),
  advisor: advisorPreferences.default(DEFAULT_ADVISOR_PREFERENCES),
  pullRequestReview: pullRequestReviewPreferences.default(DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES),
  goals: goalPreferencesSchema.default(DEFAULT_GOAL_PREFERENCES),
  memory: z
    .object({
      enabled: z.boolean().default(true),
      dream: z.boolean().default(true),
      staleAfterDays: z.number().int().min(7).max(3650).default(90),
    })
    .default(DEFAULT_MEMORY_PREFERENCES),
})

/** The JSON schema every host advertises for its portable settings, with each setting's constraints and marks. */
export const appPreferencesSchema = z.toJSONSchema(appPreferences, { unrepresentable: 'any' }) as SettingSchema

export const modelPreferences = z
  .object({
    defaultBarMode: z.enum(['effort', 'model']).optional(),
    mobileBarMode: z.enum(['effort', 'model']).optional(),
    sets: z
      .array(
        z.object({
          id,
          name: z.string().trim().min(1).max(80),
          generated: z.object({ fingerprint: z.string().max(50_000), defaultStepId: id }).optional(),
          steps: z
            .array(
              z.object({
                id,
                name: z.string().trim().min(1).max(260),
                provider: agentSettings.shape.provider,
                model: agentSettings.shape.model,
                effort: agentSettings.shape.effort,
                accountId: z.string().min(1).max(100).optional(),
              }),
            )
            .min(1)
            .max(20),
        }),
      )
      .min(1)
      .max(20),
    defaultSetId: id,
    defaultStepId: id,
    defaultModel: z
      .object({
        provider: agentSettings.shape.provider,
        model: agentSettings.shape.model,
        effort: agentSettings.shape.effort,
        accountId: z.string().min(1).max(100).optional(),
      })
      .optional(),
  })
  .superRefine((value, context) => {
    const selected = value.sets.find((set) => set.id === value.defaultSetId)
    if (!selected?.steps.some((step) => step.id === value.defaultStepId))
      context.addIssue({ code: 'custom', message: 'Choose a default step in the default set' })
    if (
      new Set(value.sets.map((set) => set.id)).size !== value.sets.length ||
      value.sets.some((set) => new Set(set.steps.map((step) => step.id)).size !== set.steps.length)
    )
      context.addIssue({ code: 'custom', message: 'Set and step identifiers must be unique' })
  })
