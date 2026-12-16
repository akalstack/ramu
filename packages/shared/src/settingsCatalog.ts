import { settingsSectionOf, type SettingsMenuId } from '@ramu/shared/settingsMenu'
import { APP_AUTO_UPDATE } from '@ramu/shared/updates'
import { matchSettings, settingsWords } from '@ramu/shared/settingsMatch'
import { PULL_REQUEST_LINK_OPTIONS } from '@ramu/shared/browserLinks'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { PROVIDER_SWITCH_LABELS } from '@ramu/shared/startedThreads'
import { REPORTS_TOGETHER_CHOICES } from '@ramu/shared/reportGathering'
import { SHOW_ACCOUNT_NAMES_HELP } from '@ramu/shared/providers/accountLabel'

/** One choice of a row with a fixed list. `label` is an English copy key, translated where it is drawn. */
export interface SettingsCatalogOption {
  value: string | number | boolean | null
  label: string
}

/**
 * One row of Settings as search finds it. `path` names the portable setting the row edits (see `portableSettings`),
 * so agents' settings tools and the person's search find the same rows by the same titles and words; a row without one
 * holds something only the person changes there (sign-ins, pairing, permissions) or a list with its own editor.
 * `title` and `help` are English copy keys, the same ones the row draws.
 */
export interface SettingsCatalogEntry {
  section: SettingsMenuId
  title: string
  words?: string
  path?: string
  help?: string
  /** The row's choices, in the order both apps list them. Rows whose choices come from the host (models) have none. */
  options?: readonly SettingsCatalogOption[]
  /** A change reaches only threads that start (or restart) after it; the row shows a short "New threads" tag. */
  newThreads?: true
}

const counts = (values: readonly number[]) => values.map((value) => ({ value, label: String(value) }))
const dayChoices = (values: readonly number[]) =>
  values.map((value) => ({ value, label: value === 0 ? 'Never' : value === 365 ? '1 year' : `${value} days` }))

