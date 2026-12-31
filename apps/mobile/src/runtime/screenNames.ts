import { clipText } from '@ramu/shared/text'
import type { Strings } from '../i18n'

/** A route as the navigators hold it. A route with its own navigator (the tabs) carries that one's state. */
export type NavigationRoute = {
  key?: string
  name?: string
  params?: object
  state?: NavigationNode
}
export type NavigationNode = { index?: number; routes: readonly NavigationRoute[] }

/** Each mounted screen's title by route key, written by its header, so a back menu can name the screens it returns to. */
export const screenTitles = new Map<string, string>()

/** Remembers what a screen's header calls it; with nothing to call it yet, its kind's name stands in. */
export function keepScreenTitle(key: string, title: string): void {
  if (title.trim()) screenTitles.set(key, title)
  else screenTitles.delete(key)
}

/**
 * What each screen is called in the back menus until its header gives it a title: while it loads, when what it showed is
 * gone, and when it draws its own bar. Every route is here (test/screenNames.test.mjs reads them off the disk), so a new
 * screen cannot be left without a name. `t:` names a string of src/i18n.ts, any other is the English in the catalog.
 */
export const SCREEN_KINDS: Record<string, string> = {
  index: 'Work',
  '(tabs)': 'Work',
  '(tabs)/work': 'Work',
  '(tabs)/needs-you': 't:needsYouTab',
  '(tabs)/pulls': 'Pull requests',
  '(tabs)/issues': 'Issues',
  '(tabs)/more': 'More',
  '(tabs)/more/docs': 'Artifacts',
  '(tabs)/more/pulls': 'Pull requests',
  '(tabs)/more/routines': 'Routines',
  '(tabs)/more/settings': 'Settings',
  activity: 'Ongoing work',
  archived: 'Archived',
  arrange: 'Arrange',
  'artifact/[computer]/[id]': 'Artifact',
  'chat-app': 'Chat app',
  'chat-context': 'Project context',
  'chat-group': 'Group',
  'chat-person': 'Person',
  'chat/[id]': 'Thread',
  'chat/[id]/agent': 'Agent',
  'chat/[id]/aside': 'Side questions',
  'chat/[id]/changes': 'Changes',
  'chat/[id]/conflict': 'Conflict',
  'chat/[id]/file': 'File',
  'chat/[id]/pull-request': 'Pull request',
  'chat/[id]/pull-requests': 'Pull requests',
  'chat/[id]/revision': 'Commit',
  'chat/[id]/scm': 'Source Control',
  'chat/[id]/terminal': 'Terminal',
  'chat/[id]/threads': 'Threads',
  'chat/[id]/work': 'Work',
  customize: 'Customize',
  devices: 'Devices',
  explorer: 'Explorer',
  file: 'File',
  'first-run': 'Getting started',
  folders: 'Clone a repository',
  'host-files': 'Files',
  instructions: 'Project instructions',
  issue: 'Issue',
  memory: 'Memory',
  new: 'New thread',
  'new-chat': 'New project',
  pair: 't:pair',
  problems: 'Problems',
  'project-group': 'Move to group',
  'project-settings': 'Repository settings',
  'tidy-up': 'Tidy up projects',
  'pull-request': 'Pull request',
  report: 'Report a problem',
  resources: 'Resources',
  'routine-edit': 'Routine',
  'routines/[id]': 'Routine',
  scratchpad: 'Scratchpad',
  search: 'Search',
  settings: 'Settings',
  'settings/[section]': 'Settings',
  terminal: 'Terminal',
  'topic/[key]': 'Threads',
  usage: 'Usage',
  welcome: 'Getting started',
}

/** The words a name is built from: the app's language, and the threads and hosts the phone knows. */
export type NameWords = {
  t: Strings
  say(text: string): string
  store?: {
    chats: readonly { id: string; title: string; computerId: string; projectId: string }[]
    computers: readonly { id: string; name: string }[]
    projects: readonly { id: string; name: string }[]
  }
}

/** One route's path as the files name it, without a trailing `index`. */
const pathOf = (route: NavigationRoute, parent: string) =>
  [parent, route.name?.replace(/(^|\/)index$/, '')].filter(Boolean).join('/') || 'index'

/** A thread's lists and tools, whose own titles say nothing about whose they are, so their names always do. */
const OF_THREAD = new Set(['aside', 'changes', 'pull-requests', 'scm', 'terminal', 'threads', 'work'])

/** The screen showing in a route, however many navigators deep, and its whole path. */
function showing(route: NavigationRoute, parent = ''): { route: NavigationRoute; path: string } {
  const path = pathOf(route, parent)
  const inner = route.state?.routes[route.state.index ?? route.state.routes.length - 1]
  return inner ? showing(inner, path) : { route, path }
}

const NAME = 40
const PART = 28

/** Shortened at the end, so a long title still starts as it reads on its screen. */
const cut = (text: string, max: number) => (text.length > max ? `${clipText(text, max - 1).trimEnd()}…` : text)

const paramsOf = (route: NavigationRoute) => (route.params ?? {}) as Record<string, unknown>
const textParam = (params: Record<string, unknown>, ...names: string[]) =>
  names.map((name) => params[name]).find((value): value is string => typeof value === 'string' && !!value)

