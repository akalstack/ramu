import type { SettingsMenuId } from './settingsMenu'
import { APP_AUTO_UPDATE } from './updates'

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
}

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
    title: 'Computer use',
    words:
      'computer screen display desktop control agent native app accessibility screen recording permission lock awake share phone',
  },
  {
    section: 'computer',
    title: 'Limit access to one app',
    words: 'computer use open computer use app scoped install calculator accessibility',
  },
  {
    section: 'computer',
    title: 'Let app drags use your real pointer',
    words: 'computer use drag pointer mouse window move select text',
  },
  {
    section: 'computer',
    title: 'Keep this computer awake',
    words: 'computer use sleep awake caffeinate screen lock',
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
    title: 'Agent browser',
    path: 'agentBrowser.agentBrowser',
    help: 'Applies on the selected execution host. Keep Ramu desktop open there. Helpers and other access modes need browser-only approval. Changes apply the next time the provider starts.',
    words: 'browser provider override profile temporary default sessions control',
  },
  { section: 'connectors', title: 'MCP servers', words: 'shared tools external service connection authentication' },
  {
    section: 'connectors',
    title: 'Services',
    words: 'connectors jira linear google microsoft gmail outlook calendar drive teams sign in service integration',
  },
  {
    section: 'chat-apps',
    title: 'Linked chat apps',
    words: 'telegram discord chat app bot channel allowlist owner can ask group reactions',
  },
  { section: 'skills', title: 'Skills', words: 'installed skills your own skill install preview copy archive' },
  {
    section: 'accounts',
    title: 'Ramu account',
    words: 'sign in backup restore recovery code github gist your hosts pair',
  },
  {
    section: 'identities',
    title: 'Identities',
    words: 'work personal client account git author email profile login company',
  },
  {
    section: 'about',
    title: 'Keep local crash reports',
    path: 'localCrashReports',
    help: 'Off by default. Keeps sanitized service errors and Electron crash dumps on this device, never uploaded. Restart Ramu to apply. Native dumps may hold process memory and are left out of copied diagnostics.',
    words: 'diagnostics privacy errors crash local export',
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
    title: 'Remove the 1.x copy',
    help: 'Kept when Ramu 2 converted this host’s threads and settings. Remove it once everything looks right.',
    words: 'ramu 1 v1 old version backup copy data migration convert delete disk space',
  },
  {
    section: 'git',
    title: 'Default workspace for new threads',
    path: 'defaultCheckoutMode',
    help: 'A new worktree gives each thread its own branch and files, so threads working at the same time never mix changes. Each draft can override this default.',
    words: 'checkout workspace worktree isolation default branch naming prefix',
  },
  {
    section: 'git',
    title: 'Worktree branch naming',
    path: 'worktreeBranchNaming',
    help: 'Generated names use the opening message. If generation fails, Ramu uses a default name.',
    words: 'semantic custom fixed naming generation',
  },
  {
    section: 'git',
    title: 'Branch naming instructions',
    path: 'worktreeBranchInstructions',
    help: 'Describe the complete branch name, including any ticket or team prefix.',
    words: 'ticket team custom branch',
  },
  {
    section: 'git',
    title: 'Project delivery',
    words: 'delivery finish line ship auto ship automatically merge main push archive worktree queue project',
    help: 'Each project sets how its threads end: where shipping stops, whether a finished thread ships by itself, pushing and archiving. Set it from the project’s Delivery… menu.',
  },
  { section: 'git', title: 'Branch prefix', path: 'worktreeBranchPrefix', words: 'worktree branch namespace naming' },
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
          words: 'app update github release download restart background service version',
        },
      ]
    : []),
  {
    section: 'workflows',
    title: 'Automatic goals',
    path: 'goals.mode',
    help: 'Let the agent set a goal for longer tasks. When off, start one with /goal. Applies when a thread starts or restarts.',
    words: 'goal auto manual off automatic completion continue unfinished',
  },
  {
    section: 'workflows',
    title: 'Maximum continuation turns',
    path: 'goals.maxTurns',
    help: "How many follow-up turns a goal may take on its own. Your messages and the first turn don't count.",
    words: 'goal max limit budget unlimited retry available quota reset',
  },
  { section: 'workflows', title: 'Custom turn limit', words: 'goal max number turns' },
  {
    section: 'workflows',
    title: 'Goals use each provider’s own /goal when it has one',
    path: 'goals.native',
    help: 'Codex, Claude Code and OpenCode then continue the work in their own loop. Ramu keeps the goal, its limits and its checks, and completes it only when they pass.',
    words: 'goal native provider own loop codex claude opencode continue driver',
  },
  {
    section: 'workflows',
    title: 'Codex’s own /goal',
    path: 'goals.providerOverrides.codex',
    help: 'Default follows the setting above; On or Off decides for this provider alone.',
    words: 'goal native provider own loop override codex',
  },
  {
    section: 'workflows',
    title: 'Claude Code’s own /goal',
    path: 'goals.providerOverrides.claude-code',
    help: 'Default follows the setting above; On or Off decides for this provider alone.',
    words: 'goal native provider own loop override claude code',
  },
  {
    section: 'workflows',
    title: 'OpenCode’s own /goal',
    path: 'goals.providerOverrides.opencode',
    help: 'Default follows the setting above; On or Off decides for this provider alone.',
    words: 'goal native provider own loop override opencode',
  },
  {
    section: 'workflows',
    title: 'Cursor’s own /goal',
    path: 'goals.providerOverrides.cursor',
    help: 'Off unless you turn it on here: its own goal loop is still unreliable.',
    words: 'goal native provider own loop override cursor',
  },
  {
    section: 'threads',
    title: 'Load tools on demand',
    path: 'intelligence.toolSearch',
    help: 'For providers without their own tool search (Antigravity and Cursor), keep optional Ramu tools out of the prompt until the agent needs them. Claude, Codex and OpenCode always do this themselves. Applies to new provider sessions.',
    words: 'tool search tokens deferred optional ramu',
  },
  {
    section: 'memory',
    title: 'Automatic learning',
    path: 'intelligence.learning',
    help: 'When a thread’s task is finished, save lasting notes and reusable skills. Uses model tokens when idle.',
    words: 'self improve skills consolidate review maintenance ask first',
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
    help: 'Threads agents start run only on the providers switched on here. A model an agent names from another provider is refused.',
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
    title: 'Switch providers',
    path: 'startedThreads.switchProviders',
    help: 'Whether a started thread may go to another allowed provider than the thread that starts it: when another has clearly more room before its reset, only when one is at its limit, or never.',
    words:
      'models for started threads balance providers usage tokens plan headroom limit reset spread switch move room never',
  },
  {
    section: 'models',
    title: 'Never move threads onto a paid login',
    path: 'neverPaidOverage',
    help: 'Balancing never moves a thread onto a provider whose login pays per token through an API key, so it spends only plan room. A thread already on such a login stays there.',
    words: 'paid overage api key money cost billing balance never',
  },
  {
    section: 'models',
    title: "Provider for a project's threads",
    path: 'projectProviders',
    help: 'Threads agents start in this project run only on this provider, whatever the others have left. Any provider lets Ramu pick by size and room.',
    words: 'models for started threads project provider only allowed preferred claude codex gemini',
  },
  {
    section: 'models',
    title: 'Background model',
    path: 'intelligence.maintenanceModel',
    help: 'Names threads, writes commit messages, pull requests, branch names, learning reviews and suggestions, and answers side questions. Same as thread uses that thread’s model and account.',
    words: 'maintenance model cheaper background helper title commit aside same as thread account',
  },
  {
    section: 'models',
    title: 'Upkeep model',
    path: 'intelligence.upkeepModel',
    help: 'Cleans up memories, reviews tools and drafts themes, outside any thread. Default model is your model set’s default step and its login.',
    words: 'memory cleanup summary maintenance theme tool review model account login default',
  },
  {
    section: 'memory',
    title: 'Reviews per day',
    path: 'intelligence.dailyReviews',
    help: 'Caps background reviews to limit token use.',
    words: 'maximum daily limit tokens learning',
  },
  {
    section: 'memory',
    title: 'Archive unused skills after',
    path: 'intelligence.archiveSkillDays',
    help: 'Only skills Ramu created are archived. Pinned skills are kept.',
    words: 'skill stale expire days',
  },
  {
    section: 'memory',
    title: 'Shared memory',
    path: 'memory.enabled',
    help: 'Agents on every provider read and save the same notes, including during threads. Learning also saves lasting lessons after threads. Applies when a thread starts or restarts.',
    words: 'memory remember recall learn preferences claude codex opencode providers',
  },
  {
    section: 'memory',
    title: 'Memory cleanup',
    path: 'memory.dream',
    help: 'Once a day, merge duplicates and archive unused notes. Notes you wrote are never changed. Uses model tokens. Anything archived can be restored.',
    words: 'memory consolidate merge duplicates stale contradictions cleanup self improve tokens',
  },
  {
    section: 'memory',
    title: 'Archive unused memories after',
    path: 'memory.staleAfterDays',
    help: 'Applies to project notes that were never used. Notes you wrote and essential memories are kept.',
    words: 'memory stale decay archive expire days',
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
    help: 'Hold notifications until quiet hours end. A reminder you set for a time inside them still arrives on time.',
    words: 'notify notification quiet hours night sleep do not disturb silence hold',
  },
  {
    section: 'notifications',
    title: 'Quiet hours start',
    path: 'notifications.quietHours.start',
    words: 'notify notification quiet hours night start time',
  },
  {
    section: 'notifications',
    title: 'Quiet hours end',
    path: 'notifications.quietHours.end',
    words: 'notify notification quiet hours morning end time',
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
    help: 'Only urgent notices reach you: a question, an approval, a failure, a live app that is down or a failing check. Everything else waits in Needs you.',
    words: 'notify notification quiet until needed urgent only important interrupt focus calm',
  },
  {
    section: 'notifications',
    title: 'Look for what went quiet',
    path: 'notifications.quietUntilNeeded.checkEveryHours',
    help: 'How often the host looks for pull requests, sent mail and threads that went quiet, and tells you about new ones.',
    words: 'gone quiet stalled follow up check how often interval hours pull request mail reply',
  },
  {
    section: 'notifications',
    title: 'Gone quiet after',
    path: 'notifications.quietUntilNeeded.afterDays',
    help: 'A pull request waiting on review or checks, or mail you sent without a reply, shows in Needs you after this many days. A thread waiting on you shows after a day.',
    words: 'gone quiet stalled days waiting review checks mail no reply follow up',
  },
  {
    section: 'notifications',
    title: 'Notify me about',
    path: 'notifications.muted',
    help: 'Each kind that is on sends you a notification. A kind you turn off still shows in Ramu, just silently.',
    words: 'notify notification mute muted silence dont tell me about this kinds',
  },
  {
    section: 'models',
    title: 'Look up model dates online',
    path: 'modelCatalogLookups',
    help: 'Once a day, this host reads public model lists (models.dev and LiteLLM) to tag new models and ones their provider is retiring or has deprecated. Nothing about you is sent. When off, Ramu tags older versions as legacy itself.',
    words: 'legacy new retire deprecated models.dev litellm catalog',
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
    help: 'Let the agent continue independent work while it waits for your answer or for an MCP connector call you approve. Applies when a thread starts or restarts.',
    words: 'async asynchronous optional blocking related grouped answers pending input approval connector',
  },
  {
    section: 'threads',
    title: 'Suggest next message',
    path: 'suggestNextMessage',
    help: 'After a turn, show a likely next message in the empty message box: Enter sends it, Tab edits it. Each one is a small extra request on your plan, made only for a thread you have open.',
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
    help: 'Past this, routine runs, goal continuations and threads an agent or a watcher starts on its own wait for room, and start by themselves in order; they also wait while memory is low or the processor stays busy. Threads you start always start; threads an agent starts because you just asked go first and wait only while memory is low. Chat app conversation threads do not count. Automatic follows this host’s memory.',
    words: 'parallel agents concurrency limit memory cpu busy queue waiting for room start now hang freeze',
  },
  {
    section: 'system',
    title: 'Heavy commands at once',
    path: 'heavyCommandsAtOnce',
    help: 'Installs, full test suites and builds that agents start take turns past this, so the host stays responsive; the rest wait for room and run by themselves in order, and Start now runs them at once. A single test file, a typecheck or a dev server never waits. Commands you run yourself never wait. Automatic is a quarter of this host’s processor cores.',
    words: 'heavy commands builds tests install queue waiting for room parallel cpu processor busy slow start now',
  },
  { section: 'system', title: 'Background service', words: 'daemon login startup' },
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
    title: 'Open Ramu on',
    help: 'Choose what Ramu shows when it starts. Saved on this device only.',
    words: 'start startup launch home landing page restore last screen',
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
    section: 'accounts',
    title: 'Provider logins',
    words: 'claude codex opencode cursor antigravity login sign in account api key subscription switch backup',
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
    title: 'Provider update notifications',
    path: 'providerUpdateChecks',
    help: 'Runs in the background, even while Ramu is closed.',
    words: 'latest version check updates automatic',
  },
  { section: 'models', title: 'Model sets', path: '$models', words: 'steps effort reasoning provider codex claude' },
  { section: 'models', title: 'Default set', words: 'model' },
  { section: 'models', title: 'Default step', words: 'model effort' },
  { section: 'models', title: 'Provider fallback', words: 'limit switch provider' },
  {
    section: 'agent-setup',
    title: 'Default access',
    path: 'defaultAccess',
    help: 'Starting access for new threads. Existing threads keep theirs.',
    words: 'permissions edits auto full',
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
  },
  {
    section: 'models',
    title: 'Fallback order',
    path: 'fallback.order',
    words: 'provider model effort chain list order',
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
    section: 'workflows',
    title: 'Advisor',
    path: 'advisor.enabled',
    help: 'Sends the thread transcript to the advisor model and uses model tokens. Applies when a thread starts or restarts.',
    words: 'advisor reviewer review second opinion stronger model consult claude opus gpt cross provider',
  },
  {
    section: 'workflows',
    title: 'Advisor model',
    path: 'advisor.step',
    words: 'advisor reviewer model effort provider',
  },

  {
    section: 'threads',
    title: 'Messages while working',
    path: 'busyMessageAction',
    help: 'Steer adds your message after the current tools finish. Queue waits for the whole turn. Cmd/Ctrl+Enter does the other one.',
    words: 'queue steer steering enter busy',
  },
  {
    section: 'threads',
    title: 'Include open tabs as context',
    path: 'includeTabContext',
    help: 'Send the active file or selection with each message, plus the paths of other open tabs. Unsaved edits are included.',
    words: 'files mention',
  },
  {
    section: 'threads',
    title: 'Delete archived threads after',
    path: 'cleanupArchivedDays',
    help: 'Their worktrees go too once everything in them is committed and pushed. Branches are kept.',
    words: 'cleanup retention history delete days',
  },
  {
    section: 'git',
    title: 'Style',
    path: 'commitStyle',
    help: 'How commit messages and pull request titles are worded.',
    words: 'commit message pull request title conventional repository custom generated',
  },
  {
    section: 'models',
    title: 'Writing model',
    path: 'commitModel',
    help: 'Writes commit messages and pull request titles and descriptions. Same as thread uses the thread’s model and account.',
    words: 'ai draft commit message pull request description default model effort same as thread account',
  },
  {
    section: 'models',
    title: 'Aside model',
    path: 'asideModel',
    help: 'Answers side questions about a thread. Same as thread uses the model chosen in that thread.',
    words: 'aside side question btw model thread follow fixed',
  },
  {
    section: 'models',
    title: 'Title model',
    path: 'titleModel',
    help: 'Names threads. Same as thread uses the thread’s model and account; choose another to keep titles off a busy login.',
    words: 'thread title name rename automatic ai model account login',
  },
  {
    section: 'threads',
    title: 'Name threads automatically',
    path: 'autoTitles',
    help: 'Gives each new thread a short title from its first exchange. Off keeps the first message as the title; Rename with AI still works.',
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
  { section: 'models', title: 'Default bar mode', path: '$models.defaultBarMode', words: 'model effort selection' },
  {
    section: 'git',
    title: 'Pull behavior',
    path: 'pullMode',
    help: 'How Pull and Sync combine local and remote commits. Tracked edits are stashed and restored for you.',
    words: 'rebase merge fast-forward sync',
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
    words: 'account signed in connect without a code ask me first view only trust',
  },
  { section: 'remote', title: 'Linked hosts', words: 'agents host pairing start threads on another host' },
  {
    section: 'remote',
    title: 'Hosts you use',
    words: 'remote server use another host switch host pair address link ssh alias connect to a host',
  },
  {
    section: 'accounts',
    title: 'Copy settings',
    words: 'export import transfer settings copy from another host file new machine move restore',
  },
  {
    section: 'workflows',
    title: 'Browser control',
    words: 'browser website web control grant allow agent open page sign in permission what ramu can do',
    path: 'browserControl',
    help: 'Threads can open and use websites in Ramu’s browser. Turn off so no thread uses the browser until you turn it back on.',
  },
  {
    section: 'workflows',
    title: 'What Ramu can do',
    words: 'grants permissions access computer browser connectors channels notifications allow turn on off set up',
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
    title: "Let agents answer their threads' questions",
    words: 'answer question orchestrator chat starter thread decide',
    path: 'threadsAnswerQuestions',
    help: "A thread's question goes first to the thread that started it, which answers what it can decide and leaves the rest for you. Approvals and what always asks still come to you.",
  },
  {
    section: 'threads',
    title: 'Threads per request without asking',
    words: 'budget request limit threads start ask many',
    path: 'threadsPerRequest',
    help: 'Agents start threads for one message of yours by themselves up to this many, then ask before starting more.',
  },
  {
    section: 'threads',
    title: 'Keep a helper ready',
    words: 'helper warm model @ start faster memory idle second opinion review',
    path: 'warmHelpers',
    help: 'Keeps one idle helper agent per provider started, so the next @model helper answers sooner. It uses a few hundred MB, and goes after 5 minutes unused or when this host runs low on memory.',
  },
  {
    section: 'threads',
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
    help: 'Let agents search earlier threads across providers. Turning this off keeps your history and same-thread recall. Applies when a thread starts or restarts.',
  },
]

