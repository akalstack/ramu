// Pure workspace rules shared by every host's store: contexts, view identity and order, and how a chat's own views
// combine with its workspace's shared ones. No React and no bridge, so the store's logic can be tested.
import { AUTO_PROJECT, NO_PROJECT, isGlobalPage } from '@ramu/shared/types'
import type { RepositoryBinding, Task, TaskUiState, ViewDescriptor, WorkspaceUiState } from '@ramu/shared/types'
import { fuzzy } from '@ramu/shared/fuzzy'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { rankTop } from '../palette/sources'
import { isConversation } from '@ramu/shared/chat/conversations'
import { newerTaskSnapshot } from '@ramu/shared/chat/threadStatus'
import { sameValue } from '../lib/shareValues'
import { terminalGroups } from '@ramu/shared/workspace/terminalGroups'

export type ViewInput = ViewDescriptor extends infer V ? (V extends ViewDescriptor ? Omit<V, 'id'> : never) : never

/** The newest read a kept task stands for, which its own `snapshotAt` no longer says once a later equal read kept it. */
const readAt = new WeakMap<Task, number>()

/**
 * Whether two reads of a thread show the same, whenever each was read and however far its transcript was. What it runs on
 * counts, since cards name it.
 */
function sameRead(held: Task, incoming: Task): boolean {
  const { snapshotAt: _held, mainSession: heldSession, ...left } = held
  const { snapshotAt: _incoming, mainSession: incomingSession, ...right } = incoming
  return sameValue(left, right) && sameValue(heldSession?.settings, incomingSession?.settings)
}

/**
 * The host's newest list of threads over the one held. A late read never replaces a thread with an older snapshot of
 * itself, and a thread that reads the same keeps the object already held, so its row in the sidebar is not drawn again
 * on every refresh; with nothing changed the held list itself comes back.
 */
export function keepNewerTasks(current: Task[], incoming: Task[]): Task[] {
  const known = new Map(current.map((task) => [task.id, task]))
  const next = incoming.map((task) => {
    const held = known.get(task.id)
    if (!held) return task
    const heldAt = readAt.get(held) ?? held.snapshotAt
    if (newerTaskSnapshot<Pick<Task, 'snapshotAt'>>({ snapshotAt: heldAt }, task) !== task) return held
    if (!sameRead(held, task)) return task
    if (task.snapshotAt !== undefined) readAt.set(held, task.snapshotAt)
    return held
  })
  return next.length === current.length && next.every((task, index) => task === current[index]) ? current : next
}

/** Previewable views can reuse a tab when opened for browsing. */
export function isPreviewable(
  v: ViewInput | ViewDescriptor,
): v is Extract<ViewInput | ViewDescriptor, { kind: 'file' | 'diff' | 'git' }> {
  return v.kind === 'file' || v.kind === 'diff' || v.kind === 'git'
}

export function viewKey(v: ViewInput | ViewDescriptor): string {
  switch (v.kind) {
    case 'file':
      return v.taskId ? `file:${v.taskId}:${v.repoId}:${v.path}` : `file:${v.repoId}:${v.path}`
    case 'diff':
      return `diff:${v.taskId ? `${v.taskId}:` : ''}${v.repoId}:${v.path}:${v.oid ?? v.staged}${v.stash ? ':stash' : ''}`
    case 'git':
      return `git:${v.taskId ? `${v.taskId}:` : ''}${v.repoId}:${v.oid ?? 'upstream'}`
    case 'review':
      return `review:${v.taskId}`
    case 'checkout':
      return `checkout:${v.taskId}`
    case 'conflict':
      return `conflict:${v.taskId ? `${v.taskId}:` : ''}${v.repoId}:${v.path}`
    case 'pull-request':
      return v.taskId ? `pull-request:${v.taskId}:${v.repoId}:${v.url}` : `pull-request:${v.repoId}:${v.url}`
    case 'artifact':
      return `artifact:${v.artifactId}`
    case 'routine':
      return `routine:${v.routineId}`
    case 'agent':
      return `agent:${v.sessionId}`
    case 'browser':
      // Several tabs are allowed, like terminals.
      return `browser:${crypto.randomUUID()}`
    case 'explorer':
    case 'scm':
    case 'sources':
    case 'threads':
    case 'start':
    case 'pulls':
    case 'outputs':
    case 'routines':
      // One of each per workspace.
      return v.kind
    case 'screen':
      // One computer tab and one test device tab, which show the thread on screen's own.
      return `screen:${v.screen}`
    case 'aside':
      // One per conversation.
      return `aside:${v.sessionId}`
    case 'agents':
      // One shared Agents tab per conversation; an agent opened in its own tab gets one per agent.
      return v.dedicated && v.agentId && v.agentId !== '*'
        ? `agents:${v.sessionId}:${v.agentId}`
        : `agents:${v.sessionId}`
    case 'command':
      // One command output tab per conversation.
      return `command:${v.sessionId}`
    case 'terminal':
      // Several terminals per repository are allowed.
      return `terminal:${crypto.randomUUID()}`
  }
}

