import {
  LIMIT_CHOICE_HELP,
  LIMIT_CHOICE_TITLE,
  limitChoiceOf,
  limitChoiceOptions,
  limitChoicePatch,
  type LimitChoice,
} from '@ramu/shared/chat/limitPolicy'
import { catalogEntryFor, settingsLinkSection } from '@ramu/shared/settingsCatalog'
import {
  HOST_ONLY_SECTIONS,
  PHONE_ELSEWHERE,
  SETTINGS_MENU,
  SETTINGS_MENU_GROUPS,
  type PhoneSettingsMenuId,
  type SettingsMenuGroup,
} from '@ramu/shared/settingsMenu'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { PROVIDER_SWITCH_LABELS, TASK_SIZE_LABELS } from '@ramu/shared/startedThreads'
import { countryChoices } from '@ramu/shared/countries'
import { NOTICE_KINDS, type NoticeKind } from '@ramu/shared/chat/noticeRouting'
import { REPORTS_TOGETHER_CHOICES } from '@ramu/shared/reportGathering'
import type { AgentProvider, ProviderSwitch, TaskSize } from '@ramu/shared/types'
import {
  defaultEdits,
  type SettingEdit,
  type SettingSchema,
  type SettingsSnapshot,
  type SharedSetting,
} from '@ramu/shared/settingsCompatibility'

// The phone's settings menu: the desktop's groups and sections (`@ramu/shared/settingsMenu`) under their names and in
// their order, without the ones that only matter at the host's keyboard. The phone's own pages (its appearance, the
// hosts it is paired with, About) stand where the desktop keeps the same things.

export type Language = 'en' | 'id'
export type SettingsGroup = SettingsMenuGroup
export type SettingsSection = PhoneSettingsMenuId

/** Labels are English copy keys, translated where they are drawn (as the desktop does). */
type Text = string
const text = (key: string): Text => key

/** The menu's groups, in the desktop's order. */
export const SETTINGS_GROUPS: { id: SettingsGroup; label: Text }[] = SETTINGS_MENU_GROUPS.map((group) => ({
  id: group,
  label: text(group),
}))

/**
 * Pages about this phone rather than the selected host, with no host picker on them. A label names a page for what it
 * holds on the phone; `null` keeps the desktop's name.
 */
const PHONE_PAGES: Partial<Record<SettingsSection, Text | null>> = {
  remote: null,
  appearance: null,
  about: null,
}

const menuSection = (id: SettingsSection, group: SettingsGroup, label: Text) => {
  const phone = PHONE_PAGES[id]
  return { id, group, scope: phone === undefined ? ('host' as const) : ('phone' as const), label: phone ?? label }
}

/** `host` pages edit the selected computer's shared preferences; `phone` pages only touch this device. */
export const SETTINGS_SECTIONS: { id: SettingsSection; group: SettingsGroup; scope: 'host' | 'phone'; label: Text }[] =
  SETTINGS_MENU.filter((entry) => entry.phone).map((entry) => menuSection(entry.id, entry.group, text(entry.label)))

/** The desktop sections the phone leaves to the host, named once under the menu. */
export const HOST_ONLY_LABELS = HOST_ONLY_SECTIONS

export const sectionById = (id: string) => SETTINGS_SECTIONS.find((section) => section.id === id)
/**
 * A section's name on the phone. Notices can name a desktop section the phone keeps elsewhere (Customize) or leaves to
 * the host, so those keep the desktop's name.
 */
export const sectionLabel = (id: string): Text =>
  sectionById(id)?.label ?? SETTINGS_MENU.find((entry) => entry.id === id)?.label ?? 'Settings'

/**
 * Where a link to a Settings section lands on the phone. Links (`request_action`, notices, `ramu://settings/<id>`) name
 * the desktop's section ids, read through `settingsLinkSection`: an id folded into another section (`SECTION_ALIASES`)
 * or a row that moved to another page (`target`) opens where it is now. The old Accounts id opens Account, unless the
 * link names one of the phone's provider rows, which are on Providers; Usage and limits opens its own screen, Customize
 * and Skills the More tab's Customize, and a section left to the computer or an unknown id the menu, which names them.
 */
export type SettingsRoute =
  { kind: 'section'; section: SettingsSection } | { kind: 'usage' } | { kind: 'customize' } | { kind: 'menu' }

export function settingsRouteFor(id: string | null | undefined, target?: string): SettingsRoute {
  if (!id) return { kind: 'menu' }
  const desktop = settingsLinkSection(id, target)
  if (!desktop) return { kind: 'menu' }
  if (desktop === 'usage') return { kind: 'usage' }
  // Connectors, MCP servers and Skills live on the More tab's Customize; their old Settings ids still lead there.
  if ((PHONE_ELSEWHERE as readonly string[]).includes(desktop)) return { kind: 'customize' }
  if (desktop === 'account' && target && PROVIDER_PAGE_TARGETS.has(target))
    return { kind: 'section', section: 'providers' }
  const section = sectionById(desktop)?.id
  return section ? { kind: 'section', section } : { kind: 'menu' }
}

/** The screen a Settings link opens, with the setting to light up when the link names one. */
export function settingsHref(id: string | null | undefined, target?: string) {
  const route = settingsRouteFor(id, target)
  if (route.kind === 'usage') return '/usage' as const
  if (route.kind === 'customize')
    return { pathname: '/customize' as const, params: { section: id === 'skills' ? 'skills' : 'connectors' } }
  if (route.kind === 'menu') return '/settings' as const
  return {
    pathname: '/settings/[section]' as const,
    params: target ? { section: route.section, target } : { section: route.section },
  }
}

type Value = string | number | boolean | null
export interface Option {
  value: Value
  label: string
}

interface RowBase {
  /** The key in the computer's shared preferences, dotted for nested ones (`goals.mode`). */
  path: string
  title: string
  help?: string
  /** Extra search terms. */
  words?: string
  /** Shown only while another setting has this value, like a custom commit style's instructions. */
  when?: { path: string; equals: Value }
  /** Few people change it, so it sits under the page's closed Advanced fold, as on the desktop. */
  advanced?: true
}
export type SettingRow =
  /** A switch; `values` names what on and off store when the setting is not a plain true or false. */
  | (RowBase & { kind: 'toggle'; values?: { on: Value; off: Value } })
  /** A switch (`path`) with the time range it turns on, from `startPath` to `endPath`, as one row. */
  | (RowBase & { kind: 'range'; startPath: string; endPath: string; options: Option[] })
  /**
   * `unsetLabel` adds a first choice that removes the setting, such as "Use default" for a per-provider override.
   * `whenUnset` is the option an unset setting stands for, as a host that has not stored it yet reads it.
   */
  | (RowBase & {
      kind: 'choice'
      options: Option[]
      unsetLabel?: string
      whenUnset?: Value
      /** A last Custom choice that takes any whole number in this range. */
      custom?: { min: number; max: number }
    })
  /** `multiline` for instructions that run to several lines; a short value such as a prefix stays on one. */
  | (RowBase & { kind: 'text'; placeholder?: string; maxLength?: number; multiline?: true })
  /**
   * One of the host's model steps, stored as provider, model and effort (and the step's id with `withId`, for a setting
   * that stores a whole step such as the advisor's); `emptyLabel` names the choice of none.
   */
  | (RowBase & { kind: 'model'; emptyLabel: string; withId?: boolean })
  /** A model Ramu's own work runs on: Same as thread, the default model, or one model with its effort and account. */
  | (RowBase & {
      kind: 'work-model'
      withoutThread?: true
      /** Settings chosen together with this one; each still has its own row under Advanced. */
      alsoSets?: string[]
      /** One choice of none, stored as null, in place of Same as thread and Default model, such as Automatic. */
      emptyLabel?: string
    })
  /** "When a usage limit is reached": one choice stored as two settings, `path` (fallback on or off) and `resumePath`. */
  | (RowBase & { kind: 'limit'; resumePath: string })
  /** A list of the kinds turned off, drawn as one switch per kind that is on while its kind is not in the list. */
  | (RowBase & { kind: 'muted'; options: Option[] })
  /** The providers allowed, drawn as one switch per provider; an empty list allows them all. */
  | (RowBase & { kind: 'providers' })
  /**
   * Models Ramu may pick: one switch per model listed in Providers, grouped by provider, on while the model is not in
   * the stored list of exclusions.
   */
  | (RowBase & { kind: 'orchestration-models' })
