import { projectIdentity, useHostIdentities } from '../../../runtime/identities'
import { ProjectIcon } from '../../../components/ProjectIcon'
import { arrivedRow, handOver } from '../../../runtime/sentRow'
import { deliveryVisible, outboxAsQueued, visibleText } from '../../../runtime/transcript'
import { createRowVisibility } from '../../../runtime/rowVisibility'
import { goBackOrHome, type ThreadArrival } from '../../../runtime/navigation'
import { rankHosts } from '@ramu/shared/continuation'
import { ThreadInfoSheet } from '../../../components/ThreadInfo'
import { HomeToday } from '../../../components/HomeToday'
import { ConversationLoading, ConversationState } from '../../../components/ConversationState'
import { missingThread, openThreadLoad } from '../../../runtime/conversationOpen'
import { shareRows } from '../../../runtime/shareRows'
import { quoteRow } from '../../../runtime/quoteRow'
import { threadChoice } from '../../../runtime/modelPick'
import { VIEW_ONLY_WRITE_NOTICE } from '../../../runtime/viewerAccess'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  Alert,
  AppState,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Pressable as NativePressable } from 'react-native-gesture-handler'
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useThreadViewing } from '../../../runtime/threadViewing'
import {
  Activity,
  Archive,
  ArrowDown,
  CircleArrowUp,
  Folder,
  FolderGit2,
  GitBranch,
  GitFork,
  GitCompareArrows,
  MessageCircleDashed,
  Gauge,
  Globe,
  Monitor,
  SquareTerminal,
  Plug,
  MessageSquarePlus,
  Search,
  AppWindow,
  BookmarkCheck,
  ArrowUpRight,
} from '../../../icons'
import { font, radius, space, useTheme } from '../../../theme'
import { ThreadSplit } from '../../../components/SplitPane'
import { useInDetailPane } from '../../../components/paneContext'
import { ChatFindBar, FIND_BAR_HEIGHT } from '../../../components/ChatFindBar'
import { quoteNeedles } from '../../../runtime/textMark'
import { MAKE_PAGE_PROMPT } from '@ramu/shared/artifacts'
import { useBackgroundWork } from '../../../runtime/backgroundWork'
import { useChat, useLatestStore, useStoreFields, useStoreValue, type OutboxItem } from '../../../runtime/store'
import { homeRoute } from '../../../runtime/ramuHosts'
import { EVERYTHING } from '../../../runtime/ramuTopics'
import { scrollBusy } from '../../../runtime/scrollBusy'
import { useDelayedStatus } from '../../../runtime/useDelayedStatus'

import { foldTurns, rowsShowRun } from '../../../runtime/turns'
import { withChangeCards } from '../../../runtime/changeCards'
import { withLearningLines } from '../../../runtime/learningLines'
import { limitPlaceholderKey, limitTrayModel, limitWaitOf } from '../../../runtime/limitTray'
import { fill, useT, useSay } from '../../../i18n'
import { McpStatusSheet } from '../../../components/McpStatusSheet'
import { SessionCheckpointSheet, useSessionCheckpoint } from '../../../components/SessionCheckpoint'
import { editFromHere } from '../../../runtime/editFromHere'
import { looseInvoke } from '../../../runtime/settingsModel'
import { formatChatDate, needsChatDate } from '@ramu/shared/chat/chatDates'
import { commitAndPush, pushBranch } from '../../../runtime/gitQuick'
import { chooseCommitBranch } from '../../../runtime/commitBranchPrompt'
import { STANDALONE, providerNames } from '../../../runtime/types'
import {
  Header,
  HeaderButton,
  HeaderMenu,
  Screen,
  PageKeyboardLegendList,
  liquidGlass,
} from '../../../components/Screen'
import type { LegendListRef } from '@legendapp/list/react-native'
import Reanimated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { SheetGroup, SheetOption } from '../../../components/SheetOptions'
import { RamuFollowUps } from '../../../components/RamuFollowUps'
import { ThreadActivity } from '../../../components/ThreadActivity'
import { SyncLine, WorkingLine } from '../../../components/WorkingLine'
import { LoadingDots } from '../../../components/LoadingDots'
import { BackgroundTerminals } from '../../../components/BackgroundTerminals'
import { ThreadServers } from '../../../components/ThreadServers'
import { BrowserActivity } from '../../../components/BrowserActivity'
import { BrowserNotice, useThreadBrowserTabs } from '../../../components/BrowserNotice'
import { useThreadToolActivity } from '../../../runtime/useThreadToolActivity'
import { ComputerActivity } from '../../../components/ComputerActivity'
import { OpenThreadViewer } from '../../../components/ActionPlaceButton'
import { RecordingNotice } from '../../../components/Recording'
import { ComputerUseNotice } from '../../../components/ComputerUseNotice'
import { translate } from '@ramu/shared/i18n'
import { turnPageStart } from '@ramu/shared/chat/turnPage'
import { showToast } from '../../../runtime/toast'
import { Composer, type QueuedEdit } from '../../../components/Composer'
import {
  ParkedBrief,
  parkedChoice,
  parkedSettings,
  useParkedThread,
  WaitingChip,
} from '../../../components/ParkedThread'
import { ContinueOnHostSheet } from '../../../components/ContinueOnHost'
import { CheckpointNotice } from '../../../components/ContinueFromCheckpoint'
import type { Chat, TranscriptItem } from '../../../runtime/types'
import { sameAgentSettings } from '@ramu/shared/chat/settingsChanges'
import type { AgentSettings, QueuedMessage } from '@ramu/shared/types'
import {
  CancelPendingSettings,
  ApprovalsAboveComposer,
  MessageMenuProvider,
  TranscriptListRow,
  TurnStarting,
  type ItemMeta,
} from '../../../components/Transcript'
import { AsideNotice } from '../../../components/AsideNotice'
import { ApprovalSheet } from '../../../components/ApprovalSheet'
import { pendingApproval } from '../../../runtime/approvals'
import { ThreadInspector } from '../../../components/ThreadInspector'
import { StatusGlyph } from '../../../components/StatusGlyph'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import { ImageGalleryProvider } from '../../../components/ImageGallery'
import { RunCommandProvider } from '../../../runtime/runCommand'
import { Button, ConnectionDot, Sheet, T, tap } from '../../../components/ui'
import { BottomFade, Glass, TopFade } from '../../../components/Glass'
import { ComposerDock, KeyboardLift, useKeyboardHeight } from '../../../components/Keyboard'
import { useSendScroll } from '../../../components/sendScroll'
import { OutboxFooter, outboxDelivering } from '../../../components/Outbox'
import { SteeringAnswers, SteeringFooter, isSteeringAnswers } from '../../../components/SteeringBubble'
import { useQueuedEdit } from '../../../components/queuedEdit'
import { confirmClearGoal } from '../../../components/confirmClearGoal'
import { QueuedOpening } from '../../../components/QueuedOpening'
import { PlanUsageSheet } from '../../../components/PlanUsage'
import { ContextMeter } from '../../../components/ContextMeter'
import { useCompactOffer, useContextUsage } from '../../../runtime/useContextUsage'
import { Presence, PressGrow, SentArrive, useReducedMotion } from '../../../components/Motion'
import { ChatActionsSheet, confirmChatDeletion, offerThreadUndo } from '../../../components/ChatActions'
import { confirmClearChat } from '../../../components/clearChat'
import { isMainChat } from '@ramu/shared/workThreads'
import { runChatAction } from '../../../runtime/threadActions'
import { TerminalExcerpts } from '../../../components/TerminalExcerpts'
import { moveQueued } from '../../../runtime/queueOrder'
import { showError } from '../../../runtime/toast'
import { composerDraftKey } from '../../../runtime/composerDrafts'
import { chatScreenFields } from '../../../runtime/storeFields'
import { messageWithTerminal, readTerminalDraft, terminalDraftKey } from '../../../runtime/terminalChat'
import { replyFooters } from '../../../runtime/replyFooters'

/** Turns drawn at a time; a chat can have hundreds. */
const TURN_PAGE = 15
/** The gap kept between the thread's last row and the message box, as T3 Code's feed keeps above its composer. */
const FEED_END_GAP = space.s
/** How far above the end the reader has to be before Scroll to latest shows. */
const AWAY_GAP = 80

const RowSeparator = () => <View style={{ height: space.m + 2 }} />

/** A transcript row, or a message from this phone on its way to the host. */
type ListRow =
  | TranscriptItem
  | { kind: 'pending'; id: string; outbox: OutboxItem }
  | { kind: 'steering'; id: string; message: QueuedMessage }
  | { kind: 'opening'; id: string; message: QueuedMessage }

/**
 * A choice that changes nothing the thread runs with, every field included: the login too, so switching accounts is
 * staged and shown for the next message like a model change rather than dropped.
 */
function keepsSettings(chat: Chat, m: import('../../../components/Composer').ModelChoice): boolean {
  if (!chat.settings)
    return m.provider === chat.provider && m.model === chat.model && (m.effort || '') === (chat.effort || '')
  return sameAgentSettings(chat.settings, {
    ...chat.settings,
    ...m.settings,
    provider: m.provider,
    model: m.model,
    effort: (m.effort || null) as AgentSettings['effort'],
  })
}

/**
 * On a wide window the thread sits beside the list it was opened from (the thread list, or Needs you with `from`);
 * another thread picked there replaces this one in place.
 */

/** Suggestions each thread got for its latest turn, so opening the thread again shows them without asking again. */
const shownNextMessages = new Map<string, string[]>()
const rememberNextMessages = (key: string, list: string[]) => {
  shownNextMessages.delete(key)
  shownNextMessages.set(key, list)
  // Only the threads opened lately are kept.
  if (shownNextMessages.size > 50) shownNextMessages.delete(shownNextMessages.keys().next().value!)
}

/** Approvals whose sheet already opened by itself, so closing one never brings it back on its own. */
const shownApprovals = new Set<string>()

/** How long a message the host took may wait for its turn to be reported before the end of the chat stops saying Working. */
const STARTING_GRACE_MS = 15_000

export default function ChatScreen() {
  const { id, from, started, approve } = useLocalSearchParams<{
    id: string
    from?: string
    started?: ThreadArrival
    /** Opened to answer an approval (a notification, Needs you): its sheet comes up over the thread. */
    approve?: string
  }>()
  // A link to a Ramu conversation as a thread opens it as its chat instead, the one screen every way in shares.
  const conversation = useStoreValue((s) => {
    const chat = s.chats.find((entry) => entry.id === id)
    return chat?.kind === 'ramu-chat' ? chat : null
  })
  if (conversation) return <Redirect href={homeRoute(conversation, EVERYTHING)} />
  return (
    <ThreadSplit id={id} from={from}>
      <ChatView key={id} id={id} started={started} approve={approve === '1'} />
    </ThreadSplit>
  )
}

/** One of Ramu's chats opened from the Chat list: its own name, header actions and chips above the message box. */
export interface RamuChrome {
  right: ReactNode
  /** The header's title in place of "Ramu": the chat's own name once it is opened from Ramu's list. */
  title?: string
  /** Pills that join the chat's activity row, such as the threads it looks after, so they add no row of their own. */
  pills?: ReactNode
}