/** What a screen is called, never empty, and what tells it from another that reads the same, best first. */
function describe(route: NavigationRoute, words: NameWords, titles: ReadonlyMap<string, string>) {
  const { route: shown, path } = showing(route)
  const kind = SCREEN_KINDS[path] ?? 'Ramu'
  const kindName = kind.startsWith('t:') ? words.t[kind.slice(2) as 'pair'] : words.say(kind)
  // A tab is named by its tab, whatever its page's bar says just then (picking threads puts a count there).
  const tab = path.startsWith('(tabs)') && path.split('/').length < 3
  const params = paramsOf(shown)
  const { chats = [], computers = [], projects = [] } = words.store ?? {}
  const thread = path.startsWith('chat/[id]') ? chats.find((chat) => chat.id === params.id) : undefined
  const isThread = path === 'chat/[id]'
  const title = (tab || shown.key === undefined ? undefined : titles.get(shown.key)) ?? (isThread && thread?.title)
  const name = title || kindName
  const filePath = textParam(params, 'path')
  const folder = filePath?.split('/').slice(-2, -1)[0]
  const host = textParam(params, 'computer', 'host') ?? thread?.computerId
  const parts = [
    // A thread is told apart by its repository; every other screen of a thread by the thread.
    isThread ? projects.find((project) => project.id === thread?.projectId)?.name : thread?.title,
    folder,
    computers.find((computer) => computer.id === host)?.name,
  ].filter((part): part is string => !!part && part !== name)
  const own = !!thread && OF_THREAD.has(path.slice('chat/[id]/'.length)) && parts[0] === thread.title
  return { name: name.trim(), parts, own }
}

const joined = (name: string, part?: string) => (part ? `${cut(name, PART)} · ${cut(part, PART)}` : cut(name, NAME))

/** The name of every screen up to `last`, in order, each told apart from the ones before it where it can be. */
function names(state: NavigationNode, last: number, words: NameWords, titles: ReadonlyMap<string, string>): string[] {
  const taken: string[] = []
  for (const route of state.routes.slice(0, last + 1)) {
    const { name, parts, own } = describe(route, words, titles)
    const plain = joined(name, own ? parts[0] : undefined)
    const other = taken.includes(plain) ? parts.map((part) => joined(name, part)) : []
    taken.push(other.find((label) => !taken.includes(label)) ?? plain)
  }
  return taken
}

/** What the back menus call the screen `key`, or nothing when it is not in this stack. */
export function screenName(
  state: NavigationNode,
  key: string,
  words: NameWords,
  titles: ReadonlyMap<string, string> = screenTitles,
): string | undefined {
  const at = state.routes.findIndex((route) => route.key === key)
  return at < 0 ? undefined : names(state, at, words, titles)[at]
}

/** What the screen under `key` is called, which is what iOS lists for it in the menu held open on Back. */
export function previousScreenName(
  state: NavigationNode,
  key: string,
  words: NameWords,
  titles: ReadonlyMap<string, string> = screenTitles,
): string | undefined {
  const at = state.routes.findIndex((route) => route.key === key)
  return at < 1 ? undefined : names(state, at - 1, words, titles)[at - 1]
}

/**
 * The screens Back can return to in one step, nearest first, as the iOS back button's long-press menu lists them.
 * `count` is how many screens to close to reach each one.
 */
export function backHistory(
  state: NavigationNode,
  words: NameWords,
  titles: ReadonlyMap<string, string> = screenTitles,
): { label: string; count: number }[] {
  const current = state.index ?? state.routes.length - 1
  return names(state, current - 1, words, titles)
    .map((label, index) => ({ label, count: current - index }))
    .reverse()
}

const THREAD = 'chat/[id]/index'
/** Parameters the app gave a screen; the router's own and the ones left undefined say nothing about the place. */
const given = (params: object | undefined) =>
  Object.entries(params ?? {}).filter(([name, value]) => value !== undefined && !name.startsWith('__'))
const holds = (params: object | undefined, wanted: [string, unknown][]) => {
  const held = new Map(given(params))
  return wanted.every(([name, value]) => String(held.get(name)) === String(value))
}

/**
 * What opening a screen on top of `current` does: `stay` when it is the screen already showing (a second tap before the
 * first one's screen came up, a link to the thread it is in), so Back never leads to a copy of the same place.
 * `replace` when it is the thread showing, opened for something in it (its details, a viewer), which a thread does as it
 * comes up.
 */
export function openingOver(
  current: NavigationRoute | undefined,
  next: { name: string; params?: object },
): 'stay' | 'replace' | 'open' {
  // The tabs' own navigators decide what a screen inside them does.
  if (!current || current.name !== next.name || current.state) return 'open'
  const wanted = given(next.params)
  if (next.name === THREAD) {
    const id = wanted.find(([name]) => name === 'id')
    if (!id || !holds(current.params, [id])) return 'open'
    return holds(current.params, wanted) ? 'stay' : 'replace'
  }
  return wanted.length === given(current.params).length && holds(current.params, wanted) ? 'stay' : 'open'
}
