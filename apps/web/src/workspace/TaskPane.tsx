import { shownFilePath } from '@ramu/shared/workspace/fileLinks'
import { pickThen, useChosen } from '../lib/selection'
import { ThreadProvider } from '../views/agent/lib/threadAgents'
import { fileActionEntries, fileActions } from '../views/fileActions'
import { ComposerStack } from '../composer/ComposerStack'
import { useOnScreen } from '../needs-you/onScreen'
import { UnstartedThreadStrip } from '../needs-you/ThreadStateStrip'
import { ChatGreeting, START_COMPOSER_CLASS } from '../chat/ChatStart'
import { isInAppChat } from '@ramu/shared/chat/conversations'
import { UnstartedThread } from '../chat/UnstartedThread'
import { startingThreads, useStartingThread } from './startingThreads'
import { asksForHostStart, useHostStart } from './hostStart'
import { StartingThreadView } from '../views/agent/components/StartingThread'
import { ContinueButtons, lostText, useContinuable } from '../work/continueFromCheckpoint'
import { cachedDataOn, ipcQueryKeyOn, queryClient } from '../dataQueries'
import { uploadsSettled } from '../composer/uploads'
import { errorText, isOfflineError } from '../lib/errors'
import { visibleName } from '@ramu/shared/text'
import { t, useLanguage, formatLocale } from '../i18n'
import { FileIcon, fileToneClass } from '../editor/FileIcon'
import { createPortal } from 'react-dom'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { useTabScroll } from '../lib/useTabScroll'
import { WorkspaceSplit } from './WorkspaceSplit'
import { SummaryPane } from './ThreadSummary'
import { setChatHeaderSlot } from './chatHeaderSlot'
import { useCoverChat, useSummaryActions, useSummaryOpen } from './summaryPane'
import { QuietNote } from '@/components/quiet-note'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { ConversationState } from '../chat/ConversationState'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type Attachment, type FileContext } from '@ramu/shared/types'
import { notifyError } from '../chat/Notifications'
import { useModelSets } from '../models/ModelSets'
import {
  AppWindow,
  Bot,
  CalendarClock,
  CircleAlert,
  FileDiff,
  FileText,
  Files,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Globe,
  History,
  Layers,
  ListTree,
  Maximize2,
  MessageCircleDashed,
  Minimize2,
  Monitor,
  Pin,
  Plug,
  RepositoryGlyph,
  Smartphone,
  SquareTerminal,
  ThreadGlyph,
  X,
} from '@/icons'
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  useMemo,
} from 'react'
import { cn } from 'cn'
import { ChangesTab, type BesideColumn } from '../changes/ChangesTab'
import type { ChangesTarget } from '../changes/useCheckoutChanges'
import { PageView } from '../pages/PageView'
import {
  type AgentSettings,
  type AgentSessionInfo,
  type ViewDescriptor,
  type WorkspaceUiState,
} from '@ramu/shared/types'
import { formatKeys, type TaskAction } from '../commands'
import { AgentControls } from '../chat/AgentControls'
import { Composer } from '../composer/Composer'
import { Menu, useContextMenu } from '../Menu'
import { copyText } from '../ipc'
import { useHost, useHostConnection } from './HostProvider'
import { NEW_TAB, openBrowser } from '../views/browserPane'
import { AgentView } from '../views/AgentView'
import { ErrorBoundary } from '../ErrorBoundary'
import { GitDetailsView } from '../views/GitDetailsView'
import { PullRequestView } from '../git/PullRequestView'
import { ConflictView } from '../views/ConflictView'
import { DiffView, FileView } from '../deferredViews'
import { BrowserView } from '../views/BrowserView'
import { ScreenView } from '../chat/ComputerActivity'
import { useDeviceName, type ThreadScreen } from '../chat/screenTabs'
import { TerminalPanel } from './TerminalPanel'
import { NewThread } from '../NewThread'
import { FILE_DRAG_TYPE } from '../composer/ComposerSuggestions'
import { TAB_DRAG_TYPE } from '../lib/dragState'
import { outsideRepository } from '@ramu/shared/pullRequests'
import { RoutineBeside } from '../routines/RoutineBeside'
import { droppedPin, endPinDrag, isPinDrag, PinLabel, PinnedTab, UnpinGone } from './pinned'
import { settleThreadAsked, SHOW_FILE_COLUMN, useChatHidden, useThreadAsked, useTreeHidden } from './layoutPrefs'
import { isConversation } from '@ramu/shared/chat/conversations'
import { useListPlace } from '../lib/listDetail'
import {
  besideColumn,
  besideRoom,
  listRange,
  panelContent,
  SUMMARY_CARD_ROOM,
  SUMMARY_ROOM,
  SUMMARY_ROOM_CSS,
} from './paneSizes'
import { settleColumn } from './paneMotion'
import { useRoom } from './useRoom'
import { isPreviewable, isWorkspaceCtx, tabOrder, useHostRuntime, useWorkspace } from './workspace'
import { ColumnRail, FileColumn } from './WorkspaceTools'
import { useAppear } from '../lib/appear'
import { keptView } from '../lib/keptView'
import { keepChats, type ChatTab } from './keptChats'
import {
  canPin,
  chatTabs,
  columnFor,
  isContentView,
  isPinned,
  needsCheckout,
  panelTabs,
  workspaceToolOf,
  type ContentView,
} from './workspaceModel'
import { terminalGroups } from '@ramu/shared/workspace/terminalGroups'
import { terminalPlaceName, type TerminalPlace } from '@ramu/shared/workspace/terminalPlaces'
import { PanelPlusMenu } from './PanelPlusMenu'
import { useTerminalPlaces } from './terminalPlaces'
import { OPEN_PLACE_LABELS, type FilledPlace, type OpenPlace } from '@ramu/shared/chat/openPlaces'
import { usePlaces } from './panelPlaces'
import { heldPulls } from '@ramu/shared/chat/workList'
import { useWorkContents } from './useWorkContents'
import { OutputsTab, PullRequestsTab, RoutinesTab } from './WorkTabs'
import { StartList } from './StartList'
import { fileTabContextLabel, isDifferentTabSource, setSavedPanelTarget, useChatPanelTarget } from './panelTarget'
import { openFiles, openSourceControl, openSources } from './panelOpen'
import { ContextTab } from './ContextTab'
import { SourcesTab } from './SourcesTab'
import { StartedTab, ThreadsTab, ThreadsTabIcon } from './ThreadsTab'
import { BesideHeader, type BesideActions } from './ThreadTitle'
import { onEscapeCover, takeOpenedBeside } from './besideThreads'
import { useHandler } from '../lib/steadyProps'
import { useChatWork } from '../work/useChatWork'
import { openScreen } from '../chat/screenTabs'
import { AsideTab } from './AsideTab'
import { openAside } from '../chat/asideTabs'
import { AgentsTab } from './AgentsTab'
import { CommandTab } from './CommandTab'
import { openAgentsTab, useAgentsTabMeta, useCommandTabMeta } from '../chat/agentTabs'
import { openComputer } from '../chat/openComputer'
import { showInExplorer } from '../sidebar/explorer/explorerReveal'
import { BorrowedCheckout } from './BorrowedCheckout'
import { openThreadPullRequest } from '../git/openThreadPullRequest'
import { HideWorkspaceButton } from './HideWorkspaceButton'
import { PaneBanner } from '../components/pane-banner'
import { WindowDragArea } from '../components/window-drag-area'

/** What a conversation that makes room for its summary hands its reading column and message box. */
const MADE_ROOM = { '--chat-room': SUMMARY_ROOM_CSS, '--chat-room-edge': '20px' } as CSSProperties
const NO_THREADS: ReturnType<ReturnType<typeof useChatWork>['of']> = []

/**
 * Chat fills the workspace until a file or review opens beside it on the right.
 * The left conversation stays mounted throughout review and agent revisions.
 * Files, diffs and terminals remain shared within their checkout.
 */
