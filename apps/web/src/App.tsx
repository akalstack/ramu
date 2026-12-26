import { useDesktopPresence } from './views/agent/lib/threadViewing'
import { isConversation } from '@ramu/shared/chat/conversations'
import { ProjectIcon } from './components/project-icon'
import { closeResources, ResourcesPage, ResourcesStatus, useResourcesPage } from './chat/ResourcesStatus'
import { SwitchBranchDialog } from './git/SwitchBranchDialog'
import { FinishThreadDialog } from './chat/FinishThreadDialog'
import { PendingThreadDelivery } from './composer/WaitingThreads'
import { ToolSyncDelivery } from './connectors/toolSync'
import { PersonalMemorySync } from './workspace/PersonalMemorySync'
import { useHostWriteAccess } from './composer/useHostWriteAccess'
import { presentBrowser } from './views/browserPane'
import { FIRST_RUN_EVENT, Onboarding } from './onboarding/Onboarding'
import { offerPairLink } from './pairLink'
import { BackgroundActivity } from './chat/BackgroundActivity'
import { AppUpdateButton } from './settings/AppUpdates'
import { animatePanelChange, cancelPanelMotion } from './workspace/panelMotion'
import { errorText } from './lib/errors'
import { resetPanelLayouts, usePanelWidth, useSidebarWidth } from './workspace/panelLayout'
import { createPortal, flushSync } from 'react-dom'
import { useChatHeaderSlot } from './workspace/chatHeaderSlot'
import { t, useLanguage } from './i18n'
import { ProviderSetupTerminal } from './models/ProviderSetupTerminal'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { SeparatorOverlay, usePanelRef, type Layout, type PanelSize } from 'react-resizable-panels'
import { Button } from '@/components/desktop-button'
import { STATUS_ITEM_CLASS } from '@/components/button-classes'
import { Monitor, PanelLeftClose, PanelLeftOpen, PanelRight } from '@/icons'
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { buildCommands, formatKeys, useKeybindings } from './commands'
import { applyShortcutOverrides, useShortcutOverrides } from './shortcutOverrides'
import { OpenThreadMenu, ThreadTitleMenu } from './workspace/ThreadTitle'
import { backToThreads, useBesideShown } from './workspace/ThreadsTab'
import { closeEscapeCover, paneHost, paneKey, setShownBeside } from './workspace/besideThreads'
import { useChatNeedsPerson, useChatWork } from './work/useChatWork'
import { useHandler } from './lib/steadyProps'
import { AppSidebar, TitleNav } from './navigation/AppSidebar'
import { SidebarPeek } from './navigation/SidebarPeek'
import { useStartChat } from './chat/newChat'
import { useInAppChatHosts } from './navigation/SidebarChats'
import { HostsFooter } from './navigation/HostsFooter'
import { PairDialog } from './settings/access/ConnectDevice'
import { Palette } from './palette/Palette'
import type { PaletteMode } from './palette/sources'
import { invoke, invokerFor, ramu } from './ipc'
import { useHeldShells, useUnseenTerminalOutput } from './workspace/terminalActivity'
import type { MenuEntry } from './Menu'
import { ProtectedSyncDialog } from './git/ProtectedSyncDialog'
import { useAutoFetch } from './git/GitControls'
import { isGitBusy, useGitBusy, withGitBackground } from './git/gitBusy'
import { CommitDialog } from './git/CommitDialog'
import { CreatePullRequestHost } from './git/CreatePullRequestHost'
import { PublishRepositoryHost } from './git/PublishRepositoryHost'
import { PairingRequestDialog } from './settings/PairingRequestDialog'
import { PermissionRequestDialog } from './settings/PermissionRequestDialog'
import { PairBackDialog } from './settings/PairBackDialog'
import { IdentityMismatchDialog } from './settings/IdentityMismatchDialog'
import { ProblemReporter } from './problems/ReportProblemDialog'
import { openReportProblem } from './problems/reportProblem'
import { ChatContextHost } from './chat/ChatContextDialog'
import { InstructionsHost } from './chat/InstructionsDialog'
import { Notifications, notifyError } from './chat/Notifications'
import { WindowViewerLayer } from './chat/WindowViewerLayer'
import { TitleTooltips } from './TitleTooltips'
import { AppSettingsProvider, useAppSettings } from './settings/AppSettings'
import { ModelSetsProvider } from './models/ModelSets'
import type { SettingsSection } from './settings/SettingsPage'
import { PageNotices } from './pages/PageNotices'
import { nextWaiting } from '@ramu/shared/needsYouOrder'
import { NeedsYouPage } from './needs-you/NeedsYouPage'
import { waitingDestination, waitingOrderFromItems, WaitingThreadsProvider } from './needs-you/NextWaiting'
import { PullRequestsPage, showPullRequest, useOpenPullRequestRows } from './git/PullRequestsPage'
import { openShownThreadPullRequest } from './git/openThreadPullRequest'
import { RoutinesPage } from './routines/RoutinesPage'
import { ArchivedThreadsDialog } from './work/ArchivedThreadsDialog'
import { ARCHIVED_THREADS_EVENT, showArchivedThreads } from './work/showArchivedThreads'
import { SidebarThreads } from './navigation/SidebarThreads'
import { SectionMount } from './navigation/SectionLayout'
import {
  newActionOf,
  railBadges,
  sectionOf,
  sectionSidebar,
  showsThread,
  SECTIONS,
  type Section,
} from '@ramu/shared/sections'
import { LINK_TARGET_KEY, linkTargetFrom, pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { deviceStorage } from './deviceStorage'
import { useNeedsYouItems } from './needs-you/useNeedsYouItems'
import { LiveView } from './liveView/LiveView'
import { AUTO_PROJECT, NO_PROJECT, type Task } from '@ramu/shared/types'
import { CustomizePage, IssuesPage, PagesPage, SettingsPanel, UsageDialog } from './deferredViews'
import { UsageMeter } from './settings/Usage'
import { filteredHost } from './sidebar/threadFilters'
import { badgeText, needsYouThreadKeys, pullRequestsWaitingElsewhere } from '@ramu/shared/countBadges'
import { CheckoutSwitcher, NavigationMemory } from './workspace/ProjectSwitcher'
import { OpenProjectActions } from './workspace/ProjectActions'
import { ThreadSummary } from './workspace/ThreadSummary'
import { runProjectAction, useProjectActions, WindowActions } from './WindowActions'
import { SearchChats } from './chat/SearchChats'
import { CommitPushButton } from './git/CommitPushButton'
import { CreateEntryDialog } from './workspace/CreateEntryDialog'
import { AddProjectDialog } from './workspace/AddProjectDialog'
import { ThreadProgress } from './workspace/ThreadProgress'
import { NewThread, newThreadFromLink } from './NewThread'
import { ChatStart } from './chat/ChatStart'
import { promptLinkProject, type PromptLink } from '@ramu/shared/promptLink'
import { BootScreen } from './Brand'
import { glideColumn, slideIn, slideOut } from './workspace/paneMotion'
import { useComputers } from './workspace/computers'
import { useAddProject } from './workspace/addProject'
import { HostNavigation } from './workspace/HostNavigation'
import { ActiveHostSettings } from './settings/hostPreferences'
import { HostSelectionProvider, useHostSelection } from './workspace/HostSelection'
import { NAVIGATE_EVENT } from './workspace/navigateEvent'
import { useNavHistory } from './navigation/useNavHistory'
import { useEscapeLeavesThread } from './navigation/leaveThread'
import { reselectShowsThreadList } from './navigation/railReselect'
import { useHost } from './workspace/HostProvider'
import { useProjectIdentity } from './workspace/identities'
import { IdentityChip } from './settings/IdentityChip'
import { keepPanes, type KeptPane } from './workspace/keptPanes'
import { TaskPane } from './workspace/TaskPane'
import { openPlugin, openToolSettings, toolPageOf } from './connectors/openToolSettings'
import {
  isWorkspaceCtx,
  worktreeCtx,
  projectCtx,
  useHostRuntime,
  PaneStore,
  publishedStore,
  useWorkspace,
  WorkspaceProvider,
} from './workspace/workspace'
import { EMPTY_TASK_UI, NEW_CHAT, NEW_CHAT_EVENT, panelTabs, THREADS_VIEW } from './workspace/workspaceModel'
import { useChatHidden, useThreadAsked } from './workspace/layoutPrefs'
import { listRange, panelContent } from './workspace/paneSizes'
import { useSidebarRoom } from './workspace/useRoom'

/** Below this window width the list column folds behind the sidebar toggle. */
const NARROW_WINDOW = 900

function useNarrowWindow() {
  const [narrow, setNarrow] = useState(() => window.innerWidth < NARROW_WINDOW)
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${NARROW_WINDOW - 1}px)`)
    const update = () => setNarrow(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return narrow
}

/** How long a clicked pull request link waits to learn whether Ramu lists it before it opens as a link. */
const PULL_REQUEST_LOOKUP_MS = 1500
/** How long a prompt link naming a project waits for the host's projects before it opens without one. */
const PROMPT_LINK_PROJECTS_WAIT_MS = 5000

export function App({ onReady }: { onReady?: () => void }) {
  useLanguage()

  return (
    <AppSettingsProvider>
      <HostSelectionProvider>
        {(activeHost) => (
          <>
            <HostNavigation />
            <WorkspaceProvider activeHost={activeHost}>
              {(loaded) =>
                loaded ? (
                  <ActiveHostSettings>
                    <ModelSetsProvider>
                      <ReadyShell onReady={onReady} />
                    </ModelSetsProvider>
                  </ActiveHostSettings>
                ) : (
                  <BootScreen />
                )
              }
            </WorkspaceProvider>
          </>
        )}
      </HostSelectionProvider>
    </AppSettingsProvider>
  )
}

function ReadyShell({ onReady }: { onReady?: () => void }) {
  useLanguage()

  useEffect(() => {
    onReady?.()
  }, [onReady])
  return (
    <>
      <Shell />
      <LiveView />
      <Onboarding />
    </>
  )
}

function Shell() {
  const language = useLanguage()

  const ws = useWorkspace()
  const computers = useComputers()
  // A host hears while this app is in use, so it sends the phone nothing the app is already showing.
  useDesktopPresence(
    (computers?.computers ?? []).filter((computer) => computer.status === 'connected').map((computer) => computer.id),
  )
  const hostEvents = useHostRuntime()
  const { activeHost, select } = useHostSelection()
  const { id: shownHost, invoke: hostInvoke } = useHost()
  const { ui } = ws
  const needsYouItems = useNeedsYouItems()
  const { model: needsYouModel, count: needsYouCount } = needsYouItems
  const waitingOrder = useMemo(() => waitingOrderFromItems(needsYouItems), [needsYouItems])
  const openPullRequests = useOpenPullRequestRows()
  const addProject = useAddProject()
  const [createRoutineRequested, setCreateRoutineRequested] = useState(false)
  const [palette, setPalette] = useState<PaletteMode | null>(null)
  const [sidebarHidden, setSidebarHidden] = useState(false)
  // The notification bell draws in the sidebar's header, or in the window bar while the sidebar is hidden.
  // Every section is the sidebar and its content. A thread shows in the center only in Threads, wherever it was
  // opened from; every other section draws its own center.
  const section = sectionOf(ui.sidebar)
  const landing = ui.sidebar === 'projects' && !ui.activeTaskId
  const threadShown = showsThread(ui, !!ws.composing)
  // Resources covers a thread or a new project: it has a header of its own, and Esc leaves only it.
  const resourcesShown = useResourcesPage().open
  // An open thread takes the whole pane, so Esc leaves it.
  const threadFillsPane = section === 'threads' && threadShown && !ws.composing && !!ui.activeTaskId
  const pageShown = !threadShown
  // A shown thread's chat column holds its title bar, so the workspace panel beside it runs from the window's top.
  const headerSlot = useChatHeaderSlot()
  const inChatHeader = !pageShown && !!headerSlot
  const navHistory = useNavHistory({
    ws,
    location: {
      host: shownHost,
      sidebar: ui.sidebar,
      taskId: threadShown && !ws.composing ? ui.activeTaskId : null,
      composing: threadShown ? ws.composing : null,
    },
    select,
  })
  // Esc, like ⌘[, goes back from a thread that fills the pane; with nothing to go back to it opens Work's list.
  // What covers the conversation, or a thread open beside it, closes first.
  useEscapeLeavesThread(threadFillsPane && !resourcesShown, () => {
    if (!closeEscapeCover()) navHistory.backOr(() => ws.showSection('projects', null))
  })
  const { preferences } = useAppSettings()
  // The sidebar width is shared by every host's window (device-wide); `preferences.sidebarWidth` only seeds it.
  const [chosenSidebar, setSidebarWidth] = useSidebarWidth(preferences.sidebarWidth)
  // In a narrow window the sidebar folds away and its toggle brings it back over the same space.
  const narrowWindow = useNarrowWindow()
  // With the panel open it narrows first, and folds as soon as the chat and the panel do not both fit beside it.
  const shownWorkspace = ui.activeTaskId ? ws.workspaceOf(ui.activeTaskId) : ''
  const [chatHidden] = useChatHidden(shownWorkspace)
  const threadAsked = useThreadAsked(shownWorkspace)
  const panelBeside =
    threadFillsPane &&
    !chatHidden &&
    !threadAsked &&
    !!ui.activeTaskId &&
    // A project shown on its files alone has no chat to make room for.
    (!isWorkspaceCtx(ui.activeTaskId) || !!ws.composing) &&
    ws.workspaceVisible(ui.activeTaskId)
  const sidebarRoom = useSidebarRoom(
    panelBeside ? panelContent(panelTabs(ws.taskUi[shownWorkspace] ?? EMPTY_TASK_UI)) : null,
    chosenSidebar,
  )
  const sidebarWidth = sidebarRoom.width
  const narrow = narrowWindow || !sidebarRoom.fits
  const [narrowOpen, setNarrowOpen] = useState(false)
  const sidebarCollapsed = narrow ? !narrowOpen : sidebarHidden
  const narrowRef = useRef(narrow)
  narrowRef.current = narrow
  useEffect(() => setNarrowOpen(false), [narrow])
  const toggleSidebar = () =>
    animatePanelChange(
      () => (narrowRef.current ? setNarrowOpen((open) => !open) : setSidebarHidden((hidden) => !hidden)),
      'sidebar',
      () => !!document.querySelector('.shell.no-sidebar'),
    )
  /*
   * Only Threads shows a thread, so coming back to it puts back the thread it showed (or New thread's landing when it
   * was left mid-draft). Every other section keeps its own selection by staying mounted (SectionMount).
   */
  const showSectionRef = useRef<(section: Section) => void>(() => {})
  const showSection = (next: Section) => {
    if (next === 'usage') return setUsageOpen(true)
    closeResources()
    if (next === section) {
      // Pressing Threads again goes back to its list, which kept its filters and scroll, never to the thread left last.
      if (next === 'threads' && reselectShowsThreadList(ui, !!ws.composing)) ws.showSection('projects', null)
      return
    }
    const known = (id: string | null | undefined) => (id && ws.tasks.some((task) => task.id === id) ? id : null)
    if (next === 'threads') ws.showSection(sectionSidebar('threads'), ws.composing ? null : known(ui.activeTaskId))
    else ws.setSidebar(sectionSidebar(next))
  }
  showSectionRef.current = showSection
  // A window saved on Usage, which now opens over the window, opens on Threads with Usage over it.
  useEffect(() => {
    if (section !== 'usage') return
    ws.setSidebar(sectionSidebar('threads'))
    setUsageOpen(true)
  }, [section, ws])
  // A window saved on Ramu's chat, which threads replaced, opens on Threads with the thread it had open.
  useEffect(() => {
    if ((section as string) === 'ramu') ws.setSidebar(sectionSidebar('threads'))
  }, [section, ws])
  const currentSidebarWidth = useRef(sidebarWidth)
  currentSidebarWidth.current = sidebarWidth
  // The sidebar, main area and tools column are panels of one group. Their default sizes always mirror the
  // current ones, so the group keeps them when another panel joins or leaves.
  const sidebarPanel = usePanelRef()
  const [navWidth, setNavWidth] = useState(sidebarWidth)
  const [expandedWidth, setExpandedWidth] = useState(sidebarWidth)
  const onSidebarResize = (size: PanelSize) => {
    const width = Math.round(size.inPixels)
    setNavWidth(width)
    const collapsed = sidebarPanel.current?.isCollapsed() ?? width === 0
    if (width > 0 && !collapsed) setExpandedWidth(width)
    // A narrow window folds the list itself; only a fold the person made in a wide one is remembered.
    if (!narrowRef.current) setSidebarHidden((hidden) => (hidden === collapsed ? hidden : collapsed))
  }
  // Dragging remembers sizes: the sidebar width and the tools column are device-wide layout sizes.
  const onShellLayout = (_layout: Layout, meta: { isUserInteraction: boolean }) => {
    if (!meta.isUserInteraction) return
    const sidebar = Math.round(sidebarPanel.current?.getSize().inPixels ?? 0)
    if (sidebar > 0 && sidebar !== currentSidebarWidth.current) setSidebarWidth(sidebar)
  }
  // The list stays drawn until the sidebar has slid away.
  const [sidebarDrawn, setSidebarDrawn] = useState(!sidebarCollapsed)
  if (!sidebarCollapsed && !sidebarDrawn) setSidebarDrawn(true)
  const sidebarSettled = useRef(false)
  useLayoutEffect(() => {
    const panel = sidebarPanel.current
    const surface = document.getElementById('workspace-sidebar')
    if (!panel || !surface) return
    const opening = !sidebarCollapsed
    // A divider dragged shut has already moved everything, and the window's first layout moves nothing.
    const toggling = sidebarCollapsed !== panel.isCollapsed() && sidebarSettled.current
    sidebarSettled.current = true
    if (opening && panel.isCollapsed()) panel.expand()
    if (!opening && !panel.isCollapsed()) panel.collapse()
    if (!toggling) {
      if (!opening) setSidebarDrawn(false)
      return
    }
    // The work area lands in one step; the sidebar slides over it and the reading column glides to its new middle.
    glideColumn((opening ? -expandedWidth : expandedWidth) / 2)
    if (opening) slideIn([surface], { axis: 'x', distance: -expandedWidth })
    else slideOut(surface, { axis: 'x', distance: -expandedWidth }, () => flushSync(() => setSidebarDrawn(false)))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [sidebarCollapsed] by design; the values it reads beyond these are current as of that run
  }, [sidebarCollapsed])
  usePanelWidth(sidebarPanel, sidebarWidth, !sidebarCollapsed)
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('appearance')
  const [settingsTarget, setSettingsTarget] = useState<string | undefined>()
  const [settingsHost, setSettingsHost] = useState<string | undefined>()
  // Closing: off the screen, still saving its last changes.
  const [settingsState, setSettingsState] = useState<'open' | 'closing' | 'closed'>('closed')
  const settingsOpen = settingsState === 'open'
  const closeSettings = useCallback(() => setSettingsState((state) => (state === 'open' ? 'closing' : state)), [])
  // Usage opens over the window, as Settings does, so its charts and tables have room.
  const [usageOpen, setUsageOpen] = useState(false)
  const [searchingChats, setSearchingChats] = useState(false)
  // Archived threads list nowhere else; their page opens over the window from Settings, the command menu or search.
  const [archivedOpen, setArchivedOpen] = useState(false)
  useEffect(() => {
    const open = () => {
      setSearchingChats(false)
      setArchivedOpen(true)
    }
    window.addEventListener(ARCHIVED_THREADS_EVENT, open)
    return () => window.removeEventListener(ARCHIVED_THREADS_EVENT, open)
  }, [])
  // What opens somewhere else, such as a notification, is never left behind a page drawn over the window.
  useEffect(() => {
    const leave = () => {
      closeSettings()
      setUsageOpen(false)
      setSearchingChats(false)
      setArchivedOpen(false)
      closeResources()
    }
    window.addEventListener(NAVIGATE_EVENT, leave)
    return () => window.removeEventListener(NAVIGATE_EVENT, leave)
  }, [closeSettings])
  const [connectingPhone, setConnectingPhone] = useState(false)
  useEffect(() => {
    const open = () => setConnectingPhone(true)
    window.addEventListener('ramu:connect-phone', open)
    return () => window.removeEventListener('ramu:connect-phone', open)
  }, [])
  // Anything can move to a section by name, such as the status bar's usage meter opening Usage.
  useEffect(() => {
    const open = (event: Event) => {
      const section = (event as CustomEvent<unknown>).detail
      if (typeof section !== 'string' || !(SECTIONS as readonly string[]).includes(section)) return
      showSectionRef.current(section as Section)
      // The thread list lives in the sidebar, so asking for it (a project's threads, the archived ones) shows the sidebar.
      if (section === 'threads') {
        setSidebarHidden(false)
        setNarrowOpen(true)
      }
    }
    window.addEventListener('ramu:section', open)
    return () => window.removeEventListener('ramu:section', open)
  }, [])
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ section?: SettingsSection; target?: string; host?: string }>).detail
      // Connectors, MCP servers and Skills are the Customize place; links and commands naming them as Settings land there.
      const toolPage = toolPageOf(detail?.section, detail?.target)
      if (toolPage) return openToolSettings(toolPage)
      setSettingsSection(detail?.section ?? 'appearance')
      setSettingsTarget(detail?.target)
      setSettingsHost(detail?.host)
      setSettingsState('open')
    }
    const off = ramu.on('menu:action', ({ action }) => {
      if (action === 'report-problem') return openReportProblem()
      if (action === 'first-run') return window.dispatchEvent(new Event(FIRST_RUN_EVENT))
      window.dispatchEvent(
        new CustomEvent('ramu:settings', {
          detail:
            action === 'check-updates' ? { section: 'about', target: 'Check app updates' } : { section: 'appearance' },
        }),
      )
      if (action === 'check-updates')
        void invoke('updates.check').catch((reason) => notifyError(errorText(reason), 'Updates'))
    })
    const offLink = ramu.on('pair:link', ({ link }) => {
      offerPairLink(link)
      window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'remote' } }))
    })
    // A copied link to Ramu's chat, which threads replaced, opens the thread list.
    // Settings closes when an action inside it moves the person to a thread, such as starting a theme thread.
    window.addEventListener('ramu:settings', open)
    window.addEventListener('ramu:settings-close', closeSettings)
    return () => {
      window.removeEventListener('ramu:settings-close', closeSettings)
      off()
      offLink()
      window.removeEventListener('ramu:settings', open)
    }
  }, [closeSettings])

  // A `ramu://new` link opens New thread on the host on screen, its prompt in the box and its project chosen when one
  // there matches. One opened as Ramu starts can come before the host's projects, so a link naming a project waits a
  // few seconds for them.
  const [promptLink, setPromptLink] = useState<PromptLink | null>(null)
  useEffect(() => ramu.on('prompt:link', setPromptLink), [])
  const openPromptLink = useRef((_link: PromptLink) => {})
  openPromptLink.current = (link) => {
    const projectId = promptLinkProject(ws.projects, link.project)?.id ?? null
    window.dispatchEvent(new Event('ramu:settings-close'))
    newThreadFromLink({ prompt: link.prompt, host: shownHost, projectId })
    select(shownHost, projectId ? { kind: 'new', projectId } : { kind: 'new' })
  }
  const projectsKnown = ws.projects.length > 0
  // A `ramu://plugin/<name>` link, such as getramu.dev's Open in Ramu, opens Customize → Browse on that plugin.
  useEffect(() => ramu.on('plugin:link', ({ name }) => openPlugin(name)), [])
  useEffect(() => {
    if (!promptLink) return
    const open = () => {
      setPromptLink(null)
      openPromptLink.current(promptLink)
    }
    if (!promptLink.project || projectsKnown) return open()
    const timer = window.setTimeout(open, PROMPT_LINK_PROJECTS_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [promptLink, projectsKnown])

  // Saved project actions join the command list, so they show in the palette and their shortcuts work everywhere.
  const actionContext = ui.activeTaskId
  const projectActions = useProjectActions(actionContext ? ws.projectOf(actionContext)?.id : undefined)
  /** The host the sidebar's list is narrowed to, while it is still paired: New thread starts there. */
  const listHost = () => {
    const only = filteredHost()
    return only && computers?.computers.some((computer) => computer.id === only) ? only : null
  }
  /** New thread, on the host the window is scoped to, else the one the list is narrowed to, else the one on screen. */
  const startThread = () => {
    const there = computers?.scope ?? listHost()
    if (there && (computers?.scope || there !== shownHost)) select(there, { kind: 'new' })
    else {
      if (section !== 'threads') ws.showSection('projects')
      ws.newTask()
    }
  }
  /** Brings the open thread in front of the page over it, for what opens in its panel. */
  const showThreadPane = () => {
    closeResources()
    if (!threadShown) ws.showSection('projects')
  }
  const latestShowThreadPane = useRef(showThreadPane)
  latestShowThreadPane.current = showThreadPane
  // Undefined with chats off on every host, so only threads are offered.
  const openNewChat = useStartChat()
  const canChat = !!openNewChat
  const latestStartChat = useRef(() => {})
  latestStartChat.current = () => {
    closeResources()
    if (openNewChat) openNewChat()
    else ws.newTask(NEW_CHAT)
  }
  const startChat = useMemo(() => (canChat ? () => latestStartChat.current() : undefined), [canChat])
  useEffect(() => {
    const start = () => latestStartChat.current()
    window.addEventListener(NEW_CHAT_EVENT, start)
    return () => window.removeEventListener(NEW_CHAT_EVENT, start)
  }, [])
  const lastWaiting = useRef<{ key: string; index: number } | null>(null)
  const activeThreadKey =
    threadShown && !ws.composing && ui.activeTaskId && !isWorkspaceCtx(ui.activeTaskId)
      ? `${shownHost}:${ui.activeTaskId}`
      : null
  const activeWaitingIndex = activeThreadKey
    ? waitingOrder.findIndex((entry) => `${entry.host}:${entry.taskId}` === activeThreadKey)
    : -1
  if (activeThreadKey && activeWaitingIndex >= 0) {
    lastWaiting.current = { key: activeThreadKey, index: activeWaitingIndex }
  }
  const nextNeedsYouRef = useRef<() => void>(() => {})
  nextNeedsYouRef.current = () => {
    const current =
      threadShown && !ws.composing && ui.activeTaskId && !isWorkspaceCtx(ui.activeTaskId)
        ? { host: shownHost, taskId: ui.activeTaskId }
        : null
    const lastIndex = activeThreadKey && lastWaiting.current?.key === activeThreadKey ? lastWaiting.current.index : null
    const { next } = nextWaiting(waitingOrder, current, lastIndex)
    if (next) select(next.host, waitingDestination(next))
  }
  const builtCommands = useMemo(
    () => [
      ...buildCommands(
        {
          ...ws,
          newTask: (projectId) => {
            const there = computers?.scope ?? listHost()
            if (projectId === undefined && there && (computers?.scope || there !== shownHost))
              select(there, { kind: 'new' })
            else ws.newTask(projectId)
          },
        },
        {
          invoke: hostInvoke,
          hostId: shownHost,
          openPalette: setPalette,
          toggleSidebar,
          resetPaneSizes: () => {
            ws.resetLayoutSizes()
            resetPanelLayouts()
          },
          addProject: () => void addProject.add(),
          createRoutine: () => {
            setCreateRoutineRequested(true)
            ws.setSidebar('routines')
          },
          showSection,
          nextNeedsYou: () => nextNeedsYouRef.current(),
          newChat: startChat,
          newInSection: () => {
            if (newActionOf(section) === 'routine') setCreateRoutineRequested(true)
            else startThread()
          },
          leavePages: closeResources,
          showSearch: () => {
            ws.setSidebar('search')
            // Once the panel shows it: a hidden field takes no focus.
            requestAnimationFrame(() => window.dispatchEvent(new Event('ramu:focus-search')))
          },
        },
      ),
      // ⌘K is left to the editor's own chords while a file has focus.
      {
        id: 'chat.archived',
        title: t('Archived projects and threads'),
        category: t('Thread'),
        run: showArchivedThreads,
      },
      // ⌘K searches every host: threads, pull requests, settings and actions.
      {
        id: 'search.everything',
        title: t('Search everything'),
        category: t('View'),
        keys: 'mod+k',
        run: () => setPalette('all'),
        when: () => !document.activeElement?.closest('.monaco-editor'),
      },
      {
        id: 'chat.search',
        title: t('Search thread messages'),
        category: t('Thread'),
        keys: 'mod+shift+k',
        run: () => setSearchingChats(true),
        when: () => !document.activeElement?.closest('.monaco-editor'),
      },
      {
        id: 'view.back',
        title: t('Go back'),
        category: t('View'),
        keys: 'mod+[',
        run: navHistory.back,
        // The editor outdents with these keys.
        when: () => !document.activeElement?.closest('.monaco-editor'),
      },
      {
        id: 'view.forward',
        title: t('Go forward'),
        category: t('View'),
        keys: 'mod+]',
        run: navHistory.forward,
        when: () => !document.activeElement?.closest('.monaco-editor'),
      },
      ...(actionContext
        ? projectActions.map((action) => ({
            id: `action.${action.id}`,
            title: t('Run action: {0}', { '0': action.name }),
            category: t('Actions'),
            keys: action.keys,
            run: () => {
              showThreadPane()
              runProjectAction(ws, actionContext, action)
            },
          }))
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [ws, computers?.scope, select, hostInvoke, language, actionContext, ...] by design; the values it reads beyond these are current as of that run
    [
      ws,
      computers?.scope,
      select,
      hostInvoke,
      language,
      actionContext,
      section,
      projectActions,
      addProject.busy,
      startChat,
    ],
  )
  // The person's own keys, set in Settings › Shortcuts, replace the defaults everywhere a key is matched or shown.
  const [shortcutOverrides] = useShortcutOverrides()
  const commands = useMemo(
    () => applyShortcutOverrides(builtCommands, shortcutOverrides),
    [builtCommands, shortcutOverrides],
  )
  useKeybindings(commands, palette === null && !settingsOpen && !searchingChats && !archivedOpen)
  useEffect(() => {
    const openFile = () => setPalette('files')
    window.addEventListener('ramu:open-file', openFile)
    return () => window.removeEventListener('ramu:open-file', openFile)
  }, [])
  // The palette's own shortcuts still close it while it is open.
  useEffect(() => {
    if (palette === null) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        setPalette(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [palette])

  // A page the agent asks the person to look at shows on the thread's Browser chip; it never opens over the chat.
  useEffect(() => ramu.on('browser:present', (tab) => presentBrowser(tab)), [])
  useEffect(
    () => hostEvents.on('hostBrowser:present', (tab) => presentBrowser({ ...tab, hostId: activeHost })),
    [hostEvents, activeHost],
  )

  // A clicked pull request link opens Ramu's own view when this host lists that pull request; any other one opens as
  // an ordinary link does on this device.
  useEffect(
    () =>
      ramu.on('pull-request:open-link', ({ url }) => {
        // The thread on screen opens its own pull request as a tab beside it, with nothing to look up first.
        if (openShownThreadPullRequest(ws, url)) return
        const key = pullRequestLinkKey(url)
        const listed = async (closed: boolean) =>
          (await invokerFor(activeHost)('forge.allPullRequests', closed, false)).some((repo) =>
            repo.pullRequests.some((pr) => pullRequestLinkKey(pr.url) === key),
          )
        const asLink = () => {
          const taskId = ws.ui.activeTaskId
          if (linkTargetFrom(deviceStorage.getItem(LINK_TARGET_KEY)) === 'integrated' && taskId) {
            latestShowThreadPane.current()
            ws.openView(taskId, { kind: 'browser', url })
          } else void ramu.invoke('app.openExternal', url).catch(() => {})
        }
        // Listing every pull request can take seconds on a large forge, and a click must not hang on it: open and
        // closed are asked together, and with no answer soon the link opens as an ordinary one instead.
        let settled = false
        const finish = (open: () => void) => {
          if (settled) return
          settled = true
          open()
        }
        const timer = setTimeout(() => finish(asLink), PULL_REQUEST_LOOKUP_MS)
        void Promise.all([listed(false), listed(true)])
          .then(([open, closed]) =>
            finish(() => (open ? showPullRequest(ws, url, false) : closed ? showPullRequest(ws, url, true) : asLink())),
          )
          .catch(() => finish(asLink))
          .finally(() => clearTimeout(timer))
      }),
    [ws, activeHost],
  )

  // A clicked link the person chose to open in the integrated browser opens as a tab in the thread on screen; with no
  // thread open there is nowhere to put it, so it goes to their own browser instead of being lost.
  useEffect(
    () =>
      ramu.on('browser:open-link', ({ url }) => {
        const taskId = ws.ui.activeTaskId
        if (taskId) {
          latestShowThreadPane.current()
          ws.openView(taskId, { kind: 'browser', url })
        } else void ramu.invoke('app.openExternal', url).catch(() => {})
      }),
    [ws],
  )

  // The start screen shows for New chat, and when nothing is open yet.
  useEffect(() => {
    const show = () => ws.setSidebar('artifacts')
    window.addEventListener('ramu:open-page', show)
    return () => window.removeEventListener('ramu:open-page', show)
  }, [ws])
  // Auto exists only on the start screen; a project pane never opens for it.
  const composingProject = ws.composing === AUTO_PROJECT ? NO_PROJECT : ws.composing
  // A new chat has no project or pane: it draws on the start screen until its first message makes it.
  // With nothing open or chosen yet, the window opens on it too, unless this host keeps no projects.
  const projectsHere = useInAppChatHosts([shownHost])(shownHost)
  const chatStarting = ws.composing === NEW_CHAT || (landing && !ws.composing && projectsHere !== false)
  const startProject =
    section !== 'threads' || !threadShown || landing || chatStarting
      ? null
      : (composingProject ?? (!ui.activeTaskId ? NO_PROJECT : null))
  const panes = new Map<string, string>()
  for (const id of ui.openTaskIds) {
    const workspace = ws.workspaceOf(id)
    if (!panes.has(workspace) || id === ui.activeTaskId) panes.set(workspace, id)
  }
  const startContext = startProject
    ? ws.composingWorkspace
      ? worktreeCtx(ws.composingWorkspace)
      : projectCtx(startProject)
    : null
  // New chat in a project always runs in that project's pane, so it has the same rail and tools as its chats.
  if (startContext && (panes.has(startContext) || startProject !== NO_PROJECT)) panes.set(startContext, startContext)

  // A host keeps many threads open. Each pane mounts the first time it is shown, so bringing a host on screen builds
  // the one thread it opens, not all of them; the last few then stay mounted, keeping their scroll and editors.
  const visiblePane =
    [...panes].find(
      ([workspace, taskId]) =>
        threadShown && !landing && (startProject ? workspace === startContext : ui.activeTaskId === taskId),
    )?.[0] ?? null
  const visibleTask = visiblePane ? panes.get(visiblePane)! : null
  const visibleChat = visibleTask && ws.tasks.some((task) => task.id === visibleTask && isConversation(task))
  const chatShown = visibleChat ? visibleTask : null
  // The thread open beside the chat on screen is a pane of its own, drawn into the chat's Threads tab. Opened full size it
  // is the same pane, moved, so its terminals, editors and unsent text come along.
  const threadsShown = !!chatShown && ws.taskUi[chatShown]?.activeViewId === THREADS_VIEW.id
  const beside = useBesideShown(shownHost, threadsShown ? chatShown : null)
  const onScreenPanes: KeptPane[] = [
    ...(visiblePane && visibleTask
      ? [
          {
            key: paneKey(shownHost, visiblePane),
            host: shownHost,
            workspace: visiblePane,
            taskId: visibleTask,
            beside: false,
          },
        ]
      : []),
    ...(beside
      ? [
          {
            key: paneKey(beside.host, beside.workspace),
            host: beside.host,
            workspace: beside.workspace,
            taskId: beside.taskId,
            beside: true,
          },
        ]
      : []),
  ]
  const [recentPanes, setRecentPanes] = useState<readonly KeptPane[]>([])
  const holdsEdits = (pane: KeptPane) => {
    // Edits not saved yet live in the pane's editor, in the checkout it was opened for: its thread may have moved.
    const store = pane.host === shownHost ? ws : publishedStore(pane.host)
    return !!store?.taskUi[pane.workspace]?.views.some((view) => store.dirty[view.id])
  }
  const keptPanes = keepPanes(recentPanes, onScreenPanes, holdsEdits)
  if (keptPanes !== recentPanes) setRecentPanes(keptPanes)
  const mountedPanes = keptPanes
    .filter(
      (pane) =>
        onScreenPanes.some((shown) => shown.key === pane.key) ||
        (pane.host === shownHost
          ? panes.has(ws.workspaceOf(pane.taskId)) || (pane.beside && !!ws.task(pane.taskId))
          : holdsEdits(pane)),
    )
    // In one order, so coming on screen never moves a pane among the others.
    .sort((a, b) => (a.key < b.key ? -1 : 1))
  const besideKey = beside ? paneKey(beside.host, beside.workspace) : null
  const visibleKey = visiblePane ? paneKey(shownHost, visiblePane) : null
  const threadBeside = threadsShown && beside ? beside : null
  useLayoutEffect(() => {
    setShownBeside(threadBeside ? { host: threadBeside.host, taskId: threadBeside.taskId } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new object every render; the place is what it stands for
  }, [threadBeside?.host, threadBeside?.taskId])
  const leaveBeside = useHandler(() => {
    if (chatShown) backToThreads(shownHost, chatShown)
  })
  const openBesideFull = useHandler(() => {
    if (!beside) return
    if (beside.host === shownHost) ws.openTask(beside.taskId, 'full')
    else select(beside.host, { kind: 'task', taskId: beside.taskId, full: true })
  })
  const besideActions = useMemo(() => ({ back: leaveBeside, full: openBesideFull }), [leaveBeside, openBesideFull])

  const paneShown = threadShown && !landing && !startProject
  const activePanelState = ws.taskUi[ui.activeTaskId ? ws.workspaceOf(ui.activeTaskId) : '']
  const terminalShown =
    paneShown && activePanelState?.views.find((view) => view.id === activePanelState.activeViewId)?.kind === 'terminal'
  // Output from a terminal nobody is looking at, or shells another device opened here: a dot on the panel toggle until
  // a terminal tab is shown. A freshly opened shell's startup output doesn't count (see terminalActivity).
  const { activity } = useHostRuntime()
  const activeWorkspace = ui.activeTaskId ? ws.workspaceOf(ui.activeTaskId) : null
  const terminalUnseen = useUnseenTerminalOutput(activity, activeWorkspace)
  const heldShells = useHeldShells(activity, activeWorkspace)
  // What the Brief holds, so the badge and the list always agree. Pull requests count those waiting on the person that
  // no thread on Needs you already holds, so the two badges never count one thing twice.
  const badges = railBadges({
    needsYou: needsYouCount,
    pullRequestsWaiting: pullRequestsWaitingElsewhere(openPullRequests, needsYouThreadKeys(needsYouModel)),
  })
  // The threads the sidebar lists: every project's on this host.
  const attentionChats = ws.tasks.filter(
    (task) => task.status !== 'archived' && (ws.unread.has(task.id) || task.status === 'needs-input'),
  ).length
  const badge = (count: number, compact = false) =>
    count > 0 && (
      <span
        className={`activity-badge absolute grid place-items-center rounded-(--radius-row) [background:var(--primary)] [color:var(--primary-ink)] font-semibold leading-[1] tabular-nums pointer-events-none ${compact ? 'right-[-4px] bottom-[-3px] min-w-3 h-3 px-0.5 [box-shadow:0_0_0_1px_var(--window)] text-[length:8px]' : 'right-[-3px] bottom-[-2px] min-w-4 h-4 p-[0_4px] [box-shadow:0_0_0_2px_var(--window)] text-[length:10px]'}`}
        aria-hidden="true"
      >
        {badgeText(count)}
      </span>
    )

  const rightShown = paneShown && !!ui.activeTaskId && ws.workspaceVisible(ui.activeTaskId)
  // A closed panel says when a thread behind it asks the person something.
  const threadNeedsPerson = useChatNeedsPerson(useChatWork(), shownHost, rightShown ? null : chatShown)
  const toolButtons = (
    <nav
      className="workspace-tool-buttons [&_button[aria-pressed=true]]:text-foreground [&_button[aria-pressed=true]]:bg-(--selected) [&_>_button]:relative [&_>_button]:overflow-visible flex flex-none items-center ml-auto [-webkit-app-region:no-drag] gap-1"
      aria-label={t('Workspace controls')}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
        const target = event.target as HTMLElement
        if (!step || target.getAttribute('aria-haspopup') || target.closest('[role=menu]')) return
        // What a button opens (the thread's summary) is drawn elsewhere but reports its keys here.
        if (!event.currentTarget.contains(target)) return
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const next = buttons[buttons.indexOf(target as HTMLButtonElement) + step]
        if (!next) return
        event.preventDefault()
        next.focus()
      }}
    >
      <NavigationMemory key={shownHost} />
      <OpenProjectActions />
      {paneShown && ui.activeTaskId && <ThreadSummary taskId={ui.activeTaskId} />}
      <Button
        variant="ghost"
        size="icon-sm"
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
        aria-expanded={rightShown}
        aria-pressed={rightShown}
        aria-label={rightShown ? t('Hide workspace') : t('Show workspace')}
        title={`${rightShown ? t('Hide workspace') : t('Show workspace')} (${formatKeys('mod+alt+b')})${
          heldShells ? ` · ${t('{0} terminals opened on another device', { 0: heldShells })}` : ''
        }`}
        disabled={!ui.activeTaskId}
        onClick={() => {
          if (ui.activeTaskId) ws.toggleRightPanel(ui.activeTaskId)
        }}
      >
        <PanelRight data-icon="inline-start" />
        {threadNeedsPerson && (
          <span
            role="status"
            aria-label={t('A thread needs you')}
            className="absolute top-[3px] right-[3px] size-2 rounded-full bg-need pointer-events-none"
          />
        )}
        {(terminalUnseen || heldShells > 0) && !terminalShown && (
          <span
            role="status"
            aria-label={t('New terminal output')}
            className="absolute right-[3px] bottom-[3px] size-1.5 rounded-full bg-primary pointer-events-none"
          />
        )}
      </Button>
    </nav>
  )
  const openSettings = () => {
    setSettingsSection('appearance')
    // What an earlier link asked for is not asked for again.
    setSettingsTarget(undefined)
    setSettingsHost(undefined)
    setSettingsState('open')
  }
  const newThread = () => {
    closeResources()
    startThread()
  }
  const searchEverywhere = () => setPalette('all')
  const renderSidebar = () => (
    <AppSidebar
      current={section}
      starting={
        section === 'threads' && threadShown && (chatStarting ? 'chat' : (landing || !!startProject) && 'thread')
      }
      counts={{ needsYou: badges['needs-you'], pullRequests: badges.pulls }}
      onPlace={(place) => {
        closeResources()
        showSection(place)
      }}
      onNewThread={newThread}
      onNewChat={startChat}
      onSearch={searchEverywhere}
      threads={<SidebarThreads onNewThread={newThread} onNewChat={startChat} />}
      footer={
        <HostsFooter
          usageOpen={usageOpen}
          onUsage={() => {
            closeResources()
            showSection('usage')
          }}
          onSettings={openSettings}
        />
      }
    />
  )

  const sidebar = renderSidebar()

  // With the sidebar hidden, chats that want attention show on its toggle instead.
  const sidebarToggle = (
    <Button
      variant="ghost"
      size="icon-sm"
      className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground icon p-0 size-(--action-size) flex-none justify-center sidebar-toggle aria-expanded:bg-transparent aria-expanded:hover:bg-hover aria-expanded:text-muted-foreground aria-expanded:hover:text-foreground [&:hover:not(:disabled)]:text-foreground [-webkit-app-region:no-drag] relative overflow-visible [&_*]:[-webkit-app-region:no-drag] flex-none z-30 [-webkit-app-region:no-drag] text-muted-foreground"
      aria-expanded={!sidebarCollapsed}
      aria-controls="workspace-sidebar"
      aria-label={sidebarCollapsed ? t('Show sidebar') : t('Hide sidebar')}
      aria-description={sidebarCollapsed && attentionChats ? `${attentionChats} ${t('Threads')}` : undefined}
      title={t('{0} sidebar ({1})', { '0': sidebarCollapsed ? t('Show') : t('Hide'), '1': formatKeys('mod+b') })}
      onClick={toggleSidebar}
    >
      {sidebarCollapsed ? (
        <PanelLeftOpen size={16} strokeWidth={1.6} />
      ) : (
        <PanelLeftClose size={16} strokeWidth={1.6} />
      )}
      {sidebarCollapsed && badge(badges['needs-you'] || attentionChats)}
    </Button>
  )

  const taskHeader = <TaskHeader starting={chatStarting ? 'chat' : !!startProject || landing} tools={toolButtons} />

  return (
    <WaitingThreadsProvider items={needsYouItems} order={waitingOrder}>
      <div
        onPointerDownCapture={(event) => {
          if ((event.target as HTMLElement).closest('[role="separator"]')) cancelPanelMotion()
        }}
        className={`shell relative h-full bg-window [--titlebar-h:44px] [--collapsed-lead:calc(var(--window-controls-inset,_0px)_+_232px)] [--nav-width:var(--sidebar-w,_340px)] ${sidebarCollapsed ? ' no-sidebar' : ''}`}
        style={{ '--sidebar-w': `${expandedWidth}px`, '--nav-width': `${navWidth}px` } as React.CSSProperties}
      >
        <div
          className={`app-titlebar [&_>_.task-header]:flex-1 [&_>_.task-header]:min-w-0 [&_>_.task-header]:h-[44px] [&_>_.task-header]:p-[0_10px_0_12px] [&_>_.task-header]:bg-transparent [&_>_.task-header]:[border:0] absolute z-20 h-[var(--titlebar-h)] flex items-center [-webkit-app-region:drag] inset-[0_auto_auto_0]`}
        >
          <div
            className="sidebar-titlebar @container flex flex-none items-center gap-1 min-w-0 h-full pr-2 pl-[max(16px,_calc(var(--window-controls-inset,_0px)_+_8px))]"
            style={{
              // With the sidebar hidden, the slot still fits the window's controls and the buttons beside them.
              width: sidebarCollapsed ? 'var(--collapsed-lead)' : 'var(--nav-width)',
            }}
          >
            <TitleNav
              toggle={sidebarToggle}
              collapsed={sidebarCollapsed}
              canBack={navHistory.canBack}
              canForward={navHistory.canForward}
              onBack={navHistory.back}
              onForward={navHistory.forward}
              onNewThread={newThread}
              onNewChat={startChat}
              onSearch={searchEverywhere}
            />
          </div>
        </div>
        <SidebarPeek
          enabled={sidebarCollapsed && !narrowWindow}
          width={expandedWidth}
          locationKey={`${ui.sidebar}:${ui.activeTaskId ?? ''}`}
        >
          {renderSidebar()}
        </SidebarPeek>
        {inChatHeader && createPortal(taskHeader, headerSlot)}
        {/* Its own layer over the panel that holds its room, so it slides without its rows laying out again. */}
        <aside
          id="workspace-sidebar"
          className="sidebar absolute inset-y-0 left-0 z-10 flex min-h-0 min-w-0 flex-col overflow-hidden bg-window pt-(--titlebar-h) in-[[data-backdrop]]:bg-transparent"
          style={{ width: expandedWidth, visibility: sidebarDrawn ? 'visible' : 'hidden' }}
          inert={sidebarCollapsed}
        >
          {sidebarDrawn && sidebar}
        </aside>
        <div className="flex h-full min-w-0">
          <ResizablePanelGroup
            className="min-w-0 flex-1"
            orientation="horizontal"
            id="shell"
            onLayoutChanged={onShellLayout}
            resizePreviewMode={terminalShown ? 'separator' : undefined}
          >
            <SeparatorOverlay className="bg-[var(--pane-border-active)] -translate-x-[1.5px]" style={{ width: 4 }} />
            <ResizablePanel
              id="sidebar"
              // Seen only while the sidebar slides over it, so the work area seems to reach to its edge.
              className="bg-surface in-[[data-backdrop]]:bg-transparent"
              panelRef={sidebarPanel}
              groupResizeBehavior="preserve-pixel-size"
              collapsible
              collapsedSize={0}
              minSize={listRange('sidebar').min}
              maxSize={sidebarRoom.max}
              defaultSize={sidebarWidth}
              onResize={onSidebarResize}
            />
            {!sidebarCollapsed && (
              <ResizableHandle
                aria-label={t('Resize sidebar')}
                // Back to the automatic width.
                onDoubleClick={() => setSidebarWidth(null)}
              />
            )}
            <ResizablePanel id="main" minSize={360}>
              <main
                className="main flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface"
                // The bar of the chat and of the workspace panel beside it stands level with the window's title bar.
                style={{ '--pane-bar-h': 'var(--titlebar-h)' } as React.CSSProperties}
              >
                {!pageShown && !inChatHeader && !resourcesShown && taskHeader}
                <div className="task-area relative isolate flex-1 min-h-0 flex">
                  <SectionMount section="threads" active={section === 'threads'}>
                    {/* With no thread open the center is a new thread, as in a chat app: the sidebar holds the list.
                        `work`, the old Threads page, opens the same. */}
                    {(landing || ui.sidebar === 'work') &&
                      (chatStarting ? (
                        <ChatStart key={shownHost} />
                      ) : (
                        <NewThread
                          key={shownHost}
                          projectId={ws.composing ?? NO_PROJECT}
                          onProjectChange={(id) => ws.newTask(id)}
                        />
                      ))}
                  </SectionMount>
                  <SectionMount section="needs-you" active={section === 'needs-you'}>
                    <NeedsYouPage />
                  </SectionMount>
                  <SectionMount section="pulls" active={section === 'pulls'}>
                    <PullRequestsPage />
                  </SectionMount>
                  <SectionMount section="issues" active={section === 'issues'}>
                    <IssuesPage />
                  </SectionMount>
                  <SectionMount section="routines" active={section === 'routines'}>
                    <RoutinesPage
                      createRequested={createRoutineRequested}
                      onCreateHandled={() => setCreateRoutineRequested(false)}
                    />
                  </SectionMount>
                  <SectionMount section="artifacts" active={section === 'artifacts'}>
                    <PagesPage />
                  </SectionMount>
                  <SectionMount section="customize" active={section === 'customize'}>
                    <CustomizePage key={shownHost} />
                  </SectionMount>
                  {startProject && !panes.has(startContext!) && (
                    <NewThread key={shownHost} projectId={startProject} onProjectChange={(id) => ws.newTask(id)} />
                  )}

                  {mountedPanes.map((pane) => {
                    const shown = pane.key === visibleKey || pane.key === besideKey
                    return (
                      <PaneHome key={pane.key} pane={pane.key} away={pane.key === besideKey}>
                        <PaneStore
                          host={pane.host}
                          taskId={pane.taskId}
                          beside={pane.beside}
                          live={shown}
                          onLeave={leaveBeside}
                        >
                          <TaskPane
                            taskId={pane.taskId}
                            visible={shown}
                            side={pane.beside ? besideActions : undefined}
                          />
                        </PaneStore>
                      </PaneHome>
                    )
                  })}
                  <ResourcesPage />
                </div>
                <StatusBar appOnly={pageShown} />
              </main>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
        {settingsState !== 'closed' && (
          <SettingsPanel
            open={settingsOpen}
            initialSection={settingsSection}
            initialTarget={settingsTarget}
            initialHost={settingsHost}
            shortcuts={commands.map(({ id, title, category, keys, defaultKeys }) => ({
              id,
              title,
              category,
              keys,
              defaultKeys,
            }))}
            onClose={closeSettings}
            onClosed={() => setSettingsState((state) => (state === 'closing' ? 'closed' : state))}
          />
        )}
        {usageOpen && <UsageDialog onClose={() => setUsageOpen(false)} />}
        {palette && (
          <Palette
            ws={ws}
            commands={commands}
            mode={palette}
            onShowThread={showThreadPane}
            onClose={() => setPalette(null)}
          />
        )}
        {searchingChats && <SearchChats onClose={() => setSearchingChats(false)} />}
        {archivedOpen && <ArchivedThreadsDialog onClose={() => setArchivedOpen(false)} />}
        <Notifications />
        <WindowViewerLayer />
        <PageNotices />
        <PendingThreadDelivery />
        <ToolSyncDelivery />
        <PersonalMemorySync />
        <PairingRequestDialog />
        {connectingPhone && <PairDialog onClose={() => setConnectingPhone(false)} />}
        <PermissionRequestDialog />
        <PairBackDialog />
        <IdentityMismatchDialog />
        <InstructionsHost />
        <ChatContextHost />
        <ProblemReporter />
        <TitleTooltips />
        <Fragment key={`dialogs:${shownHost}`}>
          <ProviderSetupTerminal />
          <ProtectedSyncDialog />
          <SwitchBranchDialog />
          <FinishThreadDialog />
          <CommitDialog />
          <CreatePullRequestHost />
          <PublishRepositoryHost />
          <CreateEntryDialog />
          <AddProjectDialog />
        </Fragment>
      </div>
    </WaitingThreadsProvider>
  )
}

/**
 * The open thread's header with the thread menu on right-click: the same menu, from `useThreadMenu`, as the thread's
 * row in the list.
 */
function ThreadMenuArea({
  task,
  children,
}: {
  task: Task | undefined
  children: (onContextMenu?: (event: MouseEvent<HTMLElement>) => void, menu?: () => MenuEntry[]) => ReactNode
}) {
  if (!task) return children()
  return <FullThreadMenu task={task}>{children}</FullThreadMenu>
}

/** A thread a chat started that has the whole window can go back beside that chat. */
function FullThreadMenu({
  task,
  children,
}: {
  task: Task
  children: (onContextMenu: (event: MouseEvent<HTMLElement>) => void, menu: () => MenuEntry[]) => ReactNode
}) {
  const ws = useWorkspace()
  const { id: host } = useHost()
  const chat = useChatWork().chatOf(host, task.id)
  const first: MenuEntry[] = chat
    ? [
        {
          key: 'beside',
          label: (
            <>
              <PanelRight size={14} /> {t('Open beside its project')}
            </>
          ),
          onSelect: () => ws.openTask(task.id),
        },
        { key: 'beside-separator', separator: true },
      ]
    : []
  return <OpenThreadMenu task={task} first={first} render={children} />
}

function TaskHeader({ starting, tools }: { starting: boolean | 'chat'; tools?: ReactNode }) {
  const { viewOnly } = useHostWriteAccess()
  useLanguage()
  const computers = useComputers()
  // The host on screen, not the one just picked: until the picked host's store loads, this header still shows the
  // previous host's thread, so naming the new host would pair one host's name and identity with the other's thread.
  const { id: shownHost } = useHost()
  const host = computers?.computers.find((c) => c.id === shownHost)

  const ws = useWorkspace()
  const ctx = ws.ui.activeTaskId
  // Which identity the thread acts as sits with its title, beside the worktree and host it runs in: context, not an action.
  const identity = useProjectIdentity(shownHost, ws.tasks.find((entry) => entry.id === ctx)?.projectId)
  const isProject = !!ctx && isWorkspaceCtx(ctx)
  const task = !starting && ctx && !isProject ? ws.task(ctx) : undefined
  const project = ctx ? ws.projectOf(ctx) : undefined
  return (
    <ThreadMenuArea task={task}>
      {(onContextMenu, menu) => (
        // With the sidebar hidden, a margin keeps this drag area off the title bar's buttons: it comes later in the
        // document, so padding would let it swallow their clicks.
        <header
          className={`task-header [&_button]:[-webkit-app-region:no-drag] [&_input]:[-webkit-app-region:no-drag] [&_.chat-switch-btn:hover_.header-secondary]:text-muted-foreground [&_.header-center]:flex [&_.header-center]:items-center [&_.header-center]:gap-2 [&_.header-center]:flex-1 [&_.header-center]:min-w-0 [&_.header-center]:overflow-hidden [&::after]:[content:''] [&::after]:flex-1    [&_.header-meta]:shrink-0 [&_.header-meta]:max-w-[25%] [&_.header-meta]:overflow-hidden [&_.header-meta]:text-ellipsis [&_.chat-switch-btn]:justify-start [&_.chat-switch-btn]:w-[fit-content] [&_.chat-switch-btn]:max-w-[none] [&_.chat-switch-btn]:flex-initial [&_.chat-switch-btn_.header-title]:flex-initial [&_.chat-switch-btn_.header-title]:min-w-0 [&_.chat-switch-btn_.header-title]:max-w-[none] [&_.chat-switch-btn_.header-title]:text-left [&_.chat-switch-btn_.header-secondary]:flex-initial [&_.chat-switch-btn_.header-secondary]:min-w-0 [&_.chat-switch-btn_.header-secondary]:max-w-[none] [&_.chat-switch-btn_.header-secondary]:text-left [&:has(.workspace-tool-buttons)::after]:hidden [&_.workspace-tool-buttons]:ml-auto [&_.header-center_>_svg]:flex-none [&_.header-center_.chat-switch-btn]:max-w-full [&_.header-center_.chat-switch-btn]:min-w-0 flex-none flex items-center gap-2.5 [-webkit-app-region:drag] min-w-0 [border-bottom-color:var(--line)] [border-bottom:0] relative h-(--pane-bar-h) bg-transparent [padding-inline:var(--title-bar-inset)] in-[.no-sidebar]:ml-(--collapsed-lead) in-[.no-sidebar]:pl-0`}
          onContextMenu={onContextMenu}
        >
          <div className="header-center">
            {/* A thread's project already shows on its sidebar row and in the bar under it, so the title bar shows it only
                for the project itself. */}
            {project && !starting && !task && (
              <span className="flex flex-none" title={project.name}>
                <ProjectIcon project={project} size={18} />
              </span>
            )}
            {starting && (
              <span className="header-title leading-[20px] [.chat-switch-btn_&]:min-w-0 [.chat-switch-btn_&]:max-w-[none] font-medium text-body text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap max-w-full cursor-default">
                {starting === 'chat' ? t('New project') : t('New thread')}
              </span>
            )}
            {!starting && isProject && project && ctx && (
              <span
                className="header-title leading-[20px] [.chat-switch-btn_&]:min-w-0 [.chat-switch-btn_&]:max-w-[none] font-medium text-body text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap max-w-full cursor-default"
                title={project.root ?? undefined}
              >
                {ws.titleOf(ctx)}
              </span>
            )}
            {task && <ThreadTitleMenu task={task} menu={menu ?? (() => [])} />}
            {/* No branch here: the message box under the thread shows it, with its switcher. */}
            {/* No state word here: the thread's row, its transcript's end and the composer already say where it stands, so the
              title and branch keep the room. */}
            {task && <ThreadProgress task={task} readOnly={viewOnly} />}
            {task && identity && <IdentityChip identity={identity} className="no-drag [-webkit-app-region:no-drag]" />}
            {computers && computers.computers.length > 1 && host && (
              <span
                className="flex h-(--action-size) max-w-40 flex-none items-center gap-1.5 text-body text-muted-foreground"
                title={host.name}
                data-header-host=""
              >
                <Monitor size={14} className="flex-none" aria-hidden="true" />
                <span className="min-w-0 truncate">{host.name}</span>
              </span>
            )}
          </div>
          {ctx && isProject && !starting && (
            // No chat header here; Source Control's badge already counts the changes, so only Commit & Push is added.
            <div className="project-git flex flex-none items-center no-drag [-webkit-app-region:no-drag]">
              <CommitPushButton taskId={ctx} />
            </div>
          )}
          {ctx && project && !starting && <WindowActions ctx={ctx} projectId={project.id} />}
          {tools}
        </header>
      )}
    </ThreadMenuArea>
  )
}

const STATUS_BAR_CLASS =
  'status-bar flex h-7 min-w-0 flex-none items-center gap-0.5 bg-transparent px-1.5 text-caption text-(--text-3) tabular-nums'

/** `appOnly` on Work and Needs you: those pages belong to no thread, so the last thread's checkout stays off. */
function StatusBar({ appOnly }: { appOnly: boolean }) {
  useLanguage()

  const ws = useWorkspace()
  const { id: hostId, invoke } = useHost()
  const taskId = appOnly ? undefined : ws.ui.activeTaskId
  const state = taskId ? ws.taskUi[taskId] : undefined
  const view = state?.views.find((v) => v.id === state.activeViewId)
  // A project folder that is not a repository (one holding several) has no branch, so the bar follows a repository:
  // the open tab's, else the first, never the folder before it.
  const gitBindings = taskId ? (ws.bindings[taskId] ?? []).filter((b) => !b.folderOnly) : []
  const openRepo = view && 'repoId' in view ? view.repoId : undefined
  const repoId = gitBindings.find((b) => b.repoId === openRepo)?.repoId ?? gitBindings[0]?.repoId
  const binding = taskId && repoId ? ws.binding(taskId, repoId) : undefined
  const busy = useGitBusy(taskId, binding?.repoId)
  const { preferences } = useAppSettings()
  const autoPullContext = useRef({ taskId, repoId, allowed: false })
  autoPullContext.current = {
    taskId,
    repoId,
    allowed: preferences.autoPull && !busy && !Object.values(ws.dirty).some(Boolean),
  }
  const autoFetch = useCallback(
    async (opening: boolean) => {
      if (!taskId || !binding || binding.setupState !== 'ready') return
      // Queued with user actions on this repo: skipped while one runs, and a user action that arrives waits for it.
      await withGitBackground(taskId, binding.repoId, async () => {
        const current = autoPullContext.current
        const mayPull =
          !opening &&
          current.allowed &&
          !isGitBusy(taskId, binding.repoId) &&
          current.taskId === taskId &&
          current.repoId === binding.repoId
        if (await invoke('git.refreshRemote', taskId, binding.repoId, mayPull))
          window.dispatchEvent(new Event('ramu:git-updated'))
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [taskId, binding?.repoId, binding?.setupState, invoke] by design; the values it reads beyond these are current as of that run
    [taskId, binding?.repoId, binding?.setupState, invoke],
  )
  useAutoFetch(binding?.setupState === 'ready' ? autoFetch : null)

  if (!binding || !taskId)
    return (
      <footer className={STATUS_BAR_CLASS}>
        <UsageMeter />
        <span className="grow flex-1 min-w-0 text-left" />
        {/* What comes and goes (the update, the running label) sits left of the fixed icons, so they never move. */}
        <AppUpdateButton />
        <BackgroundActivity pinned={<ResourcesStatus />} />
      </footer>
    )
  const project = ws.projectOf(taskId)
  return (
    <footer className={STATUS_BAR_CLASS}>
      <UsageMeter />
      <span className={`${STATUS_ITEM_CLASS} max-w-[220px] min-w-0 font-semibold`} title={project?.name}>
        {project && <ProjectIcon project={project} size={14} />}
        <span className="min-w-0 truncate">
          {project && project.name !== binding.repoName ? `${project.name} / ${binding.repoName}` : binding.repoName}
        </span>
      </span>
      <CheckoutSwitcher
        key={`${hostId}:${taskId}`}
        taskId={taskId}
        isolated={binding.mode !== 'current'}
        path={binding.cwd}
      />
      <span className="grow flex-1 min-w-0 text-left" />
      {/* What comes and goes (the update, the running label) sits left of the fixed icons, so they never move. */}
      <AppUpdateButton />
      <BackgroundActivity pinned={<ResourcesStatus />} />
    </footer>
  )
}

/**
 * One mounted pane, drawn into an element of its own that stands here, or in a chat's Threads tab while it is `away`
 * there. Only the element moves, so nothing inside is built again.
 */
function PaneHome({ pane, away, children }: { pane: string; away: boolean; children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!away) slot.current?.append(paneHost(pane))
  }, [pane, away])
  return (
    <>
      <div ref={slot} className="contents" />
      {createPortal(children, paneHost(pane))}
    </>
  )
}