const GOAL_OVERRIDE_OPTIONS = [
  { value: 'default', label: 'Default' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

/** Every individual setting, so search finds "Primary color" and jumps to it, not just the page it lives on. */
export const SETTINGS_CATALOG: SettingsCatalogEntry[] = [
  {
    section: 'projects',
    title: 'Projects',
    help: 'Every project on every linked host: its folder, repositories and threads, and the actions of its menu.',
    words:
      'projects folders repositories repos manage list hosts rename aliases description order move up down remove forget missing folder delivery ci reveal finder',
  },
  {
    section: 'projects',
    title: 'Add project',
    words: 'add open existing folder repository import project clone',
  },
  {
    section: 'projects',
    title: 'New project',
    words: 'create new project start empty stack generator folder',
  },
  {
    section: 'computer',
    title: 'App control',
    words:
      'computer use screen display desktop native app open computer use install setup accessibility screen recording macos permission',
  },
  {
    section: 'computer',
    title: 'Let app drags use your real pointer',
    words: 'computer use drag pointer mouse window move select text',
  },
  {
    section: 'computer',
    title: 'Keep working while the screen is locked',
    words: 'computer use lock screen locked sign in administrator password away',
  },
  {
    section: 'devices',
    title: 'Let threads use test devices',
    words: 'test devices simulator emulator ios android iphone ipad pixel phone app mobile check',
  },
  {
    section: 'devices',
    title: 'Setup',
    words: 'test devices simulator emulator xcode android sdk idb install setup ready missing',
  },
  { section: 'devices', title: 'In use', words: 'test devices simulator emulator running stop thread waiting queue' },
  {
    section: 'devices',
    title: 'iPhone or iPad',
    path: 'testDevices.iosModel',
    words: 'default iphone ipad model simulator ios test device',
    help: 'What a thread gets when it names no model.',
  },
  {
    section: 'devices',
    title: 'Android device',
    path: 'testDevices.androidModel',
    words: 'default android pixel model emulator test device',
    help: 'What a thread gets when it names no model.',
  },
  {
    section: 'devices',
    title: 'Keep a spare device ready',
    path: 'testDevices.keepWarm',
    words: 'warm pool spare faster start memory simulator emulator',
    help: 'The next thread gets its device in about half the time, but a spare simulator or emulator stays booted and holds memory.',
  },
  {
    section: 'devices',
    title: 'Devices at once',
    path: 'testDevices.maxRunning',
    words: 'capacity limit how many simulators emulators memory parallel queue',
    help: 'Automatic follows this host’s memory; threads past the limit wait in line.',
  },
  {
    section: 'devices',
    title: 'Slim iOS Simulators',
    path: 'testDevices.slim',
    words: 'slim light fast boot memory simulator ios',
    help: 'Quicker to start and lighter on memory, without some system apps such as Safari.',
  },
  {
    section: 'threads',
    title: 'Voice input',
    words: 'microphone dictation speech voice dictate language transcribe record',
  },
  { section: 'browser', title: 'Open clicked links in', words: 'browser links system integrated web external' },
  {
    section: 'browser',
    title: 'Pull request links',
    words: 'pull request merge request pr link tap click open in ramu browser external github gitlab bitbucket azure',
    options: PULL_REQUEST_LINK_OPTIONS,
  },
  {
    section: 'browser',
    title: 'Agent browser',
    path: 'agentBrowser.agentBrowser',
    help: 'Which browser agents use on this computer. Ramu must stay open there.',
    words: 'browser provider override profile temporary default sessions control integrated own',
    options: [
      { value: 'integrated', label: 'Ramu’s browser' },
      { value: 'provider', label: 'Agent’s own browser' },
    ],
    newThreads: true,
  },
  { section: 'connectors', title: 'MCP servers', words: 'shared tools external service connection authentication' },
  {
    section: 'connectors',
    title: 'Services',
    words: 'connectors jira linear google microsoft gmail outlook calendar drive teams sign in service integration',
  },
  {
    section: 'chat-apps',
    title: 'Chat in Ramu',
    path: 'inAppChat',
    help: 'Chat with Ramu inside the app to get work done across your projects: it picks projects, starts threads and tells you how they went. Your chats are listed first under Chats. Turning it off archives them.',
    words: 'chat in app conversation orchestrate assistant talk ask ramu chats chat apps channels',
  },
  {
    section: 'chat-apps',
    title: 'Linked chat apps',
    words: 'telegram discord chat app bot channel allowlist owner can ask group reactions',
  },
  { section: 'skills', title: 'Skills', words: 'installed skills your own skill install preview copy archive' },
  {
    section: 'account',
    title: 'Ramu account',
    words: 'sign in sign out my account identity backup restore recovery code github gist your hosts pair this device',
  },
  {
    section: 'identities',
    title: 'Identities',
    words: 'work personal client account git author email profile login company',
  },
  {
    section: 'about',
    title: 'Show account names',
    help: SHOW_ACCOUNT_NAMES_HELP,
    words: 'privacy account names emails logins labels hide screen sharing presentation stream',
  },
  {
    section: 'about',
    title: 'Keep local crash reports',
    path: 'localCrashReports',
    help: 'Off by default. Keeps sanitized service errors and Electron crash dumps on this device, never uploaded. Restart Ramu to apply. Native dumps may hold process memory and are left out of copied diagnostics.',
    words: 'diagnostics privacy errors crash logs local export',
  },
  {
    section: 'about',
    title: 'Share anonymous usage to help improve Ramu',
    path: 'shareUsage',
    help: 'Off by default. Once a day, sends which options and features are used, as counts and choices, to help improve Ramu. Never names, paths, prompts, code or your account.',
    words: 'telemetry analytics usage statistics privacy posthog improve anonymous what is sent',
  },
  {
    section: 'about',
    title: 'Data from an earlier Ramu beta',
    help: 'Kept when Ramu converted this computer’s threads and settings from an earlier beta. Delete it once everything looks right.',
    words: 'earlier beta 1.x v1 old backup copy data migration convert delete remove disk space',
  },
  {
    section: 'git',
    title: 'Default workspace for new threads',
    path: 'defaultCheckoutMode',
    help: 'A new worktree gives each thread its own branch and files, so threads working at the same time never mix changes. Each draft can override this default.',
    words: 'checkout workspace worktree isolation default branch naming prefix',
    options: [
      { value: 'current', label: 'Current checkout' },
      { value: 'worktree', label: 'Separate worktree' },
    ],
  },
  {
    section: 'git',
    title: 'How new branches are named',
    path: 'worktreeBranchNaming',
    help: 'Generated names use the opening message. If generation fails, Ramu uses a default name.',
    words: 'semantic custom fixed naming generation',
    options: [
      { value: 'fixed', label: 'Fixed prefix' },
      { value: 'semantic', label: 'From the opening message' },
      { value: 'custom', label: 'Your own rule' },
    ],
  },
  {
    section: 'git',
    title: 'Your naming rule',
    path: 'worktreeBranchInstructions',
    help: 'Describe the complete branch name, including any ticket or team prefix.',
    words: 'ticket team custom branch',
  },
  {
    section: 'git',
    title: 'Branch prefix',
    path: 'worktreeBranchPrefix',
    help: 'Git namespace for new worktree branches, such as ramu/ or feature/. Empty means no prefix.',
    words: 'worktree branch namespace naming',
  },
  { section: 'git', title: 'Hosting accounts', words: 'github accounts tokens sign in gh connection credentials' },
  { section: 'git', title: 'GitHub', words: 'github gh account pull requests issues hosting' },
  { section: 'git', title: 'GitLab', words: 'gitlab merge requests pipelines glab hosting' },
  { section: 'git', title: 'Bitbucket Cloud', words: 'bitbucket pull requests builds issues api token hosting' },
  {
    section: 'git',
    title: 'Azure DevOps',
    words: 'azure devops repos pull requests pipelines work items boards token hosting',
  },
  {
    section: 'git',
    title: 'Automatic pull',
    path: 'autoPull',
    help: 'Pull when the checkout is clean and can fast-forward. Skipped while an agent is working, files are unsaved, or Git is busy.',
    words: 'git auto fetch remote fast-forward background sync',
  },
  {
    section: 'git',
    title: 'Live pull request updates',
    help: 'Reviews, finished checks and merges show at once instead of at the next check. Uses the Ramu GitHub App where it is installed, and otherwise adds a webhook to the repository, which needs admin rights there and a public address for this computer (Ramu Link).',
    words: 'pr webhook github app realtime instant events checks reviews',
  },
  {
    section: 'git',
    title: 'Fix checks until green',
    path: 'fixChecksUntilGreen',
    help: 'When checks fail on a pull request a thread watches, the thread fixes them and pushes to its branch until they pass. It stops after 2 fixes of the same check or 5 in all, and says so.',
    words: 'ci failing checks autofix push pull request watch build tests red green',
  },
  {
    section: 'git',
    title: 'Address review comments',
    path: 'addressReviewComments',
    help: 'New review comments on a watched pull request go to its thread. It changes and commits code, and drafts replies for you to send; it is told not to post or push them.',
    words: 'review comments reply reviewer pull request watch automatic',
  },
  {
    section: 'git',
    title: 'Remove agent credits',
    path: 'removeAgentCredits',
    help: 'Keep AI agent Co-authored-by trailers and Generated with lines out of commits and pull requests. Agents are told not to add them, and Ramu strips any that remain. Credits for people stay.',
    words: 'co-author coauthored trailer attribution generated with claude codex commit pull request ai signature',
  },
  ...(APP_AUTO_UPDATE
    ? [
        {
          section: 'about' as const,
          title: 'Auto-update Ramu',
          path: 'appAutoUpdate',
          help: 'Download updates automatically, then restart on its own once nothing is running and you step away. Threads keep running.',
          words: 'app update github release download restart background service',
        },
      ]
    : []),
  {
    section: 'goals',
    title: 'Automatic goals',
    path: 'goals.mode',
    help: 'Let the agent set a goal for longer tasks. When off, start one with /goal.',
    words: 'goal auto manual off automatic completion continue unfinished',
    newThreads: true,
  },
  {
    section: 'goals',
    title: 'Steps a goal can take on its own',
    path: 'goals.maxTurns',
    help: 'How many times the agent keeps going without you.',
    words: 'goal maximum continuation turns max limit budget unlimited retry available quota reset custom number',
    options: [...counts([3, 5, 10, 25, 50, 100]), { value: null, label: 'Unlimited' }],
  },
  {
    section: 'goals',
    title: 'Use the agent’s built-in goal mode',
    path: 'goals.native',
    help: 'Codex, Claude Code and OpenCode then continue the work in their own loop. Ramu keeps the goal, its limits and its checks, and completes it only when they pass.',
    words: 'goal native provider own /goal loop codex claude opencode continue driver',
  },
  {
    section: 'goals',
    title: 'Codex’s own /goal',
    path: 'goals.providerOverrides.codex',
    help: 'Default follows the built-in goal mode setting; On or Off decides for this provider alone.',
    words: 'goal native provider own loop override codex',
    options: GOAL_OVERRIDE_OPTIONS,
  },
  {
    section: 'goals',
    title: 'Claude Code’s own /goal',
    path: 'goals.providerOverrides.claude-code',
    help: 'Default follows the built-in goal mode setting; On or Off decides for this provider alone.',
    words: 'goal native provider own loop override claude code',
    options: GOAL_OVERRIDE_OPTIONS,
  },
  {
    section: 'goals',
    title: 'OpenCode’s own /goal',
    path: 'goals.providerOverrides.opencode',
    help: 'Default follows the built-in goal mode setting; On or Off decides for this provider alone.',
    words: 'goal native provider own loop override opencode',
    options: GOAL_OVERRIDE_OPTIONS,
  },
  {
    section: 'goals',
    title: 'Cursor’s own /goal',
    path: 'goals.providerOverrides.cursor',
    help: 'Off unless you turn it on here: its own goal loop is still unreliable.',
    words: 'goal native provider own loop override cursor',
    options: GOAL_OVERRIDE_OPTIONS,
  },
  {
    section: 'threads',
    title: 'Load tools on demand',
    path: 'intelligence.toolSearch',
    help: 'Adds Ramu’s extra tools only when the agent needs them. Saves tokens on Antigravity and Cursor.',
    words: 'tool search tokens deferred optional ramu',
    newThreads: true,
  },
  {
    section: 'memory',
    title: 'Automatic learning',
    path: 'intelligence.learning',
    help: 'When a thread’s task is finished, save lasting notes and reusable skills. Uses model tokens when idle.',
    words: 'self improve skills consolidate review maintenance ask first',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'review', label: 'Ask me first' },
      { value: 'auto', label: 'Save automatically' },
    ],
  },
  {
    section: 'models',
    title: "Pick a model for each thread's task",
    path: 'modelPerTask',
    help: 'Threads an agent starts without naming a model run on one sized to their task: the strongest for design, security and debugging, a mid-tier model for routine changes, a small one for renames, docs and lookups. The start card says which.',
    words: 'models for started threads model per task size strongest mid small haiku sonnet opus route thread start',
  },
  {
    section: 'models',
    title: 'Providers for started threads',
    path: 'startedThreads.providers',
    help: 'When an agent starts a thread, it can use only the providers switched on here. Ramu refuses a model from any other provider.',
    words:
      'models for started threads allowed providers only block restrict claude codex opencode cursor antigravity thread_start',
  },
  {
    section: 'models',
    title: 'Large tasks: design, security, debugging',
    path: 'startedThreads.strong',
    help: 'The model and effort for large tasks. Automatic picks the strongest model on a provider with room.',
    words: 'models for started threads large strong design security debugging opus effort rule automatic',
  },
  {
    section: 'models',
    title: 'Routine changes',
    path: 'startedThreads.mid',
    help: 'The model and effort for routine changes. Automatic picks a mid-tier model on a provider with room.',
    words: 'models for started threads mid routine changes sonnet effort rule automatic',
  },
  {
    section: 'models',
    title: 'Small tasks: renames, docs, lookups',
    path: 'startedThreads.small',
    help: 'The model and effort for small tasks. Automatic picks a small model on a provider with room.',
    words: 'models for started threads small renames docs lookups haiku mini cheap effort rule automatic',
  },
  {
    section: 'models',
    title: 'Models Ramu may pick',
    path: 'startedThreads.excludedModels',
    help: 'The models Ramu may not pick by itself for threads agents start, as "provider:model" entries; every other model listed in Providers stays allowed, including new ones. A model an agent or the person names is still used. Send the whole new list.',
    words:
      'models for started threads orchestration list allowed models exclude cheaper costly expensive opus manual only thread_start',
  },
  {
    section: 'models',
    title: 'Switch providers',
    path: 'startedThreads.switchProviders',
    help: 'Whether a started thread may move to another allowed provider: when another has more room left before its reset, only when one is at its limit, or never.',
    words:
      'models for started threads balance providers usage tokens plan headroom limit reset spread switch move room never',
    options: (['room', 'limit', 'never'] as const).map((value) => ({ value, label: PROVIDER_SWITCH_LABELS[value] })),
  },
  {
    section: 'models',
    title: 'Never move threads onto a paid login',
    path: 'neverPaidOverage',
    help: 'Threads won’t move to an API-key login that bills per token.',
    words: 'paid overage money cost billing balance never',
  },
  {
    section: 'models',
    title: 'Background model',
    path: 'intelligence.maintenanceModel',
    help: 'Names threads and writes commits, pull requests and branch names. Same as thread uses that thread’s model.',
    words:
      'maintenance model cheaper background helper title writing commit aside side question same as thread account',
  },
  {
    section: 'models',
    title: 'Upkeep model',
    path: 'intelligence.upkeepModel',
    help: 'Tidies memory and reviews skills between threads. Default: your default model.',
    words: 'memory cleanup summary maintenance theme tool review model account login default',
  },
  {
    section: 'memory',
    title: 'Reviews per day',
    path: 'intelligence.dailyReviews',
    help: 'Caps background reviews to limit token use.',
    words: 'maximum daily limit tokens learning',
    options: counts([1, 3, 5, 10, 20]),
  },
  {
    section: 'memory',
    title: 'Shared memory',
    path: 'memory.enabled',
    help: 'Agents on every provider read and save the same notes, including during threads. Learning also saves lasting lessons after threads.',
    words: 'memory remember recall learn preferences claude codex opencode providers',
    newThreads: true,
  },
  {
    section: 'memory',
    title: 'Memory cleanup',
    path: 'memory.dream',
    help: 'Once a day, merge duplicates and archive unused notes. Notes you wrote are never changed. Uses model tokens. Anything archived can be restored.',
    words: 'memory consolidate merge duplicates stale contradictions cleanup self improve tokens',
  },

  {
    section: 'notifications',
    title: 'Reach me on',
    path: 'notifications.reachMeOn',
    help: 'Where a notice goes when you are not using Ramu on the desktop or phone: the phone, or your direct messages on a linked channel. Work you ask for in a channel is answered there.',
    words: 'notify notification push phone away channel',
  },
  {
    section: 'notifications',
    title: 'Quiet hours',
    path: 'notifications.quietHours.enabled',
    help: 'Hold notifications from the start time to the end time. A reminder you set for a time inside them still arrives on time.',
    words: 'notify notification quiet hours night sleep do not disturb silence hold start end time range',
  },
  {
    section: 'notifications',
    title: 'Second try for approvals and questions',
    path: 'notifications.secondTry',
    help: 'An approval or question unanswered for an hour is sent once more to the other place (the phone or a linked channel), then waits in Needs you.',
    words: 'notify notification remind again approval question unanswered repeat',
  },
  {
    section: 'notifications',
    title: 'Quiet until needed',
    path: 'notifications.quietUntilNeeded.onlyUrgent',
    help: 'Only urgent notices reach you: a question, an approval or a failure. Everything else waits in Needs you.',
    words: 'notify notification quiet until needed urgent only important interrupt focus calm',
  },
  {
    section: 'notifications',
    title: 'Notify me about',
    path: 'notifications.muted',
    help: 'Each kind that is on sends you a notification. A kind you turn off still shows in Ramu, just silently.',
    words: 'notify notification mute muted silence dont tell me about this kinds',
  },
  {
    section: 'threads',
    title: 'Continue threads after restart',
    path: 'resumeChatsOnRestart',
    help: 'Resume unfinished threads when the service restarts. Stopped and completed threads stay stopped.',
    words: 'resume recover recovery interrupted progress startup crash',
  },
  {
    section: 'threads',
    title: 'Keep working while asking questions',
    path: 'asyncQuestions',
    help: 'The agent keeps working on other parts while it waits for your answer.',
    words: 'async asynchronous optional blocking related grouped answers pending input approval connector',
    newThreads: true,
  },
  {
    section: 'threads',
    title: 'Suggest next message',
    path: 'suggestNextMessage',
    help: 'After a reply, suggests what you might send next. Enter sends, Tab edits.',
    words:
      'predict prediction next prompt autocomplete ghost tab suggestion suggestions recommendation chips follow up',
  },
  {
    section: 'threads',
    title: 'Suggest tools while threads run',
    path: 'suggestTools',
    help: 'Show a card in a thread when the agent or a link you share points to a tool that isn’t on. Turning one on is up to you.',
    words: 'tool tools mcp server skill recommend recommendation suggestion suggest card integration',
  },
  {
    section: 'system',
    title: 'Keep working while I’m away',
    path: 'keepAwake',
    help: 'Keeps this host awake while it is plugged in, and on battery while agents work, so threads and routines go on. The display can still turn off.',
    words: 'keep host awake sleep caffeinate power battery plugged in background installed login away',
  },
  {
    section: 'system',
    title: 'Agents running at once',
    path: 'agentsAtOnce',
    help: 'Limits how many agents run in the background. Threads you start, and threads picking up their own reports or finished commands, start right away, so more can run for a while. Automatic fits this computer’s memory and moves with how busy it is.',
    words: 'parallel agents concurrency limit memory cpu busy queue waiting for room start now hang freeze',
    options: [{ value: null, label: 'Automatic' }, ...counts([1, 2, 3, 4, 6, 8, 12, 16])],
  },
  {
    section: 'system',
    title: 'Heavy commands at once',
    path: 'heavyCommandsAtOnce',
    help: 'Builds, installs, full test runs and whole-project typechecks take turns so the computer stays responsive. Your own commands never wait.',
    words: 'heavy commands builds tests install queue waiting for room parallel cpu processor busy slow start now',
    options: [{ value: null, label: 'Automatic' }, ...counts([1, 2, 3, 4, 6, 8])],
  },
  {
    section: 'system',
    title: 'Gather thread reports',
    path: 'reportsTogetherSeconds',
    help: 'Reports from finished threads wait this long for each other, so the thread that started them is woken once with all of them. A thread that needs you reports at once.',
    words: 'thread reports batch digest together wake parent chat finished follow up notify once',
    options: [...REPORTS_TOGETHER_CHOICES],
  },
  { section: 'system', title: 'Background service', words: 'daemon login startup running in background' },
  { section: 'about', title: 'About Ramu', words: 'version release notes what is new website about' },
  { section: 'about', title: 'Report a problem', words: 'bug issue feedback github support help' },
  { section: 'about', title: 'Documentation', words: 'docs guide help manual' },
  { section: 'about', title: 'Copy sanitized diagnostics', words: 'diagnostics logs crash export support' },
  { section: 'about', title: 'License', words: 'mit open source legal' },
  {
    section: 'appearance',
    title: 'Language',
    path: 'language',
    help: 'Choose the language Ramu uses.',
    words: 'bahasa indonesia english system perangkat',
  },
  {
    section: 'appearance',
    title: 'Preferred nickname',
    path: 'nickname',
    help: 'What Ramu calls you in chats and replies. Leave empty to use your full name.',
    words: 'nickname panggilan name nama call sapaan',
  },
  {
    section: 'appearance',
    title: 'Open Ramu on',
    help: 'Choose what Ramu shows when it starts. Saved on this device only.',
    words: 'start startup launch home landing page restore last screen',
  },
  {
    section: 'appearance',
    title: 'Currency',
    help: 'Costs show in this currency where a host has today’s rate, else in US dollars. Saved on this device only.',
    words: 'money cost price rupiah idr usd dollar euro exchange rate region local mata uang',
  },
  {
    section: 'appearance',
    title: 'Show cost on threads',
    help: 'Shows what each thread used so far in its header. The Cost page shows costs either way. Saved on this device only.',
    words: 'money cost price spend spent usage tokens thread header hide biaya',
  },
  {
    section: 'appearance',
    title: 'Show tool calls',
    help: 'Turn off to read only the conversation: your messages, the agent’s replies and what needs you. Saved on this device only.',
    words: 'hide tools steps work thinking transcript conversation only replies messages compact quiet focus',
  },
  {
    section: 'appearance',
    title: 'Theme',
    help: 'Choose light or dark, or follow your device. Saved on this device only.',
    words: 'light dark mode appearance match device color theme gallery import',
  },
  {
    section: 'browser',
    title: 'Search engine',
    help: 'Applies to this device only. The address box searches with it when you type words instead of an address.',
    words: 'google duckduckgo bing address bar web search',
  },
  {
    section: 'system',
    title: 'Keep running when Ramu closes',
    words: 'background service close quit window keep working daemon',
  },
  {
    section: 'providers',
    title: 'Share MCP approvals between logins',
    words: 'mcp approval connection switch account login share',
  },
  {
    section: 'appearance',
    title: 'Primary color',
    path: 'accent',
    help: 'Used for primary actions, activity, and links.',
    words: 'accent blue violet teal theme',
  },
  { section: 'appearance', title: 'Interface font', path: 'fontFamily', words: 'system geist typeface' },
  { section: 'appearance', title: 'Interface font size', path: 'fontSize', words: 'text size zoom' },
  {
    section: 'appearance',
    title: 'Reduce motion',
    path: 'reduceMotion',
    help: 'Turn off interface animations. Your system’s reduced motion setting always applies.',
    words: 'animation transition accessibility movement reduced motion',
  },
  {
    section: 'appearance',
    title: 'Crisper text',
    path: 'fontSmoothing',
    help: 'Use lighter text rendering on macOS.',
    words: 'font smoothing antialiasing grayscale',
  },
  { section: 'appearance', title: 'Layout sizes', words: 'reset width height split terminal' },
  {
    section: 'editor',
    title: 'Preview tabs',
    path: 'previewTabs',
    help: 'Single-click previews a file. Double-click or edit to keep it open.',
    words: 'single click open file',
  },
  {
    section: 'editor',
    title: 'Default Markdown view',
    path: 'defaultMarkdownView',
    help: 'Choose how Markdown files open. Links to a specific line open Source.',
    words: 'source edit preview read rendered viewer',
  },
  { section: 'editor', title: 'Editor font size', path: 'editorFontSize', words: 'monaco text' },
  { section: 'editor', title: 'Terminal font size', path: 'terminalFontSize', words: 'xterm text' },
  {
    section: 'editor',
    title: 'Default terminal position',
    words: 'terminal panel dock bottom right',
    path: 'defaultTerminalDock',
    help: 'Choose where the terminal panel opens. Checkouts with a saved terminal position keep that choice.',
  },
  {
    section: 'editor',
    title: 'Default terminal tabs',
    path: 'terminalTabPosition',
    help: 'Choose where terminal tabs sit: along the top or down the right side. Checkouts with a saved tab position keep that choice.',
    words: 'terminal tab tabs position top right side horizontal vertical layout',
  },
  {
    section: 'providers',
    title: 'Provider logins',
    words:
      'claude codex opencode cursor antigravity login sign in account accounts api key subscription switch backup name rename order plan usage',
  },
  {
    section: 'providers',
    title: 'Provider binaries',
    words: 'claude codex opencode cursor antigravity install setup path executable update',
  },
  {
    section: 'agent-setup',
    title: 'Environment variables',
    words: 'env dotenv .env api key token base url proxy secret global per provider export copy paste',
  },
  {
    section: 'providers',
    title: 'Check provider updates',
    path: 'providerUpdateChecks',
    help: 'Runs in the background, even while Ramu is closed.',
    words: 'latest version check updates automatic',
  },
  {
    section: 'models',
    title: 'Model presets',
    path: '$models',
    words: 'model sets steps effort reasoning provider codex claude',
  },
  { section: 'models', title: 'Default preset', words: 'model default set' },
  { section: 'models', title: 'Default model', words: 'model effort default step' },
  { section: 'models', title: 'Provider fallback', words: 'limit switch provider' },
  {
    section: 'agent-setup',
    title: 'Default access',
    path: 'defaultAccess',
    help: 'Starting access for new threads. Existing threads keep theirs.',
    words: 'permissions edits auto full ask asking approval',
    options: (['edits', 'auto', 'full'] as const).map((value) => ({ value, label: ACCESS_LABELS[value] })),
    newThreads: true,
  },
  {
    section: 'models',
    title: 'When a usage limit is reached',
    path: 'defaultAutoFallback',
    help: 'Switching applies to new threads. Waiting and stopping apply to every thread, including ones already waiting.',
    words:
      'automatic provider fallback limit switch another model wait this model stop decide resume auto-resume reset rate quota',
  },
  {
    section: 'models',
    title: 'When to switch',
    path: 'fallback.switchAt',
    help: 'Switch at a usage limit, or earlier at the selected percentage.',
    words: 'usage threshold percent 5-hour weekly fallback',
    options: [
      { value: 80, label: 'At 80%' },
      { value: 90, label: 'At 90%' },
      { value: 95, label: 'At 95%' },
      { value: null, label: 'Only at the limit' },
    ],
  },
  {
    section: 'models',
    title: 'Fallback order',
    path: 'fallback.order',
    help: 'Best first. A row may name a login with accountId, so one model can be listed once per login. At a limit Ramu takes another login of a provider only when it runs on an API key.',
    words: 'provider model effort chain list order account login',
  },
  {
    section: 'routines',
    title: 'Holiday country',
    path: 'holidayCountry',
    help: 'Routines that run on working days skip this country’s public holidays.',
    words: 'holiday public holidays country region working days weekday routine schedule skip',
  },
  {
    section: 'review',
    title: 'Review before pull requests',
    path: 'pullRequestReview.enabled',
    help: 'Before a pull request opens, a read-only thread checks the branch on another model and reports problems back to the thread.',
    words: 'review pull request second opinion cross provider code review before merge',
  },
  {
    section: 'review',
    title: 'Review model',
    path: 'pullRequestReview.step',
    help: 'Empty uses a model from a second signed-in provider, else the thread’s own model.',
    words: 'review model provider second opinion',
  },
  {
    section: 'goals',
    title: 'Advisor',
    path: 'advisor.enabled',
    help: 'Sends the thread transcript to the advisor model and uses model tokens.',
    words: 'advisor reviewer review second opinion stronger model consult claude opus gpt cross provider',
    newThreads: true,
  },
  {
    section: 'goals',
    title: 'Advisor model',
    path: 'advisor.step',
    words: 'advisor reviewer model effort provider',
  },

  {
    section: 'threads',
    title: 'Messages while working',
    path: 'busyMessageAction',
    help: 'Send now adds your message after the current tools finish. Send when done waits for the whole turn. Cmd/Ctrl+Enter does the other one.',
    words: 'queue steer steering enter busy',
    options: [
      { value: 'steer', label: 'Send now' },
      { value: 'queue', label: 'Send when done' },
    ],
  },
  {
    section: 'threads',
    title: 'Clean up now',
    help: 'Shows what can be removed and the space freed, then asks first.',
    words: 'cleanup free up space disk storage now preview remove',
  },
  {
    section: 'threads',
    title: 'Archive done threads after',
    path: 'doneArchiveDays',
    help: 'Moves done threads you haven’t opened to Archived. Nothing is deleted.',
    words: 'cleanup auto archive done finished threads days never',
    options: dayChoices([3, 7, 14, 30, 0]),
  },
  {
    section: 'threads',
    title: 'Delete archived threads after',
    path: 'cleanupArchivedDays',
    help: 'Deletes threads and worktrees, sooner on a low disk. Can’t be undone.',
    words: 'cleanup retention history delete days worktree disk',
    options: dayChoices([0, 7, 30, 90, 365]),
  },
  {
    section: 'threads',
    title: 'Clear tool details after',
    path: 'toolDetailsDays',
    help: 'Deletes tool output and thinking from all threads. Can’t be undone.',
    words: 'cleanup tool calls output thinking details trim history delete days',
    options: [
      { value: 7, label: '7 days' },
      { value: 30, label: '30 days' },
      { value: 0, label: 'Never' },
    ],
  },
  {
    section: 'threads',
    title: 'Remove finished worktrees after',
    path: 'worktreeCleanupDays',
    help: 'Removes pushed or merged worktrees of finished threads. Branches stay.',
    words: 'cleanup worktree remove disk space folder finished days',
    options: [
      { value: 1, label: '1 day' },
      { value: 3, label: '3 days' },
      { value: 7, label: '7 days' },
      { value: 30, label: '30 days' },
      { value: 0, label: 'Never' },
    ],
  },
  {
    section: 'threads',
    title: 'Clear build caches after',
    path: 'cacheCleanupHours',
    help: 'Removes node_modules and build folders; the next build remakes them.',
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
    section: 'threads',
    title: 'Scratchpad size per thread',
    path: 'scratchpadCapMb',
    help: 'How much a thread’s scratchpad may hold. At the cap, its agent is told to clear room.',
    words: 'scratchpad scratch temporary files scripts logs drafts cap limit size disk space',
    options: [
      { value: 100, label: '100 MB' },
      { value: 500, label: '500 MB' },
      { value: 2048, label: '2 GB' },
      { value: 10240, label: '10 GB' },
      { value: 0, label: 'No limit' },
    ],
  },
  {
    section: 'threads',
    title: 'Delete merged branches',
    path: 'deleteMergedBranches',
    help: 'Deletes Ramu’s local branches already merged into the default branch.',
    words: 'cleanup git branches merged delete local',
  },
  {
    section: 'threads',
    title: 'Keep chat history for',
    path: 'chatHistoryDays',
    help: 'Deletes older chat messages. Can’t be undone.',
    words: 'cleanup chat history clear delete trim keep days retention chats chat apps',
    options: [
      { value: 30, label: '30 days' },
      { value: 7, label: '7 days' },
      { value: 90, label: '90 days' },
      { value: 0, label: 'Forever' },
    ],
  },
  {
    section: 'threads',
    title: 'Delete old screenshots and recordings after',
    path: 'mediaCleanupDays',
    help: 'Deletes media in done and archived threads. Can’t be undone.',
    words: 'cleanup screenshots recordings pictures videos attachments disk',
    options: [
      { value: 30, label: '30 days' },
      { value: 90, label: '90 days' },
      { value: 365, label: '1 year' },
      { value: 0, label: 'Never' },
    ],
  },
  {
    section: 'threads',
    title: 'Delete old app files after',
    path: 'appFilesCleanupDays',
    help: 'Deletes old updates, runtimes and logs. Can’t be undone.',
    words: 'cleanup updates runtimes logs disk',
    options: [
      { value: 7, label: '7 days' },
      { value: 30, label: '30 days' },
      { value: 90, label: '90 days' },
      { value: 0, label: 'Never' },
    ],
  },
  {
    section: 'threads',
    title: 'Empty Ramu’s trash after',
    path: 'trashDays',
    help: 'Removes files in Ramu’s trash for good. Can’t be undone.',
    words: 'cleanup trash bin retention undo days',
    options: [
      { value: 7, label: '7 days' },
      { value: 30, label: '30 days' },
      { value: 90, label: '90 days' },
      { value: 0, label: 'Never' },
    ],
  },
  {
    section: 'threads',
    title: 'Archive unused memories after',
    path: 'memory.staleAfterDays',
    help: 'Archives never-used project notes; you can restore them.',
    words: 'cleanup memory stale decay archive expire days',
    options: dayChoices([30, 60, 90, 180, 365]),
  },
  {
    section: 'threads',
    title: 'Archive unused skills after',
    path: 'intelligence.archiveSkillDays',
    help: 'Archives unused skills Ramu created.',
    words: 'cleanup skill stale expire archive days',
    options: dayChoices([30, 60, 90, 180, 365]),
  },
  {
    section: 'git',
    title: 'Style',
    path: 'commitStyle',
    help: 'How commit messages and pull request titles are worded.',
    words: 'commit message pull request title conventional repository custom generated',
    options: [
      { value: 'conventional', label: 'Conventional commits' },
      { value: 'repository', label: 'Match this repository' },
      { value: 'custom', label: 'My own instructions' },
    ],
  },
  {
    section: 'threads',
    title: 'Name threads automatically',
    path: 'autoTitles',
    help: 'Gives each new thread a short title from its first exchange. Off keeps the first message as the title; Suggest a name in Rename still works.',
    words: 'thread title name rename automatic ai',
  },
  {
    section: 'git',
    title: 'Writing instructions',
    path: 'commitInstructions',
    help: 'Used for commit messages and pull requests. For example: start with a ticket key like ABC-123, write in English, keep the subject under 50 characters.',
    words: 'commit message pull request custom instructions',
  },
  {
    section: 'git',
    title: 'Commit from default branch',
    path: 'defaultCommitBranch',
    help: 'What to do when you commit and push while on the default branch.',
    words: 'feature branch current main push',
    options: [
      { value: 'new-branch', label: 'Create feature branch' },
      { value: 'current', label: 'Continue on current branch' },
    ],
  },
  { section: 'system', title: 'Start at login', words: 'startup launch macos linux systemd service' },

  {
    section: 'about',
    title: 'Wait a day before offering updates',
    path: 'updateWait',
    help: 'New provider CLI and Ramu releases are offered once they have been out 24 hours, so a bad release is usually pulled before it reaches you. You can still install one now.',
    words: 'security supply chain delay cooldown release age 24 hours compromised',
  },
  {
    section: 'about',
    title: 'Check app updates',
    path: 'appUpdateChecks',
    help: 'The background service checks while Ramu is closed.',
    words: 'release version check',
  },
  {
    section: 'models',
    title: 'Model picker style',
    path: '$models.defaultBarMode',
    help: 'Pick from your presets, or pick a model and then its effort.',
    words: 'default bar mode model selection effort steps presets slider',
    options: [
      { value: 'model', label: 'Presets' },
      { value: 'effort', label: 'Model, then effort' },
    ],
  },
  {
    section: 'git',
    title: 'Pull behavior',
    path: 'pullMode',
    help: 'How Pull and Sync combine local and remote commits. Tracked edits are stashed and restored for you.',
    words: 'rebase merge fast-forward sync',
    options: [
      { value: 'rebase', label: 'Rebase' },
      { value: 'merge', label: 'Merge' },
      { value: 'ff-only', label: 'Fast-forward only' },
    ],
  },

  { section: 'shortcuts', title: 'Keyboard shortcuts', words: 'keys commands bindings' },
  {
    section: 'remote',
    title: 'Reachable from',
    words:
      'remote access allow other devices this computer this network anywhere listen phone tablet vpn tailscale netbird zerotier wireguard lan server tunnel ramu link',
  },
  {
    section: 'remote',
    title: 'Discoverable on this network',
    words: 'nearby discovery bonjour mdns advertise visible host name find automatic lan',
  },
  { section: 'remote', title: 'Network', words: 'choose select wifi lan vpn tailscale address interface listen' },
  { section: 'remote', title: 'Connect a device', words: 'remote access pair a device pairing code qr link phone add' },
  { section: 'remote', title: 'Devices', words: 'paired devices revoke remove others access token permissions limit' },
  {
    section: 'remote',
    title: 'Devices on your Ramu account',
    words: 'account signed in connect ask to pair approve new device without address',
  },
  { section: 'remote', title: 'Linked hosts', words: 'agents host pairing start threads on another host' },
  {
    section: 'remote',
    title: 'Hosts you use',
    words: 'remote server use another host switch host pair address link ssh alias connect to a host',
  },
  {
    section: 'account',
    title: 'Copy settings',
    words: 'export import transfer settings copy from another host file new machine move restore',
  },
  {
    section: 'workflows',
    title: 'What Ramu can do',
    words: 'grants permissions access computer test devices connectors channels notifications allow turn on off set up',
  },
  {
    section: 'threads',
    title: 'Let threads start threads',
    words: 'agent thread start delegate host',
    path: 'threadsStartThreads',
    help: "Threads can start threads in any project, here or on a linked host, and a linked host's threads can start them here. Turn off so only you start threads: a thread then asks you to start that work yourself.",
  },
  {
    section: 'threads',
    title: 'Threads per request without asking',
    words: 'budget request limit threads start ask many',
    path: 'threadsPerRequest',
    help: 'Agents start threads for one message of yours by themselves up to this many, then ask before starting more.',
    options: [...counts([4, 8, 12, 20]), { value: 0, label: 'No limit' }],
  },
  {
    section: 'agent-setup',
    title: 'Autonomy',
    words:
      'autonomy policy automatic undo ask approve approval cards by itself human in the loop project override activity undo routines settings installs',
    path: 'autonomy',
    help: 'Agents do the thread’s own work by themselves, show an Undo for lasting changes, and always ask before reaching other people, spending money, publishing or deleting what cannot come back. A project can ask more.',
  },
  {
    section: 'threads',
    title: 'Float on desktop',
    words: 'live view float tray corner window browser computer test device',
    path: 'liveViewDesktop',
    help: 'Adds Float to the Browser, Computer and test device chips: a small live view you open yourself, in a corner or a window above other apps. It follows what the agent uses and never opens by itself. Stop stays in reach.',
  },
  {
    section: 'models',
    title: 'Tell me about new models',
    words: 'new model notification notice announce',
    path: 'newModelNotices',
    help: 'When a provider adds a model you have not had before, each device shows it once and the model list tags it New.',
  },
  {
    section: 'browser',
    title: 'Default integrated profile',
    words: 'browser profile sign-ins temporary default',
    path: 'agentBrowser.defaultProfileId',
    help: 'Default shares website sign-ins on this desktop. Temporary keeps this run separate and is cleared when the run ends.',
  },
  {
    section: 'memory',
    title: 'Recall past conversations',
    words: 'search history cross thread previous conversations remember',
    path: 'intelligence.crossThreadRecall',
    help: 'Let agents search earlier threads across providers. Turning this off keeps your history and same-thread recall.',
    newThreads: true,
  },
]

