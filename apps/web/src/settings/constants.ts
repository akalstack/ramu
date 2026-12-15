import type { Dispatch, SetStateAction } from 'react'
import type { AppPreferences } from '@ramu/shared/types'
import type { SettingsSection } from './SettingsPage'

export type DraftSetter = Dispatch<SetStateAction<AppPreferences>>

// Shared layout for a settings page body.
export const SETTINGS_FORM_CLASS =
  'settings-form [&_p]:m-[0_0_8px] [&_>_p.muted]:m-[12px_0] [&_>_p.muted]:leading-[1.55] flex flex-col gap-0'

export { GHOST_BUTTON_CLASS, GHOST_ICON_BUTTON_CLASS } from '@/components/button-classes'

// Preferences each section's "Reset this page" restores.
export const RESET_KEYS: Partial<Record<SettingsSection, (keyof AppPreferences)[]>> = {
  devices: ['testDevices'],
  system: ['keepAwake', 'agentsAtOnce', 'heavyCommandsAtOnce', 'reportsTogetherSeconds'],
  about: ['appUpdateChecks', 'updateWait', 'appAutoUpdate', 'localCrashReports', 'shareUsage'],
  providers: ['providerBinaries', 'providerUpdateChecks'],
  appearance: [
    'language',
    'nickname',
    'accent',
    'fontFamily',
    'fontSize',
    'fontSmoothing',
    'reduceMotion',
    'sidebarWidth',
  ],
  editor: [
    'defaultMarkdownView',
    'previewTabs',
    'editorFontSize',
    'terminalFontSize',
    'defaultTerminalDock',
    'terminalTabPosition',
  ],
  'agent-setup': ['defaultAccess', 'autonomy'],
  'chat-apps': ['inAppChat'],
  browser: ['agentBrowser'],
  models: [
    'modelPerTask',
    'startedThreads',
    'balanceProviders',
    'neverPaidOverage',
    'defaultAutoFallback',
    'fallback',
    'newModelNotices',
    'commitModel',
    'asideModel',
    'titleModel',
  ],
  goals: ['goals', 'advisor'],
  review: ['pullRequestReview'],
  notifications: ['notifications'],
  routines: ['holidayCountry'],
  memory: ['memory'],
  threads: [
    'autoTitles',
    'busyMessageAction',
    'includeTabContext',
    'threadsStartThreads',
    'threadsPerRequest',
    'liveViewDesktop',
    'resumeChatsOnRestart',
    'asyncQuestions',
    'suggestNextMessage',
    'suggestTools',
    'doneArchiveDays',
    'cleanupArchivedDays',
    'worktreeCleanupDays',
    'cacheCleanupHours',
    'scratchpadCapMb',
    'deleteMergedBranches',
    'mediaCleanupDays',
    'appFilesCleanupDays',
    'trashDays',
    'toolDetailsDays',
    'chatHistoryDays',
  ],
  git: [
    'defaultCheckoutMode',
    'worktreeBranchNaming',
    'worktreeBranchPrefix',
    'worktreeBranchInstructions',
    'pullMode',
    'autoPull',
    'removeAgentCredits',
    'fixChecksUntilGreen',
    'addressReviewComments',
    'commitStyle',
    'commitInstructions',
    'defaultCommitAction',
    'defaultCommitBranch',
  ],
}

// Chats and Memory each own part of `intelligence`; reset only their own fields.
export const THREADS_INTELLIGENCE_KEYS = ['toolSearch', 'archiveSkillDays'] as const
export const MODELS_INTELLIGENCE_KEYS = ['maintenanceModel', 'upkeepModel'] as const
export const MEMORY_INTELLIGENCE_KEYS = ['crossThreadRecall', 'learning', 'dailyReviews'] as const

export const MAX_MODEL_SETS = 20
export const MAX_SET_STEPS = 20

export const sizeOptions = (min: number, max: number) =>
  Array.from({ length: max - min + 1 }, (_, index) => ({ value: String(min + index), label: `${min + index} px` }))