/** A chat's Threads tab, which every chat has: added as its tabs are read and never saved among them. */
export const THREADS_VIEW = { kind: 'threads', id: 'threads' } as const satisfies ViewDescriptor

/** The panel's list of what it can open, there while it has no tab. It is never on the strip, and never saved. */
export const START_VIEW = { kind: 'start', id: 'start' } as const satisfies ViewDescriptor

/** The tabs a chat shows by itself, after Threads, once they have something. Opened, one is a saved tab like the rest. */
export const CONTENT_VIEWS = ['pulls', 'outputs', 'routines'] as const
export type ContentView = (typeof CONTENT_VIEWS)[number]
export const isContentView = (kind: string): kind is ContentView => (CONTENT_VIEWS as readonly string[]).includes(kind)

/** The tabs drawn from a repository's checkout, which wait until it is set up. Every other kind opens without one. */
const CHECKOUT_VIEWS: ReadonlySet<ViewDescriptor['kind']> = new Set(['file', 'diff', 'git', 'conflict', 'pull-request'])
export const needsCheckout = (kind: ViewDescriptor['kind']): boolean => CHECKOUT_VIEWS.has(kind)

/** A chat's strip: Threads, then its contents that hold something or are open, then the other tabs in opening order. */
export function chatTabs(tabs: readonly ViewDescriptor[], filled: ReadonlySet<ContentView>): ViewDescriptor[] {
  return [
    ...tabs.filter((view) => view.kind === 'threads'),
    ...CONTENT_VIEWS.flatMap((kind): ViewDescriptor[] => {
      const open = tabs.find((view) => view.kind === kind)
      return open ? [open] : filled.has(kind) ? [{ kind, id: kind }] : []
    }),
    ...tabs.filter((view) => view.kind !== 'threads' && !isContentView(view.kind)),
  ]
}

/** Stable view order: conversations first, followed by the other views in opening order. */
export function tabOrder(views: ViewDescriptor[]): ViewDescriptor[] {
  return [...views.filter((v) => v.kind === 'agent'), ...views.filter((v) => v.kind !== 'agent')]
}

/**
 * The tab already showing this conversation. Opening one checks the views as they were drawn, so two opens before
 * the next draw both miss it; asked again as the view is added, the second open shows the first one's tab.
 */
export function openChat(views: readonly ViewDescriptor[], view: ViewDescriptor): ViewDescriptor | undefined {
  return view.kind === 'agent'
    ? views.find((entry) => entry.kind === 'agent' && entry.sessionId === view.sessionId)
    : undefined
}

/**
 * One tab per conversation. Two tabs of one conversation each keep where the reader left it, and the hidden one,
 * never scrolled, put its stale place back on top of the real one: the chat reopened high up or at its top.
 */
export function withoutDuplicateChats(state: TaskUiState): TaskUiState {
  const kept = new Map<string, string>()
  const replaced = new Map<string, string>()
  for (const view of state.views) {
    if (view.kind !== 'agent') continue
    const first = kept.get(view.sessionId)
    if (first) replaced.set(view.id, first)
    else kept.set(view.sessionId, view.id)
  }
  if (!replaced.size) return state
  const to = (id: string | null | undefined) => (id && replaced.get(id)) ?? id
  return {
    ...state,
    views: state.views.filter((view) => !replaced.has(view.id)),
    activeViewId: to(state.activeViewId) ?? null,
    activeAgentViewId: to(state.activeAgentViewId),
  }
}

/**
 * The tab active before opening `next`, so closing an Agents or Command tab returns to what was there before.
 * When the tab is already active, its saved return target stays unchanged.
 */