/** Places search finds that are not Settings pages, such as the sidebar's Archived view. */
export const SETTINGS_VIEWS: { view: 'archived'; title: string; words: string; label: string }[] = [
  {
    view: 'archived',
    title: 'Archived chats and threads',
    words: 'archived archive history restore unarchive delete sidebar archived threads',
    label: 'Sidebar',
  },
]

/** The catalog row that edits `path`, if Settings shows one. */
/**
 * Settings an agent can change that share a row or an editor with others in Settings, so people find them by that row.
 * Agents find them here, each on its own.
 */
export const AGENT_SETTINGS: SettingsCatalogEntry[] = [
  // Background model sets these three with it; each keeps its own stored value for agents and older hosts.
  {
    section: 'models',
    title: 'Writing model',
    path: 'commitModel',
    help: 'Part of "Background model". Writes commit messages and pull request titles and descriptions. Same as thread uses the thread’s model and account.',
    words: 'ai draft commit message pull request description default model effort same as thread account',
  },
  {
    section: 'models',
    title: 'Aside model',
    path: 'asideModel',
    help: 'Part of "Background model". Answers side questions about a thread. Same as thread uses the model chosen in that thread.',
    words: 'aside side question btw model thread follow fixed',
  },
  {
    section: 'models',
    title: 'Title model',
    path: 'titleModel',
    help: 'Part of "Background model". Names threads. Same as thread uses the thread’s model and account.',
    words: 'thread title name rename automatic ai model account login',
  },
  // The Quiet hours row edits both ends of its time range.
  {
    section: 'notifications',
    title: 'Quiet hours start',
    path: 'notifications.quietHours.start',
    help: 'Part of "Quiet hours": the time they start, as HH:MM.',
    words: 'notify notification quiet hours night start time',
  },
  {
    section: 'notifications',
    title: 'Quiet hours end',
    path: 'notifications.quietHours.end',
    help: 'Part of "Quiet hours": the time they end, as HH:MM.',
    words: 'notify notification quiet hours end time',
  },
  {
    section: 'models',
    title: 'Continue after a usage limit resets',
    path: 'fallback.autoResume',
    words: 'usage limit reached wait stop resume automatically reset',
    help: 'Part of "When a usage limit is reached". With defaultAutoFallback off: true waits for this model, false stops and lets the person decide. Set both together.',
  },
  {
    section: 'models',
    title: 'Favorite models',
    path: 'favoriteModels',
    words: 'star pin model picker top',
    help: 'A list of "provider:model" entries, shown first in the model picker. Send the whole new list.',
  },
  {
    section: 'providers',
    title: 'Models in the picker',
    path: 'visibleModels',
    words: 'show hide list models visible provider',
    help: 'For each provider, the model IDs shown in model pickers; a provider left out shows all of its models. Send the whole new value.',
  },
  {
    section: 'git',
    title: 'Default commit action',
    path: 'defaultCommitAction',
    help: 'What the commit dialog does first: commit only, commit and push, or commit and sync.',
    words: 'commit push sync dialog button default action',
    options: [
      { value: 'commit', label: 'Commit' },
      { value: 'push', label: 'Commit & Push' },
      { value: 'sync', label: 'Commit & Sync' },
    ],
  },
]

