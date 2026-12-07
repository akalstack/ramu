import { useDesktopPresence } from './views/agent/lib/threadViewing'
import { ResourcesStatus } from './chat/ResourcesStatus'
import { SwitchBranchDialog, switchBranch } from './git/SwitchBranchDialog'
import { FinishThreadDialog } from './chat/FinishThreadDialog'
import { receivePluginLink } from './plugins/pluginLinks'
import { PendingThreadDelivery } from './composer/WaitingThreads'
import { ToolSyncDelivery } from './connectors/toolSync'
import { PersonalMemorySync } from './workspace/PersonalMemorySync'
import { useHostWriteAccess } from './composer/useHostWriteAccess'
import { ownHostId } from './hosts'
import { openBrowser, presentBrowser } from './views/browserPane'
import { animateThreadListChange } from './workspace/threadListMotion'
import { offerThreadUndo } from './sidebar/projects/threadUndo'
import { runThreadAction } from './workspace/threadActions'
import { Onboarding } from './onboarding/Onboarding'
import { offerPairLink } from './pairLink'
import { BackgroundActivity } from './chat/BackgroundActivity'
import { AppUpdateButton } from './settings/AppUpdates'
import { animatePanelChange, cancelPanelMotion } from './workspace/panelMotion'
import { errorText } from './lib/errors'
import { useSidebarWidth } from './workspace/panelLayout'
import { t, useLanguage } from './i18n'
import { Kbd } from '@/components/ui/kbd'
import { ProviderSetupTerminal } from './models/ProviderSetupTerminal'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { SeparatorOverlay, usePanelRef, type Layout, type PanelSize } from 'react-resizable-panels'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/ui/input'
import {
  Briefcase,
  CalendarClock,
  CircleDot,
  FileText,
  GitPullRequest,
  Inbox,
  SquarePen,
  Archive,
  Files,
  GitBranch,
  MessageCircle,
  Pencil,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  SquareTerminal,
  Globe,
  LayoutGrid,
  Monitor,
  Search,
  Copy,
} from '@/icons'
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import { buildCommands, formatKeys, useKeybindings } from './commands'
import { AccountMenuButton } from './sidebar/AccountMenuButton'
import { ConnectPhoneButton } from './sidebar/ConnectPhoneButton'
import { PairDialog } from './settings/access/ConnectDevice'
import { Palette } from './palette/Palette'
import type { PaletteMode } from './palette/sources'
import { copyText, invoke, invokerFor, ramu } from './ipc'
import { useHeldShells, useUnseenTerminalOutput } from './workspace/terminalActivity'
import { Menu, useContextMenu } from './Menu'
import { RepositoryPicker } from './git/RepositoryPicker'
import { syncRepositories } from './git/syncRepositories'
import { ProtectedSyncDialog } from './git/ProtectedSyncDialog'
import { useQuery } from '@tanstack/react-query'
import { repositoryQueryKey } from './git/repositoryQueryKey'
import { queryInvokerFor } from './git/hostQuery'
import { BranchPicker, SyncButton, useAutoFetch } from './git/GitControls'
import { isGitBusy, useGitBusy, withGitBackground, withGitBusy } from './git/gitBusy'
import { CommitBranchDialog } from './git/CommitBranchDialog'
import { CommitDialog } from './git/CommitDialog'
import { CreatePullRequestHost } from './git/CreatePullRequestHost'
import { openPublishRepository, PublishRepositoryHost } from './git/PublishRepositoryHost'
import { PairingRequestDialog } from './settings/PairingRequestDialog'
import { PermissionRequestDialog } from './settings/PermissionRequestDialog'
import { PairBackDialog } from './settings/PairBackDialog'
import { IdentityMismatchDialog } from './settings/IdentityMismatchDialog'
import { Notifications, notifyError } from './chat/Notifications'
import { WindowViewerLayer } from './chat/WindowViewerLayer'
import { TitleTooltips } from './TitleTooltips'
import { AppSettingsProvider, useAppSettings } from './settings/AppSettings'
import { ModelSetsProvider } from './models/ModelSets'
import type { SettingsSection } from './settings/SettingsPage'
import type { RoutineThread } from './routines/RoutinesPage'
import { PageNotices } from './pages/PageNotices'
import { NeedsYouPage } from './needs-you/NeedsYouPage'
import { NeedsYouList } from './needs-you/NeedsYouList'
import { PullRequestsPage, showPullRequest, useOpenPullRequestRows } from './git/PullRequestsPage'
import { WorkOverview } from './work/WorkOverview'
import { ThreadFilterBar } from './sidebar/ThreadFilterBar'
import { IssuesPage } from './work/IssuesPage'
import { RoutinesPage } from './routines/RoutinesPage'
import { PagesPage } from './pages/PagesPage'
import { UsageRailButton, UsageSection } from './usage/UsageSection'
import { ChoreSteps, RamuChatStatus, useRamuChat } from './ramu/RamuPage'
import { RamuChatTools } from './ramu/RamuChatTools'
import type { WorkspaceTool } from './workspace/WorkspaceTools'
import { RamuList } from './ramu/RamuList'
import { TopicHeader } from './ramu/TopicHeader'
import { ListColumnProvider, SectionList, SectionMount } from './navigation/SectionLayout'
import {
  newActionOf,
  railBadges,
  sectionOf,
  sectionSidebar,
  showsThread,
  SECTIONS,
  type Section,
} from '@ramu/shared/sections'
import { useRamuTopics, useSelectedTopic } from './ramu/topics'
import { setShownRamuChat } from './ramu/shownChat'
import { StaleTopicNote } from './ramu/TopicTabs'
import { LINK_TARGET_KEY, linkTargetFrom, pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { deviceStorage } from './deviceStorage'
import { useNeedsYouItems } from './needs-you/useNeedsYouItems'
import { LiveView } from './liveView/LiveView'
import { openComputer } from './chat/openComputer'
import { AUTO_PROJECT, DEFAULT_SIDEBAR_WIDTH, NO_PROJECT, SIDEBAR_WIDTH_RANGE } from '@ramu/shared/types'
import { SettingsPanel } from './settings/SettingsPanel'
import { UsageMeter } from './settings/Usage'
import { showThreads } from './sidebar/threadFilters'
import { badgeText, needsYouThreadKeys, pullRequestsWaitingElsewhere } from '@ramu/shared/countBadges'
import { CheckoutSwitcher, ProjectSwitcher } from './workspace/ProjectSwitcher'
import { runProjectAction, useProjectActions, WindowActions } from './WindowActions'
import { SearchChats } from './chat/SearchChats'
import { useGitChangeCount } from './git/useGitChangeCount'
import { CommitPushButton } from './git/CommitPushButton'
import { CreateEntryDialog } from './workspace/CreateEntryDialog'
import { AddProjectDialog } from './workspace/AddProjectDialog'
import { DeliveryDialogHost, openDelivery } from './live/DeliveryDialogs'
import { ThreadProgress } from './workspace/ThreadProgress'
import { NewThread } from './NewThread'
import { BootScreen, RamuGlyph, Wordmark } from './Brand'
import { paneFadeIn } from './workspace/paneMotion'
import { useComputers } from './workspace/computers'
import { useAddProject } from './workspace/addProject'
import { ThreadSidebar } from './sidebar/ThreadSidebar'
import { HostNavigation } from './workspace/HostNavigation'
import { ActiveHostSettings } from './settings/hostPreferences'
import { HostSelectionProvider, useHostSelection } from './workspace/HostSelection'
import { useNavHistory } from './navigation/useNavHistory'
import { ChatBreadcrumb, ShowInLink } from './navigation/NavHeader'
import { useHost } from './workspace/HostProvider'
import { useProjectIdentity } from './workspace/identities'
import { IdentityChip } from './settings/IdentityChip'
import { CheckoutChip } from './workspace/CheckoutChip'
import { LifecycleChip } from './workspace/LifecycleChip'
import { TaskPane } from './workspace/TaskPane'
import { CUSTOMIZE_PAGES, openToolSettings, type ToolSettingsSection } from './connectors/openToolSettings'
import { CustomizeSection } from './connectors/CustomizeSection'
import {
  isWorkspaceCtx,
  worktreeCtx,
  projectCtx,
  useHostRuntime,
  useWorkspace,
  WorkspaceProvider,
} from './workspace/workspace'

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
  const { id: host } = useHost()

  useEffect(() => {
    onReady?.()
  }, [onReady])
  return (
    <>
      <Shell />
      <LiveView />
      <Onboarding key={host} />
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
  const { id: shownHost, invoke: hostInvoke, status: shownHostStatus } = useHost()
  const { ui } = ws
  const { model: needsYouModel, count: needsYouCount } = useNeedsYouItems()
  const openPullRequests = useOpenPullRequestRows()
  const addProject = useAddProject()
  const [createRoutineRequested, setCreateRoutineRequested] = useState(false)
  const [palette, setPalette] = useState<PaletteMode | null>(null)
  const [sidebarHidden, setSidebarHidden] = useState(false)
  const [listColumn, setListColumn] = useState<HTMLElement | null>(null)
  // Every section is the rail, its list and its content. A thread shows in the center in Threads, and in Needs you for
  // the request it lists; every other section draws its own center.
  const section = sectionOf(ui.sidebar)
  const landing = ui.sidebar === 'projects' && !ui.activeTaskId
  const ramuPage = section === 'ramu'
  const threadShown = showsThread(ui, !!ws.composing)
  const pageShown = !threadShown
  const topicId = useSelectedTopic(shownHost)
  const navHistory = useNavHistory({
    ws,
    location: {
      host: shownHost,
      sidebar: ui.sidebar,
      taskId: threadShown && !ws.composing ? ui.activeTaskId : null,
      topicId: ramuPage ? topicId : null,
    },
    select,
  })
  // In a narrow window the list column folds away and the sidebar toggle brings it back over the same space.
  const narrow = useNarrowWindow()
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
   * Threads, Needs you and Ramu each show a thread of their own: leaving one remembers the thread it showed, and coming back
   * puts it back. Every other section keeps its own selection by staying mounted (SectionMount).
   */
  const sectionThreads = useRef(new Map<string, string | null>())
  const showSectionRef = useRef<(section: Section) => void>(() => {})
  const showSection = (next: Section) => {
    const memory = sectionThreads.current
    if (section === 'threads' || section === 'needs-you' || section === 'ramu')
      memory.set(`${shownHost}:${section}`, ws.composing ? null : ui.activeTaskId)
    if (next === section) {
      if (next === 'threads' && ui.sidebar !== 'projects' && ui.activeTaskId) ws.setSidebar('projects')
      return
    }
    const known = (id: string | null | undefined) => (id && ws.tasks.some((task) => task.id === id) ? id : null)
    if (next === 'threads') {
      const remembered = memory.get(`${shownHost}:threads`)
      const id =
        remembered === undefined
          ? section === 'needs-you' || section === 'ramu'
            ? null
            : ui.activeTaskId
          : known(remembered)
      ws.showSection(sectionSidebar('threads'), id)
    } else if (next === 'needs-you' || next === 'ramu') ws.showSection(next, known(memory.get(`${shownHost}:${next}`)))
    else ws.setSidebar(sectionSidebar(next))
  }
  showSectionRef.current = showSection
  const { preferences } = useAppSettings()
  // The sidebar width is shared by every host's window (device-wide); `preferences.sidebarWidth` only seeds it.
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth(preferences.sidebarWidth)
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
  useLayoutEffect(() => {
    const panel = sidebarPanel.current
    if (!panel) return
    const toggling = sidebarCollapsed !== panel.isCollapsed()
    // The sidebar lands in one step and fades in when it comes back; the chat list inside is too heavy to reflow every frame.
    const fade = toggling && !sidebarCollapsed ? paneFadeIn(document.getElementById('workspace-sidebar')) : undefined
    if (sidebarCollapsed && !panel.isCollapsed()) panel.collapse()
    if (!sidebarCollapsed && panel.isCollapsed()) panel.expand()
    return fade
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [sidebarCollapsed] by design; the values it reads beyond these are current as of that run
  }, [sidebarCollapsed])
  // Settings → reset layout sizes (and any other change of the saved width) applies to the live panel.
  useEffect(() => {
    const panel = sidebarPanel.current
    if (panel && !panel.isCollapsed() && Math.abs(panel.getSize().inPixels - sidebarWidth) > 1)
      panel.resize(sidebarWidth)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [sidebarWidth] by design; the values it reads beyond these are current as of that run
  }, [sidebarWidth])
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('appearance')
  const [settingsTarget, setSettingsTarget] = useState<string | undefined>()
  const [settingsHost, setSettingsHost] = useState<string | undefined>()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [searchingChats, setSearchingChats] = useState(false)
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
      if (typeof section === 'string' && (SECTIONS as readonly string[]).includes(section))
        showSectionRef.current(section as Section)
    }
    window.addEventListener('ramu:section', open)
    return () => window.removeEventListener('ramu:section', open)
  }, [])
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ section?: SettingsSection; target?: string; host?: string }>).detail
      // Connectors, Plugins and Skills left Settings for Customize; links and commands naming them still land there.
      if (detail?.section && CUSTOMIZE_PAGES.includes(detail.section))
        return openToolSettings(detail.section as ToolSettingsSection)
      setSettingsSection(detail?.section ?? 'appearance')
      setSettingsTarget(detail?.target)
      setSettingsHost(detail?.host)
      setSettingsOpen(true)
    }
    const off = ramu.on('menu:action', ({ action }) => {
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
    const offPluginLink = ramu.on('plugin:link', ({ link }) => {
      if (receivePluginLink(link)) openToolSettings('plugins')
    })
    // Settings closes when an action inside it moves the person to a thread, such as starting a theme thread.
    const close = () => setSettingsOpen(false)
    window.addEventListener('ramu:settings', open)
    window.addEventListener('ramu:settings-close', close)
    return () => {
      window.removeEventListener('ramu:settings-close', close)
      off()
      offLink()
      offPluginLink()
      window.removeEventListener('ramu:settings', open)
    }
  }, [])

  // Saved project actions join the command list, so they show in the palette and their shortcuts work everywhere.
  const actionContext = ui.activeTaskId
  const projectActions = useProjectActions(actionContext ? ws.projectOf(actionContext)?.id : undefined)
  const commands = useMemo(
    () => [
      ...buildCommands(
        {
          ...ws,
          newTask: (projectId) => {
            if (projectId === undefined && computers?.scope) select(computers.scope, { kind: 'new' })
            else ws.newTask(projectId)
          },
        },
        {
          defaultTerminalDock: preferences.defaultTerminalDock,
          invoke: hostInvoke,
          openPalette: setPalette,
          toggleSidebar,
          addProject: () => void addProject.add(),
          openDelivery: (projectId, name) => openDelivery(shownHost, projectId, name),
          createRoutine: () => {
            setCreateRoutineRequested(true)
            ws.setSidebar('routines')
          },
          showSection,
          newInSection: () => {
            const action = newActionOf(section)
            if (action === 'topic') window.dispatchEvent(new Event('ramu:new-topic'))
            else if (action === 'routine') setCreateRoutineRequested(true)
            else if (computers?.scope) select(computers.scope, { kind: 'new' })
            else {
              if (section !== 'threads') ws.showSection('projects')
              ws.newTask()
            }
          },
          showSidebar: (tab) => {
            if (tab === 'projects') setSidebarHidden(false)
            ws.setSidebar(tab)
          },
          showSearch: () => {
            ws.setSidebar('search')
            window.dispatchEvent(new Event('ramu:focus-search'))
          },
        },
      ),
      // ⌘K is left to the editor's own chords while a file has focus.
      {
        id: 'chat.archived',
        title: t('Show archived threads'),
        category: t('Thread'),
        run: () => showThreads({ status: 'archived' }),
      },
      {
        id: 'chat.search',
        title: t('Search threads'),
        category: t('Thread'),
        keys: 'mod+k',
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
            run: () => runProjectAction(ws, actionContext, action),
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
      preferences.defaultTerminalDock,
    ],
  )
  useKeybindings(commands, palette === null && !settingsOpen && !searchingChats)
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
        const key = pullRequestLinkKey(url)
        const listed = async (closed: boolean) =>
          (await invokerFor(activeHost)('forge.allPullRequests', closed, false)).some((repo) =>
            repo.pullRequests.some((pr) => pullRequestLinkKey(pr.url) === key),
          )
        const asLink = () => {
          const taskId = ws.ui.activeTaskId
          if (linkTargetFrom(deviceStorage.getItem(LINK_TARGET_KEY)) === 'integrated' && taskId)
            ws.openView(taskId, { kind: 'browser', url })
          else void ramu.invoke('app.openExternal', url).catch(() => {})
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
        if (taskId) ws.openView(taskId, { kind: 'browser', url })
        else void ramu.invoke('app.openExternal', url).catch(() => {})
      }),
    [ws],
  )

  // The start screen shows for New chat, and when nothing is open yet.
  useEffect(() => {
    const show = () => ws.setSidebar('artifacts')
    window.addEventListener('ramu:open-page', show)
    return () => window.removeEventListener('ramu:open-page', show)
  }, [ws])
  const workspaceTool = ui.sidebar === 'explorer' || ui.sidebar === 'search' || ui.sidebar === 'scm' ? ui.sidebar : null
  // With nothing open the window shows Ramu's chat; New thread without a project starts its own thread there instead.
  const ramuChat = useRamuChat(ramuPage)
  // A topic tab shows that topic's own chat in the same place; the main chat is the first tab.
  const ramuTopics = useRamuTopics(shownHost, ramuPage && shownHostStatus !== 'offline')
  const openTopic = ramuTopics.data?.find((topic) => topic.id === topicId)
  // A thread opened from Ramu's list or chat takes the center until a chat in the list is chosen again.
  const ramuChatId = ramuPage && !threadShown ? (openTopic?.taskId ?? ramuChat.data?.taskId) : undefined
  // A reply in the chat on screen is already read, so it raises no notice and no unread mark.
  useEffect(() => {
    setShownRamuChat(shownHost, ramuChatId ?? null)
    return () => setShownRamuChat(shownHost, null)
  }, [shownHost, ramuChatId])
  // Auto exists only on the start screen; a project pane never opens for it.
  const composingProject = ws.composing === AUTO_PROJECT ? NO_PROJECT : ws.composing
  const startProject =
    section !== 'threads' || !threadShown || landing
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
  // Ramu's chat is a thread with no project, so it is its own pane, shown only on the Ramu page.
  if (ramuChatId) panes.set(ramuChatId, ramuChatId)
  // Its Files, Search and Changes open in its own rail; the Ramu list stays beside it, so they leave the sidebar alone.
  const [chatTool, setChatTool] = useState<WorkspaceTool | null>(null)
  const chatTools = useMemo(() => ({ tool: chatTool, close: () => setChatTool(null) }), [chatTool])

  // A host keeps many threads open. Each pane mounts the first time it is shown, so bringing a host on screen builds
  // the one thread it opens, not all of them; a pane then stays mounted, keeping its scroll and editors.
  const visiblePane =
    ramuChatId ??
    [...panes].find(
      ([workspace, taskId]) =>
        threadShown && !landing && (startProject ? workspace === startContext : ui.activeTaskId === taskId),
    )?.[0] ??
    null
  const [shownPanes, setShownPanes] = useState({ host: shownHost, workspaces: new Set<string>() })
  if (shownPanes.host !== shownHost || (visiblePane && !shownPanes.workspaces.has(visiblePane))) {
    const earlier = shownPanes.host === shownHost ? shownPanes.workspaces : []
    setShownPanes({ host: shownHost, workspaces: new Set([...earlier, ...(visiblePane ? [visiblePane] : [])]) })
  }

  const gitChanges = useGitChangeCount(ui.activeTaskId, ws.bindings[ui.activeTaskId ?? ''] ?? [])
  const activeWorkspace = ui.activeTaskId ? ws.workspaceOf(ui.activeTaskId) : null
  const activePanelState = ws.taskUi[activeWorkspace ?? '']
  const terminalShown =
    threadShown &&
    !landing &&
    !startProject &&
    !!activePanelState?.views.some((view) => view.kind === 'terminal') &&
    (activePanelState.terminalOpen ?? true) &&
    ((activePanelState.terminalDock ?? preferences.defaultTerminalDock) === 'bottom' ||
      activePanelState.views.some((view) => view.id === activePanelState.activeViewId && view.kind === 'terminal'))
  const browserShown =
    threadShown &&
    !landing &&
    !startProject &&
    !!ui.activeTaskId &&
    ws.workspaceVisible(ui.activeTaskId) &&
    !!activePanelState?.views.some((view) => view.id === activePanelState.activeViewId && view.kind === 'browser')
  const unsavedFiles = new Set(
    [...(ws.taskUi[ui.activeTaskId ?? '']?.views ?? []), ...(ws.taskUi[activeWorkspace ?? '']?.views ?? [])]
      .filter((view) => view.kind === 'file' && ws.dirty[view.id])
      .map((view) => view.id),
  ).size
  // Output from a terminal nobody is looking at: a dot on the Terminal button until the panel is opened.
  // Only this workspace's terminals count, and a freshly opened shell's startup output doesn't (see terminalActivity).
  const { activity, terminals } = useHostRuntime()
  const terminalUnseen = useUnseenTerminalOutput(activity, activeWorkspace)
  const heldShells = useHeldShells(activity, activeWorkspace)
  useLayoutEffect(
    () => activity.setShownTerminal(terminalShown ? activeWorkspace : null),
    [activity, terminalShown, activeWorkspace],
  )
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

  const rightShown = terminalShown || !!workspaceTool || (!!ui.activeTaskId && ws.workspaceVisible(ui.activeTaskId))
  const toolButtons = (
    <nav
      key={shownHost}
      className="workspace-tool-buttons [&_button[aria-pressed=true]]:text-brand [&_button[aria-pressed=true]]:bg-brand-wash [&_.icon]:[transition:background-color_140ms_ease,_color_140ms_ease] [&_>_button]:relative [&_>_button]:overflow-visible flex flex-none items-center ml-auto [-webkit-app-region:no-drag] gap-1"
      aria-label={t('Workspace controls')}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
        const target = event.target as HTMLElement
        if (!step || target.getAttribute('aria-haspopup') || target.closest('[role=menu]')) return
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const next = buttons[buttons.indexOf(target as HTMLButtonElement) + step]
        if (!next) return
        event.preventDefault()
        next.focus()
      }}
    >
      <ProjectSwitcher />
      {(
        [
          { id: 'explorer', label: 'Explorer', keys: 'mod+shift+e', Icon: Files },
          { id: 'search', label: 'Search', keys: 'mod+shift+f', Icon: Search },
          { id: 'scm', label: 'Source Control', keys: 'ctrl+shift+g', Icon: GitBranch },
        ] as const
      ).map(({ id, label, keys, Icon }) => (
        <Button
          variant="secondary"
          key={id}
          className={`ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center${workspaceTool === id ? ' active' : ''}`}
          aria-label={t(label)}
          aria-description={
            id === 'scm' && gitChanges
              ? `${gitChanges} ${t('Changes')}`
              : id === 'explorer' && unsavedFiles
                ? `${unsavedFiles} ${t('Unsaved changes')}`
                : undefined
          }
          aria-pressed={workspaceTool === id}
          title={`${t(label)} (${formatKeys(keys)})${id === 'scm' && gitChanges ? ` · ${gitChanges} ${t('Changes')}` : id === 'explorer' && unsavedFiles ? ` · ${unsavedFiles} ${t('Unsaved changes')}` : ''}`}
          onClick={() => ws.setSidebar(workspaceTool === id ? 'projects' : id)}
        >
          <Icon size={16} />
          {badge(id === 'scm' ? gitChanges : id === 'explorer' ? unsavedFiles : 0, true)}
        </Button>
      ))}
      <Button
        variant="ghost"
        size="icon-sm"
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
        aria-label={t('Terminal')}
        aria-pressed={terminalShown}
        title={
          terminalShown
            ? t('Hide terminal')
            : heldShells
              ? t('Show terminal · {0} opened on another device', { 0: heldShells })
              : t('Show terminal')
        }
        disabled={!ui.activeTaskId}
        onClick={() => {
          const id = ui.activeTaskId
          if (!id) return
          const state = activePanelState
          if (terminalShown) ws.setTerminalPanel(id, { terminalOpen: false })
          else {
            // Shells another device opened here join as tabs now, instead of a new shell.
            const held = activeWorkspace ? activity.releaseShells(activeWorkspace) : []
            for (const shell of held) {
              terminals.queueAdopt(activeWorkspace!, shell)
              ws.openView(id, { kind: 'terminal' })
            }
            const terminal = state?.views.findLast((view) => view.kind === 'terminal')
            if (held.length) ws.setTerminalPanel(id, { terminalOpen: true })
            else if (terminal) ws.activateView(id, terminal.id)
            else ws.openView(id, { kind: 'terminal' })
          }
        }}
      >
        <SquareTerminal data-icon="inline-start" />
        {terminalUnseen && !terminalShown && (
          <span
            role="status"
            aria-label={t('New terminal output')}
            className="absolute right-[3px] bottom-[3px] size-1.5 rounded-full bg-primary pointer-events-none"
          />
        )}
      </Button>
      {/* Agents open the browser and the computer themselves, and the chat's activity tray shows them while they run,
          so opening one by hand is rare: one menu instead of two always-present icons. */}
      <Menu
        label={t('Browser and computer')}
        icon={<LayoutGrid size={16} aria-hidden />}
        align="end"
        disabled={!ui.activeTaskId}
        className={`ghost bg-transparent border-transparent hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center ${browserShown ? 'text-brand bg-brand-wash' : 'text-muted-foreground'}`}
        items={[
          ...(typeof window.ramu?.invoke === 'function' && activeHost === ownHostId()
            ? [
                {
                  key: 'browser',
                  label: (
                    <PlaceItem
                      icon={<Globe aria-hidden />}
                      label={browserShown ? t('Hide browser') : t('Open browser')}
                      keys={browserShown ? undefined : 'mod+shift+l'}
                    />
                  ),
                  onSelect: () => {
                    const id = ui.activeTaskId
                    if (!id) return
                    if (browserShown) ws.hideWorkspace(id)
                    else openBrowser(ws, id)
                  },
                },
              ]
            : []),
          {
            key: 'computer',
            label: <PlaceItem icon={<Monitor aria-hidden />} label={t('Open computer')} keys="mod+alt+m" />,
            onSelect: () => {
              if (ui.activeTaskId) void openComputer(hostInvoke as never, ui.activeTaskId)
            },
          },
        ]}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
        aria-expanded={rightShown}
        aria-pressed={rightShown}
        aria-label={rightShown ? t('Hide workspace') : t('Show workspace')}
        title={`${rightShown ? t('Hide workspace') : t('Show workspace')} (${formatKeys('mod+alt+b')})`}
        disabled={!ui.activeTaskId}
        onClick={() => {
          if (ui.activeTaskId) ws.toggleRightPanel(ui.activeTaskId)
        }}
      >
        <PanelRight data-icon="inline-start" />
      </Button>
    </nav>
  )
  // Customize (Connectors, Plugins and Skills) has no button of its own on the rail; its right-click menu, Settings and
  // the command palette open it.
  const railMenu = useContextMenu(t('Pages'), [
    { key: 'customize', label: t('Customize…'), onSelect: () => showSection('customize') },
  ])
  /** One section on the rail beside its list; the active one is marked by a bar on its edge. */
  const railButton = (page: Section, Icon: ComponentType<{ size: number }>, label: string, waiting: number) => {
    const active = section === page
    const keys = formatKeys(`mod+${SECTIONS.indexOf(page) + 1}`)
    return (
      <Button
        key={page}
        variant="ghost"
        size="icon-sm"
        className={`relative overflow-visible size-9 flex-none justify-center border-transparent bg-transparent p-0 hover:bg-hover hover:text-foreground ${active ? 'text-foreground' : 'text-muted-foreground'}`}
        aria-pressed={active}
        aria-label={label}
        aria-description={waiting ? t('{0} need you', { 0: waiting }) : undefined}
        title={`${label} (${keys})`}
        onClick={() => showSection(page)}
      >
        {active && (
          <span
            className="absolute top-1/2 -left-1 h-5 w-[3px] -translate-y-1/2 rounded-full bg-(--primary)"
            aria-hidden="true"
          />
        )}
        <Icon size={18} />
        {waiting > 0 && (
          // Over the icon's top-right corner and inside the button, so the sidebar beside the rail never covers it at
          // any width ("1", "12", "99+"); the ring in the rail's colour separates it from the icon.
          <span
            className="activity-badge pointer-events-none absolute top-0.5 right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full px-1 text-[length:9px] leading-[1] font-semibold tabular-nums [background:var(--bad)] [color:var(--bad-ink)] [box-shadow:0_0_0_2px_var(--window)]"
            aria-hidden="true"
          >
            {badgeText(waiting)}
          </span>
        )}
      </Button>
    )
  }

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
      {sidebarCollapsed && section === 'threads' && badge(attentionChats)}
    </Button>
  )

  return (
    <ListColumnProvider column={listColumn}>
      <div
        onPointerDownCapture={(event) => {
          if ((event.target as HTMLElement).closest('[role="separator"]')) cancelPanelMotion()
        }}
        className={`shell [&.no-sidebar_.sidebar]:opacity-0 [&.no-sidebar_.sidebar]:invisible [&_.sidebar_>_*]:min-w-[calc(var(--sidebar-w,_312px)_-_14px)] [&.no-sidebar_.main]:ml-[var(--island-gap)] relative h-full bg-window [--titlebar-h:44px] [--rail-width:44px] [--nav-width:var(--sidebar-w,_312px)] ${sidebarCollapsed ? ' no-sidebar' : ''}`}
        style={{ '--sidebar-w': `${expandedWidth}px`, '--nav-width': `${navWidth}px` } as React.CSSProperties}
      >
        <div className="app-titlebar [&_>_.task-header]:flex-1 [&_>_.task-header]:min-w-0 [&_>_.task-header]:h-[44px] [&_>_.task-header]:p-[0_10px_0_12px] [&_>_.task-header]:bg-transparent [&_>_.task-header]:[border:0] absolute inset-[0_0_auto] z-20 h-[var(--titlebar-h)] flex items-center [-webkit-app-region:drag] pr-[var(--island-gap)]">
          <div
            className="sidebar-titlebar @container flex flex-none items-center gap-2 min-w-0 h-full pr-2 pl-[max(16px,_calc(var(--window-controls-inset,_0px)_+_8px))]"
            style={{
              // Folded, the slot still fits the wordmark, and the sidebar toggle beside it outside a page.
              width: sidebarCollapsed
                ? 'calc(var(--window-controls-inset, 0px) + 132px)'
                : 'calc(var(--nav-width) + var(--rail-width))',
            }}
          >
            {/* The wordmark stays on every screen, so Ramu's name does not vanish when a page folds the sidebar. */}
            <Button
              variant="secondary"
              type="button"
              className="bg-fill hover:bg-fill-hover wordmark-link min-w-0 shrink [&:hover:not(:disabled)]:bg-transparent [&:hover:not(:disabled)]:[border:0] [&:hover_.app-wordmark]:opacity-100 bg-transparent [border:0] p-0 min-h-0 rounded-(--radius-s) cursor-pointer [-webkit-app-region:no-drag]"
              aria-label="Ramu"
              title="Ramu"
              onClick={() => ws.showRamu()}
            >
              <Wordmark className="app-wordmark block max-w-full [opacity:0.94]" height={15} />
            </Button>
            <div className="ml-auto flex items-center">{sidebarToggle}</div>
          </div>
          {pageShown ? (
            <header className="task-header [&_button]:[-webkit-app-region:no-drag] [&_input]:[-webkit-app-region:no-drag] [&_.chat-switch-btn:hover_.header-secondary]:text-muted-foreground [&_.header-center]:flex [&_.header-center]:items-center [&_.header-center]:gap-2 [&_.header-center]:flex-1 [&_.header-center]:min-w-0 [&_.header-center]:overflow-hidden [&::after]:[content:''] [&::after]:flex-1 [&_.header-title]:relative [&_.header-title]:top-[-1px] [&_.header-title]:leading-[20px] [&_.header-secondary]:relative [&_.header-secondary]:top-[-1px] [&_.header-secondary]:leading-[20px] [&_.header-meta]:relative [&_.header-meta]:top-[-1px] [&_.header-meta]:leading-[20px] [&_.header-meta]:shrink-0 [&_.header-meta]:max-w-[25%] [&_.header-meta]:overflow-hidden [&_.header-meta]:text-ellipsis [&_.chat-switch-btn]:justify-start [&_.chat-switch-btn]:w-[fit-content] [&_.chat-switch-btn]:max-w-[none] [&_.chat-switch-btn]:flex-initial [&_.chat-switch-btn_.header-title]:flex-initial [&_.chat-switch-btn_.header-title]:min-w-0 [&_.chat-switch-btn_.header-title]:max-w-[none] [&_.chat-switch-btn_.header-title]:text-left [&_.chat-switch-btn_.header-secondary]:flex-initial [&_.chat-switch-btn_.header-secondary]:min-w-0 [&_.chat-switch-btn_.header-secondary]:max-w-[none] [&_.chat-switch-btn_.header-secondary]:text-left [&:has(.workspace-tool-buttons)::after]:hidden [&_.workspace-tool-buttons]:ml-auto [&_.header-center_>_svg]:flex-none [&_.header-center_.chat-switch-btn]:max-w-full [&_.header-center_.chat-switch-btn]:min-w-0 flex-none flex items-center gap-2.5 p-[0_12px_0_16px] [-webkit-app-region:drag] min-w-0 h-[46px] [border-bottom-color:var(--line)] [border-bottom:0]">
              {ramuChatId && <RamuChatTools chatId={ramuChatId} tool={chatTool} onTool={setChatTool} />}
            </header>
          ) : (
            <TaskHeader key={shownHost} starting={!!startProject || landing} tools={toolButtons} />
          )}
        </div>
        <div className="flex h-full min-w-0">
          {/* The app's pages as a vertical rail along the window's edge, as VS Code's activity bar: it stays while a page
          fills the window and the thread list folds away. */}
          <nav
            className="flex w-(--rail-width) flex-none flex-col items-center gap-1 mt-[var(--titlebar-h)] pt-0.5 pb-2"
            aria-label={t('Pages')}
            onContextMenu={railMenu.onContextMenu}
            onKeyDown={railMenu.onKeyDown}
          >
            {railMenu.menu}
            {/* The work sections on top; account status and controls at the foot. Only what waits on the person is
              counted, once: threads and hosts on Needs you, pull requests no thread there holds on Pull requests. */}
            {railButton('ramu', RamuGlyph, t('Chat'), badges.ramu)}
            {/* Ramu's own mark is home; the line sets it apart from the pages under it. */}
            <span className="my-0.5 h-px w-5 flex-none bg-(--line)" aria-hidden="true" />
            {railButton('threads', Briefcase, t('Threads'), badges.threads)}
            {railButton('needs-you', Inbox, t('Needs you'), badges['needs-you'])}
            {railButton('pulls', GitPullRequest, t('Pull requests'), badges.pulls)}
            {railButton('issues', CircleDot, t('Issues'), badges.issues)}
            {railButton('routines', CalendarClock, t('Routines'), badges.routines)}
            {railButton('artifacts', FileText, t('Artifacts'), badges.artifacts)}
            <span className="flex-1" />
            <UsageRailButton active={section === 'usage'} onClick={() => showSection('usage')} />
            <ConnectPhoneButton />
            <AccountMenuButton
              onOpen={(section) => {
                setSettingsSection(section)
                setSettingsOpen(true)
              }}
            />
          </nav>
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
              panelRef={sidebarPanel}
              groupResizeBehavior="preserve-pixel-size"
              collapsible
              collapsedSize={0}
              minSize={SIDEBAR_WIDTH_RANGE[0]}
              maxSize={SIDEBAR_WIDTH_RANGE[1]}
              defaultSize={sidebarWidth}
              onResize={onSidebarResize}
            >
              <aside
                id="workspace-sidebar"
                className="sidebar flex flex-col min-w-0 min-h-0 overflow-hidden mt-[var(--titlebar-h)] h-[calc(100%_-_var(--titlebar-h))] bg-transparent opacity-100 visible"
                aria-hidden={sidebarCollapsed}
                inert={sidebarCollapsed}
              >
                {/* One child, so the sidebar's width rule applies to its content through its collapse animation. Each
                  section draws its list into it. */}
                <div ref={setListColumn} className="flex min-h-0 min-w-0 flex-1 flex-col" />
              </aside>
            </ResizablePanel>
            {!sidebarCollapsed && (
              <ResizableHandle
                aria-label={t('Resize sidebar')}
                className="bg-transparent"
                onDoubleClick={() => {
                  sidebarPanel.current?.resize(DEFAULT_SIDEBAR_WIDTH)
                  setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
                }}
              />
            )}
            <ResizablePanel id="main" minSize={360}>
              <main className="main flex flex-col min-w-0 min-h-0 overflow-hidden mt-[var(--titlebar-h)] mr-[var(--island-gap)] h-[calc(100%_-_var(--titlebar-h)_-_var(--island-gap))] bg-surface rounded-(--radius-m) [box-shadow:inset_0_1px_0_rgb(var(--ink)_/_0.025),_0_8px_28px_rgba(0,_0,_0,_0.28)]">
                {openTopic && ramuChatId && <TopicHeader key={`topic-header:${openTopic.id}`} topic={openTopic} />}
                {openTopic && ramuChatId && <StaleTopicNote key={openTopic.id} topic={openTopic} />}
                <div key={`task-area:${shownHost}`} className="task-area flex-1 min-h-0 flex">
                  <SectionMount section="ramu" active={ramuPage}>
                    <RamuList topics={ramuTopics.data ?? []} topic={openTopic ?? null} />
                    {!threadShown && !ramuChatId && (
                      <RamuChatStatus error={ramuChat.error} onRetry={() => void ramuChat.refetch()} />
                    )}
                  </SectionMount>
                  <SectionMount section="threads" active={section === 'threads'}>
                    <SectionList
                      label={t('Threads')}
                      primary={
                        <div className="sidebar-actions @container flex items-center gap-1">
                          <Button
                            variant="secondary"
                            className="bg-fill hover:bg-fill-hover nav-btn [&:hover:not(:disabled)]:bg-accent [&:hover:not(:disabled)]:[border:none] [&:hover:not(:disabled)]:text-foreground relative overflow-visible flex-1 min-w-0 bg-transparent [border:none] rounded-(--radius-row) text-body leading-5 text-muted-foreground gap-[9px] min-h-8 p-[5px_8px] justify-start"
                            onClick={() => (computers?.scope ? select(computers.scope, { kind: 'new' }) : ws.newTask())}
                          >
                            <SquarePen data-icon="inline-start" />{' '}
                            <span className="grow flex-1 min-w-0 truncate text-left">{t('New thread')}</span>{' '}
                            <Kbd className="hidden @min-[230px]:inline-flex">{formatKeys('mod+n')}</Kbd>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center sidebar-search"
                            aria-label={t('Search threads')}
                            title={`${t('Search threads')} (${formatKeys('mod+k')})`}
                            onClick={() => setSearchingChats(true)}
                          >
                            <Search size={16} />
                          </Button>
                        </div>
                      }
                      toolbar={<ThreadFilterBar />}
                    >
                      <ThreadSidebar />
                    </SectionList>
                    {/* New thread fills the center while one is being started. With no thread open the center is an
                        overview that never repeats the list beside it; `work`, the overview's old name, opens it too. */}
                    {landing && ws.composing && (
                      <NewThread projectId={ws.composing} onProjectChange={(id) => ws.newTask(id)} />
                    )}
                    {((landing && !ws.composing) || ui.sidebar === 'work') && <WorkOverview />}
                  </SectionMount>
                  <SectionMount section="needs-you" active={section === 'needs-you'}>
                    <NeedsYouList />
                    {!threadShown && <NeedsYouPage />}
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
                    <CustomizeSection />
                  </SectionMount>
                  <SectionMount section="usage" active={section === 'usage'}>
                    <UsageSection />
                  </SectionMount>
                  {startProject && !panes.has(startContext!) && (
                    <NewThread projectId={startProject} onProjectChange={(id) => ws.newTask(id)} />
                  )}

                  {[...panes]
                    .filter(([workspace]) => shownPanes.workspaces.has(workspace))
                    .map(([workspace, taskId]) => (
                      <TaskPane
                        key={workspace}
                        taskId={taskId}
                        visible={workspace === visiblePane}
                        tools={taskId === ramuChatId ? chatTools : undefined}
                      />
                    ))}
                </div>
                {ramuChatId && <ChoreSteps key={`chores:${shownHost}:${ramuChatId}`} taskId={ramuChatId} />}
                <StatusBar key={`status:${shownHost}`} appOnly={pageShown} />
              </main>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
        {settingsOpen && (
          <SettingsPanel
            key={`settings:${shownHost}`}
            initialSection={settingsSection}
            initialTarget={settingsTarget}
            initialHost={settingsHost}
            shortcuts={commands
              .filter((command) => command.keys)
              .map((command) => ({ title: command.title, category: command.category, keys: command.keys! }))}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        {palette && <Palette ws={ws} commands={commands} mode={palette} onClose={() => setPalette(null)} />}
        {searchingChats && <SearchChats onClose={() => setSearchingChats(false)} />}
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
        <TitleTooltips />
        <Fragment key={`dialogs:${shownHost}`}>
          <ProviderSetupTerminal />
          <CommitBranchDialog />
          <ProtectedSyncDialog />
          <SwitchBranchDialog />
          <FinishThreadDialog />
          <CommitDialog />
          <CreatePullRequestHost />
          <PublishRepositoryHost />
          <CreateEntryDialog />
          <AddProjectDialog />
          <DeliveryDialogHost />
        </Fragment>
      </div>
    </ListColumnProvider>
  )
}

/** A row of the browser-or-computer menu: its icon, what it does and, when it has one, its shortcut as key caps. */
function PlaceItem({ icon, label, keys }: { icon: ReactNode; label: string; keys?: string }) {
  return (
    <>
      <span className="flex text-muted-foreground [&_svg]:size-4">{icon}</span>
      <span className="flex-1 whitespace-nowrap">{label}</span>
      {keys && <Kbd className="ml-4">{formatKeys(keys)}</Kbd>}
    </>
  )
}

function TaskHeader({ starting, tools }: { starting: boolean; tools?: ReactNode }) {
  const { viewOnly, canWrite } = useHostWriteAccess()
  useLanguage()
  const computers = useComputers()
  const { activeHost } = useHostSelection()
  const { invoke } = useHost()
  const host = computers?.computers.find((c) => c.id === activeHost)

  const ws = useWorkspace()
  const ctx = ws.ui.activeTaskId
  // Which identity the thread acts as sits with its title, beside the worktree and host it runs in: context, not an action.
  const identity = useProjectIdentity(activeHost, ws.tasks.find((entry) => entry.id === ctx)?.projectId)
  const isProject = !!ctx && isWorkspaceCtx(ctx)
  const task = !starting && ctx && !isProject ? ws.task(ctx) : undefined
  const project = ctx ? ws.projectOf(ctx) : undefined
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => setRenaming(false), [ctx])
  useEffect(() => input.current?.select(), [renaming])

  const rename = async (title: string) => {
    if (!canWrite()) return
    setRenaming(false)
    if (!canWrite() || !task || !title.trim() || title.trim() === task.title) return
    try {
      await ws.changeThread(task.id, { title }, () => invoke('tasks.rename', task.id, title), `${task.id}:rename`)
    } catch (e) {
      setError(errorText(e))
    }
  }

  const contextMenu = useContextMenu(
    'Thread actions',
    task
      ? [
          {
            key: 'copy-id',
            label: (
              <>
                <Copy size={14} /> {t('Copy thread ID')}
              </>
            ),
            onSelect: () => void copyText(task.id).catch((reason) => setError(errorText(reason))),
          },
          ...(!viewOnly
            ? [
                {
                  key: 'rename',
                  label: (
                    <>
                      <Pencil size={14} />
                      {t('Rename')}
                    </>
                  ),
                  onSelect: () => {
                    if (canWrite()) setRenaming(true)
                  },
                },
                {
                  key: 'routine',
                  label: (
                    <>
                      <CalendarClock size={14} />
                      {t('Schedule a message…')}
                    </>
                  ),
                  onSelect: () => {
                    if (!canWrite()) return
                    const thread: RoutineThread = {
                      id: task.id,
                      title: task.title,
                      projectId: task.projectId,
                      workspaceId: task.workspaceId,
                    }
                    ws.setSidebar('routines')
                    // The page mounts first; it then opens its editor for this thread.
                    setTimeout(() => window.dispatchEvent(new CustomEvent('ramu:routine', { detail: { thread } })), 100)
                  },
                },
                {
                  key: 'archive',
                  label: (
                    <>
                      <Archive size={14} />
                      {t('Archive')}
                    </>
                  ),
                  onSelect: async () => {
                    if (!canWrite()) return
                    const archived = await animateThreadListChange(() =>
                      runThreadAction(
                        ws,
                        task.id,
                        { status: 'archived' },
                        async () => {
                          await invoke('tasks.archive', task.id, true)
                          ws.forgetTask(task.id)
                        },
                        `${task.id}:archive`,
                      ),
                    )
                    if (archived)
                      offerThreadUndo('archived', 1, () =>
                        animateThreadListChange(async () => {
                          if (!canWrite()) return
                          await runThreadAction(
                            ws,
                            task.id,
                            { status: 'idle' },
                            () => invoke('tasks.archive', task.id, false),
                            `${task.id}:archive`,
                          )
                        }),
                      )
                  },
                },
              ]
            : []),
        ]
      : [],
  )

  return (
    <header
      className="task-header [&_button]:[-webkit-app-region:no-drag] [&_input]:[-webkit-app-region:no-drag] [&_.chat-switch-btn:hover_.header-secondary]:text-muted-foreground [&_.header-center]:flex [&_.header-center]:items-center [&_.header-center]:gap-2 [&_.header-center]:flex-1 [&_.header-center]:min-w-0 [&_.header-center]:overflow-hidden [&::after]:[content:''] [&::after]:flex-1 [&_.header-title]:relative [&_.header-title]:top-[-1px] [&_.header-title]:leading-[20px] [&_.header-secondary]:relative [&_.header-secondary]:top-[-1px] [&_.header-secondary]:leading-[20px] [&_.header-meta]:relative [&_.header-meta]:top-[-1px] [&_.header-meta]:leading-[20px] [&_.header-meta]:shrink-0 [&_.header-meta]:max-w-[25%] [&_.header-meta]:overflow-hidden [&_.header-meta]:text-ellipsis [&_.chat-switch-btn]:justify-start [&_.chat-switch-btn]:w-[fit-content] [&_.chat-switch-btn]:max-w-[none] [&_.chat-switch-btn]:flex-initial [&_.chat-switch-btn_.header-title]:flex-initial [&_.chat-switch-btn_.header-title]:min-w-0 [&_.chat-switch-btn_.header-title]:max-w-[none] [&_.chat-switch-btn_.header-title]:text-left [&_.chat-switch-btn_.header-secondary]:flex-initial [&_.chat-switch-btn_.header-secondary]:min-w-0 [&_.chat-switch-btn_.header-secondary]:max-w-[none] [&_.chat-switch-btn_.header-secondary]:text-left [&:has(.workspace-tool-buttons)::after]:hidden [&_.workspace-tool-buttons]:ml-auto [&_.header-center_>_svg]:flex-none [&_.header-center_.chat-switch-btn]:max-w-full [&_.header-center_.chat-switch-btn]:min-w-0 flex-none flex items-center gap-2.5 p-[0_12px_0_16px] [-webkit-app-region:drag] min-w-0 h-[46px] [border-bottom-color:var(--line)] [border-bottom:0]"
      onContextMenu={task ? contextMenu.onContextMenu : undefined}
    >
      <div className="header-center">
        {task && <ChatBreadcrumb task={task} />}
        {(starting || task) && (
          <MessageCircle size={16} className="relative -top-px text-muted-foreground" aria-hidden="true" />
        )}
        {starting && (
          <span className="header-title [.chat-switch-btn_&]:min-w-0 [.chat-switch-btn_&]:max-w-[none] font-medium text-body text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap max-w-full cursor-default">
            {t('New thread')}
          </span>
        )}
        {!starting && isProject && project && ctx && (
          <span
            className="header-title [.chat-switch-btn_&]:min-w-0 [.chat-switch-btn_&]:max-w-[none] font-medium text-body text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap max-w-full cursor-default"
            title={project.root ?? undefined}
          >
            {ws.titleOf(ctx)}
          </span>
        )}
        {task &&
          (renaming ? (
            <Input
              ref={input}
              className="inline-edit flex-1 min-w-0 p-[2px_6px] text-body font-medium text-muted-foreground bg-surface [border-color:var(--line-2)] header-edit max-w-[420px] no-drag [-webkit-app-region:no-drag]"
              readOnly={viewOnly}
              aria-label={t('Thread title')}
              maxLength={200}
              defaultValue={task.title}
              onBlur={(e) => void rename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void rename(e.currentTarget.value)
                if (e.key === 'Escape') setRenaming(false)
              }}
            />
          ) : (
            <span
              className="header-title [.chat-switch-btn_&]:min-w-0 [.chat-switch-btn_&]:max-w-[none] font-medium text-body text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap max-w-full cursor-default no-drag [-webkit-app-region:no-drag]"
              title={`${task.title} (${t('Double-click to rename')})`}
              onDoubleClick={() => {
                if (canWrite()) setRenaming(true)
              }}
            >
              {task.title}
            </span>
          ))}
        {task && !renaming && (
          <CheckoutChip
            task={task}
            bindings={ws.bindings[task.id] ?? []}
            className="no-drag [-webkit-app-region:no-drag]"
          />
        )}
        {task && !renaming && <LifecycleChip task={task} className="no-drag [-webkit-app-region:no-drag]" />}
        {task && !renaming && <ThreadProgress task={task} readOnly={viewOnly} />}
        {task && identity && <IdentityChip identity={identity} className="no-drag [-webkit-app-region:no-drag]" />}
        {task && !renaming && <ShowInLink task={task} />}
        {computers && computers.computers.length > 1 && host && (
          <span className="max-w-40 truncate text-caption text-muted-foreground" title={host.name}>
            {host.name}
          </span>
        )}
        {error && <span className="error text-bad small text-caption">{error}</span>}
      </div>
      {ctx && isProject && !starting && (
        // No chat header here; Source Control's badge already counts the changes, so only Commit & Push is added.
        <div className="project-git flex flex-none items-center no-drag [-webkit-app-region:no-drag]">
          <CommitPushButton taskId={ctx} />
        </div>
      )}
      {ctx && project && !starting && <WindowActions ctx={ctx} projectId={project.id} />}
      {tools}
      {contextMenu.menu}
    </header>
  )
}