export function nextReturnViewId(
  state: TaskUiState,
  next: ViewDescriptor,
  existing: ViewDescriptor | undefined,
): string | null | undefined {
  if (next.kind !== 'agents' && next.kind !== 'command') return undefined
  if (existing && (existing.kind === 'agents' || existing.kind === 'command') && state.activeViewId === existing.id) {
    return existing.returnViewId
  }
  return state.activeViewId === THREADS_VIEW.id || state.views.some((view) => view.id === state.activeViewId)
    ? state.activeViewId
    : null
}

/**
 * The active tab after closing `closedIds`: for an active Agents or Command tab, returns to the tab that was active
 * before it opened (or closes the panel if none was), falling back to the adjacent tab if that one is gone.
 */
export function activeViewAfterClose(state: TaskUiState, closedIds: ReadonlySet<string>): string | null {
  if (!closedIds.has(state.activeViewId ?? '')) return state.activeViewId
  const ordered = tabOrder(state.views)
  const index = ordered.findIndex((view) => view.id === state.activeViewId)
  const closing = ordered[index]
  const remaining = tabOrder(state.views.filter((view) => !closedIds.has(view.id)))
  if (closing && (closing.kind === 'agents' || closing.kind === 'command') && closing.returnViewId !== undefined) {
    if (closing.returnViewId === null || closing.returnViewId === THREADS_VIEW.id) return closing.returnViewId
    if (remaining.some((view) => view.id === closing.returnViewId)) return closing.returnViewId
  }
  return remaining[Math.max(0, Math.min(index, remaining.length - 1))]?.id ?? null
}

/**
 * The active tab is the main content; the last focused conversation is the one docked beside it. A terminal is a tab
 * like any other, and also the pane its split group focuses.
 */
export function focus(s: TaskUiState, v: ViewDescriptor): TaskUiState {
  if (v.kind === 'terminal') return { ...s, activeViewId: v.id, activeTerminalId: v.id }
  return { ...s, activeViewId: v.id, activeAgentViewId: v.kind === 'agent' ? v.id : s.activeAgentViewId }
}

/** A context is a task id, or "project:<id>" for a project's own workspace view. */
export const projectCtx = (projectId: string) => `project:${projectId}`
export const worktreeCtx = (id: string) => `worktree:${id}`
export const isWorktreeCtx = (ctx: string) => ctx.startsWith('worktree:')
export const isProjectCtx = (ctx: string) => ctx.startsWith('project:')
export const isWorkspaceCtx = (ctx: string) => isProjectCtx(ctx) || isWorktreeCtx(ctx)

/**
 * Selecting workspace content moves to the Threads section while preserving workspace tools and open tabs, wherever it
 * was selected from.
 */
export function activateWorkspaceContext(ui: WorkspaceUiState, context: string): WorkspaceUiState {
  return { ...ui, activeTaskId: context, sidebar: isGlobalPage(ui.sidebar) ? 'projects' : ui.sidebar }
}

/** Threads keeps a workspace tool that was open (Explorer, Search, Source Control); any other section opens its list. */
/**
 * The section a saved layout opens on. A layout saved on Ramu's chat, which threads replaced, opens on Threads with the
 * thread that was open.
 */
export const savedSidebar = (sidebar: WorkspaceUiState['sidebar']): WorkspaceUiState['sidebar'] =>
  (sidebar as string) === 'ramu' ? 'projects' : sidebar

export const startsInThreads = (sidebar: WorkspaceUiState['sidebar']): WorkspaceUiState['sidebar'] =>
  sidebar === 'explorer' || sidebar === 'search' || sidebar === 'scm' ? sidebar : 'projects'

/**
 * What the start screen composes when it starts a chat with Ramu rather than a thread: the chat is made on the host only
 * once its first message is sent, so an unsent one leaves nothing behind.
 */
export const NEW_CHAT = 'new-chat'

/** Asks the window for a new chat, from places that do not know which host one starts on, such as `/new` in a chat. */
export const NEW_CHAT_EVENT = 'ramu:new-chat'

/** No project, Auto and a new chat have no project pane to open, so their drafts stay on the start screen. */
export function composesOnHome(destination: string): boolean {
  return destination === NO_PROJECT || destination === AUTO_PROJECT || destination === NEW_CHAT
}

export type WorkspaceTool = 'explorer' | 'search' | 'scm'