export const TaskPane = memo(function TaskPane({
  taskId,
  visible,
  side,
}: {
  taskId: string
  visible: boolean
  /**
   * Set while the thread is open beside its chat, where its own header takes the title bar's place, its panel covers its
   * conversation, and the window's title bar stays the chat's.
   */
  side?: BesideActions
}) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host, invoke } = useHost()
  const { on } = useHostRuntime()
  const { name: hostName } = useHostConnection()
  const project = ws.projectOf(taskId)
  const composing = isWorkspaceCtx(taskId) && ws.composing === project?.id
  const workspaceId = ws.workspaceOf(taskId)
  const { card: summaryWanted } = useSummaryOpen(taskId)
  const { closePopover } = useSummaryActions(taskId)
  useEffect(() => {
    void ws.refreshBindings(workspaceId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [workspaceId, ws.refreshBindings] by design; the values it reads beyond these are current as of that run
  }, [workspaceId, ws.refreshBindings])
  const state = ws.taskUi[taskId] ?? { views: [], activeViewId: null }
  const bindings = ws.bindings[taskId] ?? []
  const tabs = tabOrder(state.views)
  // A chat that has started no thread yet has nothing under Threads: its panel starts on the list of what can open.
  const chatWork = useChatWork()
  const isChat = state.views.some((view) => view.kind === 'threads')
  const started = isChat ? chatWork.of(host, taskId) : NO_THREADS
  const hasThreads = started.length > 0
  const agentViews = tabs.filter((v): v is ChatTab => v.kind === 'agent')
  // A file or terminal of a project or thread this chat inspected, restored with the window, needs its folders to open.
  const borrowed = [
    ...new Set(
      state.views.flatMap((v) => ('repoId' in v && v.kind !== 'review' && 'taskId' in v && v.taskId ? [v.taskId] : [])),
    ),
  ]
    .filter((id) => !ws.bindings[id])
    .join(',')
  const chatTarget = useChatPanelTarget(taskId)
  const targetContextId = chatTarget.showPicker ? chatTarget.target.contextId : workspaceId
  useEffect(() => {
    for (const id of borrowed ? borrowed.split(',') : []) void ws.refreshBindings(id).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads once per missing thread; the function is not stable
  }, [borrowed])
  const panelShown = state.views.some((v) => v.id === state.activeViewId && v.kind !== 'agent')
  const focusedSession = agentViews.find((v) => v.id === state.activeAgentViewId) ?? agentViews.at(-1)
  const contents = useWorkContents(taskId, started, focusedSession?.sessionId, visible && panelShown)
  const hasAgents = !!useAgentsTabMeta(focusedSession?.sessionId ?? '').status
  const hasPulls = contents.pullRequests.total > 0
  const hasOutputs = contents.artifacts.total > 0
  const hasRoutines = contents.routines.routines.length > 0
  const filled = useMemo(
    () =>
      new Set<FilledPlace>([
        ...(hasPulls ? (['pulls'] as const) : []),
        ...(hasOutputs ? (['outputs'] as const) : []),
        ...(hasRoutines ? (['routines'] as const) : []),
        ...(hasAgents ? (['agents'] as const) : []),
      ]),
    [hasPulls, hasOutputs, hasRoutines, hasAgents],
  )
  const openTabs = panelTabs(state).filter((view) => view.kind !== 'threads' || hasThreads)
  const panelTabList = isChat ? chatTabs(openTabs, filled as ReadonlySet<ContentView>) : openTabs
  const [sessions, setSessions] = useState<AgentSessionInfo[]>(() => cachedDataOn(host, 'agent.list', taskId) ?? [])
  const startingThread = useStartingThread(taskId)
  // The host's copy of the first message has reached the thread, which draws it from then on.
  const openingLanded = useCallback(() => startingThreads.delete(taskId), [taskId])
  const [sessionsError, setSessionsError] = useState<{ text: string; offline: boolean } | null>(null)
  const [sessionsLoadedFor, setSessionsLoadedFor] = useState<string | null>(() =>
    cachedDataOn(host, 'agent.list', taskId) ? taskId : null,
  )
  const [retrying, setRetrying] = useState(false)
  const reloadSessions = useRef<() => void>(() => {})
  // A thread the host is starting on its own, such as Review with agent's: its first message and how the start goes.
  const pendingStart = useHostStart(
    taskId,
    !isWorkspaceCtx(taskId) &&
      asksForHostStart({ read: sessionsLoadedFor === taskId, sessions: sessions.length, opened: agentViews.length }),
    () => reloadSessions.current(),
  )
  // A thread that never loaded says why instead of a start read earlier.
  const hostStart = sessionsError && sessionsLoadedFor !== taskId ? null : pendingStart
  const [retryingStart, setRetryingStart] = useState(false)
  const retryStart = async () => {
    setRetryingStart(true)
    try {
      await invoke('thread.retryStart', taskId)
    } catch {
      // The reason shows in the thread again.
    } finally {
      await queryClient.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'thread.pendingStart', taskId) })
      await ws.refreshBindings(taskId)
      setRetryingStart(false)
    }
  }
  const body = useRef<HTMLDivElement>(null)
  // One terminal instance serves both docks: its host element moves between slots so shells never remount.
  const [chatHost] = useState(() => createPaneHost('chat-slot'))
  const [editorHost] = useState(() => createPaneHost('editor-slot'))
  const [chatHidden, setChatHidden] = useChatHidden(workspaceId)
  /** A row is held over the strip, where it becomes a pinned tab. */
  const [pinOver, setPinOver] = useState(false)
  const [treeHidden, setTreeHidden] = useTreeHidden()
  const runtime = useHostRuntime()
  const terminalPlaces = useTerminalPlaces(taskId)
  // The terminal tab: shells another device opened here join as tabs first, instead of a new shell.
  const showTerminal = () => {
    const held = runtime.activity.releaseShells(workspaceId)
    for (const shell of held) {
      runtime.terminals.queueAdopt(workspaceId, shell)
      ws.openView(taskId, { kind: 'terminal' })
    }
    if (held.length) return
    const current = ws.taskUi[taskId]
    const terminal =
      current?.views.find((view) => view.kind === 'terminal' && view.id === current.activeTerminalId) ??
      current?.views.findLast((view) => view.kind === 'terminal')
    if (terminal) ws.activateView(taskId, terminal.id)
    else ws.openView(taskId, { kind: 'terminal', ...terminalPlaces[0]!.view })
  }
  const showTerminalRef = useRef(showTerminal)
  showTerminalRef.current = showTerminal
  const terminalShownRef = useRef(false)
  const toggleChatRef = useRef(() => {})

  // Palette and shortcut actions that act on this task's own view state.
  useEffect(() => {
    const onAction = (e: Event) => {
      const { taskId: target, action } = (e as CustomEvent<{ taskId: string; action: TaskAction }>).detail
      if (target !== taskId) return
      if (action === 'new-chat') ws.newTask(ws.projectOf(taskId)?.id)
      if (action === 'toggle-chat') toggleChatRef.current()
      if (action === 'toggle-terminal') {
        if (terminalShownRef.current) ws.toggleRightPanel(taskId)
        else showTerminalRef.current()
      }
    }
    window.addEventListener('ramu:task-action', onAction)
    return () => window.removeEventListener('ramu:task-action', onAction)
  }, [taskId, ws])

  const shownRef = useRef(visible)
  const sessionsBehind = useRef(false)
  useEffect(() => {
    shownRef.current = visible
    if (!visible || !sessionsBehind.current) return
    sessionsBehind.current = false
    reloadSessions.current()
  }, [visible])

  useEffect(() => {
    let cancelled = false
    const cached = cachedDataOn(host, 'agent.list', taskId)
    setSessions(cached ?? [])
    setSessionsLoadedFor(cached ? taskId : null)
    setSessionsError(null)
    const load = () =>
      invoke('agent.list', taskId).then(
        (list) => {
          if (!cancelled) {
            setSessions(list)
            setSessionsLoadedFor(taskId)
            setSessionsError(null)
          }
        },
        (error) => {
          if (cancelled) return
          // An unreachable host is a state of the host, not a failure of this thread: say so in the pane, without a
          // toast, and read again once it reconnects.
          const offline = isOfflineError(error)
          setSessionsError({ text: errorText(error), offline })
          if (!offline) notifyError(errorText(error))
        },
      )
    reloadSessions.current = () => {
      setSessionsError(null)
      void load()
    }
    void load()
    // Any agent's change may be a new conversation of this thread, so a kept pane reads its list once it is shown again
    // instead of on every change of every agent.
    const off = on('agent:event', ({ event }) => {
      if (event.kind !== 'state') return
      if (shownRef.current) void load()
      else sessionsBehind.current = true
    })
    const reconnected = on('background:connection', ({ connected }) => {
      if (connected) void load()
    })
    return () => {
      cancelled = true
      off()
      reconnected()
    }
  }, [taskId, host, invoke, on])

  const active =
    tabs.find((v) => v.id === state.activeViewId) ?? tabs.find((v) => v.id === state.activeAgentViewId) ?? null
  const focusedChat = agentViews.find((v) => v.id === state.activeAgentViewId) ?? agentViews.at(-1) ?? null
  // The conversation always stays in the main chat pane beside the active workspace view.
  // Explorer and Source control are tabs like the others, so they are on the strip whichever tab is shown.
  const editorView = active && active.kind !== 'agent' ? active : null
  const shown = editorView
  // A split terminal group is one tab: the tab of its first terminal stands for whichever pane has focus.
  const shownTab =
    shown?.kind === 'terminal'
      ? (panelTabList.find(
          (view) =>
            view.kind === 'terminal' &&
            terminalGroups(state).some(
              (group) => group.terminalIds[0] === view.id && group.terminalIds.includes(shown.id),
            ),
        ) ?? shown)
      : shown
  const terminalShown = visible && shown?.kind === 'terminal'
  const threadsShown = shown?.kind === 'threads'
  terminalShownRef.current = terminalShown
  // New chat only replaces the conversation: open files, terminals and the rail stay as they were.
  const tabScroll = useTabScroll(shownTab?.id, true, visible && !!shown)
  const chatView = composing ? null : active?.kind === 'agent' ? active : editorView ? focusedChat : null
  const showLauncherMain = !editorView && !chatView
  const [keptChats, setKeptChats] = useState<ReturnType<typeof keepChats>>({ chats: [], recent: [] })
  const nextKept = keepChats(
    keptChats,
    taskId,
    agentViews,
    (chat) =>
      !!ws.task(chat.taskId) &&
      ws.workspaceOf(chat.taskId) === workspaceId &&
      !!ws.taskUi[chat.taskId]?.views.some((view) => view.id === chat.view.id),
  )
  if (nextKept !== keptChats) setKeptChats(nextKept)
  const editorOpen = !!editorView
  // A closed panel is built after the conversation beside it is on screen, in pieces that hold nothing up.
  const panelDue = useDeferredValue(true, false) || editorOpen
  // A project opened on its Files has no conversation, so they take the whole pane; New thread puts its message box
  // beside them.
  const atStart = editorView?.kind === 'start' || (editorView?.kind === 'threads' && !hasThreads)
  const projectAlone = isWorkspaceCtx(taskId) && !composing && editorOpen && !atStart
  // The panel keeps drawing its last view until it has slid away (see WorkspaceSplit).
  const [lastViewId, setLastViewId] = useState(editorView?.id ?? null)
  if (editorView && editorView.id !== lastViewId) setLastViewId(editorView.id)
  const drawn = editorView ?? tabs.find((v) => v.id === lastViewId) ?? null
  const column = columnFor(drawn)
  // Where the chat and the panel do not both fit, the panel takes the whole work area and Show thread closes it.
  const content = panelContent(panelTabList)
  const [bothFit, measureWorkArea] = useRoom(besideRoom(content))
  // Measured over the work area, which an opening panel leaves as it is, so the conversation is laid out once.
  const [summaryFits, measureSummaryRoom] = useRoom(SUMMARY_ROOM)
  const measureMain = useCallback(
    (element: HTMLDivElement | null) => {
      measureWorkArea(element)
      measureSummaryRoom(element)
    },
    [measureWorkArea, measureSummaryRoom],
  )
  const coversChat = editorOpen && !bothFit
  const chatAway = chatHidden || coversChat || projectAlone
  useOnScreen(visible && !chatAway && !isWorkspaceCtx(taskId), {
    host,
    taskId,
    main: !side,
    box: !!chatView,
  })
  const toggleChat = () => {
    if (projectAlone) return ws.newTask(ws.projectOf(taskId)?.id)
    if (!chatAway) return setChatHidden(true)
    setChatHidden(false)
    if (coversChat) ws.toggleRightPanel(taskId)
  }
  toggleChatRef.current = toggleChat
  const threadAsked = useThreadAsked(workspaceId)
  useLayoutEffect(() => {
    if (!visible || !threadAsked) return
    settleThreadAsked(workspaceId)
    if (coversChat) ws.hideWorkspace(taskId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the thread is asked for, with the layout it opens in
  }, [visible, threadAsked, workspaceId])
  const [columnFits, measurePanel] = useRoom(besideColumn(drawn) + listRange('files').min)
  const narrowPanel = !columnFits
  // In a narrow panel one of the two takes all of it: a file or diff is what its tab is for, and Files starts at the list.
  const listFirst = drawn?.kind === 'explorer'
  const list = useListPlace(drawn?.id, listFirst)
  const columnOpen = narrowPanel ? list.open : !treeHidden
  const columnDrawn = !!column && columnOpen
  const listCovers = narrowPanel && columnDrawn
  const setColumnOpen = (open: boolean) => (narrowPanel ? list.show(open) : setTreeHidden(!open))
  const columnRoot = useRef<HTMLDivElement>(null)
  const tabArea = useRef<HTMLDivElement>(null)
  const showList = useHandler((open: boolean) => list.show(open))
  useEffect(() => {
    if (!visible) return
    const show = () => showList(true)
    window.addEventListener(SHOW_FILE_COLUMN, show)
    return () => window.removeEventListener(SHOW_FILE_COLUMN, show)
  }, [visible, showList])
  // Resizing past the limit keeps the keyboard: someone typing in the list goes on there, else the file has the panel.
  const drawnId = drawn?.id
  const wasNarrow = useRef({ narrowPanel, drawnId })
  useLayoutEffect(() => {
    const was = wasNarrow.current
    wasNarrow.current = { narrowPanel, drawnId }
    // Another tab may need another width: a row just picked goes to what it opened.
    if (was.narrowPanel === narrowPanel || was.drawnId !== drawnId) return
    const active = document.activeElement
    if (!columnRoot.current?.contains(active)) return
    if (!active?.matches('input, textarea')) {
      if (narrowPanel) tabArea.current?.focus({ preventScroll: true })
    } else if (narrowPanel) showList(true)
    else setTreeHidden(false)
  }, [narrowPanel, drawnId, showList, setTreeHidden])
  // The list and the tab trade the keyboard with the place, so Escape and the arrow keys work in the one on screen.
  const lastCovers = useRef(listCovers)
  useLayoutEffect(() => {
    if (lastCovers.current === listCovers) return
    lastCovers.current = listCovers
    if (!visible || !narrowPanel) return
    const active = document.activeElement
    const [from, to] = listCovers ? [tabArea.current, columnRoot.current] : [columnRoot.current, tabArea.current]
    if (active === document.body || from?.contains(active)) to?.focus({ preventScroll: true })
  }, [listCovers, visible, narrowPanel])
  const beside: BesideColumn = {
    shown: columnOpen,
    show: () => setColumnOpen(true),
    filter: () => {
      setColumnOpen(true)
      requestAnimationFrame(() =>
        Array.from(columnRoot.current?.querySelectorAll<HTMLInputElement>('.file-filter input') ?? [])
          .find((input) => input.checkVisibility())
          ?.focus(),
      )
    },
  }
  // One column for the thread's own files, kept while a terminal or browser is shown, and one for each other thread
  // whose changes are open.
  const columns = [
    { key: 'own', target: undefined, shown: column === 'own' },
    ...tabs.flatMap((v) =>
      v.kind === 'review' || v.kind === 'checkout'
        ? [{ key: v.id, target: changesTarget(v), shown: drawn?.id === v.id }]
        : [],
    ),
  ]
  // The summary stands at the chat's top right corner. While the workspace panel is closed the conversation makes room
  // for it; beside an open panel, and in a narrow chat, it lies over the messages. Only where the panel covers the
  // conversation, or the conversation is a narrow one beside its project, does it wait (summaryPane.ts).
  const inWindow = visible && !side
  const [cardFits, measureChat] = useRoom(SUMMARY_CARD_ROOM)
  const noCard = !!side && !cardFits
  const summaryOpen = summaryWanted && !noCard
  const roomForSummary = !side && !editorOpen && summaryFits
  const makesRoom = roomForSummary && summaryOpen
  // The conversation goes to its place at once, also out of a glide the sidebar started.
  useLayoutEffect(() => {
    if (visible && makesRoom) settleColumn()
  }, [visible, makesRoom])
  useCoverChat(taskId, chatAway || noCard, visible)
  // Beside a project the summary's button is on the conversation, so a popover goes away with it.
  const buttonAway = !!side && chatAway
  useEffect(() => {
    if (buttonAway) closePopover()
  }, [buttonAway, closePopover])
  const conversation = ws.task(taskId)
  const backLabel = conversation && isConversation(conversation) ? t('Show project') : t('Show thread')
  const summary = useAppear<HTMLDivElement>(summaryOpen, visible && !chatAway)
  // The shown thread's title bar draws into the top of this chat column while the chat is on screen.
  const headerSlot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = headerSlot.current
    if (!inWindow || chatAway || !element) return
    setChatHeaderSlot(element)
    return () => setChatHeaderSlot(null)
  }, [inWindow, chatAway])
  // Which workspace's terminals someone is looking at, so output elsewhere marks the panel toggle.
  useLayoutEffect(() => {
    // The thread open in a chat's Threads tab says it for itself.
    if (!visible || threadsShown) return
    runtime.activity.setShownTerminal(terminalShown ? workspaceId : null)
    return () => runtime.activity.setShownTerminal(null)
  }, [runtime.activity, terminalShown, threadsShown, visible, workspaceId])
  // Where the panel covers the conversation, Esc puts it away before it leaves the thread. Beside a chat, Esc in the
  // thread goes back to the list.
  const cover = useHandler(() => {
    const active = document.activeElement
    const inPanel = active === document.body || editorHost.contains(active)
    // Esc in the project beside it is the project's.
    if (side && active !== document.body && !body.current?.contains(active)) return false
    if (narrowPanel && column && inPanel && list.escape()) return true
    if (coversChat && !projectAlone) {
      ws.toggleRightPanel(taskId)
      return true
    }
    if (!side || !body.current?.contains(document.activeElement)) return false
    side.back()
    return true
  })
  const isBeside = !!side
  useEffect(() => (visible ? onEscapeCover(cover, isBeside) : undefined), [visible, cover, isBeside])

  // A saved chat may not have a saved view yet. Restore its conversation before
  // showing a composer for a session that does not exist.
  useLayoutEffect(() => {
    if (!visible || isWorkspaceCtx(taskId) || sessionsLoadedFor !== taskId || agentViews.length || !sessions.length)
      return
    const latest = sessions.reduce((a, b) => (a.createdAt > b.createdAt ? a : b))
    ws.openView(taskId, { kind: 'agent', sessionId: latest.id })
    if (editorView) ws.activateView(taskId, editorView.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [visible, taskId, sessionsLoadedFor, sessions, agentViews.length, ed...] by design; the values it reads beyond these are current as of that run
  }, [visible, taskId, sessionsLoadedFor, sessions, agentViews.length, editorView?.id, ws.openView, ws.activateView])

  // Switching conversations focuses their composer without moving focus during streaming.
  useLayoutEffect(() => {
    if (!visible || (!chatView && !showLauncherMain)) return
    let frame = 0
    const focusComposer = () => {
      // Opened at a request, the keyboard is already where it is answered.
      if (body.current?.contains(document.activeElement?.closest('[data-question-request]') ?? null)) return
      const input = Array.from(
        body.current?.querySelectorAll<HTMLElement>('.main-chat [data-composer-input]') ?? [],
      ).find((element) => element.checkVisibility())
      // Restored with its chat, a thread beside it leaves the keyboard in the chat; one just opened takes it.
      if (input && (!isBeside || takeOpenedBeside({ host, taskId }))) input.focus({ preventScroll: true })
    }
    // Beside its chat it comes after the chat's own, when both come on screen at once.
    frame = requestAnimationFrame(() => {
      if (isBeside) frame = requestAnimationFrame(focusComposer)
      else focusComposer()
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [visible, taskId, chatView?.id, showLauncherMain, composing] by design; the values it reads beyond these are current as of that run
  }, [visible, taskId, chatView?.id, showLauncherMain, composing, isBeside])

  const places = usePlaces({
    taskId: targetContextId,
    sessionId: focusedChat?.sessionId,
    threads: hasThreads,
    chat: isChat,
    has: filled,
  })
  const openPlace = (place: OpenPlace, alreadyOpen = false) => {
    const own = ws.task(taskId)
    const [only, ...others] = place === 'pulls' && !isChat && own ? heldPulls([own]) : []
    if (only && !others.length) openThreadPullRequest(ws, taskId, only.pullRequest)
    else if (place === 'threads' || isContentView(place)) ws.openView(taskId, { kind: place })
    else if (place === 'agents') {
      if (focusedChat) openAgentsTab(ws, taskId, focusedChat.sessionId, '*')
    } else if (place === 'files') openFiles(ws, taskId)
    else if (place === 'changes') openSourceControl(ws, taskId)
    else if (place === 'sources') openSources(ws, taskId)
    else if (place === 'aside') {
      if (focusedChat) openAside(ws, taskId, focusedChat.sessionId)
    } else if (place === 'terminal') showTerminal()
    else if (place === 'browser') openBrowser(ws, taskId, alreadyOpen ? undefined : NEW_TAB)
    else if (place === 'computer') {
      if (alreadyOpen) openScreen(ws, taskId, 'computer')
      else void openComputer(invoke as never, ws, taskId)
    } else openScreen(ws, taskId, 'device')
  }
  const openTerminalAt = (place: TerminalPlace) => ws.openView(taskId, { kind: 'terminal', ...place.view })
  const startList = (
    <StartList places={places} onOpen={openPlace} terminalPlaces={terminalPlaces} onOpenTerminal={openTerminalAt} />
  )

  const repoName = (repoId?: string) => (repoId ? (ws.binding(taskId, repoId)?.repoName ?? '?') : 'workspace')
  const openSession = (s: AgentSessionInfo) => {
    ws.openView(taskId, { kind: 'agent', sessionId: s.id })
    if (editorView) ws.activateView(taskId, editorView.id)
  }

  const retrySetup = async () => {
    setRetrying(true)
    try {
      await invoke('tasks.setup', taskId)
      await ws.refreshBindings(taskId)
    } finally {
      setRetrying(false)
    }
  }

  const unfinished = bindings.filter((b) => b.setupState !== 'ready')

  return (
    <section
      className="task-pane flex-1 flex-col min-w-0 min-h-0"
      data-panel-visible={visible || undefined}
      {...keptView(visible)}
    >
      {ws.task(taskId)?.branchNamingFallback && (
        <p role="status" className="m-0 px-3 py-1 text-caption text-muted-foreground">
          {t('Used default branch name')}
        </p>
      )}
      {unfinished.length > 0 && hostStart?.state !== 'setting-up' && (
        <PaneBanner tone="warn">
          <CircleAlert size={14} />
          <span className="grow flex-1 min-w-0 text-left">
            {t("Worktree setup didn't finish for ")}
            {unfinished.map((b) => b.repoName).join(', ')}.
            {unfinished[0]?.setupError && (
              <span className="muted text-muted-foreground"> {unfinished[0].setupError}</span>
            )}
          </span>
          <Button variant="secondary" onClick={retrySetup} disabled={retrying}>
            {retrying ? t('Retrying…') : t('Retry setup')}
          </Button>
        </PaneBanner>
      )}
      <div className="task-body relative flex-1 min-h-0 min-w-0 flex" ref={body}>
        <div ref={measureMain} className="task-main relative flex-1 min-h-0 min-w-0">
          <WorkspaceSplit
            id={`${workspaceId}.editor`}
            open={editorOpen}
            onClosed={() => setLastViewId(null)}
            primaryCollapsed={chatAway}
            label={t('Resize thread pane')}
            content={content}
            primary={<PaneSlot host={chatHost} />}
            secondary={<PaneSlot host={editorHost} />}
          />
        </div>
        {createPortal(
          <div
            ref={side ? measureChat : undefined}
            data-beside-chat={side ? '' : undefined}
            data-chat-room={makesRoom || undefined}
            className="main-chat relative isolate h-full w-full [&_>_.start-page]:flex-1 [&_>_.start-page]:min-h-0 flex-1 min-w-0 flex-col bg-surface"
            style={{ display: 'flex', ...(makesRoom ? MADE_ROOM : {}) }}
            data-under-header={chatView ? '' : undefined}
          >
            {/* The title bar floats over the transcript, which scrolls beneath it and its soft fade. */}
            <div
              ref={headerSlot}
              className="chat-header-slot pointer-events-none absolute inset-x-0 top-0 z-10 empty:hidden before:pointer-events-none before:absolute in-data-pane-arriving:before:-right-[100vw] before:inset-x-0 before:top-0 before:h-[calc(var(--pane-bar-h,0px)+16px)] before:bg-[linear-gradient(to_bottom,var(--surface)_calc(100%-22px),transparent)] before:content-[''] [&_>_*]:pointer-events-auto"
            >
              {side && <BesideHeader taskId={taskId} actions={side} />}
            </div>
            {/* Where the conversation made room it takes that back at once, so the card does not fade out over it. */}
            {summary.shown && (summaryOpen || !roomForSummary) && (
              <SummaryPane taskId={taskId} appear={summary.props} />
            )}
            {(showLauncherMain || (editorView && !chatView)) && isWorkspaceCtx(taskId) && (
              <NewThread projectId={project?.id ?? ''} onProjectChange={(id) => ws.newTask(id)} feed={!editorView} />
            )}
            {sessionsError && !chatView && (
              <ThreadUnavailable
                error={sessionsError}
                hostName={hostName}
                taskId={taskId}
                onRetry={() => reloadSessions.current()}
              />
            )}
            {(startingThread || hostStart) && !chatView && (
              <StartingThreadView
                thread={{
                  // This computer's copy of the first message, with its attachments, until the host's reaches it.
                  text: startingThread?.text ?? hostStart?.prompt ?? '',
                  from: startingThread ? undefined : hostStart?.from,
                  attachments: startingThread?.attachments ?? [],
                  sentAt: startingThread?.sentAt ?? hostStart?.at ?? Date.now(),
                  status: !hostStart
                    ? (startingThread?.status ?? '')
                    : hostStart.state === 'failed'
                      ? t('The agent did not start')
                      : hostStart.state === 'setting-up'
                        ? t('Creating worktrees…')
                        : t('Starting the agent…'),
                  settings: startingThread?.settings ?? hostStart?.settings ?? DEFAULT_AGENT_SETTINGS,
                }}
                {...(hostStart?.state === 'failed'
                  ? {
                      failure: {
                        reason: hostStart.error ?? t('The agent did not start'),
                        retrying: retryingStart,
                        onRetry: () => void retryStart(),
                      },
                    }
                  : {})}
              />
            )}
            {!chatView &&
              !startingThread &&
              !hostStart &&
              !isWorkspaceCtx(taskId) &&
              (sessionsLoadedFor === taskId ? !sessions.length : !sessionsError) && (
                <UnstartedThread
                  taskId={taskId}
                  task={ws.task(taskId)}
                  loading={sessionsLoadedFor !== taskId}
                  hostName={hostName}
                >
                  <NewChat
                    taskId={taskId}
                    onStarted={(s) => {
                      setSessions((list) => [...list.filter((x) => x.id !== s.id), s])
                      ws.openView(taskId, { kind: 'agent', sessionId: s.id })
                      void ws.refresh()
                    }}
                  />
                </UnstartedThread>
              )}
            {nextKept.chats.map(({ taskId: chatTaskId, view: v }) => {
              const own = chatTaskId === taskId
              const shown = chatView?.id === v.id
              return (
                <div key={v.id} className="view flex-1 min-w-0 min-h-0 flex-col" {...keptView(shown)}>
                  <ErrorBoundary resetKey={v.id}>
                    <ThreadProvider.Provider
                      value={
                        (own ? sessions.find((session) => session.id === v.sessionId)?.provider : undefined) ??
                        ws.task(chatTaskId)?.providers?.at(-1)
                      }
                    >
                      <AgentView
                        view={v}
                        visible={visible && shown}
                        opening={own ? startingThread : undefined}
                        onOpeningLanded={openingLanded}
                        history={
                          own && sessions.length > 1 ? (
                            <Menu
                              label={t('Earlier conversations')}
                              icon={<History size={14} />}
                              className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground popup-open:bg-hover icon p-0 size-(--action-size) flex-none justify-center small-icon p-0 size-(--action-compact)"
                              align="end"
                              items={[...sessions]
                                .sort((a, b) => b.createdAt - a.createdAt)
                                .map((session) => ({
                                  key: session.id,
                                  selected: session.id === v.sessionId,
                                  label: (
                                    <>
                                      <span className="menu-label [.chat-switch-menu_&]:flex-1 [.chat-switch-menu_&]:max-w-[none] [.chat-switch-menu_&]:leading-[18px] [.chat-switch-menu_&]:font-medium [.chat-switch-menu_&]:min-w-0 [.dropdown-menu_&]:min-w-0 [.dropdown-menu_&]:max-w-[none] [.dropdown-menu_&]:whitespace-nowrap [.project-switch-menu_&]:max-w-[none] [.project-switch-menu_&]:leading-[18px] [.project-switch-menu_&]:font-medium [.project-switch-menu_&]:min-w-0 [.project-switch-menu_&_.block]:max-w-[none] [.project-switch-menu_&_.block]:overflow-hidden [.project-switch-menu_&_.block]:text-ellipsis [.project-switch-menu_&_.block]:whitespace-nowrap [.project-switch-menu_&_.block]:m-[2px_0_0] [.project-switch-menu_&_.block]:text-caption [.project-switch-menu_&_.block]:leading-[16px] [.project-switch-menu_&_.block]:font-normal [.project-switch-menu_&_.block]:text-muted-foreground [.chat-switch-menu_&_.block]:overflow-hidden [.chat-switch-menu_&_.block]:text-ellipsis [.chat-switch-menu_&_.block]:whitespace-nowrap [.chat-switch-menu_&_.block]:m-[2px_0_0] [.chat-switch-menu_&_.block]:text-caption [.chat-switch-menu_&_.block]:leading-[16px] [.chat-switch-menu_&_.block]:font-normal [.chat-switch-menu_&_.block]:text-muted-foreground max-w-[220px] overflow-hidden text-ellipsis grow flex-1 min-w-0 text-left">
                                        {session.title}
                                      </span>
                                      <span className="muted text-muted-foreground small text-caption">
                                        {new Date(session.createdAt).toLocaleDateString(formatLocale())}
                                      </span>
                                    </>
                                  ),
                                  onSelect: () => openSession(session),
                                }))}
                            />
                          ) : undefined
                        }
                      />
                    </ThreadProvider.Provider>
                  </ErrorBoundary>
                </div>
              )
            })}
          </div>,
          chatHost,
        )}
        {createPortal(
          panelDue && (
            <div
              // Clipped, not hidden: a hidden box can still be scrolled by a focus or scrollIntoView inside it, which now
              // and then left the pane shifted up a few pixels with the tab strip pressed against its edge.
              className="workspace-panel flex h-full min-w-0 min-h-0 overflow-clip"
              inert={!editorOpen}
              aria-hidden={!editorOpen}
            >
              <div className="workspace-main flex flex-1 flex-col min-w-0 min-h-0 overflow-clip">
                <div
                  className={cn(
                    'workspace-tab-toolbar flex items-center flex-none min-w-0 min-h-(--pane-bar-h,40px) gap-1 px-2 py-[calc((var(--pane-bar-h,40px)_-_27px)_/_2)]',
                    pinOver && 'bg-fill-hover',
                  )}
                  style={{ display: drawn ? 'flex' : 'none' }}
                  onDragOver={(event) => {
                    if (!isPinDrag(event)) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'copy'
                    setPinOver(true)
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPinOver(false)
                  }}
                  onDrop={(event) => {
                    setPinOver(false)
                    const view = isPinDrag(event) && droppedPin()
                    endPinDrag()
                    if (!view) return
                    event.preventDefault()
                    ws.pinView(taskId, view)
                  }}
                >
                  {panelTabList.length > 0 && (
                    <OverlayScrollArea
                      horizontal
                      className="flex-initial min-w-0 w-max max-w-full h-[27px] [&_>_[data-slot='scroll-area-scrollbar']]:h-[9px] [&_>_[data-slot='scroll-area-scrollbar']]:p-0 [&_>_[data-slot='scroll-area-scrollbar']]:pt-[6px] [&_>_[data-slot='scroll-area-scrollbar']]:bottom-px [&_[data-slot='scroll-area-thumb']]:[background:color-mix(in_srgb,_var(--text)_22%,_transparent)] [&_[data-slot='scroll-area-thumb']:hover]:[background:color-mix(in_srgb,_var(--text)_38%,_transparent)]"
                      viewportRef={tabScroll}
                      // Scrolling sideways would otherwise let the strip scroll a pixel or two up and down too, so focusing
                      // a tab with a taller label nudged the whole row; it only ever scrolls sideways.
                      viewportClassName="view-tabs overflow-y-hidden! h-full"
                      contentClassName="flex items-center gap-1 w-max! min-w-full! h-full"
                      viewportProps={{
                        role: 'tablist',
                        'aria-label': t('Workspace tabs'),
                        onKeyDown: (event) => {
                          if (
                            !(event.target instanceof HTMLElement) ||
                            event.target.getAttribute('role') !== 'tab' ||
                            event.ctrlKey ||
                            event.metaKey
                          )
                            return
                          const entries = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'))
                          const index = entries.indexOf(event.target)
                          if (event.altKey) {
                            // Alt+Arrow moves the focused tab one place, matching drag reorder.
                            const forward = event.key === 'ArrowRight'
                            if (!forward && event.key !== 'ArrowLeft') return
                            event.preventDefault()
                            const id = event.target.dataset.viewId,
                              other = entries[index + (forward ? 1 : -1)]?.dataset.viewId
                            if (!id || !other) return
                            ws.moveView(taskId, id, other, forward)
                            requestAnimationFrame(() =>
                              document
                                .querySelector<HTMLElement>(`[role="tab"][data-view-id="${CSS.escape(id)}"]`)
                                ?.focus({ preventScroll: false }),
                            )
                            return
                          }
                          const next =
                            event.key === 'ArrowRight'
                              ? (index + 1) % entries.length
                              : event.key === 'ArrowLeft'
                                ? (index - 1 + entries.length) % entries.length
                                : event.key === 'Home'
                                  ? 0
                                  : event.key === 'End'
                                    ? entries.length - 1
                                    : -1
                          if (next < 0) return
                          event.preventDefault()
                          entries[next]?.focus({ preventScroll: true })
                          entries[next]?.click()
                        },
                      }}
                    >
                      {panelTabList.map((view) => (
                        <FileTab
                          key={view.id}
                          taskId={taskId}
                          view={view}
                          tabs={panelTabList}
                          active={shownTab?.id === view.id}
                          pinned={isPinned(state, view.id)}
                          fixed={
                            view.kind === 'threads' || (isChat && isContentView(view.kind) && filled.has(view.kind))
                          }
                          repoName={repoName}
                        />
                      ))}
                    </OverlayScrollArea>
                  )}
                  <PanelPlusMenu
                    taskId={taskId}
                    filesTaskId={targetContextId}
                    sessionId={focusedChat?.sessionId}
                    places={places}
                    onOpenPlace={openPlace}
                    terminalPlaces={terminalPlaces}
                    onOpenTerminal={openTerminalAt}
                    onOpenUrl={(url) => ws.openView(taskId, { kind: 'browser', url })}
                    onOpenFile={(file) =>
                      ws.openView(taskId, {
                        kind: 'file',
                        repoId: file.repoId,
                        path: file.path,
                        preview: false,
                        ...(targetContextId !== taskId ? { taskId: targetContextId } : {}),
                      })
                    }
                  />
                  {/* Only the room between the controls moves the window, so nothing here has to opt out of it. */}
                  <div className="relative h-(--pane-bar-h,40px) flex-1 min-w-0 -my-2">
                    <WindowDragArea />
                  </div>
                  {columnFor(shown) && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-pressed:text-foreground icon p-0 size-(--action-size) flex-none justify-center"
                      aria-label={columnOpen ? t('Hide file list') : t('Show file list')}
                      aria-pressed={columnOpen}
                      title={columnOpen ? t('Hide file list') : t('Show file list')}
                      onClick={() => setColumnOpen(!columnOpen)}
                    >
                      <ListTree data-icon="inline-start" />
                    </Button>
                  )}
                  {editorOpen && !projectAlone && (!atStart || chatAway) && (
                    <Button
                      variant="ghost"
                      size={chatAway ? 'sm' : 'icon-sm'}
                      className="ghost relative bg-transparent border-transparent text-muted-foreground hover:bg-transparent hover:text-foreground aria-pressed:bg-transparent gap-1.5 px-2 min-h-(--action-size) flex-none justify-center"
                      aria-label={chatAway ? backLabel : t('Maximize workspace')}
                      aria-pressed={chatAway}
                      title={`${chatAway ? backLabel : t('Maximize workspace')} (${formatKeys('mod+alt+c')})`}
                      onClick={toggleChat}
                    >
                      {chatAway ? <Minimize2 data-icon="inline-start" /> : <Maximize2 data-icon="inline-start" />}
                      {chatAway && <span>{backLabel}</span>}
                      {chatAway && (ws.task(taskId)?.status === 'needs-input' || ws.unread.has(taskId)) && (
                        <span
                          role="status"
                          aria-label={
                            ws.task(taskId)?.status === 'needs-input'
                              ? t('Waiting for your input')
                              : t('New activity in thread')
                          }
                          className={`absolute top-1 right-1 size-1.5 rounded-full ${ws.task(taskId)?.status === 'needs-input' ? 'bg-need' : 'bg-brand'}`}
                        />
                      )}
                    </Button>
                  )}
                  {(!coversChat || projectAlone) && <HideWorkspaceButton onHide={() => ws.toggleRightPanel(taskId)} />}
                </div>
                <div ref={measurePanel} className="relative flex flex-1 min-h-0 min-w-0 overflow-clip">
                  <div
                    ref={tabArea}
                    tabIndex={-1}
                    // It keeps its size and state under a list that takes the panel, out of reach of the keyboard.
                    inert={listCovers}
                    className="relative isolate flex flex-1 flex-col min-w-0 min-h-0 overflow-clip outline-none"
                  >
                    <div
                      className="terminal-area flex-1 min-h-0 min-w-0 flex"
                      {...keptView(drawn?.kind === 'terminal')}
                    >
                      <TerminalPanel
                        taskId={workspaceId}
                        chatTaskId={taskId}
                        visible={visible}
                        shown={visible && drawn?.kind === 'terminal'}
                      />
                    </div>
                    <div
                      className="editor-area relative isolate flex-1 min-h-0 min-w-0 flex flex-col"
                      {...keptView(!!drawn && drawn.kind !== 'terminal')}
                    >
                      {tabs
                        .filter((v) => v.kind !== 'agent' && v.kind !== 'terminal')
                        .map((v) => {
                          const shown = editorView?.id === v.id && visible
                          const repoId = 'repoId' in v ? v.repoId : undefined
                          // A file of a thread this chat started belongs to that thread's checkout.
                          const ownerId =
                            'repoId' in v && v.kind !== 'review' && 'taskId' in v && v.taskId ? v.taskId : workspaceId
                          const binding = repoId ? ws.binding(ownerId, repoId) : undefined
                          const ready =
                            !needsCheckout(v.kind) ||
                            binding?.setupState === 'ready' ||
                            // One in a repository no project holds is read from its service.
                            (v.kind === 'pull-request' && !!outsideRepository(v.repoId))
                          const pinned = isPinned(state, v.id)
                          return (
                            <div
                              key={v.id}
                              className="view flex-1 min-w-0 min-h-0 flex-col"
                              data-shown={drawn?.id === v.id || undefined}
                              {...keptView(drawn?.id === v.id)}
                            >
                              <PinnedTab.Provider value={pinned ? () => ws.closeView(workspaceId, v.id) : null}>
                                {!ready ? (
                                  <QuietNote icon={RepositoryGlyph} action={<UnpinGone />}>
                                    {t("This repository isn't ready yet.")}
                                  </QuietNote>
                                ) : (
                                  <TabContents visible={shown}>
                                    <ErrorBoundary resetKey={v.id}>
                                      <BorrowedCheckout
                                        owner={ownerId}
                                        pane={taskId}
                                        readOnly={v.kind === 'file' && !!v.readOnly}
                                      >
                                        {v.kind === 'file' && binding && (
                                          <FileView taskId={ownerId} view={v} binding={binding} />
                                        )}
                                        {v.kind === 'diff' && binding && (
                                          <DiffView taskId={ownerId} view={v} binding={binding} />
                                        )}
                                        {v.kind === 'explorer' && <NoFileOpen column={beside} />}
                                        {v.kind === 'scm' && (
                                          <ChangesTab taskId={taskId} visible={shown} column={beside} />
                                        )}
                                        {v.kind === 'threads' &&
                                          (hasThreads ? <ThreadsTab taskId={taskId} visible={shown} /> : startList)}
                                        {v.kind === 'start' && startList}
                                        {v.kind === 'pulls' && (
                                          <PullRequestsTab taskId={taskId} items={contents.pullRequests} />
                                        )}
                                        {v.kind === 'outputs' && (
                                          <OutputsTab taskId={taskId} items={contents.artifacts} />
                                        )}
                                        {v.kind === 'routines' && (
                                          <RoutinesTab taskId={taskId} items={contents.routines} />
                                        )}
                                        {v.kind === 'sources' && <SourcesTab taskId={taskId} />}
                                        {v.kind === 'started' && <StartedTab taskId={taskId} visible={shown} />}
                                        {v.kind === 'repositories' && <ContextTab taskId={taskId} />}
                                        {v.kind === 'aside' && <AsideTab view={v} />}
                                        {v.kind === 'agents' && <AgentsTab view={v} />}
                                        {v.kind === 'command' && <CommandTab view={v} />}
                                        {(v.kind === 'review' || v.kind === 'checkout') && (
                                          <ChangesTab
                                            taskId={taskId}
                                            visible={shown}
                                            target={changesTarget(v)}
                                            column={beside}
                                          />
                                        )}
                                        {v.kind === 'browser' && (
                                          <BrowserView taskId={taskId} view={v} visible={shown} />
                                        )}
                                        {v.kind === 'screen' && (
                                          <ScreenView taskId={taskId} screen={v.screen} visible={shown} />
                                        )}
                                        {v.kind === 'git' && binding && (
                                          <GitDetailsView taskId={ownerId} view={v} binding={binding} visible={shown} />
                                        )}
                                        {v.kind === 'pull-request' && (
                                          <PullRequestView taskId={ownerId} view={v} inTab />
                                        )}
                                        {v.kind === 'artifact' && (
                                          <PageView
                                            artifactId={v.artifactId}
                                            onBack={() => ws.closeView(workspaceId, v.id)}
                                          />
                                        )}
                                        {v.kind === 'routine' && (
                                          <div className="flex min-h-0 flex-1 flex-col overflow-auto">
                                            <RoutineBeside
                                              id={v.routineId}
                                              onClose={() => ws.closeView(workspaceId, v.id)}
                                            />
                                          </div>
                                        )}
                                        {v.kind === 'conflict' && binding && (
                                          <ConflictView taskId={ownerId} view={v} binding={binding} />
                                        )}
                                      </BorrowedCheckout>
                                    </ErrorBoundary>
                                  </TabContents>
                                )}
                              </PinnedTab.Provider>
                            </div>
                          )
                        })}
                    </div>
                  </div>
                  <ColumnRail whole={narrowPanel} beside={besideColumn(drawn)} shown={columnDrawn}>
                    <div
                      ref={columnRoot}
                      tabIndex={-1}
                      className="relative isolate flex min-h-0 flex-1 flex-col outline-none"
                    >
                      {columns.map((entry) => (
                        <div key={entry.key} className="min-h-0 flex-1 flex-col" {...keptView(entry.shown)}>
                          <VisitedView visible={visible && entry.shown && columnDrawn}>
                            <FileColumn
                              taskId={taskId}
                              target={entry.target}
                              shown={drawn}
                              visible={visible && entry.shown}
                              onPicked={list.pick}
                            />
                          </VisitedView>
                        </div>
                      ))}
                    </div>
                  </ColumnRail>
                </div>
              </div>
            </div>
          ),
          editorHost,
        )}
      </div>
    </section>
  )
})

