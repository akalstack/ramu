/**
 * What people type into Settings search, and the row (by its English title) each should show first. Several titles mean
 * any of them answers it. `id` queries are typed with the app in Indonesian, so titles are searched translated.
 */
export interface SearchCase {
  query: string
  expect: string[]
  id?: true
}

const q = (query: string, ...expect: string[]): SearchCase => ({ query, expect })
const id = (query: string, ...expect: string[]): SearchCase => ({ query, expect, id: true })

const QUIET = ['Quiet hours', 'Quiet hours start', 'Quiet hours end']
const NOTICES = ['Notifications on this computer', 'Notifications on this phone', 'Notification sound', 'Reach me on']
const FONT_SIZES = ['Interface font size', 'Editor font size', 'Terminal font size']

export const SEARCH_CASES: SearchCase[] = [
  // Names, exact and partial
  q('language', 'Language'),
  q('grok build', 'Grok Build', 'Providers for started threads', 'Provider logins'),
  q('cursor', 'Grok Build', 'Providers for started threads', 'Provider logins'),
  q('quiet hours', 'Quiet hours'),
  q('autonomy', 'Autonomy'),
  q('lang', 'Language'),
  q('notif', 'Provider update notifications', ...NOTICES, ...QUIET),
  q('workt', 'Default workspace for new threads', 'Remove finished worktrees after'),
  q('auto up', 'Auto-update Ramu', 'Automatic updates'),
  q('autoupdate', 'Auto-update Ramu'),
  q('font', 'Interface font', ...FONT_SIZES),
  q('git', 'GitHub', 'GitLab', 'Automatic pull', 'Default workspace for new threads', 'Hosting accounts'),
  // Word order
  q('size font terminal', 'Terminal font size'),
  q('hours quiet', ...QUIET),
  q('threads archived delete', 'Delete archived threads after'),
  q('model advisor', 'Advisor model'),
  // Everyday words for what a setting does
  q('dark mode', 'Theme', 'Primary color'),
  q('colour', 'Primary color'),
  q('change app color', 'Primary color'),
  q('bigger text', ...FONT_SIZES),
  q('turn off animations', 'Reduce motion'),
  q('do not disturb', ...QUIET),
  q('mute at night', ...QUIET),
  q('microphone', 'Voice input'),
  q('speech to text', 'Voice input'),
  q('my name', 'Preferred nickname'),
  q('log out', 'Ramu account'),
  q('add account', 'Provider logins', 'Ramu account', 'Hosting accounts'),
  q('api key', 'Environment variables', 'Provider logins'),
  q('free up disk space', 'Clean up now'),
  q('stop asking for permission', 'Default access', 'Autonomy'),
  q('full access', 'Default access'),
  q('co-authored-by', 'Remove agent credits'),
  q('fix failing tests automatically', 'Fix checks until green'),
  q('start on boot', 'Start at login'),
  q('pair phone', 'Connect a device'),
  q('use from my phone', 'Connect a device', 'Reachable from'),
  q('rate limit', 'When a usage limit is reached', 'Provider fallback', 'When to switch'),
  q('send anonymous data', 'Share anonymous usage to help improve Ramu'),
  q('telemetry', 'Share anonymous usage to help improve Ramu'),
  q('keep computer running when away', 'Keep working while I’m away'),
  q('shortcuts', 'Keyboard shortcuts'),
  q('hotkeys', 'Keyboard shortcuts'),
  q('uninstall old data', 'Data from an earlier Ramu beta'),
  q('price in rupiah', 'Currency'),
  q('hide tool output', 'Show tool calls in projects', 'Show tool calls in threads'),
  q('transfer settings to new computer', 'Copy settings'),
  q('remember things', 'Shared memory', 'Recall past conversations'),
  q('light theme', 'Theme'),
  q('search engine', 'Search engine'),
  q('address bar google', 'Search engine'),
  q('dock icon', 'Bounce the Dock icon when Ramu needs you'),
  q('mute sound', 'Notification sound'),
  q('finished notification', 'Finished work'),
  q('approval notification', 'Approvals'),
  // Typos
  q('lanugage', 'Language'),
  q('notifcations', ...NOTICES, ...QUIET),
  q('quite hours', 'Quiet hours'),
  q('advisr', 'Advisor', 'Advisor model'),
  q('terminl font', 'Terminal font size'),
  q('defualt access', 'Default access'),
  q('langauge', 'Language'),
  q('enviroment variables', 'Environment variables'),
  q('shortcust', 'Keyboard shortcuts'),
  q('curency', 'Currency'),
  q('autonmy', 'Autonomy'),
  // Indonesian words, typed with the app in English
  q('bahasa', 'Language'),
  q('warna', 'Primary color'),
  q('tema', 'Theme', 'Primary color'),
  q('notifikasi', ...NOTICES, ...QUIET),
  q('ukuran huruf', ...FONT_SIZES),
  q('suara', 'Voice input'),
  q('hapus thread', 'Delete archived threads after', 'Archived projects and threads'),
  q('mata uang', 'Currency'),
  q('nama panggilan', 'Preferred nickname'),
  // The app in Indonesian
  id('bahasa', 'Language'),
  id('warna utama', 'Primary color'),
  id('jam tenang', ...QUIET),
  id('ukuran font terminal', 'Terminal font size'),
  id('akses bawaan', 'Default access'),
  id('pintasan', 'Keyboard shortcuts'),
  id('mata uang', 'Currency'),
  id('notifikasi', ...NOTICES, ...QUIET),
  id('panggilan', 'Preferred nickname'),
  // Page names
  q('notifications', ...NOTICES, ...QUIET),
  q('appearance', 'Language', 'Primary color', 'Theme', 'Interface font', 'Preferred nickname'),
  q('test devices', 'Let threads use test devices'),
  q('permissions', 'Default access', 'Autonomy'),
  q('memory', 'Shared memory', 'Memory cleanup'),
  q('browser', 'Agent browser', 'Open clicked links in'),
  // Written after the matcher, to check it on words it was not built around
  q('screen lock', 'Keep working while the screen is locked'),
  q('drag with mouse', 'Let app drags use your real pointer'),
  q('iphone simulator', 'iPhone or iPad', 'Let threads use test devices', 'Slim iOS Simulators'),
  q('how many agents at once', 'Agents running at once'),
  q('too many builds', 'Heavy commands at once'),
  q('delete branches', 'Delete merged branches'),
  q('old screenshots', 'Delete old screenshots and recordings after'),
  q('next message suggestion', 'Suggest next message'),
  q('queue messages', 'Messages while working'),
  q('markdown preview', 'Default Markdown view'),
  q('zoom', 'Interface font size'),
  q('crash logs', 'Keep local crash reports', 'Copy sanitized diagnostics'),
  q('version', 'About Ramu', 'Check app updates'),
  q('feedback', 'Report a problem'),
  q('discord bot', 'Linked chat apps'),
  q('jira', 'Services'),
  q('gmail', 'Services'),
  q('branch name', 'How new branches are named', 'Branch prefix', 'Your naming rule'),
  q('pr review', 'Review before pull requests', 'Review model'),
  q('recovery code', 'Ramu account'),
  q('vpn', 'Reachable from', 'Network'),
  q('worktre cleanup', 'Remove finished worktrees after'),
  q('jam tenang', ...QUIET),
  q('ukuran teks', ...FONT_SIZES),
  q('update otomatis', 'Auto-update Ramu', 'Check app updates', 'Install updates automatically'),
  q('privacy', 'Share anonymous usage to help improve Ramu', 'Show account names', 'Keep local crash reports'),
  q('cheaper model', 'Background model', 'Upkeep model', 'Models Ramu may pick', 'Small tasks: renames, docs, lookups'),
]

/** Queries no setting answers: search says nothing matched rather than guessing. */
export const NOTHING_CASES = ['zzzz', 'banana', 'qwxv', 'weather forecast', 'pizza']