export const workspaceToolOf = (sidebar: string): WorkspaceTool | null =>
  sidebar === 'explorer' || sidebar === 'search' || sidebar === 'scm' ? sidebar : null

/** What the panel shows as changes: a diff, the thread's review, a commit or comparison, or conflicts. */
export const isChangesView = (view: ViewDescriptor | undefined | null) =>
  !!view && ['diff', 'review', 'checkout', 'git', 'conflict'].includes(view.kind)

/**
 * The tabs of the workspace panel, in order: every view but conversations, with a split terminal group as one tab (its
 * first terminal), since the group's panes show together.
 */
export function panelTabs(state: TaskUiState): ViewDescriptor[] {
  const grouped = new Set(terminalGroups(state).flatMap((group) => group.terminalIds.slice(1)))
  const tabs = state.views.filter((view) => view.kind !== 'agent' && view.kind !== 'start' && !grouped.has(view.id))
  const pinned = (state.pinnedViewIds ?? []).flatMap((id) => tabs.find((view) => view.id === id) ?? [])
  return pinned.length ? [...pinned, ...tabs.filter((view) => !pinned.includes(view))] : tabs
}

/** What stays useful as a tab of its own; the panel's own tools and lists have their places already. */
const PINNABLE: ReadonlySet<ViewDescriptor['kind']> = new Set([
  'pull-request',
  'artifact',
  'file',
  'routine',
  'terminal',
  'browser',
])
export const canPin = (kind: ViewDescriptor['kind']): boolean => PINNABLE.has(kind)
export const isPinned = (state: Pick<TaskUiState, 'pinnedViewIds'> | undefined, viewId: string): boolean =>
  !!state?.pinnedViewIds?.includes(viewId)

/** The tab that shows `view` already, for all but the kinds of which there can be several. */
export const tabOf = (state: Pick<TaskUiState, 'views'> | undefined, view: ViewInput): ViewDescriptor | undefined => {
  const key = viewKey(view)
  return state?.views.find((entry) => viewKey(entry) === key)
}

/** Pins `view`, adding its tab under `id` where there is none; the tab shown stays shown. */
export function withPinnedView(state: TaskUiState, view: ViewInput, id: string): TaskUiState {
  const held = tabOf(state, view)
  const tab = { ...(held ?? { ...view, id }) } as ViewDescriptor
  // A preview tab would be replaced by the next file.
  if (isPreviewable(tab) && tab.preview) tab.preview = false
  return withPin(
    { ...state, views: held ? state.views.map((entry) => (entry === held ? tab : entry)) : [...state.views, tab] },
    tab.id,
    true,
  )
}

export function withPin(state: TaskUiState, viewId: string, pinned: boolean): TaskUiState {
  if (isPinned(state, viewId) === pinned) return state
  const others = (state.pinnedViewIds ?? []).filter((id) => id !== viewId)
  return {
    ...state,
    pinnedViewIds: pinned ? [...others, viewId] : others,
    views: state.views.map((view) =>
      pinned && view.id === viewId && isPreviewable(view) && view.preview ? { ...view, preview: false } : view,
    ),
  }
}

/** The pins once `closed` are gone; a split terminal's goes on to its next pane. */
export function pinsAfterClose(state: TaskUiState, closed: ReadonlySet<string>): string[] | undefined {
  return state.pinnedViewIds?.flatMap((id) => {
    if (!closed.has(id)) return [id]
    const group = terminalGroups(state).find((entry) => entry.terminalIds[0] === id)
    return group?.terminalIds.find((pane) => !closed.has(pane)) ?? []
  })
}

/** Moves a tab before or after another one; a pinned one only among the pinned. */
export function withMovedView(state: TaskUiState, viewId: string, targetId: string, after: boolean): TaskUiState {
  const pinned = isPinned(state, viewId)
  if (viewId === targetId || pinned !== isPinned(state, targetId)) return state
  const placed = <T>(all: readonly T[], idOf: (entry: T) => string): T[] | null => {
    const moving = all.find((entry) => idOf(entry) === viewId)
    const rest = all.filter((entry) => entry !== moving)
    const at = rest.findIndex((entry) => idOf(entry) === targetId)
    if (!moving || at < 0) return null
    rest.splice(at + (after ? 1 : 0), 0, moving)
    return rest
  }
  if (pinned) {
    const pinnedViewIds = placed(state.pinnedViewIds!, (id) => id)
    return pinnedViewIds ? { ...state, pinnedViewIds } : state
  }
  if (state.views.find((view) => view.id === viewId)?.kind === 'agent') return state
  const views = placed(state.views, (view) => view.id)
  return views ? { ...state, views } : state
}

