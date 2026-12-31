import { warmModelSets } from '../models/modelSetsCache'
import { openOn } from '../openOn'
import { HOST_FILES_REPO, hostFilesBinding } from '@ramu/shared/workspace/fileLinks'
import { isScratchpadRepo, scratchpadFolderBinding } from '@ramu/shared/workspace/scratchpad'
import { latestOnly } from '@ramu/shared/latestOnly'
import { showsThread } from '@ramu/shared/sections'
import { mapBounded } from '@ramu/shared/mapBounded'
import { changesThreadSummary } from '@ramu/shared/chat/inputSummary'
import {
  applyThreadPatch,
  changeRow,
  createPendingChanges,
  threadRemoved,
  withPendingChanges,
  type ThreadPatch,
} from '@ramu/shared/chat/pendingChanges'
import { requestBrowserNavigation } from '../views/browserNavigation'
import { requestBrowserTab } from '../views/browserPane'
import { closingPanel } from '@ramu/shared/workspace/panelClose'
import { isConversation } from '@ramu/shared/chat/conversations'
import { changesKey, changesRequest, chooseChanges } from '../changes/changesChoice'
import { settleThreadAsked, showChat, showFileColumn } from './layoutPrefs'
import { persistentTaskUi } from '@ramu/shared/workspace/sourceNavigation'
import { animatePanelChange, type PanelMotionScope } from './panelMotion'
import { t, useLanguage } from '../i18n'
// Renderer-side workspace state: projects, tasks, open task tabs and their view tabs. One store per host
// (`HostWorkspace`), mounted lazily by `WorkspaceProvider`; `useWorkspace()` is the store of the host on screen.
import {
  memo,
  use,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { isDoneThread, threadListOptions, type DoneCursor } from '@ramu/shared/doneThreads'
import { doneBase, readDonePage, type DoneBase, type DoneFilter, type DonePage } from '@ramu/shared/donePages'
import { NO_PROJECT, type TaskStatus } from '@ramu/shared/types'
import type {
  Project,
  Repository,
  RepositoryBinding,
  Task,
  TaskUiState,
  ViewDescriptor,
  WorkspaceUiState,
  WorktreeWorkspace,
} from '@ramu/shared/types'
import { useHostPreferences } from '../settings/hostPreferences'
import { bridge, invokerFor } from '../ipc'
import {
  splitTerminal,
  terminalFocusAfterClose,
  terminalGroups,
  unsplitTerminal,
} from '@ramu/shared/workspace/terminalGroups'
import { onWorkspaceVisibility, workspaceVisible } from './workspaceLifetime'
import { registerWorkspaceCheckpoint } from './workspaceCheckpoint'
import { hostStorageFor } from '../hostStorage'
import { ownHostId } from '../hosts'
import { HostProvider, useHost } from './HostProvider'
import { BesideChat } from './summaryPane'
import { useComputers } from './computers'
import { createEventPump, createHostEventRouter, type HostEventRouter } from './hostEvents'
import {
  createHostRuntime,
  createMountRequests,
  createRuntimeRegistry,
  mountedHosts,
  type HostRuntime,
} from './hostRuntime'
import { markFailureSeen } from '../needs-you/failureSeen'
import { commitUnread, needsYouUnread, loadUnread, statusUnread } from './unread'
import { createUiPersistence } from './uiPersistence'
import { keepsOfflineCopy, readOfflineCopy, saveOfflineCopy } from './offlineCopy'
import {
  EMPTY_TASK_UI,
  activateWorkspaceContext,
  composesOnHome,
  effectiveTaskUi,
  effectiveBindings,
  focus,
  activeViewAfterClose,
  nextReturnViewId,
  columnFor,
  isContentView,
  isPreviewable,
  placeView,
  activeAfterRefresh,
  isProjectCtx,
  isWorkspaceCtx,
  isWorktreeCtx,
  projectCtx,
  savedSidebar,
  startsInThreads,
  viewKey,
  workspaceOfTask,
  worktreeCtx,
  type ViewInput,
  openChat,
  withoutDuplicateChats,
  withoutLauncher,
  keepNewerTasks,
  withPlaced,
  workspaceToolOf,
  withToolView,
  pinsAfterClose,
  withMovedView,
  withoutUnknownViews,
  withPin,
  withPinnedView,
  START_VIEW,
  THREADS_VIEW,
  type WorkspaceTool,
} from './workspaceModel'
import { markOpenedBeside, setBesideThread, useShownBeside, type ThreadPlace } from './besideThreads'
import { bringOnScreen } from './hostOnScreen'
import { sendingThreads } from './startingThreads'
import { chatWork } from '../work/chatWork'
import { hotState } from '../lib/hotState'
import { useTranscriptsAhead } from '../views/agent/lib/transcriptsAhead'
import { keptThreads } from '../views/agent/lib/keptThreads'
import { stableContext } from '../lib/stableContext'
import { PaneLiveCtx } from '../lib/paneLive'
import { deletedOpenThreads, sayThreadGone } from '../navigation/findThread'
import { arriveAt } from '../navigation/folds'
import type { HostDestination } from '@ramu/shared/hostOverview'
import { onHostChanges } from './hostChanges'
import { createPublishedStores } from './publishedStores'
import { rereadBindings } from './rereadBindings'

/** Reads one store runs at once per host; well under the calls one host connection allows in flight. */
const HOST_READ_CONCURRENCY = 8

/** The thread a quick action's answer carries, when the host answers with the thread as it saved it. */
const isTaskAnswer = (value: unknown, taskId: string): value is Task =>
  !!value && typeof value === 'object' && (value as { id?: unknown }).id === taskId

export { isPreviewable, isWorkspaceCtx, isWorktreeCtx, projectCtx, tabOrder, worktreeCtx } from './workspaceModel'

export interface WorkspaceApi {
  projects: Project[]
  repos: Record<string, Repository[]>
  workspaces: WorktreeWorkspace[]
  composingWorkspace: string | null
  tasks: Task[]
  /** How far down this window holds the host's finished threads; undefined until its list was read. */
  heldDone: DoneBase | undefined
  /** Reads a page of the host's finished threads into `tasks`; `limit` 0 only counts them. */
  readDone(cursor: DoneCursor, limit: number, filter: DoneFilter): Promise<DonePage>
  ui: WorkspaceUiState
  taskUi: Record<string, TaskUiState>
  bindings: Record<string, RepositoryBinding[]>
  dirty: Record<string, boolean>
  /** Project whose start screen is showing (New chat), or null. */
  composing: string | null
  /** Chats that finished (or need you) while you were looking elsewhere; cleared when you open them. */
  unread: ReadonlySet<string>
  /** Clears these chats' unread marks without opening them. */
  markRead(taskIds: readonly string[]): void
  newTask(projectId?: string): void
  cancelNewTask(): void
  /** Opens a project on its Files, whatever was on screen; no thread needed. */
  openProject(projectId: string): void
  /** Display name for a context: a task title or a project name. */
  titleOf(ctx: string): string
  refresh(): Promise<unknown>
  /**
   * Lists a thread the host just answered with, so it shows and opens without waiting for the lists to be read again;
   * a newer read of it wins as usual.
   */
  showTask(task: Task): void
  refreshBindings(taskId: string): Promise<RepositoryBinding[]>
  setSidebar(s: WorkspaceUiState['sidebar']): void
  /**
   * Moves to a section and puts the thread it last showed back in its center in one step (`null` for none; left as it
   * is when omitted), so a section never shows another section's thread for a frame.
   */
  showSection(s: WorkspaceUiState['sidebar'], activeTaskId?: string | null): void
  /** Whether a sidebar section or project is expanded, and the setter that remembers it across restarts. */
  isExpanded(key: string): boolean
  setExpanded(key: string, expanded: boolean): void
  /**
   * Opens a thread. One a chat started opens beside that chat, wherever it was opened from; `full` gives it the whole
   * window instead.
   */
  openTask(taskId: string, size?: 'full'): void
  /** Shows a chat with this thread open beside it, on whichever host the thread runs. */
  openBeside(chatId: string, thread: ThreadPlace): void
  /** Opens a workspace tool as a tab of this thread's own panel. */
  openTool(taskId: string, tool: WorkspaceTool): void
  closeTask(taskId: string): void
  /** Drops a deleted or archived task from the open set without prompting. */
  forgetTask(taskId: string): void
  activateTask(taskId: string): void
  workspaceOf(taskId: string): string
  openView(taskId: string, view: ViewInput): void
  consumeSourceNavigation(taskId: string, viewId: string, requestId?: string): void
  /** Turns a preview tab into a regular one, so the next preview no longer replaces it. */
  keepView(taskId: string, viewId: string): void
  reopenClosedView(taskId: string): void
  /** Whether this window closed a tab there that `reopenClosedView` can bring back. */
  canReopenView(taskId: string): boolean
  /** `owner` limits it to the tabs that show that checkout beside this one; without it, to this checkout's own. */
  renameFileViews(taskId: string, repoId: string, path: string, destination: string, owner?: string): void
  /** Shows another file in a file tab, which stays the same tab: kept or preview as it was. */
  showFileInView(viewId: string, path: string): void
  /** Reorders an editor tab: places it before (or after) `targetId`. */
  moveView(taskId: string, viewId: string, targetId: string, after: boolean): void
  /** Pins `view` as a tab, opened behind the one shown where it has none. */
  pinView(taskId: string, view: ViewInput): void
  setViewPinned(taskId: string, viewId: string, pinned: boolean): void
  /** Closes tabs, pinned ones too: what offers to close several leaves those out (`isPinned`). */
  closeView(taskId: string, viewId: string): void
  closeViews(taskId: string, viewIds: string[]): void
  activateView(taskId: string, viewId: string): void
  showChat(taskId: string): void
  /** Reopens the workspace on the tab that was open when it was hidden (or the newest editor tab). */
  showWorkspace(taskId: string): void
  /** Hides the workspace pane without closing tabs; `showWorkspace` brings it back. */
  hideWorkspace(taskId: string): void
  /** Hides everything on the right (tool panel and workspace), or brings back what was hidden. */
  toggleRightPanel(taskId: string): void
  /** A tab of the workspace panel (a file, a change, a terminal…) is showing beside the chat. */
  workspaceVisible(taskId: string): boolean
  setTerminalPanel(taskId: string, settings: Partial<Pick<TaskUiState, 'terminalGroups'>>): void
  splitTerminal(taskId: string, direction: 'horizontal' | 'vertical'): void
  unsplitTerminal(taskId: string, terminalId: string): void
  setDockWidth(taskId: string, width: number): void
  /** Forget every dragged editor/chat split and terminal height, in all workspaces. */
  resetLayoutSizes(): void
  setDirty(viewId: string, dirty: boolean): void
  binding(taskId: string, repoId: string): RepositoryBinding | undefined
  task(taskId: string): Task | undefined
  /**
   * Shows `patch` on the thread's row at once while `call` runs on the host. The host's answer settles it (a Task it
   * returns updates the row); a refusal takes it back and rethrows. With `key`, a repeat while one is on its way joins it.
   */
  changeThread<T>(taskId: string, patch: ThreadPatch, call: () => Promise<T>, key?: string): Promise<T>
  projectOf(taskId: string): Project | undefined
}

type WorkspaceActions = Pick<
  WorkspaceApi,
  'task' | 'refresh' | 'showTask' | 'openTask' | 'openView' | 'newTask' | 'consumeSourceNavigation' | 'changeThread'
>
/**
 * The store the shell stands under, which is a new one on every change to the host. React runs whatever reads a changed
 * context again, also below a nearer provider that kept its value, so a kept pane reads its held store from another
 * context (`Ctx`) and never reaches this one.
 */
const ShellCtx = stableContext<WorkspaceApi | null>('ShellWorkspace', null)
/** A store given to one part of the window: a pane's, a borrowed checkout's, another host's. It wins over the shell's. */
const Ctx = stableContext<WorkspaceApi | null>('Workspace', null)
/** Reads the nearest store as a hook does; the shell's is followed only where nothing nearer gives one. */
const useNearestStore = (): WorkspaceApi | null => use(Ctx) ?? use(ShellCtx)
const ActionsCtx = stableContext<WorkspaceActions | null>('WorkspaceActions', null)
const RuntimeCtx = stableContext<HostRuntime | null>('HostRuntime', null)

/** Commands read fresh state when called, without subscribing to panel/UI changes. */
export function useWorkspaceActions(): WorkspaceActions {
  const actions = useContext(ActionsCtx)
  if (!actions) throw new Error('WorkspaceProvider missing')
  return actions
}

/** The store of the host on screen (or, below a host's own store, that host's). */
export function useWorkspace(): WorkspaceApi {
  const ws = useNearestStore()
  if (!ws) throw new Error('WorkspaceProvider missing')
  return ws
}

/** Gives `useWorkspace()` below a store that changes all the time, above the panes that hold theirs. */
export function ShellStore({ store, children }: { store: WorkspaceApi; children: ReactNode }) {
  return (
    <Ctx.Provider value={null}>
      <ShellCtx.Provider value={store}>{children}</ShellCtx.Provider>
    </Ctx.Provider>
  )
}

/** Gives everything below `store`, a version of the store above it, to `useWorkspace()`. */
export function WorkspaceStore({ store, children }: { store: WorkspaceApi; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

/**
 * Gives everything below the store above it while `live`, and the store as it last was otherwise. A pane kept behind
 * the one on screen is then left alone while the person works elsewhere, and has caught up in the frame it is shown.
 */
export function HeldWorkspaceStore({ live, children }: { live: boolean; children: ReactNode }) {
  const store = useWorkspace()
  const [held, setHeld] = useState(store)
  if (live && held !== store) setHeld(store)
  return (
    <PaneLiveCtx.Provider value={live}>
      <WorkspaceStore store={live ? store : held}>{children}</WorkspaceStore>
    </PaneLiveCtx.Provider>
  )
}

/** The store on screen, or null where none is (a live view window), for content shown in both. */
export function useOptionalWorkspace(): WorkspaceApi | null {
  return useNearestStore()
}

/** The per-host parts of the store above: terminals, terminal activity, host events, storage. */
export function useHostRuntime(): HostRuntime {
  const runtime = useContext(RuntimeCtx)
  if (!runtime) throw new Error('WorkspaceProvider missing')
  return runtime
}

// Live wiring: one event router over the bridge, one pump shared by every host, one runtime per mounted host.
const router = createHostEventRouter(bridge, ownHostId)
/** Listens to one host's push events, for code that follows a host other than the one it is shown in. */
export const onHostEvent: HostEventRouter['on'] = (host, channel, listener) => router.on(host, channel, listener)
const pump = createEventPump()
const runtimes = createRuntimeRegistry((host) =>
  createHostRuntime(
    host,
    {
      invoke: invokerFor(host),
      storage: hostStorageFor(host),
      router,
      pump,
      busyMessage: (busy) =>
        busy === 1
          ? t('A command is still running in this terminal. Close it anyway?')
          : t('Commands are still running in {count} terminals. Close them anyway?', { count: busy }),
    },
    // Starts off screen unless it is the window's own host; `HostWorkspace` sets it from its `active` prop.
    host === ownHostId(),
  ),
)
const mountRequests = hotState('mountRequests', createMountRequests)

// Every loaded store's API by host, for views that show a host other than the active one (the sidebar, selection).
const published = createPublishedStores<WorkspaceApi>('stores')
export const subscribePublished = published.subscribe
/** A host's loaded store, read at call time (for code that runs after a render, like applying a selection). */
export const publishedStore = (host: string): WorkspaceApi | null => published.get(host)
/** The threads of every host whose store has loaded, read at call time. */
export const publishedTasks = () => published.entries().map(([host, store]) => [host, store.tasks] as const)
/** Asks for `host`'s store to mount; it stays while that host is saved (and subscribed while it is connected). */
export const requestHostStore = (host: string) => mountRequests.request(host)

/**
 * `host`'s store: mounts it on first use and keeps it subscribed while that host is connected. Null until it has
 * loaded, or while the host is not connected. The sidebar shows every host this way.
 */
export function useWorkspaceOf(host: string): WorkspaceApi | null {
  useEffect(() => mountRequests.request(host), [host])
  return useSyncExternalStore(subscribePublished, () => published.get(host))
}

/**
 * One thread of `host`'s store, drawn again only when that thread changes. A view that reads only its own thread this
 * way is left alone by every other change to the store: another thread streaming, a tab opened, a panel resized.
 */
export function useWorkspaceTask(host: string, taskId: string): Task | undefined {
  return useSyncExternalStore(subscribePublished, () => (taskId ? published.get(host)?.task(taskId) : undefined))
}

/** What `select` reads of `host`'s store, drawn again only when that changes: return a primitive or a stored object. */
export function useWorkspaceSelect<T>(host: string, select: (store: WorkspaceApi | null) => T): T {
  return useSyncExternalStore(subscribePublished, () => select(published.get(host)))
}

/**
 * `useWorkspaceTask` for the host of the nearest `HostProvider`: a part of a thread's view that reads only that
 * thread. Undefined where the host's store has not loaded, or in a window with none, such as a live view window.
 */
export function useHostTask(taskId: string | undefined): Task | undefined {
  return useWorkspaceTask(useHost().id, taskId ?? '')
}

/** `useWorkspaceOf` for a list of hosts (the merged recent list), in the same order. */
export function useWorkspacesOf(hosts: readonly string[]): (WorkspaceApi | null)[] {
  const key = hosts.join('\n')
  useEffect(() => {
    for (const host of key.split('\n')) if (host) mountRequests.request(host)
  }, [key])
  const version = useSyncExternalStore(subscribePublished, published.version)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` changes whenever a published store does.
  return useMemo(() => (key ? key.split('\n') : []).map((host) => published.get(host)), [key, version])
}

/** What `select` reads across hosts' stores, drawn again only when that changes: return a primitive. */
export function useWorkspacesSelect<T extends string | number | boolean>(
  select: (storeOf: (host: string) => WorkspaceApi | null) => T,
): T {
  return useSyncExternalStore(subscribePublished, () => select((host) => published.get(host)))
}

/** What the shell needs from a host's store, so the one shell can follow whichever host is on screen. */
interface HostShell {
  api: WorkspaceApi
  actions: WorkspaceActions
  runtime: HostRuntime
  loaded: boolean
}
const shells = createPublishedStores<HostShell>('shells')

/** The host of the nearest `HostScope`. Its store is read by host where it is needed, so rows are left alone by it. */
const ScopeHostCtx = stableContext<string | null>('WorkspaceScopeHost', null)
/**
 * Rows of one host, shown inside another host's shell (the sidebar's host groups): below it `useHost()` is that host
 * and `useRowStore()` that host's store, or null while it has not loaded (rows then show the last known overview).
 */
export function HostScope({ host, children }: { host: string; children: ReactNode }) {
  return (
    <HostProvider hostId={host}>
      <ScopeHostCtx.Provider value={host}>{children}</ScopeHostCtx.Provider>
    </HostProvider>
  )
}
/**
 * A view of `host` shown inside another host's shell, such as one pull request or artifact on a page that lists every
 * host's: below it `useHost()`, `useWorkspace()` and `useHostRuntime()` are that host's, so the view reads and acts
 * there. Opening or starting a thread goes to `navigate` when given, which brings that host on screen; its store alone
 * would open it out of sight. Shows `fallback` until the host's store has loaded.
 */
export function HostStore({
  host,
  navigate,
  fallback = null,
  children,
}: {
  host: string
  navigate?: (destination: HostDestination) => void
  fallback?: ReactNode
  children: ReactNode
}) {
  useEffect(() => mountRequests.request(host), [host])
  const shell = useSyncExternalStore(shells.subscribe, () => shells.get(host))
  const routed = useMemo(() => {
    if (!shell || !navigate) return shell
    const toTask = (taskId: string, sessionId?: string) =>
      navigate({ kind: 'task', taskId, ...(sessionId ? { sessionId } : {}) })
    const openView = (taskId: string, view: ViewInput) => {
      if (view.kind === 'agent') return toTask(taskId, view.sessionId)
      shell.actions.openView(taskId, view)
      toTask(taskId)
    }
    const newTask = (projectId?: string) => navigate({ kind: 'new', ...(projectId ? { projectId } : {}) })
    const openProject = (projectId: string) => navigate({ kind: 'project', projectId })
    return {
      ...shell,
      api: { ...shell.api, openTask: (taskId: string) => toTask(taskId), openView, newTask, openProject },
      actions: { ...shell.actions, openTask: (taskId: string) => toTask(taskId), openView, newTask },
    }
  }, [shell, navigate])
  if (!routed?.loaded) return fallback
  return (
    <HostProvider hostId={host}>
      <RuntimeCtx.Provider value={routed.runtime}>
        <ActionsCtx.Provider value={routed.actions}>
          <Ctx.Provider value={routed.api}>{children}</Ctx.Provider>
        </ActionsCtx.Provider>
      </RuntimeCtx.Provider>
    </HostProvider>
  )
}

/**
 * One pane's store: that of the thread's own host, drawn only while `live` (`HeldWorkspaceStore`). `beside` is a
 * thread open beside its chat: below it that thread is the one on screen, so its message box, menus and tools act on it
 * and not on the chat, and what leaves the thread acts on the window (`shell`, the store on screen). The tree is the
 * same either way, so a thread moved between the side and the whole window keeps everything mounted.
 */
export function PaneStore({
  host,
  taskId,
  beside,
  live,
  onLeave,
  children,
}: {
  host: string
  taskId: string
  beside: boolean
  live: boolean
  /** Goes back to the chat's list, for a thread that was archived or deleted while open beside it. */
  onLeave: () => void
  children: ReactNode
}) {
  const onScreen = useWorkspace()
  const { id: screenHost } = useHost()
  const latest = useRef({ onScreen, onLeave })
  latest.current = { onScreen, onLeave }
  const shell = useSyncExternalStore(shells.subscribe, () => shells.get(host))
  const api = shell?.api
  const away = host !== screenHost
  const chatId = beside ? onScreen.ui.activeTaskId : null
  const chat = useMemo(() => (chatId ? { host: screenHost, taskId: chatId } : null), [chatId, screenHost])
  const scoped = useMemo<WorkspaceApi | undefined>(() => {
    if (!api || !beside) return api
    const base = api
    return {
      ...base,
      ui: { ...base.ui, activeTaskId: taskId, sidebar: base.ui.sidebar === 'search' ? 'search' : 'projects' },
      composing: null,
      setSidebar: (sidebar) => {
        const tool = workspaceToolOf(sidebar)
        if (tool) base.openTool(taskId, tool)
        else if (sidebar === 'projects') base.setSidebar(sidebar)
        else latest.current.onScreen.setSidebar(sidebar)
      },
      forgetTask: (id) => {
        if (id === taskId) latest.current.onLeave()
        base.forgetTask(id)
      },
      ...(away
        ? {
            newTask: (projectId) => {
              base.newTask(projectId)
              bringOnScreen(host)
            },
            openProject: (projectId) => {
              base.openProject(projectId)
              bringOnScreen(host)
            },
          }
        : {}),
    }
  }, [api, beside, taskId, away, host])
  if (!shell || !scoped) return null
  return (
    <HostProvider hostId={host}>
      <RuntimeCtx.Provider value={shell.runtime}>
        <ActionsCtx.Provider value={shell.actions}>
          <ShellStore store={scoped}>
            <HeldWorkspaceStore live={live}>
              <BesideChat.Provider value={chat}>{children}</BesideChat.Provider>
            </HeldWorkspaceStore>
          </ShellStore>
        </ActionsCtx.Provider>
      </RuntimeCtx.Provider>
    </HostProvider>
  )
}

/** The store a row belongs to: the nearest `HostScope`'s (maybe not loaded yet), else the store on screen. */
export const useRowStore = (): WorkspaceApi | null => useRowSelect((store) => store)

/**
 * What `select` reads from the store a row belongs to (as `useRowStore` finds it), drawn again only when that changes:
 * a row that reads its own thread's facts is left alone while another thread in the store changes. `select` returns a
 * flag or something the store holds, compared by identity.
 */
export function useRowSelect<T>(select: (store: WorkspaceApi | null) => T): T {
  const host = useContext(ScopeHostCtx)
  // Outside a host's scope the row reads the store on screen, and is drawn again as that changes.
  const active = host === null ? (use(Ctx) ?? use(ShellCtx)) : null
  return useSyncExternalStore(subscribePublished, () => select(host === null ? active : published.get(host)))
}

/** The store a row belongs to, read when called: for handlers, which act on the store as it is then. */
export function useRowStoreReader(): () => WorkspaceApi | null {
  const host = useContext(ScopeHostCtx)
  const active = useRef<WorkspaceApi | null>(null)
  active.current = host === null ? (use(Ctx) ?? use(ShellCtx)) : null
  return useCallback(() => (host === null ? active.current : published.get(host)), [host])
}

/**
 * Holds one store per mounted host and renders `children` under the active host's store. `activeHost` defaults to the
 * window's own host, so a single-host window has exactly one store. The shell sits outside every store: switching
 * hosts changes the contexts it reads and it stays mounted, so the window never reloads. Below it, host-bound content
 * keys itself by host.
 */
export function WorkspaceProvider({
  children,
  activeHost,
}: {
  children: (loaded: boolean) => ReactNode
  activeHost?: string
}) {
  const own = ownHostId()
  const active = activeHost ?? own
  const computers = useComputers()
  const requested = useSyncExternalStore(mountRequests.subscribe, mountRequests.snapshot)
  const hosts = mountedHosts({
    own,
    active,
    requested,
    status: (host) => computers?.computers.find((computer) => computer.id === host)?.status ?? null,
  })
  const mounted = hosts.join('\n')
  // The shell stays on the host that was on screen until the new host's store has loaded, so a switch never falls
  // back to the start screen. Before anything has loaded, `active` is what is shown.
  const activeLoaded = useSyncExternalStore(subscribePublished, () => published.has(active))
  const [presented, setPresented] = useState(active)
  const shown = activeLoaded || !hosts.includes(presented) ? active : presented
  useEffect(() => {
    if (shown !== presented) setPresented(shown)
  }, [shown, presented])
  useEffect(() => runtimes.retain(mounted.split('\n')), [mounted])
  useEffect(() => {
    if (computers) mountRequests.retain((host) => computers.computers.some((computer) => computer.id === host))
  }, [computers])
  return (
    <>
      {hosts.map((host) => (
        <HostWorkspace key={host} hostId={host} active={host === active} />
      ))}
      <ShownHost host={shown}>{children}</ShownHost>
    </>
  )
}

/** Stays in one place in the tree across hosts: this is what keeps the shell mounted during a switch. */
function ShownHost({ host, children }: { host: string; children: (loaded: boolean) => ReactNode }) {
  const shell = useSyncExternalStore(shells.subscribe, () => shells.get(host))
  if (!shell) return null
  return (
    <HostProvider hostId={host}>
      <RuntimeCtx.Provider value={shell.runtime}>
        <ActionsCtx.Provider value={shell.actions}>
          <ShellStore store={shell.api}>{children(shell.loaded)}</ShellStore>
        </ActionsCtx.Provider>
      </RuntimeCtx.Provider>
    </HostProvider>
  )
}

/** One host's store. Memoised: the host list changing must not re-render a store whose props did not change. */
const HostWorkspace = memo(function HostWorkspace({ hostId, active }: { hostId: string; active: boolean }) {
  const runtime = runtimes.get(hostId)
  const { invoke, storage } = runtime
  useTranscriptsAhead(runtime)
  const activeRef = useRef(active)
  activeRef.current = active
  useLayoutEffect(() => runtime.setActive(active), [runtime, active])
  const language = useLanguage()
  // The workspace preferences of this store's host (the window's own settings for its own host).
  const preferences = useHostPreferences(hostId, runtime.on)
  const closedEditors = useRef<Record<string, ViewInput[]>>({})
  const [loaded, setLoaded] = useState(false)
  const [projects, setProjects] = useState<Project[]>([])
  const [repos, setRepos] = useState<Record<string, Repository[]>>({})
  const [workspaces, setWorkspaces] = useState<WorktreeWorkspace[]>([])
  const [composingWorkspace, setComposingWorkspace] = useState<string | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [ui, setUi] = useState<WorkspaceUiState>({ openTaskIds: [], activeTaskId: null, sidebar: 'projects' })
  const [taskUi, setTaskUi] = useState<Record<string, TaskUiState>>({})
  const [bindings, setBindings] = useState<Record<string, RepositoryBinding[]>>({})
  const heldBindings = useRef(bindings)
  heldBindings.current = bindings
  const [dirty, setDirtyMap] = useState<Record<string, boolean>>({})
  const [composing, setComposing] = useState<string | null>(null)
  // Saved to the host only while this store is on screen (see uiPersistence).
  const [persistence] = useState(() => createUiPersistence(invoke))
  useLayoutEffect(() => persistence.setActive(active), [persistence, active])
  useEffect(() => () => persistence.dispose(), [persistence])
  const snapshot = useRef({ loaded, ui, taskUi, dirty, composing, composingWorkspace })
  snapshot.current = { loaded, ui, taskUi, dirty, composing, composingWorkspace }
  const heldTasks = useRef(tasks)
  heldTasks.current = tasks
  // Quick actions (done, pin, archive, rename, delete, an answer from the list) show at once over what the host last
  // said, and stay until a read that started after the host confirmed them is on screen.
  const [pending] = useState(() => createPendingChanges<ThreadPatch>())
  const [pendingVersion, setPendingVersion] = useState(0)
  useEffect(() => pending.subscribe(() => setPendingVersion((version) => version + 1)), [pending])
  const shownTasks = useMemo(
    () =>
      pending.size
        ? withPendingChanges(tasks, pending, applyThreadPatch).filter(
            (task) => !threadRemoved(pending.patches(task.id)),
          )
        : tasks,
    // `pendingVersion` stands for the pending changes, which live outside React state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, pending, pendingVersion],
  )
  const threadReads = useRef(new WeakMap<Task[], number>())
  /** A thread list read is on screen: the changes the host confirmed before it started are now part of what it shows. */
  const threadsShown = useCallback(
    (chats: Task[]) => {
      const read = threadReads.current.get(chats)
      // After the render that applies the read, so the row never shows the state before the change for a frame.
      if (read !== undefined) setTimeout(() => pending.readLanded(read))
    },
    [pending],
  )
  // How many list reads had begun when each thread was put here by itself (just started, or found by a link): those
  // say nothing of it, so none of them takes it, or its tab, away again.
  const threadReadsBegun = useRef(0)
  const placedAt = useRef(new Map<string, number>())
  /** The newest list read on screen; reads overlap, and one that began before it has nothing to add. */
  const shownRead = useRef(0)
  const placedSince = useCallback((chats: Task[]) => {
    const read = threadReads.current.get(chats) ?? Infinity
    if (read < shownRead.current) return heldTasks.current.map((task) => task.id)
    return [...placedAt.current].flatMap(([id, begun]) => (begun >= read ? [id] : []))
  }, [])
  const showThreads = useCallback(
    (chats: Task[]) => {
      const read = threadReads.current.get(chats) ?? Infinity
      if (read < shownRead.current) return
      if (read < Infinity) shownRead.current = read
      const placed = new Set(placedSince(chats))
      setTasks((current) => keepNewerTasks(current, withPlaced(current, chats, placed)))
      threadsShown(chats)
    },
    [placedSince, threadsShown],
  )
  // Open threads, the newest finished ones and every finished one this window holds (an open tab, a page read), so a
  // finished thread never drops out from under a tab or a list that showed it.
  const [heldDone, setHeldDone] = useState<DoneBase>()
  const listThreads = useCallback(
    async (extra: string[] = []) => {
      const read = pending.readStarted()
      threadReadsBegun.current = read
      const chats = await invoke(
        'tasks.list',
        threadListOptions([
          ...heldTasks.current.filter(isDoneThread).map((task) => task.id),
          ...snapshot.current.ui.openTaskIds.filter((id) => !isWorkspaceCtx(id)),
          ...extra,
        ]),
      )
      threadReads.current.set(chats, read)
      setHeldDone((before) => doneBase(chats, before))
      return chats
    },
    [invoke, pending],
  )
  const readDone = useCallback(
    async (cursor: DoneCursor, limit: number, filter: DoneFilter): Promise<DonePage> => {
      const page = await readDonePage((method, ...args) => invoke(method, ...args), cursor, limit, filter)
      if (page.tasks.length)
        setTasks((current) => {
          const held = new Set(current.map((task) => task.id))
          return [...current, ...page.tasks.filter((task) => !held.has(task.id))]
        })
      return { tasks: page.tasks.map(({ id, doneAt }) => ({ id, doneAt: doneAt! })), remaining: page.remaining }
    },
    [invoke],
  )
  useEffect(
    () =>
      registerWorkspaceCheckpoint(async () => {
        const current = snapshot.current
        if (
          !current.loaded ||
          Object.values(current.dirty).some(Boolean) ||
          Object.values(current.taskUi).some((state) => state.views.some((view) => view.kind === 'terminal'))
        )
          return false
        // Keep local UI state authoritative on cache restoration, even if a host's older debounce finished later.
        const resume = JSON.stringify({
          workspace: current.ui,
          tasks: current.taskUi,
          composing: current.composing,
          composingWorkspace: current.composingWorkspace,
        })
        // A clean offline workspace can sleep too: this checkpoint belongs to the client, not its host.
        storage.setItem('ramu.workspace.resume', resume)
        return true
      }, hostId),
    [hostId, storage],
  )

  // Bursts of workspace changes start overlapping refreshes; only the newest may replace what is shown.
  const startRefresh = useRef(latestOnly()).current
  const refresh = useCallback(async () => {
    const newest = startRefresh()
    // A remote host answers each call a round trip later, so the lists are read together rather than in turn.
    const [ps, chats, isolated] = await Promise.all([invoke('projects.list'), listThreads(), invoke('workspaces.list')])
    const rs: Record<string, Repository[]> = Object.fromEntries(
      await mapBounded(ps, HOST_READ_CONCURRENCY, async (p) => [p.id, await invoke('repos.list', p.id)] as const),
    )
    if (!newest()) return null
    setProjects(ps)
    setRepos(rs)
    const known = new Set([
      ...chats.map((t) => t.id),
      ...placedSince(chats),
      ...ps.map((p) => projectCtx(p.id)),
      ...isolated.map((w) => worktreeCtx(w.id)),
    ])
    for (const gone of deletedOpenThreads(snapshot.current.ui.openTaskIds, heldTasks.current, known))
      void sayThreadGone(gone, invoke)
    showThreads(chats)
    setWorkspaces(isolated)
    saveOfflineCopy(hostId, { projects: ps, tasks: chats, workspaces: isolated, repos: rs })
    // A thread deleted on its host leaves no conversation on this device.
    const threads = new Set(chats.map((task) => task.id))
    keptThreads.drop(hostId, (_, taskId) => !taskId || threads.has(taskId))
    setUi((u) => {
      const openTaskIds = u.openTaskIds.filter((id) => known.has(id))
      return {
        ...u,
        openTaskIds,
        // Only a thread that is gone hands over to another tab; none open stays none, so Ramu keeps its chat in the
        // center rather than a tab the list happened to reload.
        activeTaskId: activeAfterRefresh(u.activeTaskId, openTaskIds, known),
      }
    })
    // Current-checkout contexts follow their project's repositories, so re-read open bindings.
    void rereadBindings(Object.keys(heldBindings.current), (ctx) => invoke('tasks.bindings', ctx), setBindings)
    return { projects: ps, tasks: chats, workspaces: isolated }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [invoke] by design; the values it reads beyond these are current as of that run
  }, [invoke, hostId, listThreads, placedSince, showThreads])

  const refreshBindings = useCallback(
    async (taskId: string) => {
      const bs = await invoke('tasks.bindings', taskId)
      setBindings((m) => ({ ...m, [taskId]: bs }))
      return bs
    },
    [invoke],
  )

  // An unreachable host opens from this device's copy of its lists. When it answers again the lists are read anew, and
  // what the person opened meanwhile stays open instead of being replaced by the host's saved layout.
  const offlineCopy = useRef(false)
  const openOfflineCopy = useCallback(() => {
    if (offlineCopy.current || snapshot.current.loaded) return
    const copy = readOfflineCopy(hostId)
    if (!copy) return
    offlineCopy.current = true
    setProjects(copy.projects)
    setRepos(copy.repos)
    setTasks((current) => (current.length ? current : copy.tasks))
    setWorkspaces(copy.workspaces)
    setLoaded(true)
  }, [hostId])

  // Restore the previous session's UI. A host that is still connecting refuses the first calls, so a failed attempt
  // tries again until the host answers; otherwise its store would never load.
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | undefined
    // A host that is still connecting may not refuse at once; its copy is shown while the read waits.
    const slow = keepsOfflineCopy(hostId) ? setTimeout(openOfflineCopy, 2000) : undefined
    void (async () => {
      try {
        // A newer refresh won meanwhile; this attempt still needs the lists to restore against.
        const [read, saved] = await Promise.all([refresh(), invoke('ui.get')])
        if (cancelled) return
        if (offlineCopy.current) {
          await mapBounded(snapshot.current.ui.openTaskIds, HOST_READ_CONCURRENCY, (id) =>
            refreshBindings(id).catch(() => undefined),
          )
          offlineCopy.current = false
          return
        }
        const lists = read ?? {
          projects: await invoke('projects.list'),
          tasks: await listThreads(),
          workspaces: await invoke('workspaces.list'),
        }
        let resume: {
          workspace: WorkspaceUiState
          tasks: Record<string, TaskUiState>
          composing: string | null
          composingWorkspace: string | null
        } | null
        try {
          resume = JSON.parse(storage.getItem('ramu.workspace.resume') ?? 'null')
          if (resume?.workspace && resume?.tasks) {
            saved.workspace = resume.workspace
            saved.tasks = resume.tasks
          } else resume = null
        } catch {
          resume = null
        }
        saved.tasks = Object.fromEntries(
          Object.entries(saved.tasks).map(([id, state]) => [id, persistentTaskUi(state)]),
        )
        // A tab on a finished thread older than the newest ones is read back with them.
        const listedIds = new Set(lists.tasks.map((task) => task.id))
        const missing = saved.workspace.openTaskIds.filter((id) => !isWorkspaceCtx(id) && !listedIds.has(id))
        const restoredTasks = missing.length ? await listThreads(missing) : lists.tasks
        if (missing.length) setTasks((current) => keepNewerTasks(current, restoredTasks))
        const known = new Set([
          ...restoredTasks.map((t) => t.id),
          ...lists.projects.map((p) => projectCtx(p.id)),
          ...lists.workspaces.map((w) => worktreeCtx(w.id)),
        ])
        const openTaskIds = saved.workspace.openTaskIds.filter((t) => known.has(t))
        // A reload always comes back where it was; a fresh start goes where the person chose: there too (the default),
        // or Threads with the thread that was open.
        const start = resume ? 'last' : openOn()
        const sidebar =
          start === 'last' ? savedSidebar(saved.workspace.sidebar) : startsInThreads(saved.workspace.sidebar)
        // An open tool of an earlier layout (Explorer, Source control, search) becomes its tab, once: the section goes
        // back to Threads, so the next restore finds the tab and no tool.
        const savedTool = workspaceToolOf(sidebar)
        setUi({
          ...withoutLauncher(saved.workspace),
          openTaskIds,
          activeTaskId:
            saved.workspace.activeTaskId && known.has(saved.workspace.activeTaskId)
              ? saved.workspace.activeTaskId
              : null,
          sidebar: savedTool ? 'projects' : sidebar,
        })
        const contextsToRestore = new Set(openTaskIds.filter(isWorkspaceCtx))
        for (const task of restoredTasks) {
          const own = saved.tasks[task.id]
          if (!own || task.projectId === NO_PROJECT) continue
          const ctx = workspaceOfTask(task)
          if (openTaskIds.includes(task.id)) contextsToRestore.add(ctx)
          const shared = saved.tasks[ctx] ?? { views: [], activeViewId: null }
          shared.views = shared.views.filter((v) => v.kind !== 'agent')
          for (const view of own.views.filter((v) => v.kind !== 'agent')) {
            const existing = shared.views.find(
              (v) => v.id === view.id || (view.kind !== 'terminal' && viewKey(v) === viewKey(view)),
            )
            if (!existing) shared.views.push(view)
            else if (own.activeViewId === view.id) own.activeViewId = existing.id
          }
          own.views = own.views.filter((v) => v.kind === 'agent')
          saved.tasks[ctx] = shared
          persistence.touch(task.id)
          persistence.touch(ctx)
        }
        for (const [id, state] of Object.entries(saved.tasks)) {
          const single = withoutDuplicateChats(state)
          if (single === state) continue
          saved.tasks[id] = single
          persistence.touch(id)
        }
        const toolTask = savedTool ? restoredTasks.find((task) => task.id === saved.workspace.activeTaskId) : undefined
        const toolCtx = !savedTool
          ? null
          : saved.workspace.activeTaskId && isWorkspaceCtx(saved.workspace.activeTaskId)
            ? saved.workspace.activeTaskId
            : toolTask
              ? workspaceOfTask(toolTask)
              : null
        if (savedTool && toolCtx && openTaskIds.includes(saved.workspace.activeTaskId!)) {
          saved.tasks[toolCtx] = withToolView(saved.tasks[toolCtx], savedTool, crypto.randomUUID())
          persistence.touch(toolCtx)
        }
        for (const [id, state] of Object.entries(saved.tasks)) saved.tasks[id] = withoutUnknownViews(state)
        setTaskUi(saved.tasks)
        if (resume) for (const id of Object.keys(saved.tasks)) persistence.touch(id)
        const contexts = Object.keys(saved.tasks).filter((ctx) => contextsToRestore.has(ctx))
        await mapBounded([...new Set([...contexts, ...openTaskIds])], HOST_READ_CONCURRENCY, refreshBindings)
        setLoaded(true)
        if (resume) {
          setComposing(resume.composing)
          setComposingWorkspace(resume.composingWorkspace)
          storage.removeItem('ramu.workspace.resume')
        }
      } catch {
        if (cancelled) return
        if (keepsOfflineCopy(hostId)) openOfflineCopy()
        retry = setTimeout(() => setRestoreAttempt((count) => count + 1), 1500)
      }
    })()
    return () => {
      cancelled = true
      clearTimeout(retry)
      clearTimeout(slow)
    }
    // `restoreAttempt` re-runs the restore after a failed attempt.
  }, [refresh, refreshBindings, invoke, storage, persistence, restoreAttempt, hostId, openOfflineCopy, listThreads])
  useEffect(
    () =>
      onWorkspaceVisibility(() => {
        if (workspaceVisible()) void refresh().catch(() => {})
      }),
    [refresh],
  )

  // Persist UI state (debounced, and only while on screen).
  const savedUi = useRef<WorkspaceUiState | null>(null)
  useEffect(() => {
    persistence.update({ ui, taskUi }, savedUi.current !== ui)
    savedUi.current = ui
  }, [persistence, ui, taskUi])
  useEffect(() => persistence.setLoaded(loaded), [persistence, loaded])
  // Warm what this host's shell needs first, so putting it on screen later shows no start screen.
  useEffect(() => {
    if (loaded) void warmModelSets(hostId)
  }, [loaded, hostId])

  // A chat that stops working while you look elsewhere stays marked until you open it. Each host keeps its own marks;
  // only the store on screen counts as watching, so a hidden host never clears the chat it last had open.
  const [unread, setUnread] = useState<Set<string>>(() => loadUnread(storage))
  const previousStatus = useRef(new Map<string, TaskStatus>())
  // A thread open beside a chat is read too, also when its chat, and so the store on screen, is another host's.
  const besideShown = useShownBeside()
  const besideHere = besideShown?.host === hostId ? besideShown.taskId : null
  useEffect(() => {
    const evaluate = () =>
      setUnread((current) =>
        commitUnread(
          storage,
          current,
          statusUnread(
            current,
            tasks,
            previousStatus.current,
            (taskId) =>
              document.hasFocus() &&
              (besideHere === taskId ||
                (activeRef.current && ui.activeTaskId === taskId && !composing && showsThread(ui, false))),
          ),
        ),
      )
    evaluate()
    window.addEventListener('focus', evaluate)
    return () => window.removeEventListener('focus', evaluate)
  }, [tasks, ui, composing, active, storage, besideHere])

  // A failure on screen has been seen, so it stops asking for the person in the Brief and the badge.
  useEffect(() => {
    const full = active && !composing && showsThread(ui, false) ? ui.activeTaskId : null
    for (const id of [full, besideHere]) {
      const task = id && tasks.find((entry) => entry.id === id)
      if (task && task.status === 'failed') markFailureSeen(hostId, task.id, task.lastActiveAt)
    }
  }, [tasks, ui, composing, active, hostId, besideHere])

  // Unread follows the computer's Needs you too: a chat that finished while this window was closed is marked, and opening it
  // on a paired phone clears the mark here.
  useEffect(() => {
    let previous = new Set<string>()
    const apply = (list: import('@ramu/shared/chat/notices').NeedsYouNotice[]) => {
      const done = new Set(list.filter((notice) => notice.kind === 'done').map((notice) => notice.taskId))
      setUnread((current) => commitUnread(storage, current, needsYouUnread(current, done, previous)))
      previous = done
    }
    const read = () => void invoke('notices.list').then(apply, () => {})
    read()
    const offs = [
      // The latest list wins, so a hidden host's burst of notice changes applies once.
      runtime.on('notices:changed', (list) => runtime.deliver('notices', () => apply(list))),
      onHostChanges(runtime.on, [], read),
    ]
    return () => offs.forEach((off) => off())
  }, [runtime, invoke, storage])

  // Chat badges follow authoritative session state, including background projects. Events come from this store's
  // host only; a host that is not on screen applies them through the shared pump (coalesced, fair between hosts).
  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let request = 0
    const automation = runtime.on('background:changed', (change) => {
      // A turn's recorded changes are in no list read here, and they come with every turn of every thread.
      if (change?.scope === 'reviews') return
      runtime.deliver('refresh', () => {
        void refresh()
      })
    })
    // Chats and projects created, renamed, pinned or removed from a paired phone (or another window).
    let pending: ReturnType<typeof setTimeout> | undefined
    // Only threads' own fields changed (done, pinned, archived, renamed): the thread list is read again, not every
    // project and repository. One full change in the burst reads everything.
    let threadsOnly = true
    const changed = runtime.on('workspace:changed', (change) => {
      threadsOnly &&= change?.scope === 'threads'
      runtime.deliver('workspace', () => {
        clearTimeout(pending)
        pending = setTimeout(() => {
          const full = !threadsOnly
          threadsOnly = true
          if (full) return void refresh().catch(() => {})
          const current = ++request
          void listThreads().then(
            (chats) => {
              if (disposed || current !== request) return
              showThreads(chats)
            },
            () => undefined,
          )
        }, 60)
      })
    })
    // Threads and projects changed while this host was out of reach announced nothing; read them again once it is back.
    const reconnected = runtime.on('background:connection', ({ connected }) => {
      if (connected) runtime.deliver('refresh', () => void refresh().catch(() => {}))
    })
    const off = runtime.on('agent:event', ({ event }) => {
      if (!changesThreadSummary(event)) return
      runtime.deliver('tasks', () => {
        clearTimeout(timer)
        timer = setTimeout(() => {
          const current = ++request
          void listThreads().then(
            (chats) => {
              if (disposed || current !== request) return
              showThreads(chats)
            },
            () => undefined,
          )
        }, 50)
      })
    })
    return () => {
      disposed = true
      off()
      reconnected()
      automation()
      changed()
      clearTimeout(timer)
      clearTimeout(pending)
    }
  }, [refresh, runtime, invoke, listThreads, showThreads])

  // Branch switches and worktree changes are picked up when bindings are re-read.
  useEffect(
    () =>
      runtime.on('fs:changed', ({ path }) => {
        if (path === '.git/HEAD')
          runtime.deliver('refresh', () => {
            void refresh()
          })
      }),
    [refresh, runtime],
  )

  // Stable identity: editors depend on it in effects and must not be recreated when dirty state changes.
  const setDirty = useCallback(
    (viewId: string, d: boolean) => {
      setDirtyMap((m) => (m[viewId] === d ? m : { ...m, [viewId]: d }))
      if (d)
        setTaskUi((current) =>
          Object.fromEntries(
            Object.entries(current).map(([owner, state]) => {
              if (!state.views.some((view) => view.id === viewId && isPreviewable(view) && view.preview))
                return [owner, state]
              persistence.touch(owner)
              return [
                owner,
                {
                  ...state,
                  views: state.views.map((view) =>
                    view.id === viewId && isPreviewable(view) ? { ...view, preview: false } : view,
                  ),
                },
              ]
            }),
          ),
        )
    },
    [persistence],
  )

  const updateTaskUi = useCallback(
    (taskId: string, fn: (s: TaskUiState) => TaskUiState) => {
      persistence.touch(taskId)
      setTaskUi((m) => ({ ...m, [taskId]: fn(m[taskId] ?? EMPTY_TASK_UI) }))
    },
    [persistence],
  )

  const consumeSourceNavigation = useCallback(
    (taskId: string, viewId: string, requestId?: string) => {
      updateTaskUi(taskId, (state) => ({
        ...state,
        views: state.views.map((view) => {
          if (view.id !== viewId || view.kind !== 'agent' || view.sourceRequestId !== requestId) return view
          const {
            sourceSeq: _seq,
            sourceRequestId: _request,
            focusRequestId: _focus,
            focusFailure: _failure,
            ...rest
          } = view
          return rest
        }),
      }))
    },
    [updateTaskUi],
  )

  const api = useMemo<WorkspaceApi>(() => {
    const workspaceOf = (ctx: string) => {
      const task = shownTasks.find((t) => t.id === ctx)
      return task ? workspaceOfTask(task) : ctx
    }
    const effectiveUi = effectiveTaskUi(shownTasks, taskUi, workspaceOf)
    const sharedBindings = effectiveBindings(shownTasks, bindings)
    const viewsOf = (taskId: string) => effectiveUi[taskId]?.views ?? []
    const closeViews = (taskId: string, viewIds: string[]) => {
      const requested = new Set(viewIds)
      // A chat's Threads tab and the start list stay; closing one alone puts the panel away.
      const targets = viewsOf(taskId).filter(
        (view) => requested.has(view.id) && view.kind !== 'threads' && view.kind !== 'start',
      )
      if (!targets.length) {
        if (requested.has(THREADS_VIEW.id) || requested.has(START_VIEW.id)) api.hideWorkspace(taskId)
        return
      }
      const unsaved = targets.filter((view) => dirty[view.id])
      if (
        unsaved.length &&
        !confirm(
          unsaved.length === 1
            ? t('Discard unsaved changes and close this tab?')
            : t('Discard unsaved changes in {count} files and close these tabs?', { count: unsaved.length }),
        )
      )
        return
      const owner = workspaceOf(taskId)
      const remembered = targets
        .filter((view) => isPreviewable(view) || view.kind === 'review' || view.kind === 'checkout')
        .map((view) => (isPreviewable(view) ? { ...view, preview: false } : view))
      closedEditors.current[owner] = [...(closedEditors.current[owner] ?? []), ...remembered].slice(-20)
      const closed = new Set(targets.map((view) => view.id))
      setDirtyMap((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !closed.has(id))))
      const owners = new Map<string, Set<string>>()
      for (const view of targets) {
        const owner = view.kind === 'agent' ? taskId : workspaceOf(taskId)
        if (!owners.has(owner)) owners.set(owner, new Set())
        owners.get(owner)!.add(view.id)
      }
      for (const [owner, ids] of owners) {
        updateTaskUi(owner, (state) => {
          const views = state.views.filter((view) => !ids.has(view.id))
          // With its own tabs gone, a chat's panel shows its threads.
          const leading = viewsOf(taskId).some((view) => view.kind === 'threads') ? [THREADS_VIEW] : []
          const activeViewId = activeViewAfterClose({ ...state, views: [...leading, ...state.views] }, ids)
          return {
            ...state,
            views,
            pinnedViewIds: pinsAfterClose(state, ids),
            activeViewId,
            activeAgentViewId: ids.has(state.activeAgentViewId ?? '')
              ? (views.filter((view) => view.kind === 'agent').at(-1)?.id ?? null)
              : state.activeAgentViewId,
            terminalGroups: terminalGroups({ ...state, views }),
            activeTerminalId: terminalFocusAfterClose(state, ids),
          }
        })
        if (owner !== taskId)
          updateTaskUi(taskId, (state) => ({
            ...state,
            activeViewId: ids.has(state.activeViewId ?? '') ? (state.activeAgentViewId ?? null) : state.activeViewId,
          }))
      }
    }
    const api: WorkspaceApi = {
      projects,
      repos,
      tasks: shownTasks,
      heldDone,
      readDone,
      workspaces,
      composingWorkspace,
      ui,
      taskUi: effectiveUi,
      workspaceOf,
      bindings: sharedBindings,
      dirty,
      composing,
      unread,
      markRead(taskIds) {
        setUnread((current) => {
          const next = new Set(current)
          for (const taskId of taskIds) next.delete(taskId)
          return commitUnread(storage, current, next)
        })
      },
      newTask(projectId) {
        sendingThreads.open(hostId)
        const active = ui.activeTaskId
        const activeChat = shownTasks.find((t) => t.id === active)
        const isolated = active && isWorktreeCtx(active) ? active.slice('worktree:'.length) : activeChat?.workspaceId
        const current = active
          ? isProjectCtx(active)
            ? active.slice('project:'.length)
            : isWorktreeCtx(active)
              ? workspaces.find((w) => w.id === isolated)?.projectId
              : activeChat?.projectId
          : undefined
        const target = projectId ?? current ?? NO_PROJECT
        if (target) {
          // A new thread starts on the project's default checkout, even from a thread in a worktree; the composer's
          // checkout menu still offers that worktree.
          setComposingWorkspace(null)
          if (composesOnHome(target)) {
            setUi((u) => ({ ...u, activeTaskId: null, sidebar: 'projects' }))
            setComposing(target)
            return
          }
          const ctx = projectCtx(target)
          void refreshBindings(ctx)
          // A workspace maximized over its chat side would hide the message box.
          showChat(ctx, storage)
          // Same project: keep the open file or terminal beside New chat. Another project starts on New chat alone.
          if (target !== current) updateTaskUi(ctx, (state) => ({ ...state, activeViewId: null }))
          setUi((u) => ({
            ...activateWorkspaceContext(u, ctx),
            openTaskIds: [...new Set([...u.openTaskIds, ctx])],
          }))
          setComposing(target)
        }
      },
      cancelNewTask: () => setComposing(null),
      openProject(projectId) {
        setComposingWorkspace(null)
        const ctx = projectCtx(projectId)
        setComposing(null)
        void refreshBindings(ctx).catch(() => {})
        // Files opens in the project named here: the context on screen is still the one being left.
        const added: ViewDescriptor = { kind: 'explorer', id: crypto.randomUUID() }
        settleThreadAsked(ctx)
        showFileColumn()
        updateTaskUi(ctx, (state) => {
          // A file or change left on screen there already has the project's files beside it.
          const shown = state.views.find((view) => view.id === state.activeViewId)
          if (columnFor(shown) === 'own') return state
          const files = state.views.find((view) => view.kind === 'explorer')
          return focus(files ? state : { ...state, views: [...state.views, added] }, files ?? added)
        })
        setUi((u) => ({
          ...activateWorkspaceContext(u, ctx),
          sidebar: 'projects',
          openTaskIds: u.openTaskIds.includes(ctx) ? u.openTaskIds : [...u.openTaskIds, ctx],
        }))
      },
      titleOf(ctx) {
        if (isWorktreeCtx(ctx))
          return workspaces.find((w) => w.id === ctx.slice('worktree:'.length))?.name ?? t('Isolated worktree')
        if (isProjectCtx(ctx))
          return projects.find((p) => p.id === ctx.slice('project:'.length))?.name ?? t('Repository')
        return shownTasks.find((t) => t.id === ctx)?.title ?? ''
      },
      refresh,
      showTask: (task) => {
        placedAt.current.set(task.id, threadReadsBegun.current)
        setTasks((current) =>
          current.some((held) => held.id === task.id)
            ? keepNewerTasks(
                current,
                current.map((held) => (held.id === task.id ? task : held)),
              )
            : [task, ...current],
        )
      },
      refreshBindings,
      // Explorer, Source control and search are tabs of the workspace panel: they are opened or shown again there. The
      // window's section stays Threads; search is Explorer's mode, remembered by the section for as long as it shows.
      setSidebar: (sidebar) => {
        const tool = workspaceToolOf(sidebar)
        const taskId = ui.activeTaskId
        if (!tool) return setUi((u) => ({ ...u, sidebar }))
        // A tool with no thread or project open has nothing to show; the start screen stays.
        if (!taskId) return setUi((u) => ({ ...u, sidebar: 'projects' }))
        api.openTool(taskId, tool)
      },
      showSection: (sidebar, activeTaskId) => {
        if (activeTaskId !== undefined) setComposing(null)
        setUi((u) => ({ ...u, sidebar, ...(activeTaskId !== undefined ? { activeTaskId } : {}) }))
      },
      isExpanded: (key) => !ui.collapsed?.includes(key),
      setExpanded: (key, expanded) =>
        setUi((u) => {
          const rest = (u.collapsed ?? []).filter((entry) => entry !== key)
          return { ...u, collapsed: expanded ? rest : [...rest, key] }
        }),
      openTask(taskId, size) {
        if (!size) {
          const chat = shownTasks.some((task) => task.id === taskId)
            ? chatWork(publishedTasks()).chatOf(hostId, taskId)
            : null
          if (chat) {
            const thread = { host: hostId, taskId }
            if (chat.host === hostId) return api.openBeside(chat.task.id, thread)
            published.get(chat.host)?.openBeside(chat.task.id, thread)
            return bringOnScreen(chat.host)
          }
        }
        setComposing(null)
        arriveAt(taskId)
        // An unreachable host's thread opens from what is kept here; its bindings are read once it is back.
        void refreshBindings(taskId).catch(() => {})
        const shared = workspaceOf(taskId)
        if (shared !== taskId) void refreshBindings(shared).catch(() => {})
        // Opening a chat while the workspace shows only the editor would otherwise change nothing on screen.
        showChat(shared, storage)
        setUi((u) => ({
          ...activateWorkspaceContext(u, taskId),
          openTaskIds: [...new Set([...u.openTaskIds, shared, taskId])],
        }))
      },
      openBeside(chatId, thread) {
        setBesideThread(hostId, chatId, thread)
        markOpenedBeside(thread)
        const store = published.get(thread.host)
        const workspace = store?.workspaceOf(thread.taskId) ?? thread.taskId
        // Opened for its conversation, which a file or terminal left open there would cover at this width.
        store?.showChat(thread.taskId)
        showChat(workspace, hostStorageFor(thread.host))
        for (const id of new Set([thread.taskId, workspace])) void store?.refreshBindings(id).catch(() => undefined)
        if (ui.activeTaskId !== chatId || composing || !showsThread(ui, false)) api.openTask(chatId, 'full')
        settleThreadAsked(chatId)
        updateTaskUi(chatId, (state) => focus(state, THREADS_VIEW))
      },
      openTool(taskId, tool) {
        const state = effectiveUi[taskId]
        const shown = state?.views.find((view) => view.id === state.activeViewId)
        // The files and their search are already beside a file or a change: they need no tab of their own.
        if (tool !== 'scm' && columnFor(shown) === 'own') showFileColumn()
        else api.openView(taskId, { kind: tool === 'scm' ? 'scm' : 'explorer' })
        setUi((u) => ({ ...u, sidebar: tool === 'search' ? 'search' : 'projects' }))
      },
      closeTask(taskId) {
        // Closing a task tab never stops agents or deletes files or worktrees.
        if (
          workspaceOf(taskId) === taskId &&
          viewsOf(taskId).some((v) => dirty[v.id]) &&
          !confirm(t('This workspace has unsaved files. Close it and discard those edits?'))
        )
          return
        setUi((u) => {
          const openTaskIds = u.openTaskIds.filter((t) => t !== taskId)
          return {
            ...u,
            openTaskIds,
            activeTaskId: u.activeTaskId === taskId ? (openTaskIds.at(-1) ?? null) : u.activeTaskId,
          }
        })
      },
      forgetTask(taskId) {
        setUi((u) => {
          const openTaskIds = u.openTaskIds.filter((t) => t !== taskId)
          return {
            ...u,
            openTaskIds,
            activeTaskId: u.activeTaskId === taskId ? (openTaskIds.at(-1) ?? null) : u.activeTaskId,
          }
        })
      },
      activateTask: (taskId) => {
        setComposing(null)
        setUi((u) => activateWorkspaceContext(u, taskId))
      },
      consumeSourceNavigation,
      openView(taskId, view) {
        // These are there already where they belong.
        if (view.kind === 'threads' || view.kind === 'start') return api.activateView(taskId, view.kind)
        if (view.kind === 'agent')
          view = {
            ...view,
            sourceRequestId:
              view.sourceSeq || view.focusRequestId || view.focusFailure ? crypto.randomUUID() : undefined,
          }
        const owner = view.kind === 'agent' ? taskId : workspaceOf(taskId)
        if (view.kind !== 'agent') settleThreadAsked(owner)
        // A thread has one Changes tab: its own changes open there, at the file or run asked for. A chat's Changes
        // shows the project picked in it, so what the chat itself changed keeps a tab of its own.
        const isOwn = (id: string) => {
          const task = id === taskId ? tasks.find((entry) => entry.id === id) : undefined
          return !!task && !isConversation(task)
        }
        const request = changesRequest(view, isOwn)
        if (request) {
          chooseChanges(changesKey(hostId, owner), request)
          view = { kind: 'scm' }
        } else if (view.kind === 'scm')
          // Opened without naming a run: an earlier one opened before gives way to the thread's latest.
          chooseChanges(changesKey(hostId, owner), { review: null, reviewFile: null })
        const standIns =
          view.kind === 'scm'
            ? viewsOf(taskId).flatMap((entry) =>
                (entry.kind === 'review' || entry.kind === 'checkout') && isOwn(entry.taskId) ? [entry.id] : [],
              )
            : []
        // Changes is opened for the changed files, which a search left open in the column would cover.
        if (view.kind === 'scm') setUi((u) => (u.sidebar === 'search' ? { ...u, sidebar: 'projects' } : u))
        // Files is its column, so opening it brings a hidden one back.
        if (view.kind === 'explorer') showFileColumn()
        const browsing = view.kind === 'file' && view.preview === true
        if (view.kind === 'agent') updateTaskUi(workspaceOf(taskId), (state) => ({ ...state, activeViewId: null }))
        const key = viewKey(view)
        // The workspace has one Browser pane; opening a page or tab shows it there instead of adding another.
        const previous = taskUi[owner]?.views.find((v) =>
          view.kind === 'browser' ? v.kind === 'browser' : viewKey(v) === key,
        )
        // File opens are kept unless explicitly requested as previews (Explorer/search browsing).
        // Reopening never turns a kept tab back into a preview.
        const preview =
          preferences.previewTabs &&
          isPreviewable(view) &&
          (view.kind === 'file' ? view.preview === true : view.preview !== false)
        const desc: ViewDescriptor =
          previous?.kind === 'review' && view.kind === 'review'
            ? { ...previous, ...view }
            : previous?.kind === 'agents' && view.kind === 'agents'
              ? { ...previous, ...view }
              : previous?.kind === 'command' && view.kind === 'command'
                ? { ...previous, ...view }
                : previous?.kind === 'agent' && view.kind === 'agent'
                  ? {
                      ...previous,
                      sourceSeq: view.sourceSeq,
                      sourceRequestId: view.sourceRequestId,
                      focusRequestId: view.focusRequestId,
                      focusFailure: view.focusFailure,
                    }
                  : previous && previous.kind === 'file' && view.kind === 'file'
                    ? {
                        ...previous,
                        ...(view.selection ? { selection: view.selection } : {}),
                        preview: !!previous.preview && preview,
                      }
                    : previous && isPreviewable(previous)
                      ? { ...previous, preview: !!previous.preview && preview }
                      : (previous ??
                        ({
                          ...view,
                          ...(isPreviewable(view) ? { preview } : {}),
                          id: crypto.randomUUID(),
                        } as ViewDescriptor))
        if (desc.kind === 'browser' && view.kind === 'browser') {
          if (view.url && !view.tabId) requestBrowserNavigation(desc.id, taskId, view.url)
          else if (view.tabId && previous) requestBrowserTab(desc.id, view.tabId)
        }
        if (owner !== taskId) updateTaskUi(taskId, (own) => ({ ...own, activeViewId: desc.id }))
        updateTaskUi(owner, (s) => {
          const twin = previous ? undefined : openChat(s.views, desc)
          const base: ViewDescriptor = twin ? { ...desc, id: twin.id } : desc
          const existing = s.views.find((v) => v.id === base.id)
          const returnViewId = nextReturnViewId(s, base, existing)
          const shown: ViewDescriptor =
            (base.kind === 'agents' || base.kind === 'command') && returnViewId !== undefined
              ? { ...base, returnViewId }
              : base
          const views = placeView(s, shown, { browsing, standIns, dirty })
          return focus(
            {
              ...s,
              views,
              ...(desc.kind === 'terminal'
                ? {
                    terminalGroups: [
                      ...terminalGroups(s),
                      { id: desc.id, terminalIds: [desc.id], layout: 'horizontal' as const },
                    ],
                  }
                : {}),
            },
            shown,
          )
        })
      },
      keepView(taskId, viewId) {
        const view = viewsOf(taskId).find((entry) => entry.id === viewId)
        if (!view || !isPreviewable(view) || !view.preview) return
        const { id: _id, ...input } = view
        api.openView(taskId, { ...input, preview: false })
      },
      canReopenView: (taskId) => !!closedEditors.current[workspaceOf(taskId)]?.length,
      reopenClosedView(taskId) {
        const view = closedEditors.current[workspaceOf(taskId)]?.pop()
        if (view) api.openView(taskId, view)
      },
      renameFileViews(taskId, repoId, path, destination, owner) {
        updateTaskUi(workspaceOf(taskId), (state) => ({
          ...state,
          views: state.views.map((view) => {
            if (
              (view.kind !== 'file' && view.kind !== 'diff') ||
              view.repoId !== repoId ||
              (view.taskId ? workspaceOf(view.taskId) : undefined) !== (owner ? workspaceOf(owner) : undefined) ||
              (view.kind === 'diff' && view.oid) ||
              (view.path !== path && !view.path.startsWith(`${path}/`))
            )
              return view
            return { ...view, path: destination + view.path.slice(path.length) }
          }),
        }))
      },
      showFileInView(viewId, path) {
        // A borrowed checkout's tab sits beside the chat that shows it, so the tab's own place is found by its id.
        for (const [owner, state] of Object.entries(taskUi)) {
          if (!state.views.some((view) => view.id === viewId)) continue
          updateTaskUi(owner, (current) => ({
            ...current,
            views: current.views.map((view) =>
              view.id === viewId && view.kind === 'file' ? { ...view, path, selection: undefined } : view,
            ),
          }))
        }
      },
      moveView(taskId, viewId, targetId, after) {
        updateTaskUi(workspaceOf(taskId), (state) => withMovedView(state, viewId, targetId, after))
      },
      pinView(taskId, view) {
        updateTaskUi(workspaceOf(taskId), (state) => withPinnedView(state, view, crypto.randomUUID()))
      },
      setViewPinned(taskId, viewId, pinned) {
        updateTaskUi(workspaceOf(taskId), (state) => withPin(state, viewId, pinned))
      },
      closeView: (taskId, viewId) => closeViews(taskId, [viewId]),
      closeViews,
      showChat(taskId) {
        const owner = workspaceOf(taskId)
        updateTaskUi(owner, (state) => {
          const current = state.views.find((view) => view.id === state.activeViewId)
          return {
            ...state,
            activeViewId: null,
            lastWorkspaceViewId:
              state.activeViewId === THREADS_VIEW.id
                ? THREADS_VIEW.id
                : current && current.kind !== 'agent'
                  ? current.id
                  : state.lastWorkspaceViewId,
          }
        })
        if (owner !== taskId) updateTaskUi(taskId, (state) => ({ ...state, activeViewId: null }))
      },
      workspaceVisible(taskId) {
        const state = effectiveUi[taskId]
        if (!state) return false
        return state.views.some((view) => view.id === state.activeViewId && view.kind !== 'agent')
      },
      hideWorkspace(taskId) {
        api.showChat(taskId)
      },
      toggleRightPanel(taskId) {
        const workspace = api.workspaceVisible(taskId)
        if (workspace) {
          api.hideWorkspace(taskId)
          setUi((u) => ({ ...u, hiddenRight: { tool: null, workspace: true } }))
          return
        }
        const tool = ui.hiddenRight?.tool
        setUi((u) => ({ ...u, hiddenRight: undefined }))
        // A tool hidden by an earlier version comes back as its tab.
        if (tool) api.setSidebar(tool)
        else if (viewsOf(taskId).some((view) => view.kind !== 'agent')) api.showWorkspace(taskId)
        else {
          // A project nothing was opened in yet has no saved layout to hold the start list.
          const owner = workspaceOf(taskId)
          for (const id of new Set([owner, taskId])) updateTaskUi(id, (state) => focus(state, START_VIEW))
        }
      },
      showWorkspace(taskId) {
        const editors = viewsOf(taskId).filter((view) => view.kind !== 'agent')
        const target =
          editors.find((view) => view.id === effectiveUi[taskId]?.lastWorkspaceViewId) ??
          editors.find((view) => view.kind === 'threads') ??
          editors.at(-1)
        if (!target) return
        const owner = workspaceOf(taskId)
        updateTaskUi(owner, (state) => focus(state, target))
        if (owner !== taskId) updateTaskUi(taskId, (state) => ({ ...state, activeViewId: target.id }))
      },
      activateView(taskId, viewId) {
        const view = viewsOf(taskId).find((v) => v.id === viewId)
        // A chat shows these on its strip before they are among its tabs.
        if (!view && isContentView(viewId)) return api.openView(taskId, { kind: viewId })
        if (!view) return
        if (view.kind === 'agent') updateTaskUi(workspaceOf(taskId), (state) => ({ ...state, activeViewId: null }))
        const owner = view.kind === 'agent' ? taskId : workspaceOf(taskId)
        if (view.kind !== 'agent') settleThreadAsked(owner)
        updateTaskUi(owner, (s) => focus(s, view))
        if (owner !== taskId) updateTaskUi(taskId, (s) => ({ ...s, activeViewId: viewId }))
      },
      setTerminalPanel: (taskId, settings) => updateTaskUi(workspaceOf(taskId), (s) => ({ ...s, ...settings })),
      splitTerminal: (taskId, direction) => {
        const id = crypto.randomUUID()
        updateTaskUi(workspaceOf(taskId), (s) => {
          const next = splitTerminal(s, direction, id)
          return focus(
            next,
            next.views.find((view) => view.id === id)!,
          )
        })
      },
      unsplitTerminal: (taskId, terminalId) => updateTaskUi(workspaceOf(taskId), (s) => unsplitTerminal(s, terminalId)),
      setDockWidth: (taskId, width) =>
        updateTaskUi(workspaceOf(taskId), (s) => ({ ...s, dockWidth: Math.round(width) })),
      resetLayoutSizes: () =>
        setTaskUi((m) =>
          Object.fromEntries(
            Object.entries(m).map(([id, state]) => {
              persistence.touch(id)
              const { dockWidth: _dock, terminalHeight: _terminal, ...rest } = state
              return [id, rest]
            }),
          ),
        ),
      setDirty,
      binding: (taskId, repoId) =>
        repoId === HOST_FILES_REPO
          ? hostFilesBinding(taskId)
          : isScratchpadRepo(repoId)
            ? scratchpadFolderBinding(taskId, repoId)
            : sharedBindings[taskId]?.find((b) => b.repoId === repoId),
      task: (taskId) => shownTasks.find((t) => t.id === taskId),
      changeThread: (taskId, patch, call, key) =>
        changeRow(
          pending,
          taskId,
          patch,
          async () => {
            const value = await call()
            if (isTaskAnswer(value, taskId))
              setTasks((current) => current.map((task) => (task.id === taskId ? { ...task, ...value } : task)))
            return value
          },
          key,
        ),
      projectOf(taskId) {
        if (isWorktreeCtx(taskId))
          return projects.find(
            (p) => p.id === workspaces.find((w) => w.id === taskId.slice('worktree:'.length))?.projectId,
          )
        if (isProjectCtx(taskId)) return projects.find((p) => p.id === taskId.slice('project:'.length))
        const t = shownTasks.find((x) => x.id === taskId)
        return t && projects.find((p) => p.id === t.projectId)
      },
    }
    return api
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [mount only] by design; the values it reads beyond these are current as of that run
  }, [
    projects,
    repos,
    shownTasks,
    heldDone,
    readDone,
    workspaces,
    composingWorkspace,
    ui,
    taskUi,
    bindings,
    dirty,
    composing,
    refresh,
    refreshBindings,
    updateTaskUi,
    setDirty,
    unread,
    preferences.previewTabs,
    language,
    storage,
    persistence,
  ])

  // Resolve delayed snapshot callbacks against the latest state, including when
  // a rapid second action completes the previous pending update first.
  const latestPanelApi = useRef(api)
  latestPanelApi.current = api
  const animatedApi = useMemo<WorkspaceApi>(() => {
    const change = (
      update: (current: WorkspaceApi) => void,
      scope: PanelMotionScope,
      entering: boolean | (() => boolean) = false,
      captureIncoming = false,
    ) => animatePanelChange(() => update(latestPanelApi.current), scope, entering, captureIncoming)
    const active = (taskId: string) => taskId === api.ui.activeTaskId
    const editorShown = (taskId: string) =>
      !!api.taskUi[taskId]?.views.some((v) => v.id === api.taskUi[taskId]?.activeViewId && v.kind !== 'agent')
    return {
      ...api,
      setSidebar: (sidebar) => {
        const taskId = api.ui.activeTaskId
        if (workspaceToolOf(sidebar) && taskId && !editorShown(taskId))
          change((current) => current.setSidebar(sidebar), 'editor', true)
        else api.setSidebar(sidebar)
      },
      openView: (taskId, view) => {
        const opening = view.kind !== 'agent' && !editorShown(taskId)
        if (active(taskId) && opening) change((current) => current.openView(taskId, view), 'editor', true)
        else api.openView(taskId, view)
      },
      activateView: (taskId, viewId) => {
        const view = api.taskUi[taskId]?.views.find((v) => v.id === viewId)
        const opening = !!view && view.kind !== 'agent' && !editorShown(taskId)
        if (active(taskId) && opening) change((current) => current.activateView(taskId, viewId), 'editor', true)
        else api.activateView(taskId, viewId)
      },
      hideWorkspace: (taskId) =>
        active(taskId) ? change((current) => current.hideWorkspace(taskId), 'workspace') : api.hideWorkspace(taskId),
      showWorkspace: (taskId) =>
        active(taskId)
          ? change((current) => current.showWorkspace(taskId), 'workspace', true)
          : api.showWorkspace(taskId),
      toggleRightPanel: (taskId) =>
        active(taskId)
          ? change(
              (current) => current.toggleRightPanel(taskId),
              'right',
              () => {
                const current = latestPanelApi.current
                return !current.workspaceVisible(taskId)
              },
            )
          : api.toggleRightPanel(taskId),
      closeView: (taskId, viewId) =>
        runtime.terminals.closeAfterTerminalCheck([viewId], () => {
          const scope = closingPanel(api.taskUi[taskId], [viewId])
          if (active(taskId) && scope && !(scope === 'editor') && !api.dirty[viewId])
            change((current) => current.closeView(taskId, viewId), scope)
          else api.closeView(taskId, viewId)
        }),
      closeViews: (taskId, viewIds) =>
        runtime.terminals.closeAfterTerminalCheck(viewIds, () => {
          const scope = closingPanel(api.taskUi[taskId], viewIds)
          if (active(taskId) && scope && !viewIds.some((id) => api.dirty[id]))
            change((current) => current.closeViews(taskId, viewIds), scope)
          else api.closeViews(taskId, viewIds)
        }),
      showChat: (taskId) =>
        active(taskId) && editorShown(taskId)
          ? change((current) => current.showChat(taskId), 'editor')
          : api.showChat(taskId),
    }
  }, [api, runtime])

  const latestActionsApi = useRef(animatedApi)
  latestActionsApi.current = animatedApi
  const actions = useMemo<WorkspaceActions>(
    () => ({
      task: (taskId) => latestActionsApi.current.task(taskId),
      newTask: (projectId) => latestActionsApi.current.newTask(projectId),
      refresh: () => latestActionsApi.current.refresh(),
      showTask: (task) => latestActionsApi.current.showTask(task),
      changeThread: (taskId, patch, call, key) => latestActionsApi.current.changeThread(taskId, patch, call, key),
      openTask: (taskId, size) => latestActionsApi.current.openTask(taskId, size),
      openView: (taskId, view) => latestActionsApi.current.openView(taskId, view),
      consumeSourceNavigation: (taskId, viewId, requestId) =>
        latestActionsApi.current.consumeSourceNavigation(taskId, viewId, requestId),
    }),
    [],
  )

  // Published for views of other hosts (`useWorkspaceOf`) once restored; the active store is also the context below.
  useLayoutEffect(() => published.publish(hostId, loaded ? animatedApi : null), [hostId, animatedApi, loaded])
  useLayoutEffect(() => () => published.publish(hostId, null), [hostId])
  useLayoutEffect(
    () => shells.publish(hostId, { api: animatedApi, actions, runtime, loaded }),
    [hostId, animatedApi, actions, runtime, loaded],
  )
  useLayoutEffect(() => () => shells.publish(hostId, null), [hostId])

  return null
})
