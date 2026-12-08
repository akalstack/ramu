/**
 * Ramu's autonomy policy: one risk-based table of what agents do by themselves, what they do with an Undo afterwards,
 * and what always waits for the person. Every provider's approval gate, the Settings list and the security model read
 * this table, so a tool is judged the same way everywhere.
 *
 * - `automatic` runs without a card: the action stays inside the thread's own work and is cheap to reverse.
 * - `undo` runs at once and shows the person what happened with Undo, in the activity list.
 * - `ask` waits for the person: it reaches other people, spends money, publishes, deletes what Ramu cannot restore,
 *   or uses the person's own accounts and apps. An orchestrator never answers these for them.
 *
 * A tool's handler may still ask on its own for a specific call (a production deploy, a sign-in page, `force`), whatever
 * its tier; the table only decides when the provider's own approval card is needed.
 */
export type AutonomyTier = 'automatic' | 'undo' | 'ask'

export const AUTONOMY_TIERS: readonly AutonomyTier[] = ['automatic', 'undo', 'ask']

export type AutonomyGroupId =
  | 'conversation'
  | 'threads'
  | 'commands'
  | 'test-device'
  | 'browser'
  | 'artifacts'
  | 'memory'
  | 'files'
  | 'checks'
  | 'routine-runs'
  | 'lookups'
  | 'ship'
  | 'routines'
  | 'settings'
  | 'installs'
  | 'projects'
  | 'ci'
  | 'pull-requests'
  | 'archive'
  | 'people'
  | 'merges'
  | 'publishing'
  | 'paid'
  | 'remote-delete'
  | 'computer'

export interface AutonomyGroup {
  id: AutonomyGroupId
  tier: AutonomyTier
  /** Shown in Settings; translated there. */
  label: string
  /** What it covers and why it sits in this tier, in one line; translated in Settings. */
  detail: string
  tools: readonly string[]
  /**
   * For a group that asks: the tool's handler shows Ramu's own card for each call that needs the person (a computer
   * app not yet allowed), so the provider's card would ask twice.
   */
  ownCard?: boolean
  /** A call of an automatic or Undo tool that still asks, by its input. */
  asksWhen?: (input: Record<string, unknown>) => boolean
}