/** `appOnly` on Ramu, Work and Needs you: those pages belong to no thread, so the last thread's checkout stays off. */
function StatusBar({ appOnly }: { appOnly: boolean }) {
  useLanguage()

  const ws = useWorkspace()
  const { id: host, invoke } = useHost()
  const { on } = useHostRuntime()
  const taskId = appOnly ? undefined : ws.ui.activeTaskId
  const state = taskId ? ws.taskUi[taskId] : undefined
  const view = state?.views.find((v) => v.id === state.activeViewId)
  const repos = taskId ? (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly) : []
  // Following the open tab by default; picking a repository here overrides it until the tab changes.
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => {
    setPicked(null)
  }, [taskId, view?.id])
  // A project folder that is not a repository (one holding several) has no branch, so the bar follows a repository:
  // the one picked or open, else the first, never the folder before it.
  const gitBindings = taskId ? (ws.bindings[taskId] ?? []).filter((b) => !b.folderOnly) : []
  const repoId =
    [picked, view && 'repoId' in view ? view.repoId : undefined].find(
      (id) => id && gitBindings.some((b) => b.repoId === id),
    ) ?? gitBindings[0]?.repoId
  const binding = taskId && repoId ? ws.binding(taskId, repoId) : undefined
  const call = queryInvokerFor(host)
  const statusQuery = useQuery({
    queryKey: repositoryQueryKey(host, 'git.status', binding),
    queryFn: () => call('git.status', taskId!, binding!.repoId),
    enabled: !!taskId && binding?.setupState === 'ready',
  })
  const branchesQuery = useQuery({
    queryKey: repositoryQueryKey(host, 'git.branches', binding),
    queryFn: () => call('git.branches', taskId!, binding!.repoId),
    enabled: !!taskId && binding?.setupState === 'ready',
  })
  const { refetch: refreshStatus } = statusQuery
  const { refetch: refreshBranches } = branchesQuery
  const checkoutCwd = binding?.cwd
  const checkoutRepo = binding?.repoId
  const checkoutReady = binding?.setupState === 'ready'
  const status = binding?.setupState === 'ready' ? (statusQuery.data ?? null) : null
  const branches = binding?.setupState === 'ready' ? (branchesQuery.data ?? []) : []
  const busy = useGitBusy(taskId, binding?.repoId)
  const { preferences } = useAppSettings()
  const [syncAll, setSyncAll] = useState(false)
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

  useEffect(() => {
    if (!taskId || !checkoutRepo || !checkoutReady) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        void refreshStatus({ cancelRefetch: false })
        void refreshBranches({ cancelRefetch: false })
      }, 150)
    }
    const off = on('fs:changed', ({ cwd }) => {
      if (cwd === checkoutCwd && !isGitBusy(taskId, checkoutRepo)) refresh()
    })
    window.addEventListener('ramu:git-updated', refresh)
    return () => {
      off()
      clearTimeout(timer)
      window.removeEventListener('ramu:git-updated', refresh)
    }
  }, [taskId, checkoutRepo, checkoutCwd, checkoutReady, on, refreshStatus, refreshBranches])

  if (!binding || !taskId)
    return (
      <footer className="status-bar [&_.strong]:text-muted-foreground [&_>_.strong]:flex-none [&_.status-branch]:max-w-[220px] [&_.status-branch]:[border:0] [&_.status-branch]:rounded-(--radius-s) [&_.status-branch]:bg-transparent [&_.status-branch]:text-caption [&_.status-branch]:leading-[18px] [&_.status-branch]:text-muted-foreground [&_.status-branch]:w-auto [&_.status-branch]:flex-initial [&_.status-branch]:gap-[5px] [&_.status-branch]:h-[22px] [&_.status-branch]:min-h-[22px] [&_.status-branch]:p-[0_6px] [&_.path]:min-w-0 [&_.path]:overflow-hidden [&_.path]:text-ellipsis [&_.path]:whitespace-nowrap [&_>_.status-project]:max-w-[220px] [&_>_.status-project]:min-w-0 [&_>_.status-project]:overflow-hidden [&_>_.status-project]:text-ellipsis [&_>_.status-project]:whitespace-nowrap [&_>_.status-project]:flex-none [&_>_.status-project]:inline-flex [&_>_.status-project]:items-center [&_>_.status-project]:h-[22px] [&_>_.status-project]:p-[0_6px] [&_>_.status-project]:leading-[18px] [&_[data-slot='select-trigger'].status-branch]:w-auto [&_[data-slot='select-trigger'].status-branch]:flex-initial [&_[data-slot='select-trigger'].status-branch]:gap-[5px] [&_[data-slot='select-trigger'].status-branch]:h-[22px] [&_[data-slot='select-trigger'].status-branch]:min-h-[22px] [&_[data-slot='select-trigger'].status-branch]:p-[0_6px] [&_.status-branch_[data-slot=select-value]]:flex-initial [&_.status-branch_>_svg:last-child]:ml-0 [&_.sync-button]:h-[22px] [&_.sync-button]:min-h-[22px] [&_.sync-button]:p-[0_6px] [&_.sync-button]:gap-[5px] [&_.sync-button]:rounded-(--radius-s) [&_.sync-button]:text-caption [&_.sync-button]:text-muted-foreground [&_.sync-button]:tabular-nums [&_.sync-button]:flex-none [&_.sync-button:hover:not(:disabled)]:text-foreground [&_.status-repo]:w-auto [&_.status-repo]:flex-initial [&_.status-repo]:h-[22px] [&_.status-repo]:min-h-[22px] [&_.status-repo]:p-[0_6px] [&_.status-repo]:gap-[5px] [&_.status-repo]:max-w-[240px] [&_.status-repo]:[border:0] [&_.status-repo]:rounded-(--radius-s) [&_.status-repo]:bg-transparent [&_.status-repo]:text-caption [&_.status-repo]:font-semibold [&_[data-slot='select-trigger'].status-repo]:w-auto [&_[data-slot='select-trigger'].status-repo]:flex-initial [&_[data-slot='select-trigger'].status-repo]:h-[22px] [&_[data-slot='select-trigger'].status-repo]:min-h-[22px] [&_[data-slot='select-trigger'].status-repo]:p-[0_6px] [&_[data-slot='select-trigger'].status-repo]:gap-[5px] [&_[data-slot='select-trigger'].status-repo]:max-w-[240px] [&_[data-slot='select-trigger'].status-repo]:[border:0] [&_[data-slot='select-trigger'].status-repo]:rounded-(--radius-s) [&_[data-slot='select-trigger'].status-repo]:bg-transparent [&_[data-slot='select-trigger'].status-repo]:text-caption [&_[data-slot='select-trigger'].status-repo]:font-semibold [&_.status-repo:hover]:bg-hover [&_.status-checkout]:inline-flex [&_.status-checkout]:items-center [&_.status-checkout]:h-[22px] [&_.status-checkout]:p-[0_6px] [&_.status-checkout]:leading-[18px] tabular-nums flex items-center text-caption flex-none text-muted-foreground min-w-0 h-7 bg-transparent gap-0.5 p-[0_6px] [border-top:1px_solid_var(--line)]">
        <UsageMeter />
        <span className="grow flex-1 min-w-0 text-left" />
        <AppUpdateButton />
        <ResourcesStatus />
        <BackgroundActivity />
      </footer>
    )
  const run = async (action: () => Promise<unknown>, needsSaved = false, repository = binding) => {
    try {
      if (needsSaved && Object.values(ws.dirty).some(Boolean))
        throw new Error(t('Save or close unsaved editor buffers before switching branches or pulling.'))
      await withGitBusy(taskId, repository.repoId, action)
    } catch (e) {
      notifyError(errorText(e), `Git · ${repository.repoName}`)
    } finally {
      window.dispatchEvent(new Event('ramu:git-updated'))
    }
  }
  const ready = binding.setupState === 'ready'
  const project = ws.projectOf(taskId)
  return (
    <footer className="status-bar [&_.strong]:text-muted-foreground [&_>_.strong]:flex-none [&_.status-branch]:max-w-[220px] [&_.status-branch]:[border:0] [&_.status-branch]:rounded-(--radius-s) [&_.status-branch]:bg-transparent [&_.status-branch]:text-caption [&_.status-branch]:leading-[18px] [&_.status-branch]:text-muted-foreground [&_.status-branch]:w-auto [&_.status-branch]:flex-initial [&_.status-branch]:gap-[5px] [&_.status-branch]:h-[22px] [&_.status-branch]:min-h-[22px] [&_.status-branch]:p-[0_6px] [&_.path]:min-w-0 [&_.path]:overflow-hidden [&_.path]:text-ellipsis [&_.path]:whitespace-nowrap [&_>_.status-project]:max-w-[220px] [&_>_.status-project]:min-w-0 [&_>_.status-project]:overflow-hidden [&_>_.status-project]:text-ellipsis [&_>_.status-project]:whitespace-nowrap [&_>_.status-project]:flex-none [&_>_.status-project]:inline-flex [&_>_.status-project]:items-center [&_>_.status-project]:h-[22px] [&_>_.status-project]:p-[0_6px] [&_>_.status-project]:leading-[18px] [&_[data-slot='select-trigger'].status-branch]:w-auto [&_[data-slot='select-trigger'].status-branch]:flex-initial [&_[data-slot='select-trigger'].status-branch]:gap-[5px] [&_[data-slot='select-trigger'].status-branch]:h-[22px] [&_[data-slot='select-trigger'].status-branch]:min-h-[22px] [&_[data-slot='select-trigger'].status-branch]:p-[0_6px] [&_.status-branch_[data-slot=select-value]]:flex-initial [&_.status-branch_>_svg:last-child]:ml-0 [&_.sync-button]:h-[22px] [&_.sync-button]:min-h-[22px] [&_.sync-button]:p-[0_6px] [&_.sync-button]:gap-[5px] [&_.sync-button]:rounded-(--radius-s) [&_.sync-button]:text-caption [&_.sync-button]:text-muted-foreground [&_.sync-button]:tabular-nums [&_.sync-button]:flex-none [&_.sync-button:hover:not(:disabled)]:text-foreground [&_.status-repo]:w-auto [&_.status-repo]:flex-initial [&_.status-repo]:h-[22px] [&_.status-repo]:min-h-[22px] [&_.status-repo]:p-[0_6px] [&_.status-repo]:gap-[5px] [&_.status-repo]:max-w-[240px] [&_.status-repo]:[border:0] [&_.status-repo]:rounded-(--radius-s) [&_.status-repo]:bg-transparent [&_.status-repo]:text-caption [&_.status-repo]:font-semibold [&_[data-slot='select-trigger'].status-repo]:w-auto [&_[data-slot='select-trigger'].status-repo]:flex-initial [&_[data-slot='select-trigger'].status-repo]:h-[22px] [&_[data-slot='select-trigger'].status-repo]:min-h-[22px] [&_[data-slot='select-trigger'].status-repo]:p-[0_6px] [&_[data-slot='select-trigger'].status-repo]:gap-[5px] [&_[data-slot='select-trigger'].status-repo]:max-w-[240px] [&_[data-slot='select-trigger'].status-repo]:[border:0] [&_[data-slot='select-trigger'].status-repo]:rounded-(--radius-s) [&_[data-slot='select-trigger'].status-repo]:bg-transparent [&_[data-slot='select-trigger'].status-repo]:text-caption [&_[data-slot='select-trigger'].status-repo]:font-semibold [&_.status-repo:hover]:bg-hover [&_.status-checkout]:inline-flex [&_.status-checkout]:items-center [&_.status-checkout]:h-[22px] [&_.status-checkout]:p-[0_6px] [&_.status-checkout]:leading-[18px] tabular-nums flex items-center text-caption flex-none text-muted-foreground min-w-0 h-7 bg-transparent gap-0.5 p-[0_6px] [border-top:1px_solid_var(--line)]">
      <UsageMeter />
      {repos.length > 1 ? (
        <RepositoryPicker
          taskId={taskId}
          bindings={repos}
          value={binding.repoId}
          onChange={setPicked}
          pullMode={preferences.pullMode}
          syncing={syncAll}
          onSyncAll={(repositories) => {
            setSyncAll(true)
            void run(() => syncRepositories(invoke, taskId, repositories), true).finally(() => setSyncAll(false))
          }}
          onSync={(repository) => void run(() => syncRepositories(invoke, taskId, [repository]), true, repository)}
          onPublishRepository={(repository) =>
            void openPublishRepository(taskId, repository.repoId, repository.repoName)
          }
          onBranchChange={(repository, branch) =>
            void run(() => switchBranch(invoke, taskId, repository.repoId, branch), true, repository)
          }
        />
      ) : (
        <span className="strong font-semibold status-project" title={project?.name}>
          {project && project.name !== binding.repoName ? `${project.name} / ${binding.repoName}` : binding.repoName}
        </span>
      )}
      {repos.length <= 1 && (
        <>
          <BranchPicker
            binding={binding}
            status={status}
            branches={branches}
            busy={busy || !ready}
            className="status-branch"
            onChange={(branch) => void run(() => switchBranch(invoke, taskId, binding.repoId, branch), true)}
          />
          <SyncButton
            status={status}
            busy={busy || !ready}
            pullMode={preferences.pullMode}
            className="status-sync"
            onSync={() => void run(() => syncRepositories(invoke, taskId, [binding]), true)}
            onPublishRepository={() => void openPublishRepository(taskId, binding.repoId, binding.repoName)}
          />
        </>
      )}
      <CheckoutSwitcher taskId={taskId} isolated={binding.mode !== 'current'} path={binding.cwd} />
      <span className="grow flex-1 min-w-0 text-left" />
      <AppUpdateButton />
      <ResourcesStatus />
      <BackgroundActivity />
    </footer>
  )
}