export interface RowGroup {
  title?: string
  rows: SettingRow[]
}

const choice = (values: Value[], label: (value: Value) => string): Option[] =>
  values.map((value) => ({ value, label: label(value) }))
const count = (n: number) => String(n)
/** Quiet hours start and end on the hour; a time set on the desktop to the minute is still shown as it is. */
const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`)
const SHOWN_NOTICE_KINDS = NOTICE_KINDS.filter((kind): kind is Exclude<NoticeKind, 'quiet'> => kind !== 'quiet')
/** Each kind of notification, in the desktop's words. */
const NOTICE_KIND_LABELS: Readonly<Record<Exclude<NoticeKind, 'quiet'>, string>> = {
  input: 'Approvals and questions',
  failed: 'Threads that failed',
  done: 'Threads that finished',
  scheduled: 'Routine runs',
  check: 'Failing checks on your pull requests',
  review: 'Reviews waiting on you',
  usage: 'Plans near their limit',
  artifacts: 'Artifact notifications',
}
const days = (n: Value) => (n === 0 ? 'Never' : n === 365 ? '1 year' : `${n} days`)
const TASK_SIZES: TaskSize[] = ['strong', 'mid', 'small']
/** Each task size's help, in the desktop's words. */
const TASK_SIZE_HELP: Readonly<Record<TaskSize, string>> = {
  strong: 'The model and effort for large tasks. Automatic picks the strongest model on a provider with room.',
  mid: 'The model and effort for routine changes. Automatic picks a mid-tier model on a provider with room.',
  small: 'The model and effort for small tasks. Automatic picks a small model on a provider with room.',
}
const PROVIDER_SWITCHES: ProviderSwitch[] = ['room', 'limit', 'never']
/**
 * Each provider's own /goal choice, as `NATIVE_GOAL_SUPPORT` (`@ramu/shared/types`) lists them: a provider whose loop
 * is opt-in stays off by default. Listed here because the phone's settings load without the shared types at run time.
 */
const NATIVE_GOAL_ROWS: SettingRow[] = (
  [
    ['codex', 'Codex’s own /goal', false],
    ['claude-code', 'Claude Code’s own /goal', false],
    ['opencode', 'OpenCode’s own /goal', false],
    ['cursor', 'Cursor’s own /goal', true],
  ] as const
).map(([provider, title, optIn]) => ({
  kind: 'choice',
  path: `goals.providerOverrides.${provider}`,
  title,
  ...(optIn ? { help: 'Off unless you turn it on here: its own goal loop is still unreliable.' } : {}),
  words: `goal native provider own loop override ${provider}`,
  advanced: true,
  whenUnset: 'default',
  options: [
    { value: 'default', label: optIn ? 'Default (off)' : 'Same as above' },
    { value: 'on', label: 'On' },
    { value: 'off', label: 'Off' },
  ],
}))
/** The rows as the phone draws them; `SETTINGS_ROWS` takes the shared catalog's wording for the rows it lists. */
const ROWS: Partial<Record<SettingsSection, RowGroup[]>> = {
  git: [
    {
      title: 'New threads & worktrees',
      rows: [
        {
          kind: 'choice',
          path: 'defaultCheckoutMode',
          title: 'Default workspace for new threads',
          help: 'A new worktree gives each thread its own branch and files, so threads working at the same time never mix changes. Each draft can override this default.',
          words: 'checkout workspace worktree isolation default branch naming',
          options: [
            { value: 'current', label: 'Current checkout' },
            { value: 'worktree', label: 'Separate worktree' },
          ],
        },
        {
          kind: 'choice',
          path: 'worktreeBranchNaming',
          title: 'How new branches are named',
          help: 'Generated names use the opening message. If generation fails, Ramu uses a default name.',
          words: 'branch semantic custom naming',
          options: [
            { value: 'fixed', label: 'Fixed prefix' },
            { value: 'semantic', label: 'From the opening message' },
            { value: 'custom', label: 'Your own rule' },
          ],
        },
        {
          kind: 'text',
          path: 'worktreeBranchInstructions',
          title: 'Your naming rule',
          help: 'Describe the complete branch name, including any ticket or team prefix.',
          words: 'branch naming instructions',
          maxLength: 2000,
          multiline: true,
          when: { path: 'worktreeBranchNaming', equals: 'custom' },
        },
        {
          kind: 'text',
          path: 'worktreeBranchPrefix',
          when: { path: 'worktreeBranchNaming', equals: 'fixed' },
          title: 'Branch prefix',
          help: 'Git namespace for new worktree branches, such as ramu/ or feature/. Empty means no prefix.',
          words: 'branch prefix naming namespace',
          maxLength: 120,
        },
      ],
    },
    {
      title: 'Sync',
      rows: [
        {
          kind: 'toggle',
          path: 'autoPull',
          title: 'Automatic pull',
          help: 'Pull when the checkout is clean and can fast-forward. Skipped while an agent is working, files are unsaved, or Git is busy.',
          words: 'auto fetch remote fast-forward background sync',
        },
        {
          kind: 'choice',
          path: 'pullMode',
          title: 'Pull behavior',
          help: 'How Pull and Sync combine local and remote commits. Tracked edits are stashed and restored for you.',
          words: 'rebase merge fast-forward sync',
          options: [
            { value: 'rebase', label: 'Rebase' },
            { value: 'merge', label: 'Merge' },
            { value: 'ff-only', label: 'Fast-forward only' },
          ],
        },
      ],
    },

    {
      title: 'Commits',
      rows: [
        {
          kind: 'choice',
          path: 'defaultCommitAction',
          title: 'Default commit action',
          help: 'What the commit button does first, on this computer and on your phones. Each commit can pick another.',
          words: 'commit push sync button primary default',
          options: [
            { value: 'commit', label: 'Commit' },
            { value: 'push', label: 'Commit & Push' },
            { value: 'sync', label: 'Commit & Sync' },
          ],
        },
        {
          kind: 'toggle',
          path: 'removeAgentCredits',
          title: 'Remove agent credits',
          help: 'Keep AI agent Co-authored-by trailers and Generated with lines out of commits and pull requests. Agents are told not to add them, and Ramu strips any that remain. Credits for people stay.',
          words:
            'co-author coauthored trailer attribution generated with claude codex commit pull request ai signature',
        },
        {
          kind: 'work-model',
          path: 'commitModel',
          advanced: true,
          title: 'Writing model',
          help: 'Writes commit messages and pull request titles and descriptions. Same as thread uses the thread’s model and account.',
          words: 'commit message pull request model generated writing account',
        },
        {
          kind: 'choice',
          path: 'commitStyle',
          title: 'Style',
          help: 'How commit messages and pull request titles are worded.',
          words: 'commit message pull request title conventional repository custom generated',
          options: [
            { value: 'conventional', label: 'Conventional commits' },
            { value: 'repository', label: 'Match this repository' },
            { value: 'custom', label: 'My own instructions' },
          ],
        },
        {
          kind: 'text',
          path: 'commitInstructions',
          title: 'Writing instructions',
          help: 'Used for commit messages and pull requests. For example: start with a ticket key like ABC-123, write in English, keep the subject under 50 characters.',
          words: 'commit message pull request custom ticket language subject',
          placeholder: 'Describe how commit messages and pull requests should be written',
          maxLength: 2000,
          multiline: true,
          when: { path: 'commitStyle', equals: 'custom' },
        },
        {
          kind: 'choice',
          path: 'defaultCommitBranch',
          title: 'Commit from default branch',
          help: 'What to do when you commit and push while on the default branch.',
          words: 'feature branch current main push',
          options: [
            { value: 'new-branch', label: 'Create feature branch' },
            { value: 'current', label: 'Continue on current branch' },
          ],
        },
      ],
    },
  ],
  browser: [
    {
      rows: [
        {
          kind: 'choice',
          path: 'agentBrowser.agentBrowser',
          title: 'Agent browser',
          help: 'Applies on the selected host, which must keep Ramu desktop open. Changes apply on the next provider launch.',
          words: 'browser agent integrated provider web',
          options: [
            { value: 'provider', label: 'Provider browser setup' },
            { value: 'integrated', label: 'Ramu integrated browser' },
          ],
        },
        // One provider can use another setup than the default, as on the desktop.
        ...AGENT_PROVIDERS.map((provider): SettingRow => ({
          kind: 'choice',
          path: `agentBrowser.providerOverrides.${provider}`,
          title: providerName(provider),
          help: 'Provider browser setup uses its existing browser tools and sessions, which Ramu cannot show or import.',
          words: 'browser provider override integrated',
          unsetLabel: 'Use default',
          options: [
            { value: 'provider', label: 'Provider browser setup' },
            { value: 'integrated', label: 'Ramu integrated browser' },
          ],
        })),
      ],
    },
  ],
  threads: [
    {
      title: 'Sending messages',
      rows: [
        {
          kind: 'toggle',
          path: 'autoTitles',
          title: 'Name threads automatically',
          help: 'Gives each new thread a short title from its first exchange. Off keeps the first message as the title; Suggest a name in Rename still works.',
          words: 'thread title name rename automatic ai',
        },
      ],
    },
    {
      title: 'Starting threads',
      rows: [
        {
          kind: 'toggle',
          path: 'threadsStartThreads',
          title: 'Let threads start threads',
          help: "Threads can start threads in any project, here or on a linked host, and a linked host's threads can start them here. Turn off so only you start threads: a thread then asks you to start that work yourself.",
          words: 'agent thread start delegate host',
        },
        {
          kind: 'choice',
          path: 'threadsPerRequest',
          title: 'Threads per request without asking',
          help: 'Agents start threads for one message of yours by themselves up to this many, then ask before starting more.',
          words: 'budget request limit threads start ask many',
          options: [...choice([4, 8, 12, 20], (n) => count(Number(n))), { value: 0, label: 'No limit' }],
        },
      ],
    },
    {
      title: 'While agents work',
      rows: [
        {
          kind: 'toggle',
          path: 'resumeChatsOnRestart',
          title: 'Continue threads after restart',
          help: 'Resume unfinished threads when the service restarts. Stopped and completed threads stay stopped.',
          words: 'resume recover recovery interrupted progress startup crash',
        },
        {
          kind: 'toggle',
          path: 'asyncQuestions',
          title: 'Keep working while asking questions',
          help: 'Let the agent continue independent work while it waits for your answer or for an MCP connector call you approve. Applies when a thread starts or restarts.',
          words: 'async asynchronous optional blocking related grouped answers pending input',
        },
        {
          kind: 'toggle',
          path: 'suggestNextMessage',
          title: 'Suggest next message',
          help: 'After a turn, show a likely next message in the empty message box: Enter sends it, Tab edits it. Each one is a small extra request on your plan, made only for a thread you have open.',
          words:
            'predict prediction next prompt autocomplete ghost tab suggestion suggestions recommendation chips follow up',
        },
        {
          kind: 'toggle',
          path: 'suggestTools',
          title: 'Suggest tools while threads run',
          help: 'Show a card in a thread when the agent or a link you share points to a tool that isn’t on. Turning one on is up to you.',
          words: 'tool tools mcp server skill recommend recommendation suggestion suggest card integration',
        },
        {
          kind: 'toggle',
          path: 'intelligence.toolSearch',
          title: 'Load tools on demand',
          help: 'Keep optional Ramu tools out of the prompt until the agent needs them. Saves tokens.',
          words: 'tool search tokens deferred optional ramu',
        },
      ],
    },
    {
      title: 'Cleanup',
      rows: [
        {
          kind: 'choice',
          path: 'doneArchiveDays',
          title: 'Archive done threads after',
          help: 'Moves done threads you haven’t opened for this long to Archived. Nothing is deleted. Pinned, running and Kept threads stay, as do threads with work not committed or pushed. Never leaves them in Done; routine runs past the newest 20 are still archived.',
          words: 'cleanup auto archive done finished threads days never',
          options: choice([3, 7, 14, 30, 0], days),
        },
        {
          kind: 'choice',
          path: 'cleanupArchivedDays',
          title: 'Delete archived threads after',
          help: 'Deletes archived threads and their worktrees. Branches are kept, as are pinned, running and Kept threads and any with work not committed or pushed. Below 10% free disk space, finished threads go sooner, oldest first; Never stops that too.',
          words: 'cleanup retention history delete days worktree disk',
          options: choice([0, 7, 30, 90, 365], days),
        },
        {
          kind: 'choice',
          path: 'toolDetailsDays',
          title: 'Clear tool details after',
          help: 'Deletes tool calls, their output and thinking from every thread, pinned and Kept ones too. Messages, replies, cards, changes and reviews stay. Nothing is cleared before the agent has summarized it.',
          words: 'cleanup tool calls output thinking details trim history delete days',
          options: choice([7, 30, 0], days),
        },
        {
          kind: 'choice',
          path: 'worktreeCleanupDays',
          title: 'Remove finished worktrees after',
          help: 'Removes the worktree folder of a done, archived or merged thread once nobody wrote in it this long, only when everything is committed and pushed or merged. The branch stays, and pinned, running and Kept threads are left alone.',
          words: 'cleanup worktree remove disk space folder finished days',
          options: choice([1, 3, 7, 30, 0], days),
        },
        {
          kind: 'choice',
          path: 'cacheCleanupHours',
          title: 'Clear build caches after',
          help: 'Deletes node_modules, dist and other build folders Git ignores in finished threads; the next install or build makes them again. When the disk is low it happens within an hour, and idle open threads lose theirs too. Never stops both.',
          words: 'cleanup build cache node_modules dist out disk space',
          options: [
            { value: 1, label: '1 hour' },
            { value: 24, label: '1 day' },
            { value: 168, label: '7 days' },
            { value: 720, label: '30 days' },
            { value: 0, label: 'Never' },
          ],
        },
        {
          kind: 'toggle',
          path: 'deleteMergedBranches',
          title: 'Delete merged branches',
          help: 'Deletes Ramu’s own local branches once the default branch holds their commits. Checked-out branches, your other branches, branches of pinned and Kept threads and remote branches stay.',
          words: 'cleanup git branches merged delete local',
        },
        {
          kind: 'choice',
          path: 'chatHistoryDays',
          title: 'Keep chat history for',
          help: 'Older messages in your chats and chat app conversations are deleted. The newest 50 messages, anything waiting on you and what Ramu has not yet summarized or learned from always stay.',
          words: 'cleanup chat history clear delete trim keep days retention chats chat apps',
          options: choice([30, 7, 90, 0], (n) => (n === 0 ? 'Forever' : `${String(n)} days`)),
        },
        {
          kind: 'choice',
          path: 'mediaCleanupDays',
          title: 'Delete old screenshots and recordings after',
          help: 'Deletes pictures and videos in done and archived threads once they are this old; their messages then show them as unavailable. Open, pinned, running and Kept threads keep theirs. This cannot be undone.',
          words: 'cleanup screenshots recordings pictures videos attachments disk',
          options: choice([30, 90, 365, 0], days),
        },
        {
          kind: 'choice',
          path: 'appFilesCleanupDays',
          title: 'Delete old app files after',
          help: 'Deletes old app updates, earlier background runtimes and rotated logs once they are this old. The running version and the current log stay.',
          words: 'cleanup updates runtimes logs disk',
          options: choice([7, 30, 90, 0], days),
        },
        {
          kind: 'choice',
          path: 'trashDays',
          title: 'Empty Ramu’s trash after',
          help: 'Files agents moved to Ramu’s trash are removed for good after this long, so Undo can no longer bring them back. Never keeps them until you empty the trash.',
          words: 'cleanup trash bin retention undo days',
          options: choice([7, 30, 90, 0], days),
        },
        {
          kind: 'choice',
          path: 'memory.staleAfterDays',
          title: 'Archive unused memories after',
          help: 'Archives project notes that were never used; you can restore them. Notes you wrote and essential memories are kept.',
          words: 'cleanup memory stale decay archive expire days',
          options: choice([30, 60, 90, 180, 365], days),
          when: { path: 'memory.enabled', equals: true },
        },
        {
          kind: 'choice',
          path: 'intelligence.archiveSkillDays',
          title: 'Archive unused skills after',
          help: 'Only skills Ramu created are archived. Pinned skills are kept.',
          words: 'cleanup skill stale expire archive days',
          options: choice([30, 60, 90, 180, 365], days),
        },
      ],
    },
  ],
  // Chat in Ramu and how long chats keep their history. Linking a chat app is work for the host's keyboard (a token
  // to paste, a manifest to copy), so the page says where that is instead.
  'chat-apps': [
    {
      rows: [
        {
          kind: 'toggle',
          path: 'inAppChat',
          title: 'Chat in Ramu',
          words: 'chat in app conversation orchestrate assistant talk ask ramu chats chat apps channels',
        },
      ],
    },
  ],
  models: [
    {
      title: 'Choosing a model',
      rows: [
        {
          kind: 'choice',
          path: '$models.defaultBarMode',
          title: 'Model selection',
          help: 'Choose configured steps, or choose a model and adjust its supported effort. Switching keeps your current selection and draft.',
          words: 'model effort steps selection slider',
          options: [
            { value: 'model', label: 'Steps' },
            { value: 'effort', label: 'Model then effort' },
          ],
        },
        {
          kind: 'toggle',
          path: 'newModelNotices',
          title: 'Tell me about new models',
          help: 'When a provider adds a model you have not had before, each device shows it once and the model list tags it New.',
          words: 'new model notification notice announce',
        },
      ],
    },
    {
      // The desktop's group of the same name, on its Models page.
      title: 'Models for started threads',
      rows: [
        {
          kind: 'providers',
          path: 'startedThreads.providers',
          title: 'Providers for started threads',
          help: 'When an agent starts a thread, it can use only the providers switched on here. Ramu refuses a model from any other provider.',
          words: 'models for started threads allowed providers only block restrict thread_start',
        },
        {
          kind: 'toggle',
          path: 'modelPerTask',
          title: "Pick a model for each thread's task",
          help: 'Threads an agent starts without naming a model run on one sized to their task: the strongest for design, security and debugging, a mid-tier model for routine changes, a small one for renames, docs and lookups. The start card says which.',
          words: 'model per task size strongest mid small route thread start',
        },
        ...TASK_SIZES.map((size): SettingRow => ({
          kind: 'work-model',
          path: `startedThreads.${size}`,
          title: TASK_SIZE_LABELS[size],
          help: TASK_SIZE_HELP[size],
          words: 'models for started threads size model effort account login rule automatic',
          emptyLabel: 'Automatic',
          when: { path: 'modelPerTask', equals: true },
        })),
        {
          kind: 'orchestration-models',
          path: 'startedThreads.excludedModels',
          title: 'Models Ramu may pick',
          help: 'Ramu picks only from these when an agent starts a thread without naming a model. Models you turn off in Providers never appear here. A model an agent or you name is still used.',
          words: 'models for started threads orchestration list allowed models exclude cheaper costly expensive',
          when: { path: 'modelPerTask', equals: true },
        },
        {
          kind: 'choice',
          path: 'startedThreads.switchProviders',
          title: 'Switch providers',
          help: 'Whether a started thread may go to another allowed provider than the thread that starts it: when another has clearly more room before its reset, only when one is at its limit, or never.',
          words: 'balance providers usage plan limit reset switch move room never',
          options: PROVIDER_SWITCHES.map((value) => ({ value, label: PROVIDER_SWITCH_LABELS[value] })),
        },
        {
          kind: 'toggle',
          path: 'neverPaidOverage',
          advanced: true,
          title: 'Never move threads onto a paid login',
          help: 'Balancing never moves a thread onto a provider whose login pays per token through an API key, so it spends only plan room. A thread already on such a login stays there.',
          words: 'paid overage api key money cost billing balance never',
        },
      ],
    },
    {
      // The desktop's group of the same name, on its Models page.
      title: 'Models for Ramu’s own work',
      rows: [
        {
          kind: 'work-model',
          path: 'intelligence.maintenanceModel',
          alsoSets: ['commitModel', 'titleModel', 'asideModel'],
          title: 'Background model',
          help: 'Names threads, writes commit messages, pull requests, branch names, learning reviews and suggestions, and answers side questions. Same as thread uses that thread’s model and account.',
          words: 'background model cheap tokens learning cleanup maintenance account',
        },
      ],
    },
    {
      title: 'Provider fallback',
      rows: [
        {
          kind: 'limit',
          path: 'defaultAutoFallback',
          resumePath: 'fallback.autoResume',
          title: LIMIT_CHOICE_TITLE,
          help: LIMIT_CHOICE_HELP,
          words: 'provider fallback limit switch wait stop resume automatic model usage reset auto-resume',
        },
        {
          kind: 'choice',
          path: 'fallback.switchAt',
          title: 'When to switch',
          help: 'Switch at a usage limit, or earlier at the selected percentage.',
          words: 'fallback threshold percent early usage limit switch',
          when: { path: 'defaultAutoFallback', equals: true },
          options: [
            { value: 80, label: 'At 80%' },
            { value: 90, label: 'At 90%' },
            { value: 95, label: 'At 95%' },
            { value: null, label: 'Only at the limit' },
          ],
        },
      ],
    },
  ],
  // The providers' own page: its list of providers is drawn above these rows.
  providers: [
    {
      title: 'Updates',
      rows: [
        {
          kind: 'toggle',
          path: 'providerUpdateChecks',
          title: 'Provider update notifications',
          help: 'Tell this host to check for newer provider CLIs.',
          words: 'latest version check updates automatic',
          advanced: true,
        },
      ],
    },
    {
      title: 'Automatic updates',
      // As each provider's card on the desktop: the host installs a newer CLI when one is out and safe to take.
      rows: AGENT_PROVIDERS.map((provider): SettingRow => ({
        advanced: true,
        kind: 'toggle',
        path: `providerBinaries.${provider}.autoUpdate`,
        title: providerName(provider),
        help:
          provider === 'antigravity'
            ? 'Update the runtime when a newer one is out.'
            : 'Update the CLI when a newer one is out.',
        words: 'auto update cli runtime version install provider',
      })),
    },
  ],
  'agent-setup': [
    {
      title: 'Permissions',
      rows: [
        {
          kind: 'choice',
          path: 'defaultAccess',
          title: 'Default access',
          help: 'Starting access for new threads. Existing threads keep theirs.',
          words: 'permissions edits auto full',
          options: [
            { value: 'edits', label: 'Allow edits' },
            { value: 'auto', label: 'Auto' },
            { value: 'full', label: 'Full access' },
          ],
        },
      ],
    },
  ],
  review: [
    {
      rows: [
        {
          kind: 'toggle',
          path: 'pullRequestReview.enabled',
          title: 'Review before pull requests',
          help: 'Before a pull request opens, a read-only thread checks the branch on another model and reports problems back to the thread.',
          words: 'review pull request second opinion cross provider code review before merge',
        },
        {
          kind: 'model',
          path: 'pullRequestReview.step',
          title: 'Review model',
          help: 'Empty uses a model from a second signed-in provider, else the thread’s own model.',
          words: 'review model provider second opinion',
          emptyLabel: 'Automatic',
          withId: true,
          when: { path: 'pullRequestReview.enabled', equals: true },
        },
      ],
    },
  ],
  routines: [
    {
      title: 'Working days',
      rows: [
        {
          kind: 'choice',
          path: 'holidayCountry',
          title: 'Holiday country',
          help: 'Routines that run on working days skip this country’s public holidays.',
          words: 'holiday public holidays country region working days weekday routine schedule skip',
          // Named in English here: the phone may have no way to name a region in its own language.
          options: [
            { value: null, label: 'Automatic (from this computer’s region)' },
            ...countryChoices('en').map(({ code, name }) => ({ value: code, label: name })),
          ],
        },
      ],
    },
  ],
  goals: [
    {
      title: 'Goals',
      rows: [
        {
          kind: 'toggle',
          path: 'goals.mode',
          values: { on: 'auto', off: 'manual' },
          title: 'Automatic goals',
          help: 'Let the agent set a goal for longer tasks. When off, start one with /goal.',
          words: 'goal auto manual off automatic completion continue unfinished',
        },
        {
          kind: 'choice',
          path: 'goals.maxTurns',
          title: 'Maximum continuation turns',
          help: "How many follow-up turns a goal may take on its own. Your messages and the first turn don't count.",
          words: 'goal max limit budget unlimited retry available quota reset custom turn limit',
          options: [...choice([3, 5, 10, 25, 50, 100], (n) => count(Number(n))), { value: null, label: 'Unlimited' }],
          custom: { min: 1, max: 1000 },
        },
        {
          kind: 'toggle',
          path: 'goals.native',
          title: 'Goals use each provider’s own /goal when it has one',
          help: 'Codex, Claude Code and OpenCode then continue the work in their own loop. Ramu keeps the goal, its limits and its checks, and completes it only when they pass.',
          words: 'goal native provider own loop codex claude opencode continue driver',
        },
        ...NATIVE_GOAL_ROWS,
      ],
    },
    {
      title: 'Advisor',
      rows: [
        {
          kind: 'toggle',
          path: 'advisor.enabled',
          title: 'Advisor',
          help: 'Sends the thread transcript to the advisor model and uses model tokens. Applies when a thread starts or restarts.',
          words: 'advisor second opinion consult stuck model',
        },
        {
          kind: 'model',
          path: 'advisor.step',
          title: 'Advisor model',
          help: 'Choose the model used for advice.',
          words: 'advisor model consult',
          emptyLabel: 'Choose a model',
          withId: true,
          when: { path: 'advisor.enabled', equals: true },
        },
      ],
    },
  ],
  memory: [
    {
      title: 'Memory',
      rows: [
        {
          kind: 'toggle',
          path: 'memory.enabled',
          title: 'Shared memory',
          help: "Agents of every provider read and write Ramu's shared memory.",
          words: 'memory remember recall learn preferences claude codex opencode providers',
        },
        {
          kind: 'toggle',
          path: 'memory.dream',
          title: 'Memory cleanup',
          help: 'Periodically merge duplicates, resolve contradictions and retire stale notes. Uses model tokens.',
          words: 'memory consolidate merge duplicates stale contradictions cleanup self improve tokens',
          when: { path: 'memory.enabled', equals: true },
        },
      ],
    },
    {
      title: 'Recall',
      rows: [
        {
          kind: 'toggle',
          path: 'intelligence.crossThreadRecall',
          title: 'Recall past conversations',
          help: 'Let agents search and recall your earlier threads. Turning it off blocks new recalls at once and keeps your history.',
          words: 'search history cross thread previous conversations remember',
        },
      ],
    },
    {
      title: 'Skills',
      rows: [
        {
          kind: 'choice',
          path: 'intelligence.learning',
          title: 'Automatic learning',
          help: 'Let Ramu turn finished threads into skills and memories.',
          words: 'self improve skills consolidate review maintenance ask first',
          options: [
            { value: 'auto', label: 'Automatic' },
            { value: 'review', label: 'Ask first' },
            { value: 'off', label: 'Off' },
          ],
        },
        {
          kind: 'choice',
          path: 'intelligence.dailyReviews',
          advanced: true,
          title: 'Reviews per day',
          help: 'Maximum daily learning reviews. Each one uses model tokens.',
          words: 'maximum daily limit tokens learning',
          options: choice([1, 3, 5, 10, 20], (n) => count(Number(n))),
        },
        {
          kind: 'work-model',
          path: 'intelligence.upkeepModel',
          withoutThread: true,
          title: 'Upkeep model',
          help: 'Cleans up memories, reviews tools and drafts themes, outside any thread. Default model is your model set’s default step and its login.',
          words: 'memory cleanup summary maintenance theme tool review model account login default',
        },
      ],
    },
  ],
  notifications: [
    {
      rows: [
        {
          kind: 'choice',
          path: 'notifications.reachMeOn',
          title: 'Reach me on',
          help: 'Where a notice goes when you are not using Ramu on the desktop or phone: the phone, or your direct messages on a linked channel. Work you ask for in a channel is answered there.',
          words: 'notify notification push phone away channel',
          options: [{ value: 'phone', label: 'Phone' }],
        },
        {
          kind: 'range',
          path: 'notifications.quietHours.enabled',
          startPath: 'notifications.quietHours.start',
          endPath: 'notifications.quietHours.end',
          title: 'Quiet hours',
          help: 'Hold notifications from the start time to the end time. A reminder you set for a time inside them still arrives on time.',
          words: 'notify notification quiet hours night sleep do not disturb silence hold start end time range',
          options: choice(HOURS, String),
        },
        {
          kind: 'toggle',
          path: 'notifications.quietUntilNeeded.onlyUrgent',
          title: 'Quiet until needed',
          help: 'Only urgent notices reach you: a question, an approval, a failure or a failing check. Everything else waits in Needs you.',
          words: 'notify notification quiet until needed urgent only important interrupt focus calm',
        },
        {
          kind: 'toggle',
          path: 'notifications.secondTry',
          title: 'Second try for approvals and questions',
          help: 'An approval or question unanswered for an hour is sent once more to the other place (the phone or a linked channel), then waits in Needs you.',
          words: 'notify notification remind again approval question unanswered repeat',
        },
        {
          kind: 'muted',
          path: 'notifications.muted',
          title: 'Notify me about',
          help: 'Each kind that is on sends you a notification. A kind you turn off still shows in Ramu, just silently.',
          words: 'notify notification mute muted silence dont tell me about this kinds',
          options: SHOWN_NOTICE_KINDS.map((kind) => ({ value: kind, label: NOTICE_KIND_LABELS[kind] })),
        },
      ],
    },
  ],
  system: [
    {
      title: 'Background service',
      rows: [
        {
          kind: 'toggle',
          path: 'localCrashReports',
          title: 'Keep local crash reports',
          help: 'Off by default. Keep sanitized service errors and local crash dumps on the host. Nothing is uploaded.',
          words: 'diagnostics privacy errors crash local export',
        },
        {
          kind: 'toggle',
          path: 'keepAwake',
          title: 'Keep working while I’m away',
          help: 'Keeps this host awake while it is plugged in, and on battery while agents work, so threads and routines go on. The display can still turn off.',
          words: 'keep host awake sleep caffeinate power battery plugged in background installed login away',
        },
        {
          kind: 'choice',
          path: 'agentsAtOnce',
          title: 'Agents running at once',
          help: 'Past this, routine runs, goal continuations and threads an agent or a watcher starts on its own wait for room, and start by themselves in order; they also wait while memory is low or the processor stays busy. Threads you start always start; threads an agent starts because you just asked go first and wait only while memory is low. Chat app conversation threads do not count. Automatic follows this host’s memory.',
          words: 'parallel agents concurrency limit memory cpu busy queue waiting for room start now hang freeze',
          options: [
            { value: null, label: 'Automatic' },
            ...[1, 2, 3, 4, 6, 8, 12, 16].map((count) => ({ value: count, label: String(count) })),
          ],
        },
        {
          kind: 'choice',
          path: 'heavyCommandsAtOnce',
          title: 'Heavy commands at once',
          help: 'Installs, full test suites and builds that agents start take turns past this, so the host stays responsive; the rest wait for room and run by themselves in order, and Start now runs them at once. A single test file, a typecheck or a dev server never waits. Commands you run yourself never wait. Automatic is a quarter of this host’s processor cores.',
          words:
            'heavy commands builds tests install queue waiting for room parallel cpu processor busy slow start now',
          options: [
            { value: null, label: 'Automatic' },
            ...[1, 2, 3, 4, 6, 8].map((count) => ({ value: count, label: String(count) })),
          ],
        },
        {
          kind: 'choice',
          path: 'reportsTogetherSeconds',
          title: 'Gather thread reports',
          help: 'Reports from finished threads wait this long for each other, so the thread that started them is woken once with all of them. A thread that needs you reports at once.',
          words: 'thread reports batch digest together wake parent chat finished follow up notify once',
          options: [...REPORTS_TOGETHER_CHOICES],
        },
      ],
    },
    {
      title: 'Updates',
      rows: [
        {
          kind: 'toggle',
          path: 'updateWait',
          title: 'Wait a day before offering updates',
          help: 'New provider and Ramu releases are offered once they have been out 24 hours. You can still install one now.',
          words: 'security supply chain delay cooldown release age 24 hours compromised',
        },
        {
          kind: 'toggle',
          path: 'appUpdateChecks',
          title: 'Check app updates',
          help: 'Look for new Ramu releases on the host.',
          words: 'release version check',
        },
        {
          kind: 'toggle',
          path: 'appAutoUpdate',
          title: 'Install updates automatically',
          help: 'Download and install new Ramu releases on the host when they are found.',
          words: 'release version auto download install',
        },
      ],
    },
  ],
}

/**
 * Rows whose title, help and choices come from the shared catalog, so both apps word them alike. Rows whose choices
 * the phone builds itself (models, hours, countries) keep their own.
 */
const FROM_CATALOG = new Set([
  'defaultAccess',
  'doneArchiveDays',
  'cleanupArchivedDays',
  'worktreeCleanupDays',
  'cacheCleanupHours',
  'deleteMergedBranches',
  'mediaCleanupDays',
  'appFilesCleanupDays',
  'trashDays',

  'toolDetailsDays',
  'memory.staleAfterDays',
  'intelligence.archiveSkillDays',
  'inAppChat',
  'chatHistoryDays',
  'threadsPerRequest',
  'startedThreads.switchProviders',
  'defaultCheckoutMode',
  'worktreeBranchNaming',
  'commitStyle',
  'pullMode',
  'defaultCommitBranch',
  'defaultCommitAction',
  'fallback.switchAt',
  'agentsAtOnce',
  'heavyCommandsAtOnce',
  'reportsTogetherSeconds',
  'memory.staleAfterDays',
  'intelligence.learning',
  'intelligence.dailyReviews',
  'intelligence.archiveSkillDays',
  '$models.defaultBarMode',
  'goals.mode',
  'goals.maxTurns',
  'goals.providerOverrides.codex',
  'goals.providerOverrides.claude-code',
  'goals.providerOverrides.opencode',
  'goals.providerOverrides.cursor',
])

/** A row with the catalog's title, help and choices where the catalog has them. */
function withCatalog(row: SettingRow): SettingRow {
  if (!FROM_CATALOG.has(row.path)) return row
  const entry = catalogEntryFor(row.path)
  if (!entry) return row
  return {
    ...row,
    title: entry.title,
    ...(entry.help ? { help: entry.help } : {}),
    ...(entry.options && row.kind === 'choice' ? { options: entry.options.map((option) => ({ ...option })) } : {}),
  }
}

/**
 * Rows an old Accounts link may name that sit on Providers: the phone's own rows there, which the shared catalog does
 * not list, and the desktop's names for the same group.
 */
const PROVIDER_PAGE_TARGETS: ReadonlySet<string> = new Set([
  'Providers',
  'Provider binaries',
  'Check provider updates',
  'Automatic updates',
  ...(ROWS.providers ?? []).flatMap((group) => group.rows.map((row) => row.title)),
])

/** The desktop's rows that make sense on a phone, in the desktop's order and wording. Heavy editors stay on the desktop. */
export const SETTINGS_ROWS: Partial<Record<SettingsSection, RowGroup[]>> = Object.fromEntries(
  Object.entries(ROWS).map(([section, groups]) => [
    section,
    groups.map((group) => ({ ...group, rows: group.rows.map(withCatalog) })),
  ]),
)

/** Settings that live on this phone, for search. Their pages draw them directly. */
const PHONE_ENTRIES: { section: SettingsSection; title: string; words: string }[] = [
  {
    section: 'threads',
    title: 'Messages while working',
    words: 'queue steer steering enter busy this phone all phones all devices',
  },
  { section: 'appearance', title: 'Theme', words: 'light dark system appearance mode' },
  { section: 'appearance', title: 'Language', words: 'bahasa indonesia english' },
  { section: 'appearance', title: 'Haptic feedback', words: 'vibration taps feel' },
  { section: 'appearance', title: 'Voice input', words: 'microphone dictation speech voice dictate language' },
  { section: 'notifications', title: 'Background alerts', words: 'push notifications needs attention' },
  { section: 'notifications', title: 'Live Activities', words: 'lock screen dynamic island ongoing work ios' },
  {
    section: 'computer',
    title: 'Computer use',
    words: 'screen display desktop control agent app pointer accessibility screen recording share',
  },
  {
    section: 'remote',
    title: 'Paired hosts',
    words:
      'pair connect switch host reconnect revoke forget hosts manage computers update keep connected account ramu link',
  },
  {
    section: 'devices',
    title: 'Let threads use test devices',
    words: 'test devices simulator emulator ios android iphone pixel phone app setup xcode in use stop',
  },
  { section: 'memory', title: 'Memories', words: 'remember forget saved memory archive restore' },
]

const offered = (row: SettingRow, known: ReadonlySet<string>) => known.has(row.path)

/** One computer-side row for a section, hiding rows its server doesn't offer or whose condition isn't met. */
export function visibleGroups(
  section: SettingsSection,
  settings: SharedSetting[],
  /** Reads a setting's current value, including optimistic edits. */
  read: (path: string) => unknown = (path) => settings.find((setting) => setting.path === path)?.value,
): RowGroup[] {
  const known = new Set(settings.map((setting) => setting.path))
  return (SETTINGS_ROWS[section] ?? [])
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => offered(row, known) && (!row.when || read(row.when.path) === row.when.equals)),
    }))
    .filter((group) => group.rows.length)
}

/** A page's groups split into the rows it shows and the ones under its Advanced fold, each keeping its group. */
export function splitAdvanced(groups: RowGroup[]): { main: RowGroup[]; advanced: RowGroup[] } {
  const part = (advanced: boolean) =>
    groups
      .map((group) => ({ ...group, rows: group.rows.filter((row) => !!row.advanced === advanced) }))
      .filter((group) => group.rows.length)
  return { main: part(false), advanced: part(true) }
}

/** The settings one row stores: the usage-limit choice is two, a time range three. */
export const rowPaths = (row: SettingRow) =>
  row.kind === 'limit'
    ? [row.path, row.resumePath]
    : row.kind === 'range'
      ? [row.path, row.startPath, row.endPath]
      : [row.path]

/** Whether a switch row is on: its own `on` value, or true. */
export const toggleOn = (row: SettingRow, value: unknown) =>
  row.kind === 'toggle' && row.values ? value === row.values.on : value === true

/** The edits that put these rows back to the defaults the host advertises; a limit row stores two settings. */
export function rowDefaultEdits(rows: SettingRow[], settings: SharedSetting[], read: (path: string) => unknown) {
  return defaultEdits(settings, rows.flatMap(rowPaths), read)
}

/** The choices a row offers on this computer: the server's own enum and numeric range win over the phone's list. */
export function allowedOptions(options: Option[], schema: SettingSchema | undefined, current: unknown): Option[] {
  const enumValues = schema?.enum
  const minimum = typeof schema?.minimum === 'number' ? schema.minimum : -Infinity
  const maximum = typeof schema?.maximum === 'number' ? schema.maximum : Infinity
  const allowed = options.filter(
    (option) =>
      (!enumValues || enumValues.includes(option.value)) &&
      (typeof option.value !== 'number' || (option.value >= minimum && option.value <= maximum)),
  )
  // Never hide the value in force, e.g. a custom turn limit set on the desktop.
  return allowed.some((option) => option.value === current) || current === undefined
    ? allowed
    : [{ value: current as Value, label: String(current) }, ...allowed]
}

/** The edit that `settings.app.patch` expects: path, the server's schema, and the value before and after. */
export function buildEdit(setting: SharedSetting, value: unknown): SettingEdit {
  return { path: setting.path, schema: setting.schema, before: setting.value, value }
}

/**
 * A muted list with one kind switched on or off, in the order the row offers the kinds, as the desktop saves it. A value
 * the row does not offer stays muted.
 */
export function switchMuted(row: { options: Option[] }, muted: unknown, kind: Option['value'], on: boolean): Value[] {
  const current: unknown[] = Array.isArray(muted) ? muted : []
  const offered = row.options.map((option) => option.value)
  const kept = current.filter((entry) => !offered.includes(entry as Value)) as Value[]
  return [...offered.filter((entry) => (entry === kind ? !on : current.includes(entry))), ...kept]
}

/** Every offered kind muted, or none; kinds this phone does not offer (from a newer host) stay as they were. */
export function switchAllMuted(row: { options: Option[] }, muted: unknown, on: boolean): Value[] {
  const current: unknown[] = Array.isArray(muted) ? muted : []
  const offered = row.options.map((option) => option.value)
  const kept = current.filter((entry) => !offered.includes(entry as Value)) as Value[]
  return on ? kept : [...offered, ...kept]
}

export function applyValue(snapshot: SettingsSnapshot, path: string, value: unknown): SettingsSnapshot {
  return {
    ...snapshot,
    settings: snapshot.settings.map((setting) => (setting.path === path ? { ...setting, value } : setting)),
  }
}

/** A settings row on a page, a whole page (`page`, when its own name matches), or the Archived screen. */
export type SearchHit = { section: SettingsSection; title: string; page?: true } | { view: 'archived'; title: string }

const ARCHIVED_VIEW = {
  title: 'Archived chats and threads',
  words: 'archived archive history restore unarchive delete archived threads',
}

const norm = (text: string) => text.toLowerCase()
/**
 * Every word of the query must appear in the title (in English or the phone's language), the section name or the row's
 * search terms, as the desktop's search matches. Pages whose own name matches lead, so "git" opens Git itself first.
 */
export function searchSettings(
  query: string,
  settings: SharedSetting[] | null,
  /** Translates a section name, so a search in the phone's language finds its page too. */
  say: (text: string) => string = (value) => value,
): SearchHit[] {
  const words = norm(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const known = settings ? new Set(settings.map((setting) => setting.path)) : null
  const candidates: { section: SettingsSection; title: string; words: string }[] = [
    ...Object.entries(SETTINGS_ROWS).flatMap(([section, groups]) =>
      (groups ?? []).flatMap((group) =>
        group.rows
          // Before a computer has answered, offer every row; after, only the ones it has.
          .filter((row) => !known || offered(row, known))
          .map((row) => ({
            section: section as SettingsSection,
            title: row.title,
            words: `${group.title ?? ''} ${row.words ?? ''}`,
          })),
      ),
    ),
    {
      section: 'agent-setup',
      title: 'Rules',
      words: 'instructions guidance agent setup history revisions aturan instruksi',
    },
    ...PHONE_ENTRIES,
  ]
  const matches = (title: string, label: string, terms: string) => {
    const haystack = `${norm(title)} ${norm(label)} ${norm(say(label))} ${norm(terms)}`
    return words.every((word) => haystack.includes(word))
  }
  const views: SearchHit[] = matches(
    say(ARCHIVED_VIEW.title),
    'Chats & threads',
    `${ARCHIVED_VIEW.title} ${ARCHIVED_VIEW.words}`,
  )
    ? [{ view: 'archived', title: ARCHIVED_VIEW.title }]
    : []
  const pages = SETTINGS_SECTIONS.filter((section) => {
    const name = `${norm(section.label)} ${norm(say(section.label))}`
    return words.every((word) => name.includes(word))
  }).map((section): SearchHit => ({ section: section.id, title: section.label, page: true }))
  const rows = candidates
    .map((entry) => {
      const title = `${norm(entry.title)} ${norm(say(entry.title))}`
      const label = sectionLabel(entry.section)
      const haystack = `${title} ${norm(label)} ${norm(say(label))} ${norm(entry.words)}`
      if (!words.every((word) => haystack.includes(word))) return null
      return {
        entry,
        score:
          words.filter((word) => title.includes(word)).length * 2 +
          (norm(entry.title).startsWith(words[0]!) || norm(say(entry.title)).startsWith(words[0]!) ? 1 : 0),
      }
    })
    .filter((hit): hit is NonNullable<typeof hit> => !!hit)
    .sort((a, b) => b.score - a.score)
    .map(({ entry }): SearchHit => ({ section: entry.section, title: entry.title }))
  // The view leads when its title holds what was typed ("archived"), and follows the rows when only its terms do.
  const leads = words.some(
    (word) => norm(say(ARCHIVED_VIEW.title)).includes(word) || norm(ARCHIVED_VIEW.title).includes(word),
  )
  return [...pages, ...(leads ? [...views, ...rows] : [...rows, ...views])].slice(0, 12)
}

/**
 * The setting whose current value a section shows on its menu row, with the row's own name where the value alone would
 * not say what it is about ("Default access · Auto"). Sections with nothing short to show are left out.
 */
const SUMMARIES: Partial<Record<SettingsSection, { path: string; named?: true }>> = {
  goals: { path: 'goals.mode', named: true },
  review: { path: 'pullRequestReview.enabled' },
  memory: { path: 'memory.enabled' },
  git: { path: 'defaultCheckoutMode' },
  'agent-setup': { path: 'defaultAccess', named: true },
  system: { path: 'keepAwake' },
}

/**
 * A section's current value for its row in the menu, as English copy keys to translate and join with " · ": the
 * choice's own label, or On or Off for a switch. Null when the section has no summary or the host has not said.
 */
export function sectionSummary(section: SettingsSection, settings: readonly SharedSetting[]): string[] | null {
  const summary = SUMMARIES[section]
  if (!summary) return null
  const row = (SETTINGS_ROWS[section] ?? []).flatMap((group) => group.rows).find((entry) => entry.path === summary.path)
  const value = settings.find((setting) => setting.path === summary.path)?.value
  if (!row || value === undefined) return null
  const label =
    row.kind === 'toggle'
      ? toggleOn(row, value)
        ? 'On'
        : 'Off'
      : row.kind === 'choice'
        ? row.options.find((option) => option.value === value)?.label
        : undefined
  if (label === undefined) return null
  return summary.named ? [row.title, label] : [label]
}

/** The store's typed `invoke`, seen as the plain call these helpers make with method names they have checked themselves. */
export type LooseInvoke = (computerId: string, method: string, ...args: unknown[]) => Promise<unknown>
export const looseInvoke = (invoke: unknown) => invoke as LooseInvoke

/** The two host methods settings need; the store's `invoke` satisfies it. */
export interface SettingsHost {
  (method: 'settings.app.snapshot'): Promise<SettingsSnapshot>
  (method: 'settings.app.patch', edits: SettingEdit[]): Promise<SettingsSnapshot>
}

/**
 * Saves settings in one change against what the computer last confirmed, so a change made on the desktop meanwhile is
 * not overwritten blindly, and values that are only valid together are never saved apart.
 */
export async function patchSettings(
  host: SettingsHost,
  confirmed: SettingsSnapshot,
  values: readonly (readonly [path: string, value: unknown])[],
) {
  const edits = values.map(([path, value]) => {
    const setting = confirmed.settings.find((entry) => entry.path === path)
    if (!setting) throw new Error(`This host has no “${path}” setting.`)
    return buildEdit(setting, value)
  })
  return host('settings.app.patch', edits)
}

export const patchSetting = (host: SettingsHost, confirmed: SettingsSnapshot, path: string, value: unknown) =>
  patchSettings(host, confirmed, [[path, value]])

type SettingValues = readonly (readonly [path: string, value: unknown])[]

/**
 * One host's settings edited live: a change shows at once and saves in order against what the host last confirmed. If
 * the host refuses it, only the settings that change touched go back to their confirmed values, so another change still
 * on its way keeps showing. `saved` hears what each change replaced, for its Undo.
 */
export function settingsSaver(
  host: () => SettingsHost,
  on: {
    show(snapshot: SettingsSnapshot): void
    saved(values: SettingValues, before: SettingValues, undoing: boolean): void
    failed(error: unknown): void
  },
) {
  let confirmed: SettingsSnapshot | null = null
  let shown: SettingsSnapshot | null = null
  let pending = 0
  let queue: Promise<unknown> = Promise.resolve()
  const valueIn = (snapshot: SettingsSnapshot | null, path: string) =>
    snapshot?.settings.find((setting) => setting.path === path)?.value
  const show = (snapshot: SettingsSnapshot) => {
    shown = snapshot
    on.show(snapshot)
  }
  /** Resolves true once the host has saved the change, false when it refused it or there was nothing to save against. */
  const save = (values: SettingValues, undoing = false): Promise<boolean> => {
    const base = shown
    if (!base || !confirmed || !values.length) return Promise.resolve(false)
    const before = values.map(([path]) => [path, valueIn(confirmed, path)] as const)
    pending++
    const optimistic = values.reduce((snapshot, [path, value]) => applyValue(snapshot, path, value), base)
    // The person's own change replaces an agent's, so its mark goes with it.
    show({
      ...optimistic,
      agentMarks: optimistic.agentMarks?.filter((mark) => !values.some(([path]) => path === mark.path)),
    })
    const run = queue.then(async () => {
      try {
        // The page moved to another host meanwhile; nothing of this one is on screen to save against.
        if (!confirmed) throw new Error('This host’s settings were closed before the change was saved.')
        const next = await patchSettings(host(), confirmed, values)
        confirmed = next
        pending--
        if (!pending) show(next)
        on.saved(values, before, undoing)
        return true
      } catch (error) {
        pending--
        if (shown)
          show(values.reduce((snapshot, [path]) => applyValue(snapshot, path, valueIn(confirmed, path)), shown))
        on.failed(error)
        return false
      }
    })
    queue = run
    return run
  }
  return {
    read: (path: string) => valueIn(shown, path),
    /** What is on screen, optimistic changes included. */
    settings: () => shown?.settings,
    /** Forgets the host's values, as when the page turns to another host. */
    reset() {
      confirmed = shown = null
    },
    /** A snapshot the host sent; while a change is on its way it is ignored, since that change's answer follows. */
    loaded(snapshot: SettingsSnapshot) {
      if (pending) return
      confirmed = snapshot
      show(snapshot)
    },
    save,
  }
}

/**
 * The settings that turn a provider on or off. The host requires an executable path on every provider entry, so a
 * provider it has never configured gets the empty path (find it automatically) in the same change.
 */
export function providerEnabledEdits(
  read: (path: string) => unknown,
  provider: AgentProvider,
  enabled: boolean,
): [path: string, value: unknown][] {
  const base = `providerBinaries.${provider}`
  return [
    ...(read(`${base}.binary`) === undefined ? [[`${base}.binary`, ''] as [string, unknown]] : []),
    [`${base}.enabled`, enabled],
  ]
}

/** Each provider on or off, as the host stores it (a missing `enabled` is on), and whether it may be switched now. */
export function providerSwitches(read: (path: string) => unknown) {
  const on = (provider: AgentProvider) => read(`providerBinaries.${provider}.enabled`) !== false
  const count = AGENT_PROVIDERS.filter(on).length
  // The host keeps at least one provider on, so the last one's switch stays put rather than failing to save.
  return AGENT_PROVIDERS.map((provider) => ({ provider, enabled: on(provider), locked: on(provider) && count <= 1 }))
}

/** Changes one setting without a page of settings open, e.g. "don't warn again" from a thread. */
export async function setHostSetting(invoke: LooseInvoke, computerId: string, path: string, value: unknown) {
  const host = ((method: string, ...args: unknown[]) => invoke(computerId, method, ...args)) as SettingsHost
  return patchSetting(host, await host('settings.app.snapshot'), path, value)
}

/** The option the host's two stored values stand for, with the options to offer (the hidden fourth only while it is stored). */
export function limitChoiceState(read: (path: string) => unknown, row: { path: string; resumePath: string }) {
  const current = limitChoiceOf({
    defaultAutoFallback: read(row.path) === true,
    fallback: { autoResume: read(row.resumePath) as boolean | undefined },
  })
  return { current, options: limitChoiceOptions(current) as { value: LimitChoice; label: string }[] }
}

/** The settings to save for a choice: both stored values, leaving out one that is already right. */
export function limitChoiceEdits(
  choice: LimitChoice,
  read: (path: string) => unknown,
  row: { path: string; resumePath: string },
): [path: string, value: boolean][] {
  const patch = limitChoicePatch(choice)
  const edits: [string, boolean][] = [
    [row.path, patch.defaultAutoFallback],
    [row.resumePath, patch.autoResume],
  ]
  return edits.filter(([path, value]) => read(path) !== value)
}