// Views keep a stable DOM host while the independent grid tracks open and close.
function createPaneHost(className: string) {
  const element = document.createElement('div')
  element.className = `${className} h-full w-full min-w-0 min-h-0 overflow-clip`
  return element
}

function PaneSlot({ host }: { host: HTMLDivElement }) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = slot.current
    element?.appendChild(host)
    return () => {
      if (host.parentElement === element) host.remove()
    }
  }, [host])
  return <div ref={slot} className="h-full w-full min-w-0 min-h-0" />
}

/** Whose changes a tab opened beside this thread shows. */
const changesTarget = (view: Extract<ViewDescriptor, { kind: 'review' | 'checkout' }>): ChangesTarget => ({
  taskId: view.taskId,
  ...(view.kind === 'review'
    ? {
        review: { id: view.reviewId, fileId: view.fileId, threadId: view.threadId, requestId: view.requestId },
      }
    : {}),
})

/** Restore tab state without constructing editors for tabs the user has not opened. */
function VisitedView({ visible, children }: { visible: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(visible)
  useEffect(() => {
    if (visible) setVisited(true)
  }, [visible])
  return visible || visited ? children : null
}

/** A tab's contents, built once its panel and tab strip are on screen, so opening one is answered at once. */
function TabContents({ visible, children }: { visible: boolean; children: ReactNode }) {
  const due = useDeferredValue(visible, false)
  return <VisitedView visible={due}>{children}</VisitedView>
}

function NewChat({ taskId, onStarted }: { taskId: string; onStarted: (s: AgentSessionInfo) => void }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const bindings = ws.bindings[taskId] ?? []
  const { initialSettings } = useModelSets()
  const [settings, setSettings] = useState<AgentSettings>(initialSettings)
  useEffect(
    () => setSettings(initialSettings),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [initialSettings.provider, initialSettings.model, initialSettings.ef...] by design; the values it reads beyond these are current as of that run
    [
      initialSettings.provider,
      initialSettings.model,
      initialSettings.effort,
      initialSettings.access,
      initialSettings.autoFallback,
    ],
  )
  const [prompt, setPrompt] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ready =
    ws.task(taskId)?.projectId === NO_PROJECT ||
    (bindings.length > 0 && bindings.every((b) => b.setupState === 'ready'))

  const sending = useRef<string | null>(null)
  const start = async (context: FileContext[], sent: Attachment[]) => {
    setBusy(true)
    setError(null)
    try {
      const files = (await uploadsSettled(sent)).map((file) => file.id)
      // Kept until the start succeeds, so sending again after a lost answer starts no second agent.
      const messageId = (sending.current ??= crypto.randomUUID())
      onStarted(await invoke('agent.start', taskId, prompt, settings, files, context, undefined, messageId))
      sending.current = null
      setPrompt('')
      setAttachments([])
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const task = ws.task(taskId)
  // A chat or thread nobody has written in yet: the box waits in the middle under what it is for, not at the bottom of
  // an empty pane.
  const chat = !!task && isInAppChat(task)
  return (
    <div className="new-chat [&_.composer]:w-full flex-1 flex overflow-auto p-6 in-data-chat-room:pr-[calc(36px+var(--chat-room))] in-data-chat-room:pl-9">
      <div
        className={`new-chat-inner m-auto w-full max-w-[var(--chat-column-width)] flex flex-col gap-4 pb-[10vh] ${START_COMPOSER_CLASS}`}
      >
        {chat ? (
          <ChatGreeting />
        ) : (
          task && (
            <h1 className="m-0 text-center text-hero leading-[1.3] font-semibold tracking-[-0.022em] break-words">
              {task.title}
            </h1>
          )
        )}
        {/* Work that waits for room without a brief of its own (a routine's run) still says so here. */}
        <ComposerStack>
          {task && <UnstartedThreadStrip task={task} />}
          <Composer
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            autoFocus
            controls={<AgentControls settings={settings} onChange={setSettings} disabled={busy} />}
            value={prompt}
            onChange={setPrompt}
            onSubmit={start}
            disabled={busy || !ready}
            placeholder={chat ? t('Describe the work, or ask a question') : t('What should the agent do?')}
            submitLabel="Start session"
          />
        </ComposerStack>
        {error && <div className="error text-bad">{error}</div>}
      </div>
    </div>
  )
}

function FileTab({
  taskId,
  view,
  tabs,
  active: open,
  fixed,
  pinned,
  repoName,
}: {
  taskId: string
  view: ViewDescriptor
  tabs: ViewDescriptor[]
  active: boolean
  /** One of a chat's own tabs: it leads the strip, and nothing closes or moves it. */
  fixed: boolean
  /** It leads the tabs that can be closed, and stays until it is unpinned. */
  pinned: boolean
  repoName: (repoId?: string) => string
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const hostId = host.id
  const workspaceId = ws.workspaceOf(taskId)
  const files = tabs.filter(
    (tab) =>
      tab.kind !== 'agent' && tab.kind !== 'threads' && tab.id !== tab.kind && !isPinned(ws.taskUi[taskId], tab.id),
  )
  const contextLabel = fileTabContextLabel(ws, view, workspaceId)
  const previewTip =
    isPreviewable(view) && view.preview
      ? t('Preview tab. Opening another file replaces it. Double-click or edit to keep it open.')
      : undefined
  // A pinned tab's name is kept short, so pointing at it gives all of it.
  const wholeName = !pinned
    ? undefined
    : view.kind === 'pull-request'
      ? `#${view.number} ${view.title}`
      : view.kind === 'artifact' || view.kind === 'routine'
        ? view.title
        : view.kind === 'file'
          ? shownFilePath(view.repoId, view.path)
          : undefined
  const tabTitle = [wholeName, contextLabel, previewTip].filter(Boolean).join('\n') || undefined
  const strip = `tabs:${taskId}`
  // Marked as chosen from the click on, while what it opens is still being drawn (lib/selection.ts).
  const active = useChosen(strip, view.id, open)
  const activate = () => pickThen(strip, view.id, () => ws.activateView(taskId, view.id))
  const index = files.findIndex((tab) => tab.id === view.id)
  const others = files.filter((tab) => tab.id !== view.id)
  const toLeft = files.slice(0, Math.max(0, index))
  const toRight = files.slice(index + 1)
  const saved = files.filter((tab) => !ws.dirty[tab.id])
  // A terminal tab stands for its split group, so closing it closes the group's panes too.
  const groups = terminalGroups(ws.taskUi[taskId] ?? { views: [], activeViewId: null })
  const close = (views: ViewDescriptor[]) =>
    ws.closeViews(
      taskId,
      views.flatMap((tab) => groups.find((group) => group.terminalIds[0] === tab.id)?.terminalIds ?? [tab.id]),
    )
  const context = useContextMenu('Tab actions', [
    ...(isPreviewable(view) && view.preview
      ? [{ key: 'keep', label: t('Keep Open'), onSelect: () => ws.keepView(taskId, view.id) }]
      : []),
    ...(canPin(view.kind)
      ? [
          {
            key: 'pin-tab',
            label: <PinLabel pinned={pinned} />,
            onSelect: () => ws.setViewPinned(taskId, view.id, !pinned),
          },
        ]
      : []),
    {
      key: 'close',
      disabled: fixed || pinned,
      label: (
        <span className="flex w-full items-center gap-2">
          {t('Close')}
          <span className="ml-auto text-muted-foreground">{formatKeys('mod+w')}</span>
        </span>
      ),
      onSelect: () => close([view]),
    },
    { key: 'others', label: t('Close Others'), disabled: !others.length, onSelect: () => close(others) },
    { key: 'left', label: t('Close to the Left'), disabled: !toLeft.length, onSelect: () => close(toLeft) },
    { key: 'right', label: t('Close to the Right'), disabled: !toRight.length, onSelect: () => close(toRight) },
    { key: 'separator', separator: true },
    { key: 'saved', label: t('Close Saved Tabs'), disabled: !saved.length, onSelect: () => close(saved) },
    { key: 'files', label: t('Close All Editors'), disabled: !files.length, onSelect: () => close(files) },
    {
      key: 'reopen',
      label: (
        <span className="flex w-full items-center gap-2">
          {t('Reopen Closed Editor')}
          <span className="ml-auto text-muted-foreground">{formatKeys('mod+shift+t')}</span>
        </span>
      ),
      disabled: !ws.canReopenView(taskId),
      onSelect: () => ws.reopenClosedView(taskId),
    },
    { key: 'reveal-separator', separator: true },
    ...(view.kind === 'file'
      ? fileActionEntries(fileActions(host, view.taskId ?? taskId, view.repoId, view.path))
      : []),
    ...(view.kind === 'file' || view.kind === 'diff'
      ? [
          {
            key: 'copy-path',
            label: t('Copy Relative Path'),
            onSelect: () => {
              void copyText(shownFilePath(view.repoId, view.path)).catch((reason) =>
                notifyError(errorText(reason), 'Copy path'),
              )
            },
          },
        ]
      : []),
    {
      key: 'reveal',
      label: t('Reveal in Files'),
      disabled: view.kind !== 'file' && view.kind !== 'diff',
      onSelect: () => {
        if (view.kind !== 'file' && view.kind !== 'diff') return
        const owner = view.taskId ?? taskId
        const ofThread = !!view.taskId && !isWorkspaceCtx(owner)
        // A chat's Files may list another project than this tab's; a thread's file shows in that thread's own Files.
        if (ofThread) ws.openTask(owner)
        else setSavedPanelTarget(hostId, taskId, view.taskId ?? null)
        const show = (tool: WorkspaceUiState['sidebar']) =>
          ofThread && workspaceToolOf(tool) ? ws.openTool(owner, workspaceToolOf(tool)!) : ws.setSidebar(tool)
        showInExplorer(show, {
          hostId,
          workspace: ws.workspaceOf(owner),
          repoId: view.repoId,
          path: view.path,
          isFile: true,
        })
      },
    },
  ])
  const [drop, setDrop] = useState<'before' | 'after' | null>(null)
  const dragProps = {
    draggable: !fixed,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(TAB_DRAG_TYPE, view.id)
      // A file tab doubles as an Explorer file, so it can be dropped into a chat or a terminal.
      if (view.kind === 'file')
        event.dataTransfer.setData(
          FILE_DRAG_TYPE,
          JSON.stringify({ repoId: view.repoId, path: view.path, kind: 'file' }),
        )
      event.dataTransfer.effectAllowed = 'copyMove'
    },
    onDragEnd: () => {
      setDrop(null)
    },
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      if (fixed || !event.dataTransfer.types.includes(TAB_DRAG_TYPE)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      const box = event.currentTarget.getBoundingClientRect()
      const next = event.clientX > box.left + box.width / 2 ? 'after' : 'before'
      setDrop((current) => (current === next ? current : next))
    },
    onDragLeave: (event: DragEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(null)
    },
    onDrop: (event: DragEvent) => {
      const dragged = event.dataTransfer.getData(TAB_DRAG_TYPE)
      setDrop(null)
      if (!dragged) return
      event.preventDefault()
      ws.moveView(taskId, dragged, view.id, drop === 'after')
    },
  }
  return (
    <div className="tab-slot relative flex items-center flex-none" {...dragProps}>
      {drop && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 z-2 w-0.5 rounded-[1px] bg-(--accent) ${drop === 'before' ? '-left-0.5' : '-right-0.5'}`}
        />
      )}
      <div
        role="tab"
        data-view-id={view.id}
        tabIndex={active ? 0 : -1}
        aria-selected={active}
        className={`view-tab row-over bg-transparent [&:not(.active):active]:bg-accent [&:hover_.tab-close]:opacity-100 ${pinned ? '[&_.tab-face]:max-w-[140px] [&_.tab-face]:overflow-hidden' : ''} [&_.tab-title]:max-w-[180px] [&_.tab-repo]:min-w-0 [&_.tab-repo]:max-w-[140px] [&_.tab-repo]:truncate [&:not(.active):hover]:bg-fill-hover [&:not(.active):hover]:text-muted-foreground relative [&.active]:text-foreground [&.active]:bg-(--selected) [&.active:hover]:bg-(--selected-hover) [&.active]:[box-shadow:none] [&_.kind:not(.file-kind)]:text-muted-foreground [&_.kind]:flex-none [&.partner]:text-muted-foreground [&.partner]:[box-shadow:inset_0_-2px_0_var(--line-2)] [&.pinned]:font-medium [&.active_.kind:not(.file-kind)]:text-foreground [&.preview_.tab-label]:[font-style:italic] [&.preview_.view-label]:[font-style:italic] [&.preview]:[font-style:italic] [border-color:transparent] [&:hover:not(:disabled)]:[border-color:transparent] [&:focus-visible]:[outline-color:var(--line-2)] [&_.tab-close]:w-[18px] [&_.tab-close]:h-[18px] [&_.tab-close]:min-w-[18px] [&_.tab-close]:min-h-[18px] [&_.tab-close]:p-0 [&_.tab-close]:inline-grid [&_.tab-close]:place-items-center [&_.tab-close]:rounded-(--radius-xs) [&_.tab-close]:bg-transparent [&_.tab-close]:[border:0] [&_.tab-close]:[box-shadow:none] [&_.tab-close]:flex-none [&_.tab-close:hover:not(:disabled)]:bg-(--over-row) [&_.tab-close:hover:not(:disabled)]:text-foreground [&_.tab-close_svg]:w-3 [&_.tab-close_svg]:h-3 flex items-center gap-1.5 cursor-default whitespace-nowrap text-muted-foreground text-control h-[27px] rounded-(--radius-s) ${fixed || pinned ? 'px-[9px]' : 'p-[0_5px_0_9px]'} ${active ? ' active' : ''}${isPreviewable(view) && view.preview ? ' preview' : ''}`}
        title={tabTitle}
        onDoubleClick={() => ws.keepView(taskId, view.id)}
        onContextMenu={context.onContextMenu}
        onKeyDown={(event) => {
          context.onKeyDown(event)
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            activate()
          }
        }}
        onClick={activate}
        onAuxClick={(event) => event.button === 1 && !fixed && !pinned && close([view])}
      >
        <span className="tab-face flex min-w-0 items-center gap-1.5">
          {view.kind === 'threads' ? (
            <ThreadsTabIcon taskId={taskId} />
          ) : view.kind === 'screen' ? (
            <ScreenIcon screen={view.screen} />
          ) : view.kind === 'agents' ? (
            <AgentsTabLead view={view} />
          ) : view.kind === 'command' ? (
            <CommandTabLead view={view} />
          ) : (
            <ViewIcon kind={view.kind} path={view.kind === 'file' || view.kind === 'diff' ? view.path : undefined} />
          )}
          <ViewLabel taskId={taskId} view={view} all={tabs} repoName={repoName} />
          {ws.dirty[view.id] && (
            <span
              className="dirty w-[7px] h-[7px] rounded-full [background:var(--text-2)] flex-none"
              aria-label={t('Unsaved changes')}
            />
          )}
        </span>
        {pinned && <Pin size={10} className="flex-none text-(--text-3)" aria-label={t('Pinned')} />}
        {/* It keeps its room while hidden, so the name is whole and no tab moves. */}
        {!fixed && !pinned && (
          <Button
            variant="secondary"
            className="tab-close [&:hover:not(:disabled)]:bg-(--over-row) [&:hover:not(:disabled)]:[border:none] [&:hover:not(:disabled)]:text-foreground [.active_>_&]:opacity-100 focus-visible:opacity-100 bg-transparent [border:none] p-0.5 text-muted-foreground opacity-0"
            aria-label={t('Close view')}
            onClick={(event) => {
              event.stopPropagation()
              close([view])
            }}
          >
            <X size={12} />
          </Button>
        )}
      </div>
      {context.menu}
    </div>
  )
}

function ViewIcon({ kind, path }: { kind: ViewDescriptor['kind']; path?: string }) {
  useLanguage()
  if (kind === 'git') return <GitBranch size={13} className="kind" />
  if (kind === 'pulls') return <GitPullRequest size={13} className="kind" />
  if (kind === 'routines' || kind === 'routine') return <CalendarClock size={13} className="kind" />
  if (kind === 'pull-request') return <GitPullRequest size={13} className="kind" />
  if (kind === 'outputs' || kind === 'artifact') return <AppWindow size={13} className="kind" />
  if (kind === 'conflict') return <GitMerge size={13} className="kind text-need" />
  if (kind === 'review' || kind === 'checkout') return <FileDiff size={13} className="kind" />
  if (kind === 'diff') return <FileDiff size={13} className={path ? `kind file-kind ${fileToneClass(path)}` : 'kind'} />
  if (kind === 'terminal') return <SquareTerminal size={13} className="kind" />
  if (kind === 'browser') return <Globe size={13} className="kind" />
  if (kind === 'threads' || kind === 'started') return <ThreadGlyph size={13} className="kind" />
  if (kind === 'explorer') return <Files size={13} className="kind" />
  if (kind === 'scm') return <FileDiff size={13} className="kind" />
  if (kind === 'sources') return <Plug size={13} className="kind" />
  if (kind === 'repositories') return <Layers size={13} className="kind" />
  if (kind === 'aside') return <MessageCircleDashed size={13} className="kind" />
  if (kind === 'agents') return <Bot size={13} className="kind" />
  if (kind === 'command') return <SquareTerminal size={13} className="kind" />
  return path ? <FileIcon path={path} size={13} className="kind file-kind" /> : <FileText size={13} className="kind" />
}

function AgentsTabLead({ view }: { view: Extract<ViewDescriptor, { kind: 'agents' }> }) {
  const { status } = useAgentsTabMeta(view.sessionId, view.agentId)
  if (status) return <StatusGlyph status={status} size={11} label={null} className="kind" />
  return <Bot size={13} className="kind" />
}

function CommandTabLead({ view }: { view: Extract<ViewDescriptor, { kind: 'command' }> }) {
  const { status } = useCommandTabMeta(view.sessionId, view.commandId, view.commandKind)
  if (status) return <StatusGlyph status={status} size={11} label={null} className="kind" />
  return <SquareTerminal size={13} className="kind" />
}

function AgentsTabLabel({ view, all }: { view: Extract<ViewDescriptor, { kind: 'agents' }>; all: ViewDescriptor[] }) {
  useLanguage()
  const ws = useWorkspace()
  const { name } = useAgentsTabMeta(view.sessionId, view.agentId)
  const label = name ?? t('Agents')
  const title =
    all.filter((other) => other.kind === 'agents' && other.sessionId !== view.sessionId).length > 0
      ? ws.task(view.taskId ?? '')?.title
      : undefined
  return (
    <>
      <span className="tab-title min-w-0 truncate" title={label}>
        {label}
      </span>
      {title && (
        <span className="tab-repo text-muted-foreground text-caption" title={title}>
          {title}
        </span>
      )}
    </>
  )
}

function CommandTabLabel({ view, all }: { view: Extract<ViewDescriptor, { kind: 'command' }>; all: ViewDescriptor[] }) {
  useLanguage()
  const ws = useWorkspace()
  const { name } = useCommandTabMeta(view.sessionId, view.commandId, view.commandKind)
  const label = name ?? view.name ?? t('Command')
  const title =
    all.filter((other) => other.kind === 'command' && other.sessionId !== view.sessionId).length > 0
      ? ws.task(view.taskId ?? '')?.title
      : undefined
  return (
    <>
      <span className="tab-title min-w-0 truncate" title={label}>
        {label}
      </span>
      {title && (
        <span className="tab-repo text-muted-foreground text-caption" title={title}>
          {title}
        </span>
      )}
    </>
  )
}

function ScreenIcon({ screen }: { screen: ThreadScreen }) {
  return screen === 'device' ? <Smartphone size={13} className="kind" /> : <Monitor size={13} className="kind" />
}

/** The test device, with its model once the thread's device has been read. */
function DeviceLabel({ taskId }: { taskId: string }) {
  useLanguage()
  const { id: host } = useHost()
  const model = useDeviceName(host, taskId)
  return (
    <>
      {t('Test device')}
      {model && (
        <span className="tab-repo text-muted-foreground text-caption" title={model}>
          {model}
        </span>
      )}
    </>
  )
}

function basename(p: string): string {
  return p.split('/').pop() || p
}

/** File name, plus the repository when another open file has the same name. */
function ViewLabel({
  taskId,
  view: v,
  all,
  repoName,
}: {
  taskId: string
  view: ViewDescriptor
  all: ViewDescriptor[]
  repoName: (repoId?: string) => string
}) {
  useLanguage()
  const ws = useWorkspace()
  if (v.kind === 'agent') return <>{t('Thread')}</>
  if (v.kind === 'artifact' || v.kind === 'routine')
    return <span className="tab-title min-w-0 truncate">{v.title}</span>
  if (v.kind === 'terminal') return <>{terminalPlaceName(v, ws.bindings[taskId] ?? []) ?? t('Terminal')}</>
  if (v.kind === 'browser') return <>{t('Browser')}</>
  if (v.kind === 'threads' || v.kind === 'started') return <>{t('Threads')}</>
  if (v.kind === 'explorer') return <>{t('Files')}</>
  if (v.kind === 'pulls' || v.kind === 'outputs' || v.kind === 'routines') return <>{t(OPEN_PLACE_LABELS[v.kind])}</>
  if (v.kind === 'scm') return <>{t('Changes')}</>
  if (v.kind === 'sources') return <>{t('Sources')}</>
  if (v.kind === 'repositories') return <>{t('Context')}</>
  if (v.kind === 'aside') {
    // With several chats' asides open, each says whose it is.
    const title = all.filter((other) => other.kind === 'aside').length > 1 ? ws.task(v.taskId ?? '')?.title : undefined
    return (
      <>
        {t('Side questions')}
        {title && (
          <span className="tab-repo text-muted-foreground text-caption" title={title}>
            {title}
          </span>
        )}
      </>
    )
  }
  if (v.kind === 'agents') return <AgentsTabLabel view={v} all={all} />
  if (v.kind === 'command') return <CommandTabLabel view={v} all={all} />
  if (v.kind === 'screen') return v.screen === 'device' ? <DeviceLabel taskId={taskId} /> : <>{t('Computer')}</>
  if (v.kind === 'review' || v.kind === 'checkout')
    return (
      <>
        {t('Changes')}
        <span className="tab-repo text-muted-foreground text-caption" title={ws.task(v.taskId)?.title}>
          {ws.task(v.taskId)?.title ?? t('Thread')}
        </span>
      </>
    )
  if (v.kind === 'conflict')
    return (
      <>
        {basename(v.path)}
        <span className="tab-repo text-muted-foreground text-caption">{t('Conflicts')}</span>
      </>
    )
  if (v.kind === 'pull-request')
    return (
      <>
        #{v.number}
        <span className="tab-repo text-muted-foreground text-caption" title={v.title}>
          {v.title}
        </span>
      </>
    )
  if (v.kind === 'git')
    return (
      <>
        {v.oid ? v.oid.slice(0, 7) : t('Compare with upstream')}
        <span className="tab-repo text-muted-foreground text-caption">{repoName(v.repoId)}</span>
      </>
    )
  // Never on the strip.
  if (v.kind === 'start') return null
  const name = basename(v.path)
  const workspaceId = ws.workspaceOf(taskId)
  const clash = all.some(
    (o) =>
      o.id !== v.id &&
      (o.kind === 'file' || o.kind === 'diff') &&
      basename(o.path) === name &&
      isDifferentTabSource(o, v, workspaceId),
  )
  const ownerLabel = fileTabContextLabel(ws, v, workspaceId)
  return (
    <>
      {visibleName(name)}
      {clash && <span className="tab-repo text-muted-foreground text-caption">{ownerLabel ?? repoName(v.repoId)}</span>}
      {v.kind === 'diff' && (
        <span className="tab-repo text-muted-foreground text-caption">
          {v.oid ? `${v.stash ? 'stash · ' : ''}${v.oid.slice(0, 7)}` : v.staged === true ? 'staged' : t('changes')}
        </span>
      )}
    </>
  )
}

export { errorText } from '../lib/errors'

/**
 * Why a thread could not open: its host is unreachable (it opens by itself once the host is back), or the host
 * answered with a reason.
 */
function ThreadUnavailable({
  error,
  hostName,
  taskId,
  onRetry,
}: {
  error: { text: string; offline: boolean }
  hostName: string
  taskId: string
  onRetry: () => void
}) {
  useLanguage()
  const { entries, computers } = useContinuable({ taskId })
  const offer = error.offline ? entries[0] : undefined
  return (
    <ConversationState
      state={error.offline ? 'offline' : 'error'}
      error={error.text}
      hostName={hostName}
      onRetry={onRetry}
    >
      {offer && (
        <>
          <p className="m-0 max-w-sm text-caption text-muted-foreground">{lostText(offer.copy)}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <ContinueButtons copy={offer.copy} hosts={offer.hosts} computers={computers} />
          </div>
        </>
      )}
    </ConversationState>
  )
}

function NoFileOpen({ column }: { column: BesideColumn }) {
  useLanguage()
  return (
    <QuietNote
      icon={Files}
      action={
        !column.shown && (
          <Button variant="secondary" size="sm" onClick={column.show}>
            {t('Show file list')}
          </Button>
        )
      }
    >
      {t('Select a file to open it here.')}
    </QuietNote>
  )
}