/**
 * Settings that are gone. A host ignores a value still stored
 * or sent for one, agents' settings tools say it is no longer a setting, and a link naming its row opens the page it
 * belonged with.
 */
const RETIRED_SETTINGS: readonly { path?: string; title: string; section: SettingsMenuId; note: string }[] = [
  {
    path: 'browserControl',
    title: 'Browser control',
    section: 'browser',
    note: 'Browser control is no longer a setting. Threads use Ramu’s browser the way their access mode says: at once in Full access, after the person approves a card in other modes.',
  },
  {
    path: 'includeTabContext',
    title: 'Include open tabs as context',
    section: 'threads',
    note: 'Open tabs are never attached to a message, so there is no setting. Add a file with @, Attach or drag and drop.',
  },
  {
    title: 'Let agents use this computer',
    section: 'computer',
    note: 'Computer use is no longer turned on in Settings. Threads use the computer the way their access mode says: at once in Full access, after the person approves a card in other modes.',
  },
]

/** The retired setting stored at `path`, if it is one. */
export const retiredSetting = (path: string) => RETIRED_SETTINGS.find((entry) => entry.path === path)

/** Retired settings whose title or path has every word of `query`, so an agent looking for one learns it is gone. */
export function findRetiredSettings(query: string) {
  const words = query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
  return words.length
    ? RETIRED_SETTINGS.filter((entry) =>
        words.every((word) => `${entry.title} ${entry.path ?? ''}`.toLowerCase().includes(word)),
      )
    : []
}