/**
 * Which file column sits beside a tab: the thread's own beside Files, a file and its changes; that thread's beside
 * another thread's changes; none beside a terminal, browser or screen.
 */
export function columnFor(view: ViewDescriptor | null | undefined): 'own' | 'other' | null {
  if (!view) return null
  if (view.kind === 'review' || view.kind === 'checkout') return 'other'
  return view.kind === 'explorer' || view.kind === 'scm' || view.kind === 'file' || isChangesView(view) ? 'own' : null
}

/**
 * The tabs once `shown` is among them. A tab already open stays where it is. A file picked from the file column takes
 * the place of the Files tab it was picked in, else of the last file only looked at, so browsing adds no tabs. A file
 * with unsaved edits or one that was kept is never replaced. Files and Changes turn into each other in place, as two
 * states of one tab. `standIns` are tabs an older version opened for what
 * `shown` is now.
 */
export function placeView(
  state: TaskUiState,
  shown: ViewDescriptor,
  {
    browsing = false,
    standIns = [],
    dirty = {},
  }: { browsing?: boolean; standIns?: readonly string[]; dirty?: Readonly<Record<string, boolean>> } = {},
): ViewDescriptor[] {
  const old = new Set(standIns)
  if (state.views.some((view) => view.id === shown.id))
    return state.views.flatMap((view) => (view.id === shown.id ? [shown] : old.has(view.id) ? [] : [view]))
  const spare = new Set(
    isPreviewable(shown) && shown.preview
      ? state.views.filter((view) => isPreviewable(view) && view.preview && !dirty[view.id]).map((view) => view.id)
      : [],
  )
  const files = browsing ? state.views.find((view) => view.kind === 'explorer')?.id : undefined
  const active = state.activeViewId ?? ''
  const other = shown.kind === 'scm' ? 'explorer' : shown.kind === 'explorer' ? 'scm' : null
  const turned = other && state.views.find((view) => view.id === active && view.kind === other)?.id
  const slot =
    standIns[0] ??
    turned ??
    (files === active ? files : undefined) ??
    (spare.has(active) ? active : [...spare][0]) ??
    files
  if (!slot) return [...state.views, shown]
  return state.views.flatMap((view) =>
    view.id === slot ? [shown] : spare.has(view.id) || old.has(view.id) ? [] : [view],
  )
}

/** A layout saved with a chat's Threads or the start list in front stays on it; neither is among the saved tabs. */
const isShown = (views: readonly ViewDescriptor[], id: string) =>
  id === THREADS_VIEW.id || id === START_VIEW.id || views.some((view) => view.id === id)

export const EMPTY_TASK_UI: TaskUiState = { views: [], activeViewId: null }

/** The context whose files and terminals a chat shares: its worktree, its project, or itself when it has no project. */
export function workspaceOfTask(task: Pick<Task, 'id' | 'projectId' | 'workspaceId'>): string {
  return task.projectId === NO_PROJECT
    ? task.id
    : task.workspaceId
      ? worktreeCtx(task.workspaceId)
      : projectCtx(task.projectId)
}

/** Reuse known checkout bindings while another thread's own binding read is still pending. */
export function effectiveBindings(
  tasks: readonly Task[],
  bindings: Record<string, RepositoryBinding[]>,
): Record<string, RepositoryBinding[]> {
  const effective = { ...bindings }
  for (const task of tasks) {
    const shared = bindings[workspaceOfTask(task)]
    if (!effective[task.id] && shared) effective[task.id] = shared
  }
  return effective
}

/**
 * Each chat's own conversations plus its workspace's editors and terminals, as the panes show them. A chat with Ramu
 * leads them with its threads.
 */