export function ChatView({
  id,
  started,
  ramu,
  approve = false,
}: {
  id: string
  started?: ThreadArrival
  ramu?: RamuChrome
  approve?: boolean
}) {
  const [approving, setApproving] = useState(approve)
  const tr = useSay()
  const chat = useChat(id)
  // A new approval comes up as its sheet by itself, once: closing it leaves the Approval needed chip to open it again.
  const waitingApproval = chat ? pendingApproval(chat)?.id : undefined
  useEffect(() => {
    if (!waitingApproval || shownApprovals.has(`${id}:${waitingApproval}`)) return
    shownApprovals.add(`${id}:${waitingApproval}`)
    setApproving(true)
  }, [id, waitingApproval])
  // A thread this phone does not hold yet: its host's list may still be on the way, or the host away.
  const listedOn = useStoreFields((s) => {
    const hostId = id.slice(0, Math.max(0, id.indexOf(':')))
    const host = s.computers.find((computer) => computer.id === hostId)
    return { status: host?.status, name: host?.name, read: s.threadReads?.[hostId] }
  })
  const hostIdentities = useHostIdentities(chat?.computerId)
  const { seeFailure } = useBackgroundWork()
  const [continueHost, setContinueHost] = useState<string | null>(null)
  // The thread's details, opened from its title.
  const [infoOpen, setInfoOpen] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [mcpOpen, setMcpOpen] = useState(false)
  const [checkpointOpen, setCheckpointOpen] = useState(false)
  const failedAt = chat?.status === 'failed' ? chat.lastActiveAt : null
  useFocusEffect(
    useCallback(() => {
      if (failedAt !== null) seeFailure({ id, lastActiveAt: failedAt })
    }, [failedAt, id, seeFailure]),
  )
  const { c } = useTheme()
  const t = useT()
  const latest = useLatestStore()
  // The store as it is now, for what this screen does when tapped. What it shows of the store is read in `shown` below,
  // which alone redraws it: another thread streaming, or a keystroke in the message box, leaves it as drawn.
  const store = latest()
  const latestStore = useMemo(
    () => ({
      get current() {
        return latest()
      },
    }),
    [latest],
  )
  const terminalKey = chat ? terminalDraftKey(composerDraftKey(chat)) : ''
  const shown = useStoreFields((s) => chatScreenFields(s, chat, terminalKey))
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const scroll = useRef<LegendListRef>(null)
  // The host's row for a message sent from here keeps the key its sending row had (see listRows).
  const aliases = useRef(new Map<string, string>())
  const handedOver = useRef<{ id: string; text: string }[]>([])
  const steeringShown = useRef<QueuedMessage[]>([])
  // The keys the list showed last render, so a row that replaces others can keep one of their keys.
  const shownKeys = useRef<string[]>([])
  // When a message from here last reached the host, by this phone's clock, and whether one was still on its way.
  const handedAt = useRef(0)
  const wasPending = useRef(false)
  const shownRows = useRef<ListRow[]>([])
  const rowKey = (item: ListRow) => aliases.current.get(item.id) ?? item.id
  const [contentScreenFocused, setContentScreenFocused] = useState(false)
  const toolActivity = useThreadToolActivity(chat, contentScreenFocused)
  const [rowVisibility] = useState(createRowVisibility)
  const contentViewability = useRef({ itemVisiblePercentThreshold: 1 }).current
  const contentViewabilityChanged = useRef(({ viewableItems }: { viewableItems: { item: { id: string } }[] }) =>
    rowVisibility.show(viewableItems.map((row) => row.item.id)),
  ).current
  useFocusEffect(
    useCallback(() => {
      setContentScreenFocused(true)
      rowVisibility.focus(true)
      return () => {
        setContentScreenFocused(false)
        rowVisibility.focus(false)
      }
    }, [rowVisibility]),
  )
  // A long thread renders top-down in batches; jumping to its end after each batch showed the whole transcript
  // scrolling past. It stays hidden until its size settles at the end, then appears already there.
  // How this screen opened, kept past the route parameter, which is cleared so Back and later visits use the usual
  // transition. A thread just started from New thread holds only its first message, so it is drawn at once, as that
  // screen left it.
  const arrival = useRef(started).current
  useEffect(() => {
    if (arrival) router.setParams({ started: undefined })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mount only] by design; the router is stable
  }, [])
  const [revealed, setRevealed] = useState(!!arrival)
  // The session whose opening reads (its catch-up and its change cards) have arrived.
  const [openReady, setOpenReady] = useState<string | null>(null)
  const reviewsRead = useRef<Promise<unknown>>(Promise.resolve())
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const revealCap = useRef<ReturnType<typeof setTimeout> | null>(null)
  /**
   * Shown once the list sits on its end, as T3 Code reveals its thread: rows measured during the first scroll can leave
   * the list short of the end after it first draws, so a timer alone showed the chat still moving down. The check
   * waits a frame for the scroll that the last growth caused, and a cap never leaves the chat covered.
   */
  // Whether the list has laid out its first rows at its end (its onReady), as T3 Code waits for before showing the feed.
  const [listReady, setListReady] = useState(false)
  const settleReveal = () => {
    if (revealed) return
    // A started thread whose history is still on its way has nothing to show yet: wait for it, briefly. So does one
    // whose catch-up read or change cards are still coming, which would rebuild its rows just after it showed.
    const loading = !!chat?.sessionId && (!chat.items?.length || openReady !== chat.sessionId)
    revealCap.current ??= setTimeout(() => setRevealed(true), loading ? 2500 : 1000)
    if (loading || !listReady) return
    if (revealTimer.current) clearTimeout(revealTimer.current)
    // A moment for the end following the last layout started, so the thread appears already at its end.
    revealTimer.current = setTimeout(() => setRevealed(true), 100)
  }
  useEffect(() => {
    // The cap holds even when nothing calls settleReveal: a chat with no session yet, or opening reads that never settle.
    if (!revealed) revealCap.current ??= setTimeout(() => setRevealed(true), 2500)
    return () => {
      if (revealTimer.current) clearTimeout(revealTimer.current)
      if (revealCap.current) clearTimeout(revealCap.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mount only] by design
  }, [])
  const reducedMotion = useReducedMotion()
  const [away, setAway] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [composerHeight, setComposerHeight] = useState(120)
  const ios = Platform.OS === 'ios'
  // Pulling down at the top reads this thread again from the host, the whole of it, as opening it fresh would.
  const [pulling, setPulling] = useState(false)
  const pullToRefresh = () => {
    if (!chat?.taskId) return
    setPulling(true)
    void store
      .refresh(chat.computerId, new Set([chat.taskId]))
      .catch(() => {})
      .finally(() => setPulling(false))
  }
  /**
   * The list's end, as T3 Code gives its feed the composer's measured height: the message box and a gap above it. The
   * list adds the keyboard itself and keeps its end in view through every change (rows, sizes, the keyboard), so this
   * screen works out no offsets of its own.
   */
  const endInset = useSharedValue(120 + FEED_END_GAP)
  const onComposerLayout = (height: number) => {
    setComposerHeight(height)
    endInset.set(height + FEED_END_GAP)
  }
  // Send empties a box of several lines: the end moves down with it at once, not a few frames later when the box has
  // measured itself, which moved the conversation up for the new message and then down for the smaller box.
  const onComposerClearing = (shrinkBy: number) => {
    if (shrinkBy > 0) endInset.set(Math.max(FEED_END_GAP, endInset.get() - shrinkBy))
  }
  // The message box's home-indicator padding hides behind the keys, so the keyboard covers that much less of the list
  // (KeyboardLift lifts the box by the same amount). Android reports the keys without the navigation bar.
  const keyboardSlack = ios ? Math.max(0, insets.bottom - space.s) : -space.s
  const keyboard = useKeyboardHeight()
  // Native scroll-edge chrome overlays the list; UIKit supplies its top inset. Beside the thread list the page draws its
  // own header above the list instead, as on Android.
  const inPane = useInDetailPane()
  // A thread left mid-scroll must not leave updates held for the next one.
  useEffect(() => () => scrollBusy.set(false), [])
  const topInset = ios && !inPane ? insets.top + (liquidGlass ? 54 : 44) : 0
  const toEnd = (animated: boolean) => scroll.current?.scrollToEnd({ animated: animated && !reducedMotion })
  const sendScroll = useSendScroll(scroll, keyboard.height > 0)
  /**
   * Sending closes the keyboard and brings the end into view, as T3 Code does, so the message just sent (a steer
   * included) is seen at once even by a reader who had scrolled up; the list then follows the reply.
   */
  const followSend = () => {
    setAway(false)
    sendScroll.toEnd()
  }
  // A row opened or closed by hand is what the reader is looking at: it keeps its place, and the list stops following
  // the end until they tap Scroll to latest or scroll back down themselves, so the transcript never glides away from it.
  const [restore, setRestore] = useState<{
    text: string
    files?: import('@ramu/shared/types').Attachment[]
    n: number
  }>()
  const computer = shown.computers.find((x) => x.id === chat?.computerId)
  const viewOnly = computer?.access === 'viewer'
  const viewerNow = () =>
    latestStore.current.computers.find((host) => host.id === chat?.computerId)?.access === 'viewer'
  const requireWriteAccess = () => {
    if (viewerNow()) throw new Error(VIEW_ONLY_WRITE_NOTICE[latestStore.current.language])
  }
  // Branch and change counts feed the header's git menu. Native menus have no on-open hook,
  // so refetch on focus, when a turn finishes, and after each action here.
  const [git, setGit] = useState<{
    chatId: string
    repoId: string
    repos: number
    branch: string
    changed: number
    ahead: number
    published: boolean
    /** Whether the repository has any remote; without one there is nowhere to push. */
    remote: boolean
    /** The thread already has its own worktree, so it cannot move into a new one. */
    isolated: boolean
  }>()
  const [refresh, setRefresh] = useState(0)
  const [sheet, setSheet] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  // The viewers open only from their pills and menu items: the agent using a browser, computer or test device keeps the
  // person in the conversation.
  const [tool, setTool] = useState<'browser' | 'computer' | 'device' | null>(null)
  // A server from the Servers sheet, opened as a tab in the thread's browser once the viewer is up.
  const [pageToOpen, setPageToOpen] = useState<string | null>(null)
  const [serversFor, setServersFor] = useState<string | null>(null)
  const browserTabs = useThreadBrowserTabs(chat)
  const [backgroundFor, setBackgroundFor] = useState<string | null>(null)
  const [actions, setActions] = useState<'closed' | 'menu' | 'rename'>('closed')
  const [busy, setBusy] = useState(false)
  useFocusEffect(
    useCallback(() => {
      if (!chat?.taskId || chat.projectId === STANDALONE || computer?.status !== 'online') return
      let alive = true
      void (async () => {
        const bindings = (await store.invoke(chat.computerId, 'tasks.bindings', chat.taskId)).filter(
          (b) => !b.folderOnly && !b.notGit && b.setupState === 'ready',
        )
        const binding = bindings[0]
        if (!alive || !binding) return
        const status = await store.invoke(chat.computerId, 'git.status', chat.taskId, binding.repoId)
        if (alive)
          setGit({
            chatId: chat.id,
            repoId: binding.repoId,
            repos: bindings.length,
            branch: status.branch ?? (status.oid ? status.oid.slice(0, 7) : 'Detached HEAD'),
            changed: status.entries.length,
            ahead: status.ahead,
            published: Boolean(status.upstream),
            remote: status.remote !== false,
            isolated: bindings.some((b) => b.mode === 'worktree'),
          })
      })().catch(() => {})
      return () => {
        alive = false
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [chat?.id, chat?.taskId, chat?.computerId, chat?.projectId, chat?.st...] by design; the values it reads beyond these are current as of that run
    }, [chat?.id, chat?.taskId, chat?.computerId, chat?.projectId, chat?.status, computer?.status, refresh]),
  )
  // Looking at a chat clears its notice on every device.
  const [focused, setFocused] = useState(true)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )
  const hasNotice = Boolean(chat?.sessionId && (shown.notices ?? []).some((n) => n.sessionId === chat.sessionId))
  useThreadViewing(store.invoke, chat?.computerId, chat?.sessionId, focused)
  // A thread waiting for room (or for the thread it starts after) shows its brief, and messages wait with it.
  const parked = useParkedThread(chat, !!ramu)
  useEffect(() => {
    if (focused && hasNotice && chat) store.acknowledge(chat.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [focused, hasNotice, chat?.id] by design; the values it reads beyond these are current as of that run
  }, [focused, hasNotice, chat?.id])
  const viewer = computer?.access === 'viewer'
  // A predicted next message, asked for only while this thread is on screen with the app in front and its agent idle: a
  // screen under another one, or the app in the background, asks nothing. The host decides whether the turn ended
  // cleanly and makes one per turn for every device.
  const [nextMessages, setNextMessages] = useState<string[]>()
  const [onScreen, setOnScreen] = useState(false)
  useFocusEffect(
    useCallback(() => {
      setOnScreen(AppState.currentState === 'active')
      const app = AppState.addEventListener('change', (state) => setOnScreen(state === 'active'))
      return () => {
        app.remove()
        setOnScreen(false)
      }
    }, []),
  )
  const nextKey =
    onScreen && chat?.sessionId && chat.executionState === 'idle' && !viewer && store.isOnline(chat.computerId)
      ? `${chat.sessionId}:${chat.items.length}`
      : null
  useEffect(() => {
    const known = nextKey ? shownNextMessages.get(nextKey) : undefined
    // Coming back to a thread shows what it already suggested for this turn at once, without asking the host again.
    if (known) return setNextMessages(known)
    setNextMessages(undefined)
    if (!nextKey || !chat?.sessionId) return
    let current = true
    void store.invoke(chat.computerId, 'agent.nextMessages', chat.sessionId).then(
      (list) => {
        rememberNextMessages(nextKey, list)
        if (current) setNextMessages(list)
      },
      () => {},
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asks again on [nextKey]; the store's invoke is stable for a host
  }, [nextKey])
  const chatDraftKey = chat ? `${chat.computerId}:chat:${chat.taskId || chat.id}` : ''
  // A queued message or waiting steer being changed opens in the message box, on a draft of its own. So does one still
  // on this phone, which is held and changed here, in its place, rather than on the host.
  const waitingHere = chat ? shown.outbox.filter((o) => o.chatId === chat.id && o.kind === 'message') : []
  const onPhone = (id: string) => waitingHere.some((o) => o.id === id)
  const queuedEdit = useQueuedEdit({
    draftKey: chatDraftKey,
    queue: [...(chat?.queue ?? []), ...waitingHere.map(outboxAsQueued)],
    setDraft: store.setDraft,
    hold: (id, held) => {
      if (onPhone(id)) store.holdOutbox(id, held)
      else if (chat) store.holdQueued(chat.id, id, held)
    },
    save: (id, text, attachments) => {
      if (onPhone(id)) store.editOutbox(id, text, attachments)
      else if (chat) store.editQueued(chat.id, id, text, attachments)
    },
  })
  // Editing a sent message keeps its place with the draft text: leaving the chat or restarting does not drop it.
  const editDraftKey = chat ? `${chat.computerId}:chat:${chat.taskId || chat.id}:editing` : null
  const storedEdit = editDraftKey ? shown.storedEdit : undefined
  const editing = useMemo(() => {
    if (!storedEdit) return null
    try {
      const edit = JSON.parse(storedEdit) as { seq: number; files: import('@ramu/shared/types').Attachment[] }
      return typeof edit?.seq === 'number' && Array.isArray(edit.files) ? edit : null
    } catch {
      return null
    }
  }, [storedEdit])
  const setEditing = (next: { seq: number; files: import('@ramu/shared/types').Attachment[] } | null) => {
    if (editDraftKey) store.setDraft(editDraftKey, next ? JSON.stringify(next) : '')
  }
  // A model chosen for the next send is a draft like the message text: it survives leaving the chat and restarting.
  const modelDraftKey = chat ? `${chat.computerId}:chat:${chat.taskId || chat.id}:model` : null
  const storedModel = modelDraftKey ? shown.storedModel : undefined
  const staged = useMemo(() => {
    if (!chat || !storedModel) return null
    try {
      const model = JSON.parse(storedModel) as import('../../../components/Composer').ModelChoice
      return model && typeof model.provider === 'string' && !keepsSettings(chat, model)
        ? { chatId: chat.id, model }
        : null
    } catch {
      return null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [storedModel, chat?.id, chat?.provider, chat?.model, chat?.effort, c...] by design; the values it reads beyond these are current as of that run
  }, [storedModel, chat?.id, chat?.provider, chat?.model, chat?.effort, chat?.settings])
  // A thread not started yet on a model at its usage limit starts elsewhere, as the host routes it; say where before
  // the first message, so the person need not move the model themselves.
  const [startSwitch, setStartSwitch] = useState<string | null>(null)
  const routeHost = chat?.computerId
  // The model the first send uses: one picked for it, else the thread's own.
  const routeSettings =
    chat && !chat.sessionId && chat.settings
      ? JSON.stringify({
          ...chat.settings,
          ...(staged
            ? { provider: staged.model.provider, model: staged.model.model, effort: staged.model.effort }
            : {}),
        })
      : null
  const routeOnline = routeHost ? store.isOnline(routeHost) : false
  // Usage moving (a limit lifting or hitting) changes where it starts, so the line is read again with it.
  const routeUsage = routeHost ? JSON.stringify(shown.usage ?? null) : ''
  useEffect(() => {
    setStartSwitch(null)
    // A view-only pairing cannot ask; it never sends a first message either.
    if (!routeHost || !routeSettings || !routeOnline || viewOnly) return
    let current = true
    store
      .invoke(routeHost, 'agent.startRoute', JSON.parse(routeSettings) as AgentSettings)
      .then((route) => {
        if (current && route)
          setStartSwitch(
            tr('{0} — this thread starts on {1}', { 0: route.reason, 1: providerNames[route.settings.provider] }),
          )
      })
      .catch(() => {})
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `store` and `tr` are stable for this screen
  }, [routeHost, routeSettings, routeOnline, viewOnly, routeUsage])
  const setStaged = (next: { chatId: string; model: import('../../../components/Composer').ModelChoice } | null) => {
    if (modelDraftKey) store.setDraft(modelDraftKey, next ? JSON.stringify(next.model) : '')
  }
  // New chat blocks animate in; first loads, history pagination and recycled rows do not.
  const openedAt = useRef(Date.now())
  const seen = useRef(new Set<string>())
  // Finished turns fold into "Worked for…"; the running turn renders block by block, and only its newest reply animates.
  // The host streams the open thread's transcript in full and every other thread in brief, so a thread on screen asks for it.
  useEffect(() => {
    if (!chat?.sessionId) return
    return store.watch(chat.computerId, ['agent:event'], { 'agent:event': [chat.sessionId] })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [chat?.computerId, chat?.sessionId] by design; the values it reads beyond these are current as of that run
  }, [chat?.computerId, chat?.sessionId])
  // Recorded change reviews end their turns as Changes cards, as on desktop; re-read whenever the thread settles.
  const [reviews, setReviews] = useState<import('@ramu/shared/types').ChangeReview[]>([])
  useEffect(() => {
    if (!chat?.sessionId || chat.status === 'running' || !store.isOnline(chat.computerId)) return
    let alive = true
    reviewsRead.current = store
      .invoke(chat.computerId, 'reviews.list', chat.sessionId)
      .then((list) => alive && setReviews(list))
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [chat?.computerId, chat?.sessionId, chat?.status] by design; the values it reads beyond these are current as of that run
  }, [chat?.computerId, chat?.sessionId, chat?.status])
  // Why the opening read failed, shown in place of the thread with Retry while the phone holds none of it.
  const [openError, setOpenError] = useState<string | null>(null)
  const openRead = useRef(0)
  const awaitOpening = (sessionId: string, read: Promise<string | null>) => {
    const mine = ++openRead.current
    void Promise.all([read, reviewsRead.current.catch(() => {})]).then(([failed]) => {
      if (openRead.current !== mine) return
      // Rows held here stay on screen and a notice says the read failed; with none, the list says so with Retry.
      if (failed && latest().chats.find((c) => c.id === id)?.items?.length) showError(failed)
      else setOpenError(failed)
      setOpenReady(sessionId)
    })
  }
  useEffect(() => {
    const sessionId = chat?.sessionId
    setOpenError(null)
    if (!sessionId) return
    // A later open or Retry supersedes this read: only the newest one settles the screen.
    awaitOpening(sessionId, store.caughtUp(chat.computerId, sessionId))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [chat?.computerId, chat?.sessionId] by design: the reads it waits for start with them
  }, [chat?.computerId, chat?.sessionId])
  const retryOpening = () => {
    if (!chat?.sessionId) return
    setOpenError(null)
    setOpenReady(null)
    awaitOpening(chat.sessionId, store.rereadThread(chat.computerId, chat.sessionId))
  }
  // A read that failed while the host was going away is read again once it is back.
  useEffect(() => {
    if (openError && computer?.status === 'online') retryOpening()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the host comes back; retryOpening reads the screen as it is then
  }, [computer?.status])
  useEffect(() => {
    if (openReady) settleReveal()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the opening reads arrive; settleReveal reads the screen as it is then
  }, [openReady])
  // Folded rows are rebuilt as new objects; keeping the unchanged ones lets each memoised row skip its render.
  const previousRows = useRef<TranscriptItem[]>([])
  const learningJobs = useBackgroundWork().of(chat?.computerId ?? '').learning?.jobs
  // A message this phone sent that the host has not echoed yet already starts the next turn.
  const nextSent = !!chat && shown.outbox.some((item) => item.chatId === chat.id && !deliveryVisible(item, chat))
  const rowsRunning = rowsShowRun(chat?.items ?? [], chat?.status === 'running', nextSent)
  const rows = useMemo(() => {
    const next = shareRows(
      previousRows.current,
      withLearningLines(
        withChangeCards(
          foldTurns(
            chat?.items ?? [],
            chat?.status === 'running',
            chat?.status === 'needs-input',
            (text, values) => translate(shown.language, text, values),
            chat?.awaited,
            nextSent,
          ),
          reviews,
          chat?.sessionId,
          chat?.status === 'running',
        ),
        learningJobs ?? [],
        chat?.sessionId,
      ),
    )
    previousRows.current = next
    return next
  }, [chat?.items, chat?.status, chat?.awaited, chat?.sessionId, nextSent, reviews, learningJobs, shown.language])
  const arrivalReady = useRef(false)
  const arrivalChat = useRef(id)
  if (arrivalChat.current !== id) {
    arrivalChat.current = id
    if (revealed) setRevealed(false)
    if (revealCap.current) clearTimeout(revealCap.current)
    revealCap.current = null
    seen.current.clear()
    arrivalReady.current = false
    openedAt.current = Date.now()
    setListReady(false)
  }
  const initialItems = chat?.items
  if (!arrivalReady.current && initialItems?.length) {
    for (const row of rows) seen.current.add(row.id)
    arrivalReady.current = true
  }
  // A long chat draws its latest turns; "Earlier turns" brings back the previous page without moving what you are reading.
  const [turnsShown, setTurnsShown] = useState(TURN_PAGE)
  const firstTurn = useRef<string>(undefined)
  const { pageRows, hiddenTurns } = useMemo(() => {
    const users = rows.flatMap((row, index) => (row.kind === 'user' ? [{ id: row.id, index }] : []))
    const hidden = turnPageStart(
      users.map((user) => user.id),
      turnsShown,
      firstTurn.current,
    )
    firstTurn.current = users[hidden]?.id
    const shown = hidden ? rows.slice(users[hidden]!.index) : rows
    // A model change waiting for the next send is drawn at the end of the chat, like the "Context handoff" it becomes.
    const waiting = staged && chat && staged.chatId === chat.id && chat.settings ? staged.model : null
    const pageRows: TranscriptItem[] = waiting
      ? [
          ...shown,
          {
            kind: 'note',
            id: 'pending-settings',
            title: '',
            pending: true,
            detail:
              waiting.provider !== chat!.provider
                ? tr('Context handoff · applies when you send')
                : tr('Applies when you send'),
            previous: chat!.settings!,
            settings: {
              ...chat!.settings!,
              ...waiting.settings,
              provider: waiting.provider,
              model: waiting.model,
              effort: (waiting.effort || null) as AgentSettings['effort'],
            },
          },
        ]
      : shown
    return { pageRows, hiddenTurns: hidden }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [rows, turnsShown, staged, chat?.id, chat?.provider, chat?.settings] by design; the values it reads beyond these are current as of that run
  }, [rows, turnsShown, staged, chat?.id, chat?.provider, chat?.settings])
  // A quote in the composer leads back to the message it came from: that row scrolls to the top and the quoted words
  // light up in it, as a find's match does.
  const [found, setFound] = useState<{ id: string; at: number; mark?: readonly string[] } | null>(null)
  const [finding, setFinding] = useState(false)
  // Find searches the rows on this phone, so the earlier work a long thread leaves on its host is read first, whenever
  // it arrives.
  const searchesAll = finding && !!chat?.items?.some((item) => item.kind === 'earlier-work')
  useEffect(() => {
    if (!searchesAll || !chat?.sessionId) return
    void latestStore.current
      .loadEarlierWork(chat.computerId, chat.sessionId)
      .catch(() => showError(tr('Earlier steps could not be loaded, so Find may miss some.')))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when Find has earlier work to read; it uses the latest store
  }, [searchesAll, chat?.computerId, chat?.sessionId])
  /** Lands a row at the top of the list, under the header and, while finding, the find bar over it. */
  const toTop = (index: number, underFind: boolean) => {
    // A row not laid out yet can refuse to be scrolled to; the highlight still marks it once it is.
    try {
      scroll.current?.scrollToIndex({
        index,
        animated: !reducedMotion,
        viewPosition: 0,
        viewOffset: topInset + space.s + (underFind ? FIND_BAR_HEIGHT + space.s : 0),
      })
    } catch {}
  }
  const findQuote = (quote: string, before?: string) => {
    const source = quoteRow(pageRows, quote, before)
    if (!source) {
      showToast(translate(shown.language, 'The quoted message is not in the loaded turns.'))
      return
    }
    toTop(source.index, finding)
    const at = Date.now()
    setFound({ id: source.id, at, mark: quoteNeedles(quote) })
    // A quote's highlight is a pointer, not a state: it fades back to plain text once the reader has seen it.
    setTimeout(() => setFound((current) => (current?.at === at ? null : current)), 2600)
  }
  // Find in the loaded turns: a match scrolls into view and lights up, as a quote's source does.
  const jumpToMatch = (match: { id: string; index: number }, query: string) => {
    toTop(match.index, true)
    setFound({ id: match.id, at: Date.now(), mark: [query] })
  }
  // Where each message sits in time and in its turn: date labels above turns, time and copy under each turn's last answer.
  const itemMeta = useMemo(() => {
    const map = new Map<string, ItemMeta>()
    let previous: number | undefined
    for (const row of pageRows) {
      if (row.kind !== 'user') continue
      const at = row.at || undefined
      if (needsChatDate(at, previous)) map.set(row.id, { date: formatChatDate(at!, Date.now(), shown.language) })
      if (at) previous = at
    }
    for (const id of replyFooters(pageRows, rowsRunning)) map.set(id, { ...map.get(id), footer: true })
    return map
  }, [pageRows, shown.language, rowsRunning])
  /**
   * What each row reads from the screen rather than from its own data. The list redraws a row only when its data or
   * this changes, so without it a tool group stayed live (shimmering) after newer rows arrived below it, and a reply kept
   * the footer that had moved to the next. It is a string of just those things, so a reply streaming into the last row,
   * which changes none of them, does not send the list through every row again.
   */
  const rowContext = useMemo(
    () =>
      [
        rowsRunning ? rows.at(-1)?.id : '',
        found ? `${found.id}:${found.at}` : '',
        [...itemMeta].map(([id, meta]) => `${id}:${meta.date ?? ''}:${meta.footer ? 1 : 0}`).join(','),
      ].join('|'),
    [itemMeta, found, rowsRunning, rows],
  )
  // New rows fade in on their own (`fresh` below). A screen-wide layout animation is not used here: it left the list's
  // row positions behind their measured sizes, drawing a tall message over the reply under it.
  const renderRow = ({ item }: { item: ListRow; index: number }) => {
    const key = rowKey(item)
    const fresh = !seen.current.has(key)
    seen.current.add(key)
    if (item.kind === 'steering' && isSteeringAnswers(item.message))
      return <SteeringAnswers chatId={chat!.id} message={item.message} />
    if (item.kind === 'opening') return <QueuedOpening message={item.message} />
    // A steer and a message still on the phone are drawn as the sent message they become: the same row, the same
    // bubble (its native Markdown view included) and a footer line of the same height, given only the words that say
    // where the message is. When the host's copy takes the row's key, React keeps every view, so the text is not drawn
    // again a beat later and the bottom of the row does not move.
    const pending = item.kind === 'pending' ? item.outbox : undefined
    const steer = item.kind === 'steering' ? item.message : undefined
    const message: TranscriptItem = pending
      ? {
          kind: 'user',
          id: item.id,
          text: visibleText(pending.text),
          at: pending.createdAt,
          attachments: pending.files,
        }
      : steer
        ? { kind: 'user', id: item.id, text: visibleText(steer.text), at: 0, attachments: steer.attachments }
        : (item as TranscriptItem)
    const date = pending ? (item.id === pendingDate?.id ? pendingDate.date : undefined) : itemMeta.get(item.id)?.date
    const row = (
      <TranscriptListRow
        found={found?.id === item.id ? found.at : undefined}
        mark={found?.id === item.id ? found.mark : undefined}
        item={message}
        chat={chat!}
        date={date}
        footer={itemMeta.get(item.id)?.footer}
        // The newest row of a running turn is live: reasoning streams, a tool keeps the height of the group it may become,
        // a group's headline follows its latest call, and a reply fades in block by block.
        streaming={['thinking', 'text', 'tool', 'tools'].includes(item.kind) && rowsRunning && item === rows.at(-1)}
        fresh={fresh && message.kind !== 'user'}
        waiting={
          pending
            ? !outboxDelivering(
                pending,
                store.isOnline(pending.computerId),
                store.computers?.find((host) => host.id === pending.computerId)?.access === 'viewer',
              )
            : undefined
        }
        userFooter={
          pending ? (
            <OutboxFooter item={pending} computer={computer?.name ?? 'the host'} onEdit={editPending} />
          ) : steer ? (
            <SteeringFooter
              chatId={chat!.id}
              message={steer}
              readOnly={viewOnly || offline}
              editing={queuedEdit.edit?.id === steer.id}
              onEdit={() => queuedEdit.open(steer)}
            />
          ) : undefined
        }
        visibility={rowVisibility}
      />
    )
    // A message sent from here rises into place, and its row, still the same view once the host's copy has its key,
    // finishes that rise instead of starting another.
    // A new thread's first message left New thread's message box as this screen opened, so it rises from it here.
    return key.startsWith('pending:') && message.kind === 'user' ? (
      <SentArrive
        identity={key}
        start={
          !!pending &&
          fresh &&
          (pending.createdAt >= openedAt.current || (arrival === 'rise' && pending.kind === 'chat'))
        }
      >
        {row}
      </SentArrive>
    ) : (
      row
    )
  }
  const checkpoint = useSessionCheckpoint(
    chat?.computerId ?? '',
    chat?.sessionId ?? null,
    !!chat && store.isOnline(chat.computerId),
    chat?.turnStartedAt ?? null,
  )
  const contextUsage = useContextUsage(chat?.computerId ?? '', chat?.sessionId ?? null)
  const compactTokens = useCompactOffer(
    chat?.provider,
    !!chat?.sessionId &&
      chat.status !== 'running' &&
      chat.status !== 'needs-input' &&
      !chat.compacting &&
      !limitWaitOf(chat.items, chat.doneAt) &&
      store.isOnline(chat.computerId) &&
      !viewOnly,
    contextUsage,
  )
  // Keep is chosen per thread for one message; the next idle spell offers Compact again.
  const [keepHistoryFor, setKeepHistoryFor] = useState<string | null>(null)
  // With nothing of the thread held here, the list says why in its place: its shape while it loads, why it failed with
  // Retry, or that its host is away. Never an empty page.
  const loadState = openThreadLoad({
    held: !!chat && (!!chat.items?.length || (!!ramu && !chat.sessionId)),
    sessionId: chat?.sessionId,
    openReady,
    status: computer?.status,
    error: openError,
  })
  // Covering a thread that has nothing to settle only hid what the list says in its place.
  useEffect(() => {
    if (!revealed && (loadState === 'offline' || loadState === 'error' || loadState === 'empty')) setRevealed(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the state changes; revealed only ever turns true
  }, [loadState])
  // What this phone holds shows at once; while the host catches it up, the end of the thread says so. A first load
  // has the opening cover, and a host that is away says so in the header and the message box.
  const syncShown =
    useDelayedStatus(
      chat?.id ?? '',
      chat?.sessionId && chat.items?.length && store.isOnline(chat.computerId) && shown.syncing ? 'syncing' : null,
    ) !== null
  if (!chat) {
    const missing = missingThread(listedOn.status, listedOn.read)
    return (
      <Screen>
        <Header title={missing === 'missing' ? tr('Thread not found') : (listedOn.name ?? '')} />
        {missing === 'missing' ? null : <ConversationState state={missing} hostName={listedOn.name ?? ''} />}
      </Screen>
    )
  }
  const live = git?.chatId === chat.id ? git : undefined
  const branch = live?.branch ?? chat.branch
  // A thread on the project's own checkout shares it with every other such thread.
  const sharedCheckout = chat.mode === 'current' && !!branch
  // The thread's state in the one status language, first in the header's line, as on the desktop.
  const headerStatus = chat.pending
    ? null
    : threadStatus(chat, false, chat.goal && { ...chat.goal, verifying: !!chat.goal.claim })
  // A running thread already shows it works at the end of the chat, so the header marks only what needs a look.
  const headerKind = headerStatus ? statusKind(headerStatus) : null
  const headerGlyph = headerKind && headerKind !== 'running' ? <StatusGlyph status={headerKind} size={11} /> : null
  const identity = projectIdentity(hostIdentities, chat?.projectId)
  const projectEntry = chat.projectId === STANDALONE ? undefined : shown.projects.find((p) => p.id === chat.projectId)
  const project = chat.projectId === STANDALONE ? tr('Standalone') : projectEntry?.name
  const running = chat.status === 'running'
  // As on the desktop, once the running turn has a tool row its headline says what the agent is doing, so the status
  // line under it stays quiet instead of flashing Working between one step and the next.
  // A running turn already counts at its own top ("Working for 9s"); the line at its end then only says what the agent
  // is doing, as on the desktop, so the time is not shown twice.
  const turnCounts = rows.some((row) => row.kind === 'summary' && !!row.running)
  // The newest row says what the agent is doing and keeps a line of its own for it (a live tool group, or a thought), so
  // the end of the chat needs no status line too: both left two empty lines under a running step.
  const lastShowsWork = rowsRunning && ['thinking', 'tool', 'tools'].includes(rows.at(-1)?.kind ?? '')
  // Stopped by you or failed since the last message: the empty send button becomes Continue.
  const lastUser = chat.items.findLastIndex((item) => item.kind === 'user')
  const stopped =
    !running &&
    (chat.status === 'failed' || chat.items.slice(lastUser + 1).some((item) => item.kind === 'end' && item.interrupted))
  // Held at a usage limit: the tray, queue label and play button follow limitTrayModel, never a failed turn.
  const limitWait = limitWaitOf(chat.items, chat.doneAt)
  const limit = limitWait ? limitTrayModel(limitWait, chat.settings, shown.preferences?.fallback) : null
  const currentModel = parked.data ? parkedChoice(parked.data) : threadChoice(chat)
  // Commands, edits and a model change waiting to apply do not continue this conversation as it is.
  const compactOffer =
    compactTokens !== null && !editing && staged?.chatId !== chat.id && !shown.command ? compactTokens : null
  const compactFirst = compactOffer !== null && keepHistoryFor !== chat.id
  const changeModel = (m: import('../../../components/Composer').ModelChoice) => {
    if (parked.data) return void parked.edit({ settings: parkedSettings(parked.data, m) })
    // As on the desktop: while the agent works, or is held at a usage limit (a change made to get unblocked, which the
    // next try or automatic resume must use), the change applies now; otherwise it waits for the next message.
    if (running || limitWait || !chat.sessionId) {
      setStaged(null)
      void store.setModel(chat.id, m.provider, m.model, m.effort, m.settings)
    } else setStaged(keepsSettings(chat, m) ? null : { chatId: chat.id, model: m })
  }
  /** After Edit from here rewound the thread, the changed message goes out as an ordinary one, with the attachments it kept. */
  const submitEdit = async (
    text: string,
    mode: 'send' | 'queue' | 'steer',
    attachments?: string[],
    context?: import('@ramu/shared/types').FileContext[],
  ) => {
    requireWriteAccess()
    if (!editing) return
    // An edit begun before its files showed in the box still carries them itself.
    const keep = editing.files.map((file) => file.id).filter((id) => !attachments?.includes(id))
    setEditing(null)
    followSend()
    await store.send(chat.id, text, mode, [...keep, ...(attachments ?? [])], context)
  }
  const offline = !store.isOnline(chat.computerId)
  // Keep the submitted text visible while the host accepts it.
  const pending = shown.outbox.filter((o) => o.chatId === chat.id && !deliveryVisible(o, chat))
  // The host took the newest message a moment ago and has not reported its turn yet: the end of the chat keeps saying
  // Working instead of going blank between Sending… and the turn's first report.
  const newest = chat.items.at(-1)
  if (wasPending.current && !pending.length) handedAt.current = Date.now()
  wasPending.current = pending.length > 0
  // The host's time for the message can run behind this phone's clock, which blanked the line for a moment, so the
  // moment the message arrived here counts too.
  const turnStarting =
    !running &&
    chat.status !== 'failed' &&
    newest?.kind === 'user' &&
    (Date.now() - newest.at < STARTING_GRACE_MS || Date.now() - handedAt.current < STARTING_GRACE_MS)
  const going = pending.filter((item) => outboxDelivering(item, !offline, viewOnly))
  // Until the host reports the new turn its top is drawn here, so the "Working for…" row arriving with the host's copy
  // takes the same place instead of adding a row and moving the chat. It counts from the host's time for the message
  // once that is here, as the turn's own row will; before, it says only Working, so the count does not jump back. The
  // line under it then only says what the agent does, as it will once the turn is in.
  const turnStart: { since?: number } | undefined =
    turnCounts || lastShowsWork
      ? undefined
      : going.length
        ? {}
        : newest?.kind === 'user' && (running || turnStarting)
          ? { since: newest.at }
          : undefined
  // A message on its way is a row of the list, as T3 Code does it, not a footer: the list follows it in like any row,
  // and when the host's copy arrives that row keeps the same key. The list then sees one row whose size it already
  // knows, instead of a bubble removed from the footer and a new row it must measure, which moved the chat up and down.
  const steering = (chat.queue ?? []).filter((message) => message.mode === 'steer')
  const steers = steering.map((message) => ({ id: message.id, text: visibleText(message.text) }))
  // A row already on screen keeps its key: renaming it would lose its measured height and move the text.
  const drawn = new Set(shownKeys.current)
  const taken = (id: string) => aliases.current.has(id) || drawn.has(id)
  const handover = handOver(
    handedOver.current.filter((sent) => !pending.some((item) => item.id === sent.id)),
    steers,
    (chat.queue ?? []).map((message) => visibleText(message.text)),
    pageRows,
    taken,
  )
  for (const [row, sent] of handover.arrived) aliases.current.set(row, `pending:${sent}`)
  handedOver.current = [...handover.waiting, ...pending.map((item) => ({ id: item.id, text: visibleText(item.text) }))]
  // A finished turn folds its steps into one "Worked for" row in their place. That row takes the key of the first step
  // it replaces, so the list knows its size at once (both are one collapsed line) instead of laying out an unmeasured
  // row at an estimate and moving the end when it is measured.
  const keysNow = new Set(pageRows.map(rowKey))
  pageRows.forEach((row, index) => {
    if (row.kind !== 'summary' || aliases.current.has(row.id)) return
    const before = index > 0 ? rowKey(pageRows[index - 1]!) : null
    const at = before === null ? 0 : shownKeys.current.indexOf(before) + 1
    const replaced = at > 0 || before === null ? shownKeys.current[at] : undefined
    if (replaced && !keysNow.has(replaced) && !replaced.startsWith('pending:')) aliases.current.set(row.id, replaced)
  })
  // Steers wait after the latest tool call, as on the desktop. Once the turn takes one, its sent message keeps the
  // steer's key (the one it was sent with, when it was sent from here), so the row stays put instead of being removed
  // and measured again.
  for (const sent of steeringShown.current)
    if (!steering.some((message) => message.id === sent.id)) {
      const arrived = arrivedRow(visibleText(sent.text), [], pageRows, taken)
      const steer = `steering:${sent.id}`
      if (arrived) aliases.current.set(arrived, aliases.current.get(steer) ?? steer)
    }
  steeringShown.current = steering
  // A new thread whose first message waits on another thread in the same checkout still reads as started.
  const opening = pageRows.some((row) => row.kind === 'user')
    ? []
    : (chat.queue ?? []).filter((message) => message.mode !== 'steer')
  // The rows on their way are built anew on every render; the same list while none of them changed keeps the list from
  // taking each store update (another thread streaming) as new data and drawing those rows again.
  const listRows: ListRow[] =
    pending.length || steering.length || opening.length
      ? shareRows(shownRows.current, [
          ...pageRows,
          ...opening.map((message) => ({ kind: 'opening' as const, id: `opening:${message.id}`, message })),
          ...steering.map((message) => ({ kind: 'steering' as const, id: `steering:${message.id}`, message })),
          ...pending.map((outbox) => ({ kind: 'pending' as const, id: `pending:${outbox.id}`, outbox })),
        ])
      : pageRows
  shownRows.current = listRows
  // An approval comes up as its own sheet, the same one Needs you and a notification open; a question opens in the
  // activity row's sheet, answered there without losing the place in the transcript.
  const showRequest = () => {
    if (!pendingApproval(chat)) return false
    setApproving(true)
    return true
  }
  shownKeys.current = listRows.map(rowKey)
  // A message on its way carries the day label its own row will have (the rule `itemMeta` follows), so the host's copy
  // lands where it was drawn instead of a label appearing above it and pushing it down.
  const firstPending = pending[0]
  const lastUserAt = pageRows.findLast((row) => row.kind === 'user' && row.at)
  const pendingDate =
    firstPending && needsChatDate(firstPending.createdAt, lastUserAt?.kind === 'user' ? lastUserAt.at : undefined)
      ? {
          id: `pending:${firstPending.id}`,
          date: formatChatDate(firstPending.createdAt, Date.now(), shown.language),
        }
      : undefined
  const editPending = (item: OutboxItem) => queuedEdit.open(outboxAsQueued(item))
  const editQueued: QueuedEdit = {
    hold: (id, held) => store.holdQueued(chat.id, id, held),
    open: queuedEdit.open,
    editingId: queuedEdit.edit?.id ?? null,
  }
  const openScm = () => router.push({ pathname: '/chat/[id]/scm', params: { id: chat.id } })
  const openChanges = () => router.push({ pathname: '/chat/[id]/changes', params: { id: chat.id } })
  // What a header action did, in the app's one toast near the bottom, as every other action's result reads.
  const say = (text: string) => showToast(text, undefined, { success: true })
  /** Runs a header action and says how it went; null means the person cancelled part-way, so nothing is said. */
  const act = async (fn: () => Promise<string | null>) => {
    if (busy) return
    setBusy(true)
    try {
      const done = await fn()
      if (done !== null) say(done)
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
      setRefresh((n) => n + 1)
    }
  }
  // As on the desktop: the host writes a hand-off of this conversation, and a new thread on the same checkout starts
  // with it as its first message, on this thread's settings. A thread made but not started is removed again.
  const continueInNewThread = () =>
    act(async () => {
      const host = chat.computerId
      const projectId =
        chat.projectId === STANDALONE ? STANDALONE : chat.projectId.slice(chat.projectId.indexOf(':') + 1)
      const prompt = await store.invoke(host, 'agent.continuationPrompt', chat.sessionId!)
      const task = await store.invoke(host, 'tasks.create', {
        projectId,
        title: `Continue: ${chat.title}`.slice(0, 60),
        mode: chat.mode,
        workspaceId: chat.workspaceId ?? undefined,
      })
      try {
        await store.invoke(host, 'agent.start', task.id, prompt, chat.settings ?? undefined, [], [])
      } catch (error) {
        await store.invoke(host, 'tasks.delete', task.id, false).catch(() => {})
        throw error
      }
      await store.refresh(host)
      router.push({ pathname: '/chat/[id]', params: { id: `${host}:${task.id}` } })
      return tr('Continued in {0}', { 0: task.title })
    })
  const changed = live?.changed ?? 0
  // One repository: Commit & push is a true one-tap shortcut. With several, it would commit only one, so it opens Source Control.
  const quickCommit = () => {
    if (!live || live.repos > 1) return openScm()
    Alert.alert(
      tr(changed === 1 ? 'Commit & push 1 change?' : 'Commit & push {0} changes?', { 0: changed }),
      `${computer?.name ?? tr('This host')} · ${live.branch}\n\n${tr('Ramu drafts the message with AI, commits every change, and pushes to origin.')}`,
      [
        { text: tr('Cancel'), style: 'cancel' },
        {
          text: tr('Commit & push'),
          onPress: () =>
            void act(async () => {
              const message = await commitAndPush(store.invoke, chat, live.repoId, () =>
                chooseCommitBranch(
                  store.invoke,
                  { computerId: chat.computerId, taskId: chat.taskId, repoId: live.repoId },
                  'push',
                  latest().appPreferences[chat.computerId]?.defaultCommitBranch,
                  tr,
                ),
              )
              return message === null ? null : tr('Pushed: {0}', { 0: message })
            }),
        },
      ],
    )
  }
  const pushReason = !live
    ? tr('Checking repository…')
    : !live.remote
      ? tr('This repository has no remote to push to')
      : changed
        ? tr('Commit or stash local changes before pushing.')
        : live.ahead
          ? live.ahead === 1
            ? tr('Push 1 commit to origin')
            : tr('Push {count} commits to origin', { count: live.ahead })
          : !live.published
            ? tr('Publish this branch to origin')
            : tr('Nothing to push')
  const canPush = Boolean(live?.remote) && !changed && (Boolean(live!.ahead) || !live!.published)
  const push = () =>
    live &&
    void act(async () => {
      await pushBranch(store.invoke, chat, live.repoId)
      return tr('Pushed {0}', { 0: live.branch })
    })
  const openTerminal = () => router.push({ pathname: '/chat/[id]/terminal', params: { id: chat.id } })
  // Thread actions that belong to this screen sit above the shared ones (pin, rename, archive…) in the same sheet: the
  // workspace's own tools first, then Continue and Tools, each one row that opens its list, so new hosts and tools
  // never lengthen the menu.
  const say_ = (text: string) => translate(shown.language, text)
  const hostName = computer?.name ?? tr('Host unavailable')
  const hostStatus =
    computer?.status === 'online' ? tr('Online') : computer?.status === 'connecting' ? tr('Connecting…') : tr('Offline')
  const severalHosts = shown.computers.length > 1
  const submenus: Record<string, import('../../../components/Screen').HeaderMenuAction['submenu']> = {
    continue: { title: tr('Continue'), icon: 'arrow.triangle.branch' },
    more: { title: tr('Tools'), icon: 'wrench.and.screwdriver' },
  }
  const lastRequest = chat.items.findLast((item) => item.kind === 'user')
  const otherHosts = rankHosts(
    shown.computers.filter((pc) => pc.id !== chat.computerId && pc.status === 'online'),
    lastRequest?.kind === 'user' ? lastRequest.text : '',
  )
  const chatExtras: {
    icon: typeof Folder
    label: string
    onPress?: () => void
    /** Each group is one section of the menu; Continue and More open as their own submenus. */
    group: 'workspace' | 'continue' | 'more' | 'info'
    symbol?: import('../../../components/Screen').HeaderMenuAction['icon']
  }[] = [
    {
      icon: Search,
      label: tr('Find in conversation'),
      symbol: 'magnifyingglass' as const,
      group: 'workspace' as const,
      onPress: () => setFinding(true),
    },
    {
      icon: Folder,
      label: say_('Browse files'),
      symbol: 'folder',
      group: 'workspace',
      onPress: () => router.push({ pathname: '/explorer', params: { computer: chat.computerId, ctx: chat.taskId } }),
    },
    { icon: SquareTerminal, label: say_('Terminal'), symbol: 'terminal', group: 'workspace', onPress: openTerminal },
    ...(chat.sessionId && chat.taskId && computer?.access !== 'viewer'
      ? [
          {
            icon: MessageSquarePlus,
            label: tr('Continue in new thread'),
            symbol: 'plus.bubble' as const,
            group: 'continue' as const,
            onPress: () =>
              Alert.alert(
                tr('Continue in a new thread?'),
                tr('Start a new thread in this checkout using the current conversation as context.'),
                [
                  { text: tr('Cancel'), style: 'cancel' },
                  { text: tr('Continue'), onPress: () => void continueInNewThread() },
                ],
              ),
          },
        ]
      : []),
    ...(live && !live.isolated && chat.sessionId && computer?.access !== 'viewer'
      ? [
          {
            icon: GitFork,
            label: tr('Continue in a new worktree'),
            symbol: 'arrow.triangle.branch' as const,
            group: 'continue' as const,
            onPress: () =>
              Alert.alert(
                tr('Continue in a new worktree?'),
                tr(
                  'Start a new thread on a new branch in its own worktree. It gets this conversation and a copy of the uncommitted changes, new files included. This checkout keeps its changes.',
                ),
                [
                  { text: tr('Cancel'), style: 'cancel' },
                  {
                    text: tr('Continue'),
                    onPress: () =>
                      void act(async () => {
                        const started = await store.invoke(
                          chat.computerId,
                          'threads.continueInWorktree',
                          chat.sessionId!,
                        )
                        return tr('Continued in {0}', { 0: started.title })
                      }),
                  },
                ],
              ),
          },
        ]
      : []),
    // One entry however many hosts there are: the best match for the latest request, with the others to pick from in
    // the sheet it opens.
    ...(otherHosts.length && computer?.access !== 'viewer'
      ? [
          {
            icon: ArrowUpRight,
            label:
              otherHosts.length === 1
                ? tr('Continue on {0}', { 0: otherHosts[0]!.host.name })
                : tr('Continue on another host…'),
            symbol: 'arrow.up.right' as const,
            group: 'continue' as const,
            onPress: () => setContinueHost(otherHosts[0]!.host.id),
          },
        ]
      : []),
    // As on the desktop: one tap asks the agent to turn what the thread found into an artifact, after its current work.
    ...(chat.sessionId && chat.items.length && computer?.access !== 'viewer'
      ? [
          {
            icon: AppWindow,
            label: tr('Make an artifact from this thread'),
            symbol: 'macwindow' as const,
            group: 'more' as const,
            onPress: () => {
              followSend()
              void store.send(chat.id, MAKE_PAGE_PROMPT, 'queue')
            },
          },
        ]
      : []),
    {
      icon: Activity,
      label: say_('Background commands'),
      symbol: 'list.bullet.rectangle',
      group: 'more',
      onPress: () => setBackgroundFor(chat.id),
    },
    ...(chat.taskId
      ? [
          {
            icon: Globe,
            label: say_('Browser'),
            symbol: 'globe' as const,
            group: 'more' as const,
            onPress: () => setTool('browser'),
          },
          {
            icon: Monitor,
            label: say_('Computer'),
            symbol: 'desktopcomputer' as const,
            group: 'more' as const,
            onPress: () => setTool('computer'),
          },
        ]
      : []),
    ...(chat.sessionId
      ? [
          {
            icon: MessageCircleDashed,
            label: say_('Side questions'),
            symbol: 'questionmark.bubble' as const,
            group: 'more' as const,
            onPress: () => router.push({ pathname: '/chat/[id]/aside', params: { id: chat.id } }),
          },
        ]
      : []),
    ...(chat.sessionId
      ? [
          {
            icon: Plug,
            label: tr('MCP servers'),
            symbol: 'powerplug' as const,
            group: 'more' as const,
            onPress: () => setMcpOpen(true),
          },
        ]
      : []),
    ...(checkpoint
      ? [
          {
            icon: BookmarkCheck,
            label: tr('Session checkpoint'),
            symbol: 'bookmark' as const,
            group: 'more' as const,
            onPress: () => setCheckpointOpen(true),
          },
        ]
      : []),
    {
      icon: Gauge,
      label: say_('Plan usage'),
      symbol: 'gauge.with.dots.needle.50percent',
      group: 'more',
      onPress: () => setUsageOpen(true),
    },
  ]

  return (
    <RunCommandProvider chat={chat} enabled={computer?.access !== 'viewer' && shown.terminal}>
      <ApprovalsAboveComposer.Provider value>
        <Screen covered={!contentScreenFocused}>
          <Header
            align="left"
            back
            title={ramu ? (ramu.title ?? tr('Ramu')) : chat.title}
            subtitle={
              chat.projectId !== STANDALONE ? (
                // The one line that tells threads apart: the project, then the host when there is more than one, else where
                // its changes land: its own worktree's branch, or the shared checkout other threads may also change. The
                // rest (identity, branch, model, origin) is in the details the title opens.
                <View
                  accessible
                  accessibilityLabel={
                    severalHosts
                      ? tr('Project {0} on {1}', { 0: project ?? '', 1: hostName })
                      : sharedCheckout
                        ? tr('Project {0}, shared checkout', { 0: project ?? '' })
                        : branch
                          ? tr('Project {0}, branch {1}', { 0: project ?? '', 1: branch })
                          : tr('Project {0}', { 0: project ?? '' })
                  }
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' }}
                >
                  {headerGlyph}
                  {chat.startedFrom ? <GitFork size={11} color={c.text2} /> : null}
                  {projectEntry ? <ProjectIcon project={projectEntry} size={14} /> : null}
                  <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {project}
                  </T>
                  {severalHosts ? (
                    <>
                      <Monitor size={11} color={c.text2} />
                      <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {hostName}
                      </T>
                    </>
                  ) : sharedCheckout ? (
                    <>
                      <FolderGit2 size={11} color={c.text2} />
                      <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {tr('Shared checkout')}
                      </T>
                    </>
                  ) : branch ? (
                    <>
                      <GitBranch size={11} color={c.text2} />
                      <T size={font.caption} mono tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {branch}
                      </T>
                      {live?.changed ? (
                        <T size={font.caption} tone="text3" style={{ fontVariant: ['tabular-nums'] }}>
                          {tr('{0} changed', { 0: live.changed })}
                        </T>
                      ) : null}
                    </>
                  ) : null}
                  <View accessible accessibilityLabel={`${hostName} · ${hostStatus}`}>
                    <ConnectionDot status={computer?.status ?? 'offline'} size={5} />
                  </View>
                </View>
              ) : (
                <View
                  accessible
                  accessibilityLabel={`${hostName} · ${hostStatus}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' }}
                >
                  {headerGlyph}
                  <Monitor size={11} color={c.text2} />
                  <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {hostName}
                  </T>
                  <ConnectionDot status={computer?.status ?? 'offline'} size={5} />
                </View>
              )
            }
            onTitlePress={chat.pending ? undefined : () => setInfoOpen(true)}
            right={
              !chat.pending ? (
                <>
                  {chat.projectId !== STANDALONE ? (
                    <HeaderButton
                      icon={GitBranch}
                      label={tr('Source Control')}
                      systemIcon="arrow.triangle.branch"
                      onPress={() => {
                        // Files edited outside a turn (an editor, the terminal) count too, so the status is read again.
                        setRefresh((n) => n + 1)
                        setSheet(true)
                      }}
                    />
                  ) : (
                    <HeaderButton
                      icon={Folder}
                      label={tr('Explorer')}
                      systemIcon="folder"
                      onPress={() =>
                        router.push({ pathname: '/explorer', params: { computer: chat.computerId, ctx: chat.taskId } })
                      }
                    />
                  )}
                  {ramu ? (
                    <>
                      {/* Ramu's chat replaces the thread menu, so its terminal in the Ramu folder gets its own button. */}
                      <HeaderButton
                        icon={SquareTerminal}
                        label={tr('Terminal')}
                        systemIcon="terminal"
                        onPress={openTerminal}
                      />
                      {ramu.right}
                    </>
                  ) : (
                    <HeaderMenu
                      label={tr('Thread actions')}
                      onPress={() => setActions('menu')}
                      actions={[
                        // The same groups as the sheet: workspace tools, usage, then the thread itself, with Delete last.
                        ...chatExtras
                          .filter((extra) => extra.onPress)
                          .map((extra) => ({
                            label: extra.label,
                            onPress: extra.onPress!,
                            icon: extra.symbol,
                            // Continue and Tools share one section, each a row that opens its own submenu.
                            section: extra.group === 'continue' || extra.group === 'more' ? 'submenus' : extra.group,
                            submenu: submenus[extra.group],
                          })),
                        ...(!viewOnly
                          ? [
                              {
                                label: say_(chat.pinnedAt !== null ? 'Unpin' : 'Pin to top'),
                                icon: (chat.pinnedAt !== null ? 'pin.slash' : 'pin') as 'pin',
                                section: 'thread',
                                onPress: () => {
                                  if (viewerNow()) return
                                  void runChatAction(
                                    () => latestStore.current,
                                    chat.id,
                                    { pinnedAt: chat.pinnedAt === null ? Date.now() : null },
                                    () =>
                                      latestStore.current.invoke(
                                        chat.computerId,
                                        'tasks.pin',
                                        chat.taskId,
                                        chat.pinnedAt === null,
                                      ),
                                    `${chat.id}:pin`,
                                  )
                                },
                              },
                              {
                                label: say_('Rename'),
                                icon: 'pencil' as const,
                                section: 'thread',
                                onPress: () => {
                                  if (!viewerNow()) setActions('rename')
                                },
                              },
                              {
                                label: say_('Schedule a message…'),
                                icon: 'calendar.badge.clock' as const,
                                section: 'thread',
                                onPress: () => {
                                  if (viewerNow()) return
                                  router.push({
                                    pathname: '/routine-edit',
                                    params: { computer: chat.computerId, thread: chat.id },
                                  })
                                },
                              },
                              ...(chat.settings && chat.titleGenerationState !== 'pending' && !offline
                                ? [
                                    {
                                      label:
                                        chat.titleGenerationState === 'failed'
                                          ? t.retryTitleGeneration
                                          : t.renameWithAI,
                                      icon: 'sparkles' as const,
                                      section: 'thread',
                                      onPress: () => {
                                        if (viewerNow()) return
                                        void latestStore.current
                                          .invoke(
                                            chat.computerId,
                                            'tasks.generateTitle',
                                            chat.taskId,
                                            chat.settings!,
                                            true,
                                          )
                                          .then(() => store.refresh(chat.computerId))
                                          .catch((error) => showError(String(error)))
                                      },
                                    },
                                  ]
                                : []),
                              {
                                label: say_(chat.status === 'archived' ? 'Unarchive' : 'Archive'),
                                icon: 'archivebox' as const,
                                section: 'thread',
                                onPress: () => {
                                  if (viewerNow()) return
                                  const archiving = chat.status !== 'archived'
                                  void runChatAction(
                                    () => latestStore.current,
                                    chat.id,
                                    { status: archiving ? 'archived' : 'idle' },
                                    () =>
                                      latestStore.current.invoke(
                                        chat.computerId,
                                        'tasks.archive',
                                        chat.taskId,
                                        archiving,
                                      ),
                                    `${chat.id}:archive`,
                                  ).then((changed) => {
                                    // Archiving leaves the thread, as the sheet's Archive does.
                                    if (!changed || !archiving) return
                                    offerThreadUndo(latestStore.current, chat, 'archived')
                                    goBackOrHome(router)
                                  })
                                },
                              },
                            ]
                          : []),
                        ...(!viewOnly
                          ? [
                              {
                                label: say_('Delete…'),
                                icon: 'trash' as const,
                                destructive: true,
                                section: 'danger',
                                onPress: () => {
                                  if (!viewerNow())
                                    void confirmChatDeletion(latestStore.current, chat, () => goBackOrHome(router))
                                },
                              },
                            ]
                          : []),
                      ]}
                    />
                  )}
                </>
              ) : null
            }
          />
          {!ramu ? <ThreadInspector chat={chat} open={inspectorOpen} onClose={() => setInspectorOpen(false)} /> : null}
          <ApprovalSheet
            chat={chat}
            open={approving}
            onClose={() => setApproving(false)}
            onOpenThread={() => setApproving(false)}
          />
          <PlanUsageSheet
            hosts={[chat.computerId]}
            open={usageOpen}
            onClose={() => setUsageOpen(false)}
            provider={chat.provider}
            accountId={chat.settings?.accountId}
            context={
              <View style={{ padding: space.m }}>
                <ContextMeter computerId={chat.computerId} sessionId={chat.sessionId} />
              </View>
            }
          />
          <MessageMenuProvider
            actions={{
              readOnly: viewOnly,
              showQuote: findQuote,
              goTo: (itemId) => {
                const index = pageRows.findIndex((row) => row.id === itemId)
                if (index < 0) return
                // A row not laid out yet can refuse to be scrolled to.
                try {
                  scroll.current?.scrollToIndex({ index, animated: true, viewPosition: 0 })
                } catch {}
              },
              // Quote: "> line" blocks appended to the draft, as the desktop's Quote does.
              quote: (text) => {
                const key = `${chat.computerId}:chat:${chat.taskId || chat.id}`
                const current = latest().drafts[key] ?? ''
                const quoted = text
                  .trim()
                  .split('\n')
                  .map((line) => `> ${line}`)
                  .join('\n')
                const next = current.trim() ? `${current.replace(/\s+$/, '')}\n\n${quoted}\n\n` : `${quoted}\n\n`
                store.setDraft(key, next)
                setRestore((r) => ({ text: next, n: (r?.n ?? 0) + 1 }))
              },
              // Quote in new chat: opens New chat in this project with the passage already quoted in the box.
              // Puts back every file the agent changed after this message, after showing which ones.
              undo: async (seq) => {
                if (viewerNow() || !chat.sessionId) return
                try {
                  const preview = await store.invoke(chat.computerId, 'reviews.chatUndoPreview', chat.sessionId, seq)
                  const ready = preview.files.filter((f) => f.status === 'ready')
                  const blocked = preview.files.filter((f) => f.status === 'conflict')
                  if (!ready.length)
                    return Alert.alert(
                      tr('Nothing to undo'),
                      preview.files.map((f) => `${f.path}: ${f.reason}`).join('\n') ||
                        tr('The agent has not changed files since this message.'),
                    )
                  Alert.alert(
                    ready.length === 1 ? tr('Undo 1 file?') : tr('Undo {count} files?', { count: ready.length }),
                    `${ready
                      .map((f) => `${f.repoName}/${f.path}${f.remove ? ` (${tr('delete')})` : ''}`)
                      .slice(0, 8)
                      .join(
                        '\n',
                      )}${blocked.length ? `\n\n${tr('{count} changed since and will be left alone.', { count: blocked.length })}` : ''}`,
                    [
                      { text: tr('Cancel'), style: 'cancel' },
                      {
                        text: tr('Undo'),
                        style: 'destructive',
                        onPress: () =>
                          !viewerNow() &&
                          void latestStore.current
                            .invoke(
                              chat.computerId,
                              'reviews.chatUndoApply',
                              preview.token,
                              ready.map((f) => f.fileId),
                            )
                            .then(() => say(tr('Restored the files')))
                            .catch((e) => showError(e instanceof Error ? e.message : String(e))),
                      },
                    ],
                  )
                } catch (error) {
                  Alert.alert(tr('Could not undo'), error instanceof Error ? error.message : String(error))
                }
              },
              // Edit from here, as on the desktop: the thread rewinds to before this message (stopping the agent first),
              // the agent's file changes since can be put back, and the message returns to the box to change and send.
              edit: async (seq, text, files) => {
                if (viewerNow() || !chat.sessionId) return
                if (!store.isOnline(chat.computerId)) {
                  Alert.alert(
                    tr('Edit from here?'),
                    tr('Reconnect to {0} to edit from here.', { 0: computer?.name ?? '' }),
                  )
                  return
                }
                const sessionId = chat.sessionId
                try {
                  const done = await editFromHere({
                    invoke: (method, ...args) =>
                      looseInvoke(latestStore.current.invoke)(chat.computerId, method, ...args),
                    sessionId,
                    seq,
                    stillWritable: () => !viewerNow(),
                    confirm: (revertable) =>
                      new Promise((resolve) =>
                        Alert.alert(
                          tr('Edit from here?'),
                          tr(
                            running
                              ? 'Stops the agent and rewinds the thread to before this message. Your prompt and attachments return to the message box.'
                              : 'Rewinds the thread to before this message. Your prompt and attachments return to the message box.',
                          ),
                          [
                            { text: tr('Cancel'), style: 'cancel', onPress: () => resolve(null) },
                            ...(revertable
                              ? [
                                  {
                                    text:
                                      revertable === 1
                                        ? tr('Revert 1 file too')
                                        : tr('Revert {0} files too', { 0: revertable }),
                                    onPress: () => resolve('revert' as const),
                                  },
                                ]
                              : []),
                            { text: tr('Edit from here'), onPress: () => resolve('keep' as const) },
                          ],
                          { cancelable: true, onDismiss: () => resolve(null) },
                        ),
                      ),
                  })
                  if (done !== 'rewound') return
                  void latestStore.current.refresh(chat.computerId)
                  setEditing({ seq, files: [] })
                  // Its files come back in the box with its text, to remove or add to before sending.
                  setRestore((r) => ({ text: visibleText(text), files, n: (r?.n ?? 0) + 1 }))
                } catch (error) {
                  Alert.alert(tr('Edit from here?'), error instanceof Error ? error.message : String(error))
                }
              },
              quoteNew: (text) =>
                router.push({
                  pathname: '/new',
                  // Named too, since a thread in no project has none to tell its host by.
                  params: { computer: chat.computerId, project: chat.projectId, quote: text.slice(0, 20_000) },
                }),
              aside: (text, from) => {
                if (!viewerNow() && chat.sessionId)
                  router.push({
                    pathname: '/chat/[id]/aside',
                    params: { id: chat.id, quote: text.slice(0, 20_000), from },
                  })
              },
            }}
          >
            <OpenThreadViewer.Provider value={setTool}>
              <CancelPendingSettings.Provider value={() => setStaged(null)}>
                <ImageGalleryProvider items={listRows.map((row) => row.id)}>
                  <PageKeyboardLegendList
                    key={chat.id}
                    ref={scroll}
                    // As T3 Code's feed: the list owns its insets. The bar above it is the top inset; the message box, the
                    // gap over it and the keyboard are its end, which it keeps in view itself.
                    contentInsetAdjustmentBehavior="never"
                    automaticallyAdjustsScrollIndicatorInsets={false}
                    contentInset={topInset ? { top: topInset } : undefined}
                    scrollIndicatorInsets={{ top: topInset, bottom: 0 }}
                    contentInsetEndAdjustment={endInset}
                    keyboardOffset={keyboardSlack}
                    keyboardLiftBehavior="whenAtEnd"
                    freeze={sendScroll.freeze}
                    // RN 0.81+ drops touches in the inset area, which left the blank room after sending unscrollable.
                    applyWorkaroundForContentInsetHitTestBug
                    // An empty home chat opens on the day's brief, as the desktop opens it on Ramu's start.
                    ListEmptyComponent={
                      ramu && (!chat.sessionId || loadState === 'empty') ? (
                        <HomeToday />
                      ) : parked.data ? (
                        <ParkedBrief
                          parked={parked.data}
                          computerId={chat.computerId}
                          readOnly={viewer}
                          onSave={(prompt) => parked.edit({ prompt })}
                          onRemove={(index) => void parked.unqueue(index)}
                        />
                      ) : pending.length ? null : (
                        <ConversationState
                          state={loadState}
                          error={openError}
                          hostName={hostName}
                          onRetry={retryOpening}
                        />
                      )
                    }
                    ListHeaderComponent={
                      <View style={{ gap: space.s, paddingBottom: space.m }}>
                        {chat.branchNamingFallback ? (
                          <T size={font.caption} tone="text2">
                            {t.branchNamingFallback}
                          </T>
                        ) : null}
                        {hiddenTurns > 0 ? (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              tap()
                              setTurnsShown((n) => n + TURN_PAGE)
                            }}
                            style={{
                              alignSelf: 'center',
                              minHeight: 44,
                              paddingHorizontal: space.l,
                              borderRadius: radius.full,
                              justifyContent: 'center',
                              backgroundColor: c.fill,
                            }}
                          >
                            <T size={font.control} weight="500" tone="text2">
                              {tr('Show earlier turns')}
                            </T>
                          </Pressable>
                        ) : null}
                      </View>
                    }
                    data={listRows}
                    // The rows on their way also read these from the screen.
                    extraData={`${rowContext}|${viewOnly || offline}|${queuedEdit.edit?.id ?? ''}|${pendingDate?.id ?? ''}:${pendingDate?.date ?? ''}|${computer?.name ?? ''}`}
                    viewabilityConfig={contentViewability}
                    onViewableItemsChanged={contentViewabilityChanged}
                    // Earlier turns arrive above what you are reading, and rows above grow as they are measured; neither moves it.
                    maintainVisibleContentPosition
                    keyExtractor={rowKey}
                    renderItem={renderRow}
                    // Each kind keeps its own measured size, so unmeasured rows above and below are estimated closely.
                    // A message on its way is measured as the sent message it becomes.
                    // A tool or thought that becomes a group keeps its key; one type for all three keeps it in its place instead of
                    // moving it to another recycled container, which flashed the row as the group formed.
                    getItemType={(item) =>
                      item.kind === 'pending' || item.kind === 'steering'
                        ? 'user'
                        : item.kind === 'tool' || item.kind === 'tools' || item.kind === 'thinking'
                          ? 'work'
                          : item.kind
                    }
                    estimatedItemSize={260}
                    drawDistance={400}
                    // Lays out the newest rows first, and a chat shorter than the screen sits just above the message box.
                    initialScrollAtEnd
                    alignItemsAtEnd
                    // Stuck to the end without motion while the reader is there, as T3 Code keeps its feed: a new row, a row
                    // growing (a reply streaming, a turn folding), the status line coming or going below them and a change of
                    // the list's own size each land where they end. It lets go once the reader scrolls up and picks up again
                    // only at the very end.
                    maintainScrollAtEnd={{
                      animated: false,
                      on: { dataChange: true, itemLayout: true, footerLayout: true, layout: true },
                    }}
                    maintainScrollAtEndThreshold={0}
                    onReady={() => setListReady(true)}
                    ItemSeparatorComponent={RowSeparator}
                    refreshControl={
                      chat?.taskId ? (
                        <RefreshControl refreshing={pulling} onRefresh={pullToRefresh} tintColor={c.text2} />
                      ) : undefined
                    }
                    style={{ flex: 1 }}
                    contentContainerStyle={{ padding: space.l }}
                    onScroll={(event) => {
                      const { contentOffset, contentSize, layoutMeasurement, contentInset } = event.nativeEvent
                      settleReveal()
                      // How far the end is: past the content, the list's own end inset (message box, gap and keyboard).
                      const gap =
                        contentSize.height + (contentInset?.bottom ?? 0) - contentOffset.y - layoutMeasurement.height
                      setAway(gap > AWAY_GAP)
                      setScrolled(contentOffset.y > 8 - topInset)
                    }}
                    scrollEventThrottle={16}
                    onScrollBeginDrag={() => scrollBusy.set(true)}
                    onScrollEndDrag={(event) => {
                      if (!event.nativeEvent.velocity?.y) scrollBusy.set(false)
                    }}
                    onMomentumScrollEnd={() => scrollBusy.set(false)}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    ListFooterComponent={
                      // The running turn's status at its end, as on the desktop: a shimmering label, unless the newest row
                      // (reasoning, or a tool group at work) already says what the agent is doing on a line of its own.
                      lastShowsWork ? null : (
                        <View style={{ gap: space.m, paddingTop: space.m, zIndex: 2 }}>
                          {turnStart ? (
                            // Where the list's separator puts the turn's own top, which is 2 points taller than this gap.
                            <View style={{ marginTop: 2 }}>
                              <TurnStarting since={turnStart.since} computerId={chat.computerId} />
                            </View>
                          ) : null}
                          <WorkingLine
                            inline
                            timed={!turnCounts && !turnStart}
                            chat={chat}
                            // Only a message going out now: one in doubt or waiting for a host says so on its own row.
                            sending={going.length > 0}
                            starting={turnStarting}
                          />
                        </View>
                      )
                    }
                  />
                </ImageGalleryProvider>
                {/* Covers the transcript while it settles at its end, then fades away; the composer stays above it. */}
                <OpeningCover visible={!revealed} color={c.window} top={topInset} bottom={composerHeight} />
                {/* Beside the thread list the header is part of the page, and a fade from the top would wash it out. */}
                {ios || inPane ? null : <TopFade belowBar visible={scrolled} color={c.page} />}
                {finding ? (
                  <ChatFindBar
                    rows={pageRows}
                    onJump={jumpToMatch}
                    onClose={() => {
                      setFinding(false)
                      // The highlight belongs to the find; closing it leaves plain text.
                      setFound(null)
                    }}
                  />
                ) : null}
                <KeyboardLift keyboard={keyboard}>
                  <BottomFade height={composerHeight * 0.75} color={c.page} />
                  {/* iOS/web: the glass composer floats over the transcript, which scrolls beneath it. */}
                  <ComposerDock onLayout={(e) => onComposerLayout(e.nativeEvent.layout.height)}>
                    {chat.status === 'archived' && !viewer ? (
                      // An archived thread takes no messages; it is unarchived first, which is offered right here.
                      <Glass
                        radius={radius.xl}
                        style={{
                          marginHorizontal: space.s + 2,
                          padding: space.m,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: space.m,
                        }}
                      >
                        <Archive size={18} color={c.text2} />
                        <T tone="text2" style={{ flex: 1 }}>
                          {tr('This thread is archived.')}
                        </T>
                        <Button
                          kind="secondary"
                          title={tr('Unarchive')}
                          onPress={() =>
                            void runChatAction(
                              () => latestStore.current,
                              chat.id,
                              { status: 'idle' },
                              () => latestStore.current.invoke(chat.computerId, 'tasks.archive', chat.taskId, false),
                              `${chat.id}:archive`,
                            )
                          }
                        />
                      </Glass>
                    ) : (
                      <Composer
                        onClearing={onComposerClearing}
                        activity={
                          <>
                            {startSwitch ? (
                              <T
                                size={font.caption}
                                tone="need"
                                accessibilityRole="alert"
                                style={{ paddingHorizontal: space.l, paddingVertical: space.xs }}
                              >
                                {startSwitch}
                              </T>
                            ) : null}
                            <ThreadActivity
                              inlineStatus
                              onShowRequest={showRequest}
                              // The goal, its checks and the changes share one sheet, as the desktop's inspector.
                              onShowGoal={
                                ramu
                                  ? undefined
                                  : () => {
                                      setInspectorOpen(true)
                                      return true
                                    }
                              }
                              // The goal is a chip in this row, which opens its sheet. A done thread's goal is paused with
                              // it; it shows again when the thread is reopened. Ramu's chat and its topics use no goals,
                              // so one set there before never shows.
                              chat={chat.doneAt || ramu ? { ...chat, goal: null } : chat}
                              onEditQueued={offline ? undefined : editQueued}
                              leading={
                                <>
                                  {/* Ramu's chat brings its follow-ups with its pills; any other thread shows its own here. */}
                                  {ramu ? (
                                    ramu.pills
                                  ) : (
                                    <RamuFollowUps computerId={chat.computerId} taskId={chat.taskId} />
                                  )}
                                  <AsideNotice
                                    chat={chat}
                                    onOpen={() =>
                                      router.push({ pathname: '/chat/[id]/aside', params: { id: chat.id } })
                                    }
                                  />
                                  <BrowserNotice
                                    chat={chat}
                                    tabs={browserTabs.tabs}
                                    onOpen={() => setTool('browser')}
                                  />
                                  <RecordingNotice chat={chat} />
                                  <CheckpointNotice chat={chat} />
                                  <ComputerUseNotice chat={chat} onOpen={setTool} />
                                </>
                              }
                              actions={[
                                ...(toolActivity.terminal
                                  ? [{ label: tr('Terminal'), icon: SquareTerminal, onPress: openTerminal }]
                                  : []),
                              ]}
                            >
                              <ThreadServers
                                key={`servers:${chat.computerId}:${chat.taskId}`}
                                chat={chat}
                                open={serversFor === chat.id}
                                onOpen={() => setServersFor(chat.id)}
                                onClose={() => setServersFor((current) => (current === chat.id ? null : current))}
                                onOpenPage={(url) => {
                                  setPageToOpen(url)
                                  // iOS presents the browser only once the sheet has gone.
                                  setTimeout(() => setTool('browser'), 300)
                                }}
                              />
                              <BackgroundTerminals
                                key={`${chat.computerId}:${chat.taskId}`}
                                chat={chat}
                                open={backgroundFor === chat.id}
                                onOpen={() => setBackgroundFor(chat.id)}
                                onClose={() => setBackgroundFor((current) => (current === chat.id ? null : current))}
                              />
                            </ThreadActivity>
                          </>
                        }
                        running={running}
                        model={staged?.chatId === chat.id ? staged.model : currentModel}
                        onModel={changeModel}
                        onSend={async (text, mode, attachments, context) => {
                          if (queuedEdit.edit) return queuedEdit.submit(text, attachments)
                          if (editing) return submitEdit(text, mode, attachments, context)
                          // Its agent has not started: the message waits with the brief, shown as queued.
                          if (parked.data) {
                            if (attachments?.length) {
                              showError(tr('Files go with a message once its agent starts.'))
                              return false
                            }
                            return (await parked.queue(text)) ? undefined : false
                          }
                          const picked = staged?.chatId === chat.id ? staged.model : undefined
                          if (picked) setStaged(null)
                          // A thread with no session yet keeps its pick on this device; a started one's goes with the
                          // message, which shows at once instead of after the host has changed the model.
                          if (picked && !chat.sessionId)
                            await store.setModel(chat.id, picked.provider, picked.model, picked.effort, picked.settings)
                          // As on the desktop, a sent "/mcp" opens this thread's MCP servers instead of reaching the agent.
                          if (text.trim() === '/mcp' && !attachments?.length) {
                            setMcpOpen(true)
                            return
                          }
                          // In Ramu's chat, "/new" starts a new session in the same chat, as on the desktop; the next
                          // message carries the last few exchanges.
                          if (ramu && text.trim() === '/new' && !attachments?.length) {
                            if (chat.sessionId)
                              await store
                                .invoke(chat.computerId, 'ramuChat.startFresh', chat.taskId)
                                .catch((reason: unknown) =>
                                  showError(reason instanceof Error ? reason.message : String(reason)),
                                )
                            return
                          }
                          // "/clear" in Ramu's chat asks to clear its conversation, as on the desktop.
                          if (ramu && /^\/clear$/i.test(text.trim()) && !attachments?.length) {
                            if (chat.sessionId)
                              confirmClearChat(store, tr, {
                                computerId: chat.computerId,
                                taskId: chat.taskId,
                                topic: !isMainChat(chat),
                                working: chat.status === 'running' || chat.status === 'needs-input',
                              })
                            return
                          }
                          // "/aside question" (or "/btw") asks beside the chat: the agent keeps working and never sees it.
                          const side = /^\/(?:aside|btw)\s+(\S[\s\S]*)$/.exec(text.trim())
                          if (side && !attachments?.length && chat.sessionId)
                            // The side chat opens at once and asks it there, continuing the thread's one side chat.
                            return router.push({
                              pathname: '/chat/[id]/aside',
                              params: { id: chat.id, ask: side[1]!.trim() },
                            })
                          followSend()
                          // The message queues behind the compaction and goes out once it finishes, as after a typed /compact.
                          if (compactFirst) await store.send(chat.id, '/compact', 'queue', undefined, undefined, picked)
                          setKeepHistoryFor(null)
                          const excerpts = readTerminalDraft(latest().drafts, terminalKey)
                          const sent = await store.send(
                            chat.id,
                            messageWithTerminal(text, excerpts),
                            mode,
                            attachments,
                            context,
                            compactFirst ? undefined : picked,
                          )
                          if (excerpts.length) store.setDraft(terminalKey, '[]')
                          return sent
                        }}
                        extraContent={
                          readTerminalDraft({ [terminalKey]: shown.terminalDraft ?? '' }, terminalKey).length > 0
                        }
                        header={
                          (!ramu && chat.hold) ||
                          readTerminalDraft({ [terminalKey]: shown.terminalDraft ?? '' }, terminalKey).length ? (
                            <>
                              {ramu ? null : <WaitingChip chat={chat} parked={parked.data} readOnly={viewer} />}
                              {readTerminalDraft({ [terminalKey]: shown.terminalDraft ?? '' }, terminalKey).length ? (
                                <TerminalExcerpts draftKey={terminalKey} />
                              ) : null}
                            </>
                          ) : undefined
                        }
                        compaction={
                          compactOffer !== null
                            ? {
                                tokens: compactOffer,
                                compact: compactFirst,
                                onChange: (compact) => setKeepHistoryFor(compact ? null : chat.id),
                              }
                            : undefined
                        }
                        taskId={chat.taskId || undefined}
                        chatId={chat.id}
                        onMcp={() => setMcpOpen(true)}
                        onFindQuote={(quote) => findQuote(quote)}
                        computerId={chat.computerId}
                        ramuMentions={!!ramu}
                        draftKey={queuedEdit.draftKey}
                        nextMessages={nextMessages}
                        onStop={() => store.stop(chat.id)}
                        // The goal is pinned under the header instead of sitting in the message box's tray.
                        goal={null}
                        queue={chat.queue?.filter((message) => message.mode !== 'steer')}
                        queuePaused={chat.queuePaused}
                        onResumeQueue={
                          chat.sessionId
                            ? () =>
                                void store
                                  .invoke(chat.computerId, 'agent.resumeQueue', chat.sessionId!)
                                  .then(() => store.refresh(chat.computerId))
                                  .catch(() => {})
                            : undefined
                        }
                        onToggleGoal={() => store.toggleGoal(chat.id)}
                        onClearGoal={() => confirmClearGoal(tr, () => store.clearGoal(chat.id))}
                        onVerifyGoal={chat.sessionId ? (command) => store.setGoalVerify(chat.id, command) : undefined}
                        onRemoveQueued={(q) => store.removeQueued(chat.id, q)}
                        onSendQueuedNow={offline ? undefined : (q) => store.sendQueuedNow(chat.id, q)}
                        onSteerQueued={offline ? undefined : (q) => store.steerQueued(chat.id, q)}
                        onEditQueued={offline ? undefined : editQueued}
                        onMoveQueued={
                          offline || !chat.sessionId
                            ? undefined
                            : (queuedId: string, delta: -1 | 1) => {
                                const order = moveQueued(
                                  (chat.queue ?? []).map((message) => message.id),
                                  (chat.queue ?? [])
                                    .filter((message) => message.mode !== 'steer')
                                    .map((message) => message.id),
                                  queuedId,
                                  delta,
                                )
                                if (!order) return
                                tap()
                                void store
                                  .invoke(chat.computerId, 'agent.reorderQueued', chat.sessionId!, order)
                                  .then(() => store.refresh(chat.computerId))
                                  .catch((error) => showError(error instanceof Error ? error.message : String(error)))
                              }
                        }
                        offline={offline}
                        restore={restore}
                        limited={!!limit && !running}
                        resumeLabel={
                          limit && !stopped ? (limit.action === 'resume' ? t.resume : t.tryAgain) : undefined
                        }
                        onResume={
                          limit && !running && limit.primary && !stopped
                            ? () => {
                                followSend()
                                void store.retryLimitNow(chat.id)
                              }
                            : stopped
                              ? () => {
                                  followSend()
                                  void store.send(
                                    chat.id,
                                    '\n\n<ramu-context>\nContinue where you left off.\n</ramu-context>',
                                    'steer',
                                  )
                                }
                              : undefined
                        }
                        editing={
                          queuedEdit.edit
                            ? {
                                label: tr(
                                  queuedEdit.edit.kind === 'steer'
                                    ? 'Editing a steering message · held until you save'
                                    : 'Editing a queued message · held until you save',
                                ),
                              }
                            : editing
                              ? { label: tr('Rewound to before your message. Change it and send.') }
                              : undefined
                        }
                        onCancelEdit={() => {
                          if (queuedEdit.edit) return queuedEdit.cancel()
                          setEditing(null)
                          setRestore((r) => ({ text: '', files: [], n: (r?.n ?? 0) + 1 }))
                        }}
                        placeholder={
                          offline
                            ? tr('Message · sends when {0} is back', { 0: computer?.name ?? tr('the host') })
                            : limit && !running
                              ? fill(
                                  t[limitPlaceholderKey(limit)],
                                  limit.resetAt !== undefined
                                    ? new Date(limit.resetAt).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })
                                    : '',
                                )
                              : ramu
                                ? tr('Ask Ramu')
                                : parked.data
                                  ? tr('Add to its brief. Its agent reads this when it starts.')
                                  : undefined
                        }
                      />
                    )}
                  </ComposerDock>
                  {/* Floats just above the message box, where Scroll to latest does, and over it when that shows, so
                      the transcript never moves for it. */}
                  {syncShown ? (
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        alignItems: 'center',
                        bottom: composerHeight + space.s + (away ? 34 + space.s : 0),
                      }}
                    >
                      <SyncLine />
                    </View>
                  ) : null}
                  <Presence
                    visible={away}
                    fade={false}
                    // While the agent works it turns into a spinner, so a reader scrolled up still sees the turn is running.
                    style={{
                      position: 'absolute',
                      alignSelf: 'center',
                      bottom: composerHeight + space.s,
                    }}
                  >
                    <NativePressable
                      accessibilityRole="button"
                      accessibilityLabel={running ? tr('Agent is working. Scroll to latest') : tr('Scroll to latest')}
                      // The send button's size, so the two round controls match; the slop keeps the target at 44 points.
                      hitSlop={5}
                      onPress={() => {
                        tap()
                        setAway(false)
                        toEnd(true)
                      }}
                    >
                      {({ pressed }) => (
                        <PressGrow pressed={pressed}>
                          {/* Not interactive glass: its press bulge balloons a button this small over the transcript. */}
                          <Glass
                            floating
                            radius={radius.full}
                            style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}
                          >
                            {running ? (
                              <LoadingDots color={c.text} />
                            ) : (
                              <ArrowDown size={18} color={c.text} strokeWidth={2.4} />
                            )}
                          </Glass>
                        </PressGrow>
                      )}
                    </NativePressable>
                  </Presence>
                </KeyboardLift>
              </CancelPendingSettings.Provider>
            </OpenThreadViewer.Provider>
          </MessageMenuProvider>
          {!chat.pending ? (
            <ChatActionsSheet
              chat={chat}
              extras={chatExtras.map((extra) => ({ ...extra, heading: submenus[extra.group]?.title }))}
              onGone={() => goBackOrHome(router)}
              open={actions !== 'closed'}
              rename={actions === 'rename'}
              onClose={() => setActions('closed')}
            />
          ) : null}
          <BrowserActivity
            key={`browser:${chat.computerId}:${chat.taskId}`}
            chat={chat}
            open={tool === 'browser'}
            onClose={() => {
              setTool(null)
              setPageToOpen(null)
            }}
            openUrl={pageToOpen}
            onOpened={() => setPageToOpen(null)}
          />
          <ComputerActivity
            key={`computer:${chat.computerId}:${chat.taskId}`}
            chat={chat}
            open={tool === 'computer'}
            onClose={() => setTool(null)}
          />
          <ComputerActivity
            key={`device:${chat.computerId}:${chat.taskId}`}
            chat={chat}
            open={tool === 'device'}
            onClose={() => setTool(null)}
            device
          />
          <Sheet open={sheet} onClose={() => setSheet(false)} title={branch || tr('Source control')}>
            {(
              [
                [
                  {
                    icon: CircleArrowUp,
                    title: tr('Commit & push'),
                    sub:
                      live && !live.remote
                        ? tr('This repository has no remote to push to')
                        : !changed
                          ? tr('No changes to commit')
                          : live && live.repos > 1
                            ? tr('Several repositories: choose one in Source Control')
                            : changed === 1
                              ? tr('Commit 1 file with an AI message, then push')
                              : tr('Commit {count} files with an AI message, then push', { count: changed }),
                    run: quickCommit,
                    off: !changed || busy || (live ? !live.remote : false),
                  },
                  { icon: CircleArrowUp, title: tr('Push'), sub: pushReason, run: push, off: !canPush || busy },
                ],
                // Commit, branches, stashes and history all live on the one Source Control page, so it is one row.
                [
                  {
                    icon: GitBranch,
                    title: tr('Source Control'),
                    sub: tr('Commit, switch branches, stash and see history'),
                    run: openScm,
                  },
                  {
                    icon: GitCompareArrows,
                    title: tr('Review changes'),
                    sub: tr('See what each run changed, comment or undo it'),
                    run: openChanges,
                  },
                ],
              ] as const
            ).map((group) => (
              <SheetGroup key={group[0].title}>
                {group.map((item) => (
                  <SheetOption
                    key={item.title}
                    icon={item.icon}
                    title={item.title}
                    help={item.sub}
                    disabled={'off' in item && item.off}
                    onPress={() => {
                      setSheet(false)
                      setTimeout(item.run, 300)
                    }}
                  />
                ))}
              </SheetGroup>
            ))}
          </Sheet>
          <ContinueOnHostSheet chat={chat} targetId={continueHost} onClose={() => setContinueHost(null)} />
          {!chat.pending ? (
            <ThreadInfoSheet
              chat={chat}
              open={infoOpen}
              onClose={() => setInfoOpen(false)}
              host={{ name: hostName, status: hostStatus }}
              project={project}
              identity={identity?.name}
              branch={branch}
              worktree={!!live?.isolated}
              onRename={viewOnly ? undefined : () => setActions('rename')}
              viewOnly={viewOnly}
              onReview={openChanges}
              onThread={(taskId) =>
                router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(chat.computerId, taskId) } })
              }
              onOrigin={
                chat.startedFrom?.taskId
                  ? () =>
                      router.push({
                        pathname: '/chat/[id]',
                        params: { id: store.resolveChat(chat.computerId, chat.startedFrom!.taskId!) },
                      })
                  : undefined
              }
            />
          ) : null}
          <SessionCheckpointSheet
            checkpoint={checkpoint}
            open={checkpointOpen}
            onClose={() => setCheckpointOpen(false)}
          />
          {chat.sessionId ? (
            <McpStatusSheet
              open={mcpOpen}
              onClose={() => setMcpOpen(false)}
              computerId={chat.computerId}
              sessionId={chat.sessionId}
              readOnly={computer?.access === 'viewer'}
            />
          ) : null}
        </Screen>
      </ApprovalsAboveComposer.Provider>
    </RunCommandProvider>
  )
}

/** A plain surface with the thread's shape over a thread that is still settling, faded out once it is ready. */
function OpeningCover({
  visible,
  color,
  top,
  bottom,
}: {
  visible: boolean
  color: string
  /** Where the floating header ends and the composer begins, from the window's top and bottom edges. */
  top: number
  bottom: number
}) {
  const window = useWindowDimensions()
  const cover = useRef<ComponentRef<typeof View>>(null)
  // The cover's own top in the window: it is not the screen's, and the cover runs past the bottom edge.
  const [offset, setOffset] = useState<number | null>(null)
  const opacity = useSharedValue(visible ? 1 : 0)
  const [mounted, setMounted] = useState(visible)
  // Most threads land within a few frames; the shape appears only for one that takes longer, so opening never flashes it.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => setSlow(true), 400)
    return () => clearTimeout(timer)
  }, [visible])
  const hide = () => {
    setMounted(false)
    setSlow(false)
  }
  useEffect(() => {
    if (visible) {
      opacity.value = 1
      setMounted(true)
      return
    }
    opacity.value = withTiming(0, { duration: 200 }, (finished) => {
      if (finished) scheduleOnRN(hide)
    })
    return () => cancelAnimation(opacity)
  }, [visible, opacity])
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }))
  if (!mounted) return null
  return (
    <Reanimated.View
      ref={cover}
      pointerEvents="none"
      onLayout={() => cover.current?.measureInWindow((_, y) => setOffset(y))}
      style={[StyleSheet.absoluteFill, { backgroundColor: color }, fade]}
    >
      {offset === null || !slow ? null : (
        // Centered in what is visible between the floating header and the composer.
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: Math.max(top, offset) - offset,
            height: Math.max(0, window.height - bottom - Math.max(top, offset)),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ConversationLoading />
        </View>
      )}
    </Reanimated.View>
  )
}