const FINDABLE = [...SETTINGS_CATALOG, ...AGENT_SETTINGS]
/** The row an agent may name by its setting. */
export const catalogEntryFor = (path: string) => FINDABLE.find((entry) => entry.path === path)

/**
 * The rows `query` finds, as Settings search ranks them (see `matchSettings`), with the settings only agents name.
 * English titles and help; a row's setting path finds it too.
 */
export function findSettingsEntries(query: string, pageLabel: (section: SettingsMenuId) => string, limit = 12) {
  const named = FINDABLE.find((entry) => entry.path === query.trim())
  const found = matchSettings(query, FINDABLE, (entry) => ({
    titles: [entry.title],
    words: `${settingsWords(entry.words, entry.options)} ${entry.path?.replace(/([a-z])([A-Z])/g, '$1 $2') ?? ''} ${entry.path ?? ''}`,
    ...(entry.help ? { help: [entry.help] } : {}),
    page: [pageLabel(entry.section)],
  })).map((match) => match.item)
  return (named ? [named, ...found.filter((entry) => entry !== named)] : found).slice(0, limit)
}

/**
 * The section a Settings link opens: the one its id names (or was folded into), unless `target` names a row that moved
 * to another section, such as a goal row a link still files under What Ramu can do.
 */
export function settingsLinkSection(id: string, target?: string): SettingsMenuId | undefined {
  const section = settingsSectionOf(id)
  if (!section || !target) return section
  const rows = [...FINDABLE, ...RETIRED_SETTINGS].filter((entry) => entry.title === target)
  return rows.length && !rows.some((entry) => entry.section === section) ? rows[0]!.section : section
}