export function effectiveTaskUi(
  tasks: readonly Task[],
  taskUi: Record<string, TaskUiState>,
  workspaceOf: (ctx: string) => string,
): Record<string, TaskUiState> {
  const effective = { ...taskUi }
  // A panel without a tab opens on the start list, in a new thread's project too.
  const orStart = (tabs: ViewDescriptor[]) => (tabs.length ? tabs : [START_VIEW])
  for (const [ctx, state] of Object.entries(taskUi))
    if (isWorkspaceCtx(ctx) && !state.views.some((view) => view.kind !== 'agent'))
      effective[ctx] = { ...state, views: [...state.views, START_VIEW] }
  for (const task of tasks) {
    const own = taskUi[task.id] ?? EMPTY_TASK_UI
    const shared = taskUi[workspaceOf(task.id)] ?? EMPTY_TASK_UI
    effective[task.id] = {
      ...shared,
      ...own,
      activeViewId:
        shared.activeViewId ?? own.activeAgentViewId ?? own.views.find((view) => view.kind === 'agent')?.id ?? null,
      dockWidth: shared.dockWidth,
      pinnedViewIds: shared.pinnedViewIds,
      views: [
        ...own.views.filter((v) => v.kind === 'agent'),
        ...orStart([
          ...(isConversation(task) ? [THREADS_VIEW] : []),
          ...shared.views.filter((v) => v.kind !== 'agent'),
        ]),
      ],
      activeTerminalId: shared.activeTerminalId,
      terminalGroups: shared.terminalGroups,
    }
  }
  return effective
}

/**
 * The thread in the center after the lists are read again: it stays while it still exists; one that is gone hands over
 * to the last open tab; none stays none, so Ramu keeps its chat and a section its own page.
 */
export function activeAfterRefresh(
  active: string | null,
  openTaskIds: string[],
  known: ReadonlySet<string>,
): string | null {
  if (!active) return null
  return known.has(active) ? active : (openTaskIds.at(-1) ?? null)
}

/**
 * What the New tab page's search opens as a page: a web address as typed, or a host name that reads like one
 * (`localhost:3000`, `example.com/docs`); null for anything else, which searches the files. A local address opens over
 * http, since a dev server rarely has a certificate.
 */
export function launcherUrl(text: string): string | null {
  const value = text.trim()
  if (!value || /\s/.test(value)) return null
  if (/^https?:\/\/\S+$/i.test(value)) return value
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/\S*)?$/i.test(value)
  if (local) return `http://${value}`
  // Only common endings: a file name such as `App.tsx` or `main.py` has the shape of a domain too.
  const domain = /^(www\.\S+|([a-z0-9-]+\.)+(com|org|net|io|dev|app|ai|co|id|me|info))(:\d+)?(\/\S*)?$/i
  return domain.test(value) ? `https://${value}` : null
}

/** What the workspace panel can open, in the order its start list and `+` menu show it. */
export const PANEL_PLACES = [
  'threads',
  'pulls',
  'changes',
  'files',
  'outputs',
  'agents',
  'routines',
  'terminal',
  'browser',
  'aside',
  'computer',
  'device',
  'sources',
] as const
export type PanelPlace = (typeof PANEL_PLACES)[number]

/** The places that can open in this conversation; one that cannot is left out. */
export function panelPlaces(can: {
  /** A chat that has started threads. */
  threads: boolean
  /** This device may read files and run commands here. */
  files: boolean
  git: boolean
  browser: boolean
  /** The conversation has begun, which these belong to. */
  session: boolean
  /** What it has any of. */
  has: ReadonlySet<ContentView | 'agents'>
}): PanelPlace[] {
  const open: Record<PanelPlace, boolean> = {
    threads: can.threads,
    pulls: can.has.has('pulls'),
    changes: can.files && can.git,
    files: can.files,
    outputs: can.has.has('outputs'),
    agents: can.has.has('agents'),
    routines: can.has.has('routines'),
    terminal: can.files,
    browser: can.browser,
    aside: can.session,
    computer: can.session,
    device: can.session,
    sources: can.session,
  }
  return PANEL_PLACES.filter((place) => open[place])
}

/** Which places already have an open tab in the workspace panel. */
export function openPlaceViews(views: readonly ViewDescriptor[], sessionId?: string): ReadonlySet<PanelPlace> {
  const open = new Set<PanelPlace>()
  for (const view of views) {
    if (view.kind === 'threads' || isContentView(view.kind)) open.add(view.kind)
    else if (view.kind === 'agents' && !view.dedicated && (!sessionId || view.sessionId === sessionId))
      open.add('agents')
    else if (view.kind === 'scm') open.add('changes')
    else if (view.kind === 'explorer') open.add('files')
    else if (view.kind === 'terminal') open.add('terminal')
    else if (view.kind === 'browser') open.add('browser')
    else if (view.kind === 'aside' && (!sessionId || view.sessionId === sessionId)) open.add('aside')
    else if (view.kind === 'screen') open.add(view.screen)
    else if (view.kind === 'sources') open.add('sources')
  }
  return open
}