export const AUTONOMY_POLICY: readonly AutonomyGroup[] = [
  {
    id: 'conversation',
    tier: 'automatic',
    label: 'Questions, goals and the advisor',
    detail: 'Only shows the person a question or tracks the thread’s own goal.',
    tools: [
      'ask_user',
      'request_action',
      'request_secret',
      'question_status',
      'close_question',
      'advisor',
      'set_goal',
      'get_goal',
      'update_goal',
      'tool_guide',
      'tool_search',
    ],
  },
  {
    id: 'threads',
    tier: 'automatic',
    label: 'Start, message and finish threads',
    detail:
      'Threads the person owns, in the line for room, with Stop and Undo on the start card. Never more access than the thread that starts them.',
    tools: [
      'thread_start',
      'thread_message',
      'thread_update',
      'thread_answer',
      'thread_done',
      'thread_reopen',
      'thread_unarchive',
      'thread_continue_in_worktree',
      'thread_list',
      'thread_status',
      'thread_board',
      'thread_offer',
      'resources_free',
      'follow_up',
      'follow_up_cancel',
      'topic_create',
      'card_update',
      'card_cancel',
      'branches_combine',
    ],
  },
  {
    id: 'commands',
    tier: 'automatic',
    label: 'Dev servers, tests and builds',
    detail:
      'The project’s own dev, test and build commands in the thread’s own checkout, in Auto and Full access. Any other command, and a production deploy, asks.',
    tools: [
      'background_terminal_launch',
      'background_terminal_list',
      'background_terminal_inspect',
      'background_terminal_stop',
      'background_terminal_wait',
      'background_wait',
      'terminal_list',
      'terminal_read',
    ],
  },
  {
    id: 'test-device',
    tier: 'automatic',
    label: 'The thread’s own test device',
    detail: 'A simulator or emulator only this thread uses.',
    tools: [
      'test_device_open',
      'test_device_install',
      'test_device_launch',
      'test_device_open_link',
      'test_device_observe',
      'test_device_tap',
      'test_device_type',
      'test_device_key',
      'test_device_scroll',
      'test_device_drag',
      'test_device_rotate',
      'test_device_logs',
      'test_device_list',
      'test_device_stop',
      'test_device_record_start',
      'recording_stop',
      'recording_pictures',
    ],
  },
  {
    id: 'browser',
    tier: 'automatic',
    label: 'Localhost and public browsing',
    detail: 'Ramu’s browser asks itself before sign-ins, downloads and sites the person has not allowed.',
    tools: [
      'browser_status',
      'browser_open',
      'browser_navigate',
      'browser_back',
      'browser_forward',
      'browser_reload',
      'browser_snapshot',
      'browser_screenshot',
      'browser_click',
      'browser_type',
      'browser_press',
      'browser_hover',
      'browser_drag',
      'browser_scroll',
      'browser_select',
      'browser_wait',
      'browser_resize',
      'browser_set_appearance',
      'browser_list',
      'browser_close',
      'browser_present',
      'browser_diagnostics',
      'browser_dialog_status',
      'browser_handle_dialog',
      'browser_profiles',
      'browser_request_access',
      'browser_record_start',
      'browser_downloads',
      'browser_prepare_download',
      'browser_save_download',
      'browser_cancel_download',
      'browser_upload',
    ],
  },
  {
    id: 'artifacts',
    tier: 'automatic',
    label: 'Artifacts',
    detail: 'Pages and docs kept in Ramu. Publishing one asks.',
    tools: [
      'artifact_show',
      'artifact_preview',
      'artifact_get',
      'artifact_read',
      'artifact_run',
      'artifact_records',
      'artifact_published',
      'show_ui',
      'propose_theme',
      'live_status',
    ],
  },
  {
    id: 'memory',
    tier: 'automatic',
    label: 'Memory',
    detail: 'Notes agents keep for later threads; each can be edited or forgotten in Settings.',
    tools: [
      'memory_search',
      'memory_read',
      'memory_save',
      'memory_update',
      'memory_forget',
      'session_search',
      'session_recall',
    ],
  },
  {
    id: 'files',
    tier: 'automatic',
    label: 'Backups, trash and disk space',
    detail:
      'Moves files to Ramu’s trash or backs them up; Undo restores them. Frees safe disk space; anything with unsaved work asks you.',
    tools: ['files_backup', 'files_trash', 'files_undo', 'storage_free'],
  },
  {
    id: 'checks',
    tier: 'automatic',
    label: 'Rerun checks',
    detail: 'Runs a pull request’s failed checks again.',
    tools: ['pull_request_rerun_checks'],
  },
  {
    id: 'routine-runs',
    tier: 'automatic',
    label: 'Run a routine now',
    detail: 'Runs one of the person’s routines once, as it is.',
    tools: ['routine_run_now', 'routine_list'],
  },
  {
    id: 'lookups',
    tier: 'automatic',
    label: 'Lookups',
    detail: 'Reads Ramu’s own records: projects, models, settings, skills, tools, pull requests and disk use.',
    tools: [
      'skill_find',
      'tool_suggest',
      'plugin_search',
      'agent_models',
      'project_list',
      'topic_status',
      'chat_setup_status',
      'settings_find',
      'status',
      'resources_status',
      'pull_request_list',
      'pull_request_view',
      'pull_request_threads',
      'pull_request_state',
      'pull_request_link',
      'pull_request_unlink',
      'review_drafts',
      'run_script',
      'storage_status',
    ],
  },
  {
    id: 'ship',
    tier: 'automatic',
    label: 'Ship to main',
    detail: 'Lands a thread’s work the way the project’s finish line says; anything else asks.',
    tools: ['ship', 'review_before_pull_request'],
    // Creating the first repository or recording a live address publishes; the person decides those.
    asksWhen: (input) => !!input.publishAs || !!input.liveAddress || input.finishLine === 'live',
  },
  {
    id: 'routines',
    tier: 'undo',
    label: 'Create and change routines',
    detail: 'A new routine starts paused unless the person asked for it to run.',
    tools: ['routine_create', 'routine_update'],
  },
  {
    id: 'settings',
    tier: 'undo',
    label: 'Settings',
    detail: 'Applies at once with Undo on its card. Access, security and accounts only the person changes.',
    tools: ['settings_change', 'topic_update', 'chat_update'],
  },
  {
    id: 'installs',
    tier: 'undo',
    label: 'Catalog skills and plugins',
    detail: 'Installs from Ramu’s catalog; anything else asks.',
    tools: ['skill_install', 'skill_create', 'skill_update', 'plugin_install'],
  },
  {
    id: 'projects',
    tier: 'undo',
    label: 'New projects',
    detail: 'A new folder with the framework’s own generator, or an existing folder added as a project.',
    tools: ['project_create', 'project_add'],
  },
  {
    id: 'ci',
    tier: 'undo',
    label: 'Set up CI',
    detail: 'Adds a CI workflow to the project, listed under Done by agents lately.',
    tools: ['ci_setup'],
  },
  {
    id: 'pull-requests',
    tier: 'undo',
    label: 'Open pull requests',
    detail: 'Only when the project’s finish line is a pull request; otherwise only when the person asks.',
    tools: ['pull_request_open', 'pull_request_update'],
  },
  {
    id: 'archive',
    tier: 'undo',
    label: 'Archive threads',
    detail: 'Ramu’s chat archives only when the person asks to tidy up. With force, it asks.',
    tools: ['thread_archive'],
  },
  {
    id: 'people',
    tier: 'ask',
    label: 'Messages and comments to people',
    detail:
      'Reaches someone other than the person: replies, reviews and comments on others’ pull requests, and deleting a comment.',
    tools: [
      'pull_request_comment',
      'pull_request_reply',
      'pull_request_review',
      'pull_request_react',
      'pull_request_resolve',
      'pull_request_edit_comment',
      'pull_request_reviewers',
      'review_reply',
      'change_review_reply',
      'draft_review',
    ],
  },
  {
    id: 'merges',
    tier: 'ask',
    label: 'Merges outside Ship',
    detail: 'Merging a pull request the project’s finish line does not land.',
    tools: ['pull_request_merge'],
  },
  {
    id: 'publishing',
    tier: 'ask',
    label: 'Public publishing',
    detail: 'Anything anyone with the link can see.',
    tools: ['artifact_publish', 'plugin_create'],
  },
  {
    id: 'paid',
    tier: 'ask',
    label: 'Paid generation and fallbacks',
    detail: 'Spends money: image, video, sound and model generation, and paid overage.',
    tools: [
      'generate_image',
      'edit_image',
      'make_video',
      'make_music',
      'make_sound',
      'make_model',
      'speak',
      'platform_cli',
    ],
  },
  {
    id: 'remote-delete',
    tier: 'ask',
    label: 'Deleting remote or lasting data',
    detail: 'Deletes what Ramu cannot restore.',
    tools: ['routine_delete', 'skill_remove'],
  },
  {
    id: 'computer',
    tier: 'ask',
    label: 'Computer use',
    detail: 'The person’s own apps; each app is allowed by the person on its own card.',
    tools: [
      'computer_status',
      'computer_open',
      'computer_observe',
      'computer_click',
      'computer_type',
      'computer_key',
      'computer_scroll',
      'computer_drag',
      'computer_close',
    ],
    ownCard: true,
  },
]