/** Places search finds that are not Settings pages, such as the sidebar's Archived view. */
export const SETTINGS_VIEWS: { view: 'archived'; title: string; words: string; label: string }[] = [
  {
    view: 'archived',
    title: 'Archived threads',
    words: 'archived archive history restore unarchive delete sidebar',
    label: 'Sidebar',
  },
]

/** The catalog row that edits `path`, if Settings shows one. */
/**
 * Settings an agent can change that share a row or an editor with others in Settings, so people find them by that row.
 * Agents find them here, each on its own.
 */
export const AGENT_SETTINGS: SettingsCatalogEntry[] = [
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
  },
]

const FINDABLE = [...SETTINGS_CATALOG, ...AGENT_SETTINGS]
/** The row an agent may name by its setting. */
export const catalogEntryFor = (path: string) => FINDABLE.find((entry) => entry.path === path)

/**
 * Rows matching every word of `query` in their title, words, path or page name, best first: title matches count
 * double. English only, for agents; people search translated titles in Settings itself.
 */
export function findSettingsEntries(query: string, pageLabel: (section: SettingsMenuId) => string, limit = 12) {
  const words = query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
  if (!words.length) return []
  return FINDABLE.map((entry) => {
    const title = entry.title.toLowerCase()
    const haystack = `${title} ${entry.words ?? ''} ${entry.path ?? ''} ${pageLabel(entry.section)}`.toLowerCase()
    if (!words.every((word) => haystack.includes(word))) return null
    return { entry, score: words.filter((word) => title.includes(word)).length * 2 + (entry.path ? 1 : 0) }
  })
    .filter((hit): hit is NonNullable<typeof hit> => !!hit)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((hit) => hit.entry)
}