export type PanelMenuResult =
  | { key: string; kind: 'url'; url: string }
  | { key: string; kind: 'place'; place: PanelPlace }
  | { key: string; kind: 'file'; repoId: string; path: string }

/** Rows shown by the workspace panel's `+` menu for `query`: places when empty, URL + matching places + files when searching. */
export function panelMenuResults({
  query,
  places,
  files,
  labelOf,
}: {
  query: string
  places: readonly PanelPlace[]
  files: readonly { repoId: string; path: string }[]
  labelOf: (place: PanelPlace) => string
}): PanelMenuResult[] {
  const trimmed = query.trim()
  if (!trimmed) return places.map((place) => ({ key: `place:${place}`, kind: 'place', place }))
  const url = launcherUrl(trimmed)
  const matchingPlaces = places.filter((place) => matchesWords(labelOf(place), trimmed))
  const matchingFiles = rankTop(files, (file) => fuzzy(trimmed, file.path)?.score ?? null, 8).items
  return [
    ...(url ? [{ key: `url:${url}`, kind: 'url' as const, url }] : []),
    ...matchingPlaces.map((place) => ({ key: `place:${place}`, kind: 'place' as const, place })),
    ...matchingFiles.map((file) => ({
      key: `file:${file.repoId}:${file.path}`,
      kind: 'file' as const,
      repoId: file.repoId,
      path: file.path,
    })),
  ]
}

/** Drops the legacy `launcher` flag from a saved or resumed workspace layout. */
export function withoutLauncher(ui: WorkspaceUiState): WorkspaceUiState {
  if (!('launcher' in ui)) return ui
  const { launcher: _launcher, ...rest } = ui
  return rest
}

const VIEW_KINDS: ReadonlySet<string> = new Set<ViewDescriptor['kind']>([
  'agent',
  'threads',
  'start',
  'file',
  'diff',
  'git',
  'review',
  'checkout',
  'conflict',
  'pull-request',
  'artifact',
  'routine',
  'browser',
  'screen',
  'terminal',
  'explorer',
  'scm',
  'sources',
  'aside',
  'agents',
  'command',
  'pulls',
  'outputs',
  'routines',
])

/**
 * A saved layout without the tabs of a kind this build does not know, which a newer build added: the layout still
 * opens, the tab is left out, and an active tab that was one of them gives way to the thread.
 */
export function withoutUnknownViews(state: TaskUiState): TaskUiState {
  if (state.views.every((view) => VIEW_KINDS.has(view.kind))) return state
  const views = state.views.filter((view) => VIEW_KINDS.has(view.kind))
  const has = (id: string | null | undefined) => !id || isShown(views, id)
  return {
    ...state,
    views,
    activeViewId: has(state.activeViewId)
      ? state.activeViewId
      : (views.find((view) => view.kind === 'agent')?.id ?? null),
    ...(has(state.terminalReturnViewId) ? {} : { terminalReturnViewId: null }),
  }
}

/**
 * A layout saved before Explorer and Source control were tabs remembered them as the window's open tool. The tool
 * becomes its tab in the context it was open on, shown when no other tab was; a context that has one already is kept.
 * Search was Explorer's mode, so it opens Explorer.
 */
export function withToolView(state: TaskUiState | undefined, tool: WorkspaceTool, id: string): TaskUiState {
  const current = state ?? EMPTY_TASK_UI
  const kind = tool === 'scm' ? 'scm' : 'explorer'
  const existing = current.views.find((view) => view.kind === kind)
  if (existing) return current
  // The files are already beside the tab that was shown.
  if (kind === 'explorer' && columnFor(current.views.find((view) => view.id === current.activeViewId)) === 'own')
    return current
  const idle = !current.views.some((view) => view.id === current.activeViewId && view.kind !== 'agent')
  return {
    ...current,
    views: [...current.views, { kind, id }],
    ...(idle ? { activeViewId: id } : {}),
  }
}