const BY_TOOL = new Map<string, AutonomyGroup>(
  AUTONOMY_POLICY.flatMap((group) => group.tools.map((tool) => [tool, group] as const)),
)
const BY_ID = new Map<AutonomyGroupId, AutonomyGroup>(AUTONOMY_POLICY.map((group) => [group.id, group]))

/** A project's changes to the table, by group. */
export type AutonomyOverrides = Partial<Record<AutonomyGroupId, AutonomyTier>>

const RANK: Record<AutonomyTier, number> = { automatic: 0, undo: 1, ask: 2 }

export const autonomyGroup = (tool: string): AutonomyGroup | undefined => BY_TOOL.get(tool)

/** Whether a project may set this group to this tier: anything may ask more, but what always asks never asks less. */
export function overrideAllowed(id: AutonomyGroupId, tier: AutonomyTier): boolean {
  const group = BY_ID.get(id)
  return !!group && (group.tier !== 'ask' || tier === 'ask')
}

/** The tiers a project may choose for a group, its own default first. */
export const overrideChoices = (id: AutonomyGroupId): AutonomyTier[] =>
  AUTONOMY_TIERS.filter((tier) => overrideAllowed(id, tier))

/** Drops what a project may not set, so stored overrides can never loosen what always asks. */
export function cleanOverrides(value: unknown): AutonomyOverrides {
  if (!value || typeof value !== 'object') return {}
  const out: AutonomyOverrides = {}
  for (const [id, tier] of Object.entries(value as Record<string, unknown>))
    if (
      BY_ID.has(id as AutonomyGroupId) &&
      AUTONOMY_TIERS.includes(tier as AutonomyTier) &&
      overrideAllowed(id as AutonomyGroupId, tier as AutonomyTier) &&
      BY_ID.get(id as AutonomyGroupId)!.tier !== tier
    )
      out[id as AutonomyGroupId] = tier as AutonomyTier
  return out
}

/**
 * The tier a call gets. A tool not in the table asks. `force` (going ahead with what a tool would otherwise refuse,
 * such as archiving a thread with unpushed work) always asks.
 */
export function autonomyTier(tool: string, input?: unknown, overrides: AutonomyOverrides = {}): AutonomyTier {
  const group = BY_TOOL.get(tool)
  if (!group) return 'ask'
  const args = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  if (args.force === true || group.asksWhen?.(args)) return 'ask'
  const chosen = overrides[group.id]
  return chosen && overrideAllowed(group.id, chosen) ? chosen : group.tier
}

/** Whether a project's override makes a call wait for the person where the table alone would not. */
export function stricterThanDefault(tool: string, input: unknown, overrides: AutonomyOverrides): boolean {
  const group = BY_TOOL.get(tool)
  if (!group) return false
  return RANK[autonomyTier(tool, input, overrides)] > RANK[autonomyTier(tool, input)]
}
