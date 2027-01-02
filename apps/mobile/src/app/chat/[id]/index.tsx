import { arrivedIds } from '../../../runtime/messageUploads'
import { StartingBrief, useHostStart } from '../../../components/StartingThread'
import { shownChat } from '../../../runtime/chatSettings'
import { chosenLogin } from '@ramu/shared/chat/threadSettings'
import { projectIdentity, useHostIdentities } from '../../../runtime/identities'
import { noteThreadHost } from '@ramu/shared/resources'
import { leavesViewEmpty } from '@ramu/shared/chat/earlierFill'
import { messageIds } from '@ramu/shared/chat/messageIds'
import { summaryAliases, turnClockRow, turnTopRow } from '../../../runtime/turnTop'
import { outboxAsQueued, outboxDelivered, sentId, visibleText } from '../../../runtime/transcript'
import { createRowVisibility } from '../../../runtime/rowVisibility'
import { goBackOrHome, type ThreadArrival } from '../../../runtime/navigation'
import { continuedFrom, rankHosts } from '@ramu/shared/continuation'
import { ThreadInfoSheet } from '../../../components/ThreadInfo'
import { ConversationState } from '../../../components/ConversationState'
import type { ConversationLoad } from '@ramu/shared/chat/conversationLoad'
import { ChatStartView } from '../../../components/ChatStartView'
import { coverMarkBox, drawableItems, missingThread, threadView } from '../../../runtime/conversationOpen'
import { useThreadLookup } from '../../../runtime/useThreadLookup'
import { archivedByText } from '../../../runtime/archivedThreads'
import { shareRows } from '../../../runtime/shareRows'
import { latestTurnsStart } from '../../../runtime/latestTurns'
import { quoteRow, turnsToReach } from '../../../runtime/quoteRow'
import type { WaitingThread } from '@ramu/shared/needsYouOrder'
import { questionCard } from '../../../runtime/questionCard'
import { openQuestionCard } from '../../../runtime/questionForm'
import { threadChoice } from '../../../runtime/modelPick'
import { VIEW_ONLY_WRITE_NOTICE } from '../../../runtime/viewerAccess'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react'
import { Alert, AppState, Platform, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Pressable as NativePressable } from 'react-native-gesture-handler'
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { useThreadViewing } from '../../../runtime/threadViewing'
import {
  AppWindow,
  Archive,
  ArrowDown,
  ArrowUpRight,
  Bot,
  CalendarClock,
  CircleArrowUp,
  Eye,
  EyeOff,
  FileDiff,
  Files,
  Folder,
  Gauge,
  GitBranch,
  GitCompareArrows,
  GitFork,
  GitMerge,
  GitPullRequest,
  Globe,
  MessageCircleDashed,
  Monitor,
  NewThreadGlyph,
  Plug,
  ProjectGlyph,
  Search,
  Smartphone,
  SquareTerminal,
  ThreadGlyph,
} from '../../../icons'
import { control, font, radius, slopFor, space, useTheme } from '../../../theme'
import { ThreadSplit } from '../../../components/SplitPane'
import { ChatFindBar } from '../../../components/ChatFindBar'
import { FIND_BAR_HEIGHT } from '../../../components/FindBar'
import { useFindPlacement } from '../../../components/useFindPlacement'
import type { FindMatch } from '../../../runtime/chatFind'
import { quoteNeedles } from '../../../runtime/textMark'
import { useBackgroundWork } from '../../../runtime/backgroundWork'
import { takeBackProject } from '../../../runtime/startChat'
import { uploadsLeft } from '../../../runtime/messageUploads'
import { useChat, useLatestStore, useStoreFields, useStoreValue, type OutboxItem } from '../../../runtime/store'
import { scrollBusy } from '../../../runtime/scrollBusy'
import { useEarlierRead } from '../../../runtime/useEarlierRead'
import { FindWork, useFindWork, type FoundWork } from '../../../runtime/useFindWork'
import { useDelayedStatus } from '../../../runtime/useDelayedStatus'

import { endingError, newestTurn, openStep, rowsShowRun, splitTurns, type HeldTurn } from '../../../runtime/turns'
import { followingRows, rowGaps } from '../../../runtime/eventRows'
import { threadRows } from '../../../runtime/threadRows'
import { CHAT_TOOL_CALLS_KEY, TOOL_CALLS_KEY } from '../../../runtime/toolCallRows'
import {
  CHAT_TOOL_CALLS_SHOWN,
  TOOL_CALLS_HIDDEN,
  chatToolCallDisplayOf,
  toolCallDisplayOf,
} from '@ramu/shared/chat/toolCallDisplay'
import { limitPlaceholderKey, limitTrayModel, limitWaitOf } from '../../../runtime/limitTray'
import { fill, useT, useSay } from '../../../i18n'
import { McpStatusSheet } from '../../../components/McpStatusSheet'
import { editFromHere } from '../../../runtime/editFromHere'
import { looseInvoke } from '../../../runtime/settingsModel'
import { messageGroupLabel } from '@ramu/shared/chat/messageTime'
import { withQuote } from '@ramu/shared/chat/asideDraft'
import { forkedFrom } from '@ramu/shared/chat/threadFork'
import { handOverAside } from '../../../runtime/asideQuestion'
import { commitAndPush, pushBranch } from '../../../runtime/gitQuick'
import { chooseCommitBranch } from '../../../runtime/commitBranchPrompt'
import { STANDALONE, providerNames } from '../../../runtime/types'
import { Header, HeaderButton, HeaderMenu, Screen, PageKeyboardLegendList } from '../../../components/Screen'
import type { LegendListRef } from '@legendapp/list/react-native'
import Reanimated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { SheetGroup, SheetOption } from '../../../components/SheetOptions'
import { ThreadChips } from '../../../components/ThreadChips'
import type { LimitFollow } from '../../../components/LimitTray'
import { ProjectFolderNote } from '../../../components/ProjectPlace'
import { GoneThread, isGone, useGoneTitle } from '../../../components/GoneThread'
import { ThreadStateStrip } from '../../../components/ThreadStateStrip'
import { everyAgent, isOpenRequest } from '../../../runtime/threadActivity'
import { isTestDevice } from '@ramu/shared/computerStatus'
import { SyncLine, WorkingLine } from '../../../components/WorkingLine'
import { holdsReadingRow, openedShift } from '../../../runtime/chatViewport'
import { LoadingDots } from '../../../components/LoadingDots'
import { BrowserActivity } from '../../../components/BrowserActivity'
import { useThreadBrowserTabs } from '../../../components/BrowserNotice'
import { useThreadToolActivity } from '../../../runtime/useThreadToolActivity'
import { ComputerActivity } from '../../../components/ComputerActivity'
import { OpenThreadViewer } from '../../../components/ActionPlaceButton'
import { OpenHostPage } from '../../../components/LinkMenu'
import { presentSurface, whenUncovered } from '../../../runtime/presentation'
import { threadViewerParam, type ThreadViewer } from '../../../runtime/actionPlace'
import { translate, type TranslationValues } from '@ramu/shared/i18n'
import { commentSends, pendingComments } from '@ramu/shared/review/pendingComments'
import { PendingReviewComments } from '../../../components/PendingReviewComments'
import { turnPageStart } from '@ramu/shared/chat/turnPage'
import {
  jumpGoneText,
  jumpLoadingText,
  jumpStep,
  jumpUnreadableText,
  trimMarker,
  type JumpStage,
} from '@ramu/shared/chat/messageJump'
import { Composer, type QueuedEdit } from '../../../components/Composer'
import { ParkedConversation, parkedChoice, parkedSettings, useParkedThread } from '../../../components/ParkedThread'
import { ContinueOnHostSheet } from '../../../components/ContinueOnHost'
import type { Chat, TranscriptItem } from '../../../runtime/types'
import { sameAgentSettings } from '@ramu/shared/chat/settingsChanges'
import { firstSentenceTitle } from '@ramu/shared/text'
import { isConversation } from '@ramu/shared/chat/conversations'
import { StartThreadSheet } from '../../../components/StartThreadSheet'
import type { AgentSettings, QueuedMessage } from '@ramu/shared/types'
import {
  CancelPendingSettings,
  ApprovalsAboveComposer,
  MessageMenuProvider,
  TranscriptListRow,
  shownSteps,
  useAnsweringRow,
  type ItemMeta,
} from '../../../components/Transcript'
import { hiddenLine, openRowsOf } from '../../../runtime/openFolds'
import { NextWaitingPill } from '../../../components/NextWaiting'
import { FLOATING_PILL_HEIGHT } from '../../../components/FloatingPill'
import {
  feedEndGap,
  feedEndInset,
  glidesToEnd,
  LATEST_PILL,
  latestPill,
  pillRowHeight,
  type LatestPillEvent,
} from '../../../runtime/feedEnd'
import { ApprovalSheet } from '../../../components/ApprovalSheet'
import { pendingApproval } from '../../../runtime/approvals'
import { ThreadGoal } from '../../../components/ThreadGoal'
import { holdRow } from '../../../components/holdRow'
import { HoldRowContext, RowKey, type HoldRow } from '../../../components/useRowResize'
import { threadKind } from '../../../components/ThreadKindMark'
import { hostStatusText, ThreadSubtitle } from '../../../components/ThreadSubtitle'
import { OpeningThread } from '../../../components/OpeningThread'
import { OnceOpen } from '../../../components/OnceOpen'
import { useOpening } from '../../../runtime/useOpening'
import { chatBoard, projectOf, threadsButton } from '../../../runtime/chatBoards'
import { screenMenu, type ScreenMenuAction, type ScreenMenuGroup } from '../../../runtime/screenMenu'
import { OPEN_PLACE_LABELS, type FilledPlace, type OpenPlace } from '@ramu/shared/chat/openPlaces'
import { useFilledPlaces } from '../../../components/FilledPlaces'
import { useComputerUse } from '../../../runtime/computerUse'
import type { WorkKind } from './work'
import { isOver, ownPeak } from '@ramu/shared/providers/routing'
import { loginUsageLine } from '@ramu/shared/providers/loginUsage'
import { screensAbove, showInPlace } from '../../../runtime/navigation'
import { afterDismissals } from '../../../runtime/presentation'
import { readingPlaces, type ReadingPlace } from '../../../runtime/readingPlaces'
import { ThreadsSheet } from '../../../components/ThreadsSheet'
import { openingTimes } from '../../../runtime/openingTimes'
import { ImageGalleryProvider } from '../../../components/ImageGallery'
import { RunCommandProvider } from '../../../runtime/runCommand'
import { Button, SHEET_SETTLE_MS, Sheet, T, tap } from '../../../components/ui'
import { BottomFade, Glass } from '../../../components/Glass'
import { ComposerDock, KeyboardLift, useKeyboardHeight } from '../../../components/Keyboard'
import { FOLLOW_END_THRESHOLD, useSendScroll } from '../../../components/sendScroll'
import { OutboxFooter } from '../../../components/Outbox'
import { useSendsLasting } from '../../../runtime/useSendsLasting'
import { outboxBlocked, outboxDelivering, outboxTryingAgain } from '../../../runtime/waitingOutbox'
import { PendingSteerFooter } from '../../../components/PendingSteerFooter'
import { userMessageShown } from '@ramu/shared/chat/messageShown'
import { OpenAnswerChip, useOpenAnswer } from '../../../components/OpenAnswerChip'
import { isResumePrompt, RESUME_PROMPT } from '@ramu/shared/chat/visibleMessage'
import { queuedAsSent, queuedShows, sendAllIds } from '@ramu/shared/chat/queueActions'
import { forgetSteer, inConversation, releaseSteer, steerRows, steerTracker } from '@ramu/shared/chat/steerRows'
import { QUEUE_HANDOVER_MS, forgetQueued, inQueueTray, queueHandover, queueRows } from '@ramu/shared/chat/queueHandover'
import { useQueuedEdit } from '../../../components/queuedEdit'
import { confirmClearGoal } from '../../../components/confirmClearGoal'
import { QueuedOpeningFooter } from '../../../components/QueuedOpeningFooter'
import { PlanUsageSheet } from '../../../components/PlanUsage'
import { ContextMeter } from '../../../components/ContextMeter'
import {
  ENTER_EASING,
  Presence,
  PressGrow,
  RevealOpened,
  SentArrive,
  useReducedMotion,
} from '../../../components/Motion'
import { SettlingContext, useSettling } from '../../../components/settling'
import { EXIT_MS, motionMs } from '../../../runtime/motionPhysics'
import { ChatActionsSheet, useChatMenu } from '../../../components/ChatActions'
import { runChatAction } from '../../../runtime/threadActions'
import { TerminalExcerpts } from '../../../components/TerminalExcerpts'
import { moveQueued } from '../../../runtime/queueOrder'
import { showError, showProgress, showToast } from '../../../runtime/toast'
import { composerDraftKey } from '../../../runtime/composerDrafts'
import { chatScreenFields } from '../../../runtime/storeFields'
import { messageWithTerminal, readTerminalDraft, terminalDraftKey } from '../../../runtime/terminalChat'
import { replyFooters } from '../../../runtime/replyFooters'
import { PullRefresh } from '../../../components/PullRefresh'
import { offerRoutines } from '../../../components/threadRoutines'
import { repositorySections } from '@ramu/shared/workspace/repositoryGroups'
import { hostAwayNow } from '@ramu/shared/offlineHosts'
import { projectRepositories } from '../../../runtime/projectRepositories'
import { quoteInNewChat } from '../../../runtime/newChat'

/** Turns drawn at a time; a chat can have hundreds. */
const TURN_PAGE = 15
/** Rows just added to a long thread are on its list, near their real heights, after about this long. */
const DRAWN_MS = 120
/** The gap kept between the thread's last row and the message box, so the last row never touches the box. */
const FEED_END_GAP = space.s

/** The room under each row (see `rowGaps`); a message on its way keeps a message's. */
const RowGaps = createContext<ReadonlyMap<string, number>>(new Map())

function RowSeparator({ leadingItem }: { leadingItem: ListRow }) {
  // One on its way that draws nothing, such as Continue, leaves no gap either.
  const unseen =
    leadingItem.kind === 'pending' &&
    !userMessageShown({ text: leadingItem.outbox.text, attachments: leadingItem.outbox.files })
  const gap = useContext(RowGaps).get(leadingItem.id) ?? space.l
  return <View style={{ height: unseen ? 0 : gap }} />
}

/** A transcript row, or a message from this phone on its way to the host. */
/** The rows of messages from the person: sent, on their way, or opening the thread. */
const SENT_ROW_KINDS: ReadonlySet<string> = new Set(['user', 'pending', 'steer', 'opening'])

type ListRow =
  | TranscriptItem
  | { kind: 'pending'; id: string; outbox: OutboxItem }
  | { kind: 'steer'; id: string; key: string; message: QueuedMessage; local: boolean }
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

/** How long after a row opens the list has finished placing it. */
const OPENED_SETTLE_MS = 250

/** How long after a letter a find moves to its match, so typing does not move the list each time. */
const TYPING_MS = 220

/**
 * How long an opening list stands still before its rows show (a few frames: it follows its own end from then on), and
 * the longest they wait for that.
 */
const REST_MS = 50
const REST_LIMIT_MS = 250

/** Rows that came this soon simply show; a wait long enough to be seen fades into them. */
const FADE_AFTER_MS = 600

/** How long a screen takes to slide away before a sheet can open over the one behind it. */
const PAGE_LEAVES_MS = 450

export default function ChatScreen() {
  const {
    id: routeId,
    from,
    started,
    approve,
    asks,
    view,
    tab,
    details,
    threads,
  } = useLocalSearchParams<{
    id: string
    from?: string
    started?: ThreadArrival
    /** Opened to answer an approval (a notification, Needs you): its sheet comes up over the thread. */
    approve?: string
    /** Opened to answer its questions or a sign-in (Next): they come up over the thread. */
    asks?: string
    /** Opened for a place a thread asked the person to go (Needs you): this viewer comes up over the thread. */
    view?: string
    /** The browser tab that viewer opens on. */
    tab?: string
    /** Opened from a project's menu in a list, on its details. */
    details?: string
    /** Opened by a link to its threads: their list comes up over it. */
    threads?: string
  }>()
  const viewer = threadViewerParam(view)
  // A thread this phone does not hold only says that it loads, and one just started takes over from New thread as it is.
  const chat = useChat(routeId)
  // A link names it by its host's id, and one started here goes by the id it opened with: both show the same page.
  const id = chat?.id ?? routeId
  const drawn = useOpening(!!started || !chat)
  const router = useRouter()
  const navigation = useNavigation()
  const latest = useLatestStore()
  // The project or thread whose threads show over this one. The sheet is this screen's, not the thread's, so it slides
  // away while another thread takes the place of the one it was opened in.
  const [listOf, setListOf] = useState<string | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const openList = (own: boolean) => {
    setListOf((!own && projectOf(latest().chats, id)) || id)
    setListOpen(true)
  }
  useEffect(() => {
    if (threads !== '1') return
    router.setParams({ threads: undefined })
    // iOS presents nothing while a screen is still arriving.
    const timer = setTimeout(() => openList(true), SHEET_SETTLE_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once for the link the thread was opened with
  }, [])
  // A row's menu can lead to another screen, which the list must not cover.
  useFocusEffect(useCallback(() => () => setListOpen(false), []))
  const place = useRef<(() => ReadingPlace | null) | null>(null)
  const [resumed, setResumed] = useState<string | null>(null)
  const switchTo = (next: string) => {
    const back = next === listOf ? screensAbove(navigation.getState(), next) : 0
    // The project is under its thread: going to it is going back, never a second copy of it.
    if (back) return afterDismissals(() => router.dismiss(back))
    readingPlaces.leave(id, place.current?.() ?? null)
    setResumed(next)
    showInPlace(router, next)
  }
  return (
    <ThreadSplit id={id} from={from}>
      {!drawn && chat ? (
        <OpeningThread chat={chat} />
      ) : (
        <ChatView
          key={id}
          id={id}
          started={started}
          approve={approve === '1'}
          asks={asks === '1'}
          details={details === '1'}
          view={viewer ? { viewer, ...(tab ? { tabId: tab } : {}) } : undefined}
          onThreads={openList}
          place={place}
          resume={resumed === id}
        />
      )}
      <OnceOpen open={listOpen}>
        {() => (
          <ThreadsSheet
            key={listOf}
            id={listOf ?? id}
            open={listOpen}
            onClose={() => setListOpen(false)}
            {...(listOf === id ? null : { current: id, onSwitch: switchTo })}
          />
        )}
      </OnceOpen>
    </ThreadSplit>
  )
}

/** What every row of the conversation is told: requests are answered above the message box, and what Find has read. */
function ConversationScope({ findWork, children }: { findWork: FoundWork; children: ReactNode }) {
  return (
    <ApprovalsAboveComposer.Provider value>
      <FindWork.Provider value={findWork}>{children}</FindWork.Provider>
    </ApprovalsAboveComposer.Provider>
  )
}

function ChatView({
  id,
  started,
  approve = false,
  asks = false,
  details = false,
  view,
  onThreads,
  place,
  resume = false,
}: {
  id: string
  started?: ThreadArrival
  approve?: boolean
  asks?: boolean
  details?: boolean
  view?: { viewer: ThreadViewer; tabId?: string }
  /** Opens the list of threads: its `own`, or those of the project it is one of. */
  onThreads: (own: boolean) => void
  /** Filled with where the reader is, for when another thread takes this one's place. */
  place: RefObject<(() => ReadingPlace | null) | null>
  /** Come back to from another thread of the project: it opens where the reader left it. */
  resume?: boolean
}) {
  const [approving, setApproving] = useState(approve)
  const tr = useSay()
  const listed = useChat(id)
  // A thread waiting for room (or for the thread it starts after) shows its brief, and messages wait with it.
  const parked = useParkedThread(listed)
  const hostStart = useHostStart(listed, !!parked.data)
  // Until its agent starts, every part of the screen names what it starts on, never the default provider.
  const transcriptRead = useStoreValue(
    (store) => !!listed?.sessionId && store.transcriptRead(listed.computerId, listed.sessionId),
  )
  const chat = useMemo(() => {
    if (!listed) return listed
    const shown = shownChat(listed, parked.data, hostStart.data)
    const items = shown.sessionId ? drawableItems(shown.items, transcriptRead) : shown.items
    return items.length === shown.items.length ? shown : { ...shown, items: [...items] }
  }, [listed, parked.data, hostStart.data, transcriptRead])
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
  // An archived thread, or one finished long ago, is not in the list the phone reads: it is read from its host here.
  const { lookup, again: lookUpAgain } = useThreadLookup(id, !!chat, listedOn.status, listedOn.read)
  const archivedBy = chat?.status === 'archived' ? archivedByText(chat.archivedBy, tr) : null
  const hostIdentities = useHostIdentities(chat?.computerId)
  const { seeFailure } = useBackgroundWork()
  const [continueHost, setContinueHost] = useState<string | null>(null)
  // Start a thread from this, on a reply in a chat: the reply waits here while the person picks its project.
  const [startFrom, setStartFrom] = useState<string | null>(null)
  // The thread's details, opened from its title.
  const [infoOpen, setInfoOpen] = useState(details)
  // A list opened from the details covers this screen; back from it, the details are open again.
  const infoAgain = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (!infoAgain.current) return
      infoAgain.current = false
      // Once the page has slid away: iOS shows nothing for a sheet asked for while another screen is leaving.
      return whenUncovered(() => setInfoOpen(true), PAGE_LEAVES_MS)
    }, []),
  )
  const [goalOpen, setGoalOpen] = useState(false)
  // What the strip above the message box is told: a message went out, or a model was picked, which at a limit takes
  // along the held threads ticked there.
  const moveOn = useRef<(() => void) | null>(null)
  const setMoveOn = useCallback((seen: (() => void) | null) => {
    moveOn.current = seen
  }, [])
  const followLimitMove = useRef<Parameters<LimitFollow>[0]>(null)
  const setFollowLimitMove = useCallback<LimitFollow>((take) => {
    followLimitMove.current = take
  }, [])
  const [mcpOpen, setMcpOpen] = useState(false)
  const failedAt = chat?.status === 'failed' ? chat.lastActiveAt : null
  useFocusEffect(
    useCallback(() => {
      if (failedAt === null) return
      seeFailure({ id, lastActiveAt: failedAt })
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
  // A question's sheet belongs to its row, so the row stays drawn while the agent's work pushes it away.
  const answeringRow = useAnsweringRow(chat?.id ?? '')
  const alwaysDrawn = useMemo(() => (answeringRow ? { keys: [answeringRow] } : undefined), [answeringRow])
  // The queue tray's rows, holding one the host let go of until its message is in the transcript (see queueRows).
  const queueTray = useRef(queueHandover())
  const queueHeld = useRef(false)
  // Steers the agent has not taken yet, drawn at the end of the conversation (see steerRows).
  const steers = useRef(steerTracker<QueuedMessage>())
  const [, redrawQueue] = useState(0)
  useEffect(() => {
    if (!queueHeld.current) return
    const timer = setTimeout(() => redrawQueue((count) => count + 1), QUEUE_HANDOVER_MS)
    return () => clearTimeout(timer)
  })
  // The keys the list showed last render, so a row that replaces others can keep one of their keys.
  const shownKeys = useRef<string[]>([])
  // When a message from here last reached the host, by this phone's clock, and whether one was still on its way.
  const handedAt = useRef(0)
  const wasPending = useRef(false)
  const shownRows = useRef<ListRow[]>([])
  const rowKey = (item: ListRow) => aliases.current.get(item.id) ?? item.id
  const [contentScreenFocused, setContentScreenFocused] = useState(false)
  const toolActivity = useThreadToolActivity(chat, contentScreenFocused)
  const [rowVisibility] = useState(() => createRowVisibility((id) => aliases.current.get(id) ?? id))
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
  // A project its host refused does not exist: its message goes back to New project, with everything it was sent with.
  const refusedProject = shown.outbox.find(
    (item) => item.chatId === id && item.project && item.state === 'refused' && !uploadsLeft(item).length,
  )
  useEffect(() => {
    if (!refusedProject?.project || !contentScreenFocused) return
    Alert.alert(tr('Could not start a project'), refusedProject.error)
    router.replace({ pathname: '/new-chat', params: { host: refusedProject.computerId } })
    takeBackProject(latest(), { ...refusedProject, project: refusedProject.project })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for the refusal, while this screen is in front
  }, [refusedProject?.id, contentScreenFocused])
  // How this screen opened, kept past the route parameter, which is cleared so Back and later visits use the usual
  // transition. A thread just started from New thread holds only its first message, so it is drawn at once, as that
  // screen left it.
  const arrival = useRef(started).current
  useEffect(() => {
    if (arrival) router.setParams({ started: undefined })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mount only] by design; the router is stable
  }, [])
  // The session whose opening reads (its catch-up and its change cards) have arrived.
  const [openReady, setOpenReady] = useState<string | null>(null)
  const reviewsRead = useRef<Promise<unknown>>(Promise.resolve())
  // Whether the list has laid out its first rows (its onReady) and then come to rest at its end. Until then it is
  // covered: rows measured during the first scroll can leave it short of the end after it first draws. What the host
  // still has to add is not waited for, so a thread this phone holds shows at once.
  const [listReady, setListReady] = useState(false)
  const [atRest, setAtRest] = useState(!!arrival)
  const restTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restCap = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clearRest = () => {
    if (restTimer.current) clearTimeout(restTimer.current)
    if (restCap.current) clearTimeout(restCap.current)
    restTimer.current = restCap.current = null
  }
  const settleReveal = () => {
    if (atRest || !listReady) return
    // A thread being written keeps moving its end, so the wait for it to rest has a limit.
    restCap.current ??= setTimeout(() => setAtRest(true), REST_LIMIT_MS)
    if (restTimer.current) clearTimeout(restTimer.current)
    restTimer.current = setTimeout(() => setAtRest(true), REST_MS)
  }
  useEffect(() => {
    if (listReady) settleReveal()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs as the list becomes ready; settleReveal reads the screen as it is then
  }, [listReady])
  useEffect(() => clearRest, [])
  const rowsVisible = listReady && atRest
  useEffect(() => {
    openingTimes.conversation(chat?.items.length ?? 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mount only] by design: what the phone held as it opened
  }, [])
  useEffect(() => {
    if (rowsVisible) openingTimes.shown()
  }, [rowsVisible])
  // The thread has been loading too long (see OPEN_LIMIT_MS). Any progress starts that wait again.
  const [late, setLate] = useState(false)
  useEffect(() => setLate(false), [id, openReady, listReady, listedOn.read])
  // A retry draws the list afresh, in case it was the list that never got ready.
  const [listTry, setListTry] = useState(0)
  const reducedMotion = useReducedMotion()
  const [away, setAway] = useState(false)
  // Read and written as events arrive, ahead of the render, so a second tap or a late scroll sees the first.
  const pill = useRef(LATEST_PILL)
  const viewportHeight = useRef(0)
  /** Whether the event changed anything, so a tap on a pill already leaving does nothing. */
  const pillEvent = useCallback((event: LatestPillEvent) => {
    const next = latestPill(pill.current, event)
    const changed = next !== pill.current
    pill.current = next
    setAway(next.away)
    return changed
  }, [])
  const [composerHeight, setComposerHeight] = useState(120)
  const measuredComposer = useRef(120)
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
   * The list's end, from the composer's measured height plus any pill row above it and a gap. The
   * list adds the keyboard itself and keeps its end in view through every change (rows, sizes, the keyboard), so this
   * screen works out no offsets of its own.
   */
  const endInset = useSharedValue(120 + FEED_END_GAP)
  const [webEndInset, setWebEndInset] = useState(120 + FEED_END_GAP)
  const [nextShown, setNextShown] = useState(false)
  const applyEndInset = (measured: number, currentPillRow: number) => {
    const next = feedEndInset({ composerHeight: measured, pillRow: currentPillRow, endGap: FEED_END_GAP })
    endInset.set(next)
    if (Platform.OS === 'web') setWebEndInset(next)
  }
  const onComposerLayout = (height: number) => {
    measuredComposer.current = height
    setComposerHeight(height)
    applyEndInset(height, pillRow)
  }

  // The step to the next thread waiting, kept by its pill, for a hardware keyboard's Command-Enter.
  const nextWaitingGo = useRef<(() => void) | null>(null)
  // Send empties a box of several lines: the end moves down with it at once, not a few frames later when the box has
  // measured itself, which moved the conversation up for the new message and then down for the smaller box.
  const onComposerClearing = (shrinkBy: number) => {
    if (shrinkBy <= 0) return
    const next = sendScroll.boxShrinks(shrinkBy, pillRow + FEED_END_GAP)
    if (Platform.OS === 'web') setWebEndInset(next)
  }
  // The message box's home-indicator padding hides behind the keys, so the keyboard covers that much less of the list
  // (KeyboardLift lifts the box by the same amount). Android reports the keys without the navigation bar.
  const keyboardSlack = ios ? Math.max(0, insets.bottom - space.s) : -space.s
  const keyboard = useKeyboardHeight()
  // A thread left mid-scroll must not leave updates held for the next one.
  useEffect(() => () => scrollBusy.set(false), [])
  const toEnd = (animated: boolean) => scroll.current?.scrollToEnd({ animated: animated && !reducedMotion })
  /**
   * Where the reader stopped scrolling away from the end, the row at the top of the view stays where it is as rows
   * around it change height: by itself the list keeps the first row wholly in view still, so a row the reader is part
   * way through moved when it grew or folded below what they read. It holds until they scroll again.
   */
  const endGap = useRef(0)
  const holdReading = () => {
    if (holdsReadingRow(endGap.current)) scroll.current?.anchorVisibleContent()
  }
  // See `useSendScroll`.
  const sendScroll = useSendScroll(scroll, { inset: endInset, keyboardHeight: keyboard.height, keyboardSlack })
  /**
   * Sending closes the keyboard and brings the end into view, so the message just sent (a steer
   * included) is seen at once even by a reader who had scrolled up; the list then follows the reply.
   */
  const followSend = () => {
    moveOn.current?.()
    pillEvent({ type: 'send' })
    sendScroll.toEnd()
  }
  // What a row opened by hand shows is what the reader wants to read: the list scrolls just far enough to show it, as
  // the desktop does, or puts the row at the top when what opened is taller than the view. Moved off its end that way,
  // the list stops following until they tap Scroll to latest or scroll back down themselves.
  const revealing = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (revealing.current && clearTimeout(revealing.current)), [])
  const holdOpened = useCallback<HoldRow>(
    (key, opens, control) => holdRow(scroll.current, shownKeys.current, key, opens, control),
    [],
  )
  const revealOpened = useCallback(
    (panel: ComponentRef<typeof View>) => {
      const reveal = () => {
        const list = scroll.current
        const box = list?.getNativeScrollRef() as ComponentRef<typeof View> | null | undefined
        if (!list || !box?.measureInWindow) return
        panel.measureInWindow((_x, top, _width, height) =>
          box.measureInWindow((_listX, listTop, _listWidth, listHeight) => {
            const shift = openedShift(
              { top, height },
              { top: listTop, height: listHeight },
              endInset.get() + keyboard.height,
            )
            // Back up to the pressed row undoes a move the list made, so it is not drawn as one.
            if (!shift) return
            pillEvent({ type: 'move' })
            void list.scrollToOffset({
              offset: list.getState().scroll + shift,
              animated: shift > 0 && !reducedMotion,
            })
          }),
        )
      }
      // The list settles the taller row over the next frames (it keeps its end, or the rows below, where they were),
      // and that can carry the pressed row off the top after the first look: a second look puts it back.
      requestAnimationFrame(reveal)
      if (revealing.current) clearTimeout(revealing.current)
      revealing.current = setTimeout(reveal, OPENED_SETTLE_MS)
    },
    [endInset, keyboard.height, pillEvent, reducedMotion],
  )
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
  const [tool, setTool] = useState<ThreadViewer | null>(null)
  // The browser tab a question asked the person to use, shown when the viewer opens.
  const [tabToShow, setTabToShow] = useState<string | null>(null)
  const openViewer = useCallback((viewer: ThreadViewer, tabId?: string) => {
    setTabToShow(tabId ?? null)
    setTool(viewer)
  }, [])
  // A viewer asked for from Needs you opens once the thread's screen has settled; iOS presents nothing mid-push.
  useEffect(() => {
    if (!view) return
    // The viewer on its way counts as up, so a waiting question does not open its sheet in front of it.
    const pending = presentSurface('screen')
    const timer = setTimeout(() => {
      openViewer(view.viewer, view.tabId)
      pending.closing(SHEET_SETTLE_MS)
    }, SHEET_SETTLE_MS)
    return () => {
      clearTimeout(timer)
      pending.closing(0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once for the link the thread was opened with
  }, [])
  // A server from the Running sheet, opened as a tab in the thread's browser once the viewer is up.
  const [pageToOpen, setPageToOpen] = useState<string | null>(null)
  // A web link's "Open in Ramu browser": the thread's browser viewer, with the page in a new tab.
  const openHostPage = useCallback((url: string) => {
    setPageToOpen(url)
    setTool('browser')
  }, [])
  const browserTabs = useThreadBrowserTabs(chat)
  const [actions, setActions] = useState<'closed' | 'menu' | 'rename' | 'follow' | 'change-model'>('closed')
  // The header's menu lists the same chat or thread actions as the long-press sheet and the desktop, from one model.
  const threadMenu = useChatMenu(chat, {
    close: () => {},
    onRename: () => setActions('rename'),
    onFollow: () => setActions('follow'),
    onChangeModel: () => setActions('change-model'),
    onDetails: () => setInfoOpen(true),
    onGone: () => goBackOrHome(router),
  })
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
  useEffect(() => {
    if (focused && chat?.computerId) noteThreadHost(chat.computerId)
  }, [focused, chat?.computerId])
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
  // Once the host has queued one under its id, the host's entry is the one to change.
  const waitingHere = chat
    ? shown.outbox.filter(
        (o) => o.chatId === chat.id && o.kind === 'message' && !chat.queue?.some((m) => m.id === sentId(o)),
      )
    : []
  const onPhone = (id: string) => waitingHere.some((o) => o.id === id)
  const queuedEdit = useQueuedEdit({
    draftKey: chatDraftKey,
    queue: chat ? [...(chat.queue ?? []), ...waitingHere.map(outboxAsQueued)] : null,
    onPhone,
    drafts: () => latest().drafts,
    setDraft: store.setDraft,
    hold: (id, held) => {
      if (onPhone(id)) store.holdOutbox(id, held)
      else if (chat) store.holdQueued(chat.id, id, held)
    },
    save: async (id, text, attachments) => {
      if (!onPhone(id)) return !!chat && store.editQueued(chat.id, id, text, attachments)
      store.editOutbox(id, text, attachments)
      return true
    },
    notify: (notice) => showError(tr(notice)),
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
  const openAnswer = useOpenAnswer(
    chat?.computerId ?? '',
    chat?.channel?.asks && !viewOnly ? (chat.sessionId ?? undefined) : undefined,
  )
  /** Trying again runs on the model picked in the message box, as the next message would. */
  const applyStaged = async () => {
    if (!staged || staged.chatId !== chat?.id) return
    const { provider, model, effort, settings } = staged.model
    await store.setModel(chat.id, provider, model, effort, settings)
    setStaged(null)
  }
  // A model left for the next send when the thread comes to a usage limit goes now: the turn waiting there takes it.
  const atWait = !!chat && !viewOnly && chat.status !== 'running' && !!limitWaitOf(chat.items, chat.doneAt)
  useEffect(() => {
    if (!atWait || !staged || !chat) return
    const { provider, model, effort, settings } = staged.model
    setStaged(null)
    void store.setModel(chat.id, provider, model, effort, settings)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once as the wait begins; a pick during it is sent by changeModel itself
  }, [atWait])
  // New chat blocks animate in; first loads, history pagination and recycled rows do not.
  const openedAt = useRef(Date.now())
  const seen = useRef(new Set<string>())
  /** Where the rows began when `seen` was last filled. */
  const seenFrom = useRef(0)
  // Finished turns fold into their summary row; the running turn renders block by block, and only its newest reply animates.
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
  // Comments added on the Changes screen wait above the message box, so they are read again on coming back to the thread.
  const rereadReviews = () => {
    if (!chat?.sessionId || !store.isOnline(chat.computerId)) return
    void store
      .invoke(chat.computerId, 'reviews.list', chat.sessionId)
      .then(setReviews)
      .catch(() => {})
  }
  useFocusEffect(
    useCallback(() => {
      rereadReviews()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [chat?.computerId, chat?.sessionId] by design; the values it reads beyond these are current as of that run
    }, [chat?.computerId, chat?.sessionId]),
  )
  const attachedComments = chat?.sessionId ? pendingComments(reviews, chat.sessionId) : []
  // Why the opening read failed, shown in place of the thread with Retry while the phone holds none of it.
  const [openError, setOpenError] = useState<string | null>(null)
  const openRead = useRef(0)
  const awaitOpening = (sessionId: string, read: Promise<string | null>) => {
    const mine = ++openRead.current
    void Promise.all([read, reviewsRead.current.catch(() => {})]).then(([failed]) => {
      if (openRead.current !== mine) return
      // Rows held here stay on screen and a notice says the read failed; with none, the list says so with Retry.
      const held = latest().chats.find((c) => c.id === id)?.items ?? []
      if (failed && drawableItems(held, latest().transcriptRead(chat!.computerId, sessionId)).length) showError(failed)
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
    setLate(false)
    setListReady(false)
    setListTry((n) => n + 1)
    if (!chat?.sessionId) return
    setOpenError(null)
    setOpenReady(null)
    // A host that left the read unanswered is connected to afresh, which reads the threads on screen again.
    if (late) store.retry(chat.computerId)
    awaitOpening(chat.sessionId, store.rereadThread(chat.computerId, chat.sessionId))
  }
  // A read that failed while the host was going away is read again once it is back.
  useEffect(() => {
    if ((openError || late) && computer?.status === 'online') retryOpening()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the host comes back; retryOpening reads the screen as it is then
  }, [computer?.status])
  // Folded rows are rebuilt as new objects; keeping the unchanged ones lets each memoised row skip its render.
  const previousRows = useRef<TranscriptItem[]>([])
  const learningJobs = useBackgroundWork().of(chat?.computerId ?? '').learning?.jobs
  // Messages still on this phone: not yet echoed by the host, or holding the thread back. Each check reads the whole
  // thread, so they are read when the thread or the outbox changes, not on every render.
  const unshown = useMemo(
    () => (chat ? shown.outbox.filter((item) => item.chatId === chat.id && !outboxDelivered(item, chat)) : []),
    [shown.outbox, chat],
  )
  // How each reads (sent, waiting, being sent again) follows its host and how long it has been on its way.
  const lasting = useSendsLasting(unshown)
  const reach = chat && store.isOnline(chat.computerId) ? 'online' : computer?.status
  // A message this phone sent that the host has not echoed yet already starts the next turn.
  const nextSent = unshown.length > 0
  const rowsRunning = rowsShowRun(chat?.items ?? [], chat?.status === 'running', nextSent)
  const inChat = !!chat && isConversation(chat)
  const toolCalls = useStoreValue((store) =>
    inChat ? chatToolCallDisplayOf(store.drafts[CHAT_TOOL_CALLS_KEY]) : toolCallDisplayOf(store.drafts[TOOL_CALLS_KEY]),
  )
  const filled = useFilledPlaces(chat, contentScreenFocused)
  const { screens } = useComputerUse(chat?.computerId ?? '', chat?.taskId ?? '')
  const hasThreadsButton = useStoreValue((store) => inChat && !!threadsButton(chatBoard(store.chats, chat.id)))
  // From what this phone last read, so the menu never waits for it.
  const usageLine = useStoreValue((store) => {
    if (!chat?.settings) return undefined
    const peak = ownPeak(
      store.usage[chat.computerId] ?? [],
      chat.settings,
      store.appPreferences[chat.computerId]?.providerBinaries,
      store.catalogs[chat.computerId] ?? [],
    )
    return loginUsageLine(peak ? { limited: isOver(peak, null), reading: peak } : null, store.language)
  })
  // The same function while the language stays, so turns that did not change keep the rows they folded to.
  const foldSay = useCallback(
    (text: string, values?: TranslationValues) => translate(shown.language, text, values),
    [shown.language],
  )
  // The turns at work since the reader scrolled up, drawn as they were until they are back, so nothing folds under them.
  const heldTurns = useRef<{ chat: string; turns: HeldTurn[] }>({ chat: id, turns: [] })
  // With tool calls hidden the turn at work keeps its steps in its line; opened, that line holds its newest notes too.
  const openRows = openRowsOf(id)
  const turnNow = useMemo(() => newestTurn(chat?.items ?? []), [chat?.items])
  const workLine = toolCalls === 'hidden' && turnNow !== undefined ? hiddenLine(turnNow) : undefined
  const workOpen = useSyncExternalStore(
    openRows.subscribe,
    () => workLine !== undefined && openRows.get(`summary:${workLine}`) === true,
  )
  // A long chat draws its latest turns; "Earlier turns" brings back the previous page without moving what you are reading.
  const [left] = useState(() => (resume ? readingPlaces.take(id) : null))
  const [turnsShown, setTurnsShown] = useState(left?.turns ?? TURN_PAGE)
  // Rows are built for those turns only, until something further up is asked for (a quote's source).
  const [allTurns, setAllTurns] = useState(false)
  const builtFrom = useRef<string>(undefined)
  const builtAt = useMemo(() => {
    const items = chat?.items ?? []
    const start = allTurns ? 0 : latestTurnsStart(items, turnsShown, builtFrom.current)
    builtFrom.current = start ? items[start]!.id : undefined
    return start
  }, [chat?.items, turnsShown, allTurns])
  // The turns whose lines are open, whose steps after a message sent in stand under that message.
  const turnIds = useMemo(
    () =>
      toolCalls === 'hidden' ? splitTurns((chat?.items ?? []).slice(builtAt)).turns.map((turn) => turn[0]!.id) : [],
    [chat?.items, builtAt, toolCalls],
  )
  const openLinesNow = useSyncExternalStore(openRows.subscribe, () =>
    JSON.stringify(turnIds.map(hiddenLine).filter((line) => openRows.get(`summary:${line}`))),
  )
  const openLines = useMemo(() => JSON.parse(openLinesNow) as string[], [openLinesNow])
  const rows = useMemo(() => {
    const all = chat?.items ?? []
    const items = builtAt ? all.slice(builtAt) : all
    if (!away || heldTurns.current.chat !== id) heldTurns.current = { chat: id, turns: [] }
    const next = shareRows(
      previousRows.current,
      threadRows(
        {
          items,
          status: chat?.status,
          executionState: chat?.executionState,
          awaited: chat?.awaited,
          sessionId: chat?.sessionId,
          goal: chat?.goal,
          pauses: chat?.pauses,
        },
        nextSent,
        reviews,
        learningJobs ?? [],
        toolCalls,
        foldSay,
        heldTurns.current.turns,
        (line) => openLines.includes(line),
        all,
      ),
    )
    previousRows.current = next
    if (away && rowsRunning && turnNow && !heldTurns.current.turns.some((entry) => entry.turn === turnNow))
      heldTurns.current.turns.push({ turn: turnNow, ...openStep(next) })
    return next
  }, [
    chat?.items,
    builtAt,
    chat?.goal,
    chat?.status,
    chat?.executionState,
    chat?.awaited,
    chat?.sessionId,
    chat?.pauses,
    nextSent,
    reviews,
    learningJobs,
    foldSay,
    toolCalls,
    openLines,
    away,
    rowsRunning,
    turnNow,
    id,
  ])
  // Off screen, reading, or behind its host: what is drawn now was written while the reader was away.
  const settling = useSettling(
    !onScreen ||
      (!!chat?.sessionId && openReady !== chat.sessionId) ||
      (!!computer && computer.status !== 'online') ||
      shown.syncing ||
      shown.suspended,
  )
  const arrivalReady = useRef(false)
  const arrivalChat = useRef(id)
  if (arrivalChat.current !== id) {
    arrivalChat.current = id
    if (atRest) setAtRest(false)
    clearRest()
    seen.current.clear()
    arrivalReady.current = false
    openedAt.current = Date.now()
    setListReady(false)
  }
  const initialItems = chat?.items
  // Earlier turns brought back are not new either.
  const reachesBack = builtAt < seenFrom.current
  seenFrom.current = builtAt
  if ((settling || reachesBack || !arrivalReady.current) && initialItems?.length) {
    for (const row of rows) seen.current.add(rowKey(row))
    arrivalReady.current = true
  }
  const firstTurn = useRef<string>(undefined)
  const { pageRows, hiddenTurns, turnStarts } = useMemo(() => {
    const users = rows.flatMap((row, index) => (row.kind === 'user' ? [{ id: row.id, index }] : []))
    const hidden = turnPageStart(
      users.map((user) => user.id),
      turnsShown,
      firstTurn.current,
    )
    firstTurn.current = users[hidden]?.id
    const shown = hidden ? rows.slice(users[hidden]!.index) : rows
    // A model change waiting for the next send is drawn at the end of the chat, as the divider it becomes. Before the
    // first message the conversation simply starts on it.
    const waiting = staged && chat && staged.chatId === chat.id && chat.settings && users.length ? staged.model : null
    const pageRows: TranscriptItem[] = waiting
      ? [
          ...shown,
          {
            kind: 'note',
            id: 'pending-settings',
            title: '',
            pending: true,
            detail: tr('Applies when you send'),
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
    return { pageRows, hiddenTurns: hidden, turnStarts: users.map((user) => user.index) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [rows, turnsShown, staged, chat?.id, chat?.provider, chat?.settings] by design; the values it reads beyond these are current as of that run
  }, [rows, turnsShown, staged, chat?.id, chat?.provider, chat?.settings])
  // Turns older than the ones drawn: from what is held first, then from the host.
  const [readingEarlier, setReadingEarlier] = useState(false)
  const earlierLeft = !!chat?.sessionId && store.earlierLeft(chat.computerId, chat.sessionId)
  const showEarlier = (asked: boolean) => {
    const more = () => setTurnsShown((n) => n + TURN_PAGE)
    if (hiddenTurns > 0) return more()
    if (!earlierLeft || readingEarlier || !chat?.sessionId) return
    if (!store.isOnline(chat.computerId)) {
      if (asked) showToast(tr('Host unavailable. Reconnect to load content.'))
      return
    }
    setReadingEarlier(true)
    void store
      .readEarlier(chat.computerId, chat.sessionId)
      .then(more, () => asked && showToast(tr('Earlier turns could not be loaded.')))
      .finally(() => setReadingEarlier(false))
  }
  // Rows that do not fill the screen cannot be scrolled up, so the turns before them come by themselves.
  const fills = useRef({ chat: id, asked: 0 })
  const fillable = listReady && onScreen && earlierLeft && !readingEarlier
  useEffect(() => {
    if (!fillable) return
    if (fills.current.chat !== id) fills.current = { chat: id, asked: 0 }
    const frame = requestAnimationFrame(() => {
      const list = scroll.current?.getState()
      if (!list || !leavesViewEmpty(list.contentLength, list.scrollLength, fills.current.asked)) return
      fills.current.asked++
      showEarlier(false)
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs as the list is ready and as its rows change; showEarlier reads the screen as it is then
  }, [fillable, id, pageRows.length])
  // A quote in the composer leads back to the message it came from: that row scrolls to the top and the quoted words
  // light up in it, as a find's match does.
  const [found, setFound] = useState<{
    id: string
    at: number
    mark?: readonly string[]
    /** Where a find's current match is inside that row. */
    match?: { item: string; nth: number; query: string }
  } | null>(null)
  const [finding, setFinding] = useState(false)
  const [searching, setSearching] = useState(false)
  const findWork = useFindWork(chat, searching, () =>
    showError(tr('Earlier steps could not be loaded, so Find may miss some.')),
  )
  // Find looks through the whole thread: the turns above the ones drawn, and those not read yet.
  useEarlierRead(chat, searching, () => showError(tr('Earlier steps could not be loaded, so Find may miss some.')))
  useEffect(() => {
    if (searching) setAllTurns(true)
  }, [searching])
  const findBarHeight = useRef(FIND_BAR_HEIGHT)
  const findQuery = useRef('')
  const placement = useFindPlacement({
    list: scroll,
    barHeight: findBarHeight,
    covered: () => endInset.get() + (keyboard.height ? Math.max(0, keyboard.height - keyboardSlack) : 0),
    animated: !reducedMotion,
  })
  const { moved } = placement
  useEffect(() => {
    if (finding) moved()
  }, [finding, keyboard.height, composerHeight, moved])
  const findTarget = useMemo(
    () => (found?.match ? { ...found.match, tick: placement.tick } : undefined),
    [found, placement.tick],
  )
  /** Lands a row at the top of the list, under the header and, while finding, the find bar over it. */
  const toTop = (index: number, underFind: boolean) => {
    pillEvent({ type: 'move' })
    // A row not laid out yet can refuse to be scrolled to; the highlight still marks it once it is.
    try {
      scroll.current?.scrollToIndex({
        index,
        animated: !reducedMotion,
        viewPosition: 0,
        viewOffset: space.s + (underFind ? findBarHeight.current + space.s : 0),
      })
    } catch {}
  }
  // A quote's source can be older than the turns drawn, or than what this phone has read: what is missing is read
  // first, and only a thread read in full says the message is gone.
  const [jump, setJump] = useState<{
    chat: string
    quote: string
    before?: string
    at: number
    stage: JumpStage
    reading?: boolean
    /** Rows were added for it, so where it landed is corrected once they have their real heights. */
    drawn?: boolean
  } | null>(null)
  const findQuote = (quote: string, before?: string) =>
    setJump({ chat: id, quote, before, at: Date.now(), stage: 'held' })
  useEffect(() => {
    if (!jump || jump.reading || jump.chat !== id || !chat) return
    const say = (text: string, values?: Record<string, string>) => translate(shown.language, text, values)
    const source = quoteRow(rows, jump.quote, jump.before)
    // Not in the turns drawn: the earlier ones are built and looked through before the host is asked.
    if (!source && builtAt) return setAllTurns(true)
    // Then the ones not read yet, part by part: a quote is mostly from a recent turn.
    const { computerId, sessionId } = chat
    if (!source && sessionId && store.earlierLeft(computerId, sessionId) && store.isOnline(computerId)) {
      setJump({ ...jump, reading: true })
      const next = (stage: JumpStage) =>
        setJump((current) => (current?.at === jump.at ? { ...current, stage, reading: false } : current))
      return void latestStore.current.readEarlier(computerId, sessionId, 'wide').then(
        () => next(latestStore.current.earlierLeft(computerId, sessionId) ? jump.stage : 'read'),
        () => {
          setJump((current) => (current?.at === jump.at ? null : current))
          showToast(jumpUnreadableText(say, computer?.name ?? say('Host unavailable')))
        },
      )
    }
    const step = jumpStep(!!source, jump.stage, !!chat.items?.some((item) => item.kind === 'earlier-work'))
    if (source && step === 'show') {
      const index = source.index - (hiddenTurns ? turnStarts[hiddenTurns]! : 0)
      // Its turn is above the ones drawn: draw down to it, and this runs again with the row on the list.
      if (index < 0) {
        setTurnsShown(turnsToReach(turnStarts, source.index))
        return setJump({ ...jump, drawn: true })
      }
      for (const fold of source.folds) openRowsOf(chat.id).set(fold, true)
      const at = jump.at
      setFound({ id: source.id, at, mark: quoteNeedles(jump.quote) })
      // A frame for rows just added to be on the list.
      requestAnimationFrame(() => toTop(index, finding))
      if (jump.drawn || jump.stage !== 'held') setTimeout(() => toTop(index, finding), 350)
      // A quote's highlight is a pointer, not a state: it fades back to plain text once the reader has seen it.
      setTimeout(() => setFound((current) => (current?.at === at ? null : current)), 2600)
      return setJump(null)
    }
    const unreadable = () => {
      setJump((current) => (current?.at === jump.at ? null : current))
      showToast(jumpUnreadableText(say, computer?.name ?? say('Host unavailable')))
    }
    if (step === 'gone' || !chat.sessionId) {
      setJump(null)
      const trimmed = chat.sessionId ? trimMarker(store.eventsOf(chat.computerId, chat.sessionId)) : undefined
      return showToast(jumpGoneText(say, trimmed?.days))
    }
    if (!store.isOnline(chat.computerId)) return unreadable()
    setJump({ ...jump, reading: true })
    const stage = step === 'read' ? 'read' : 'work'
    const read =
      step === 'read'
        ? latestStore.current.rereadThread(chat.computerId, chat.sessionId)
        : latestStore.current.openQuotedWork(chat.computerId, chat.sessionId, jump.quote).then(() => null)
    void read.then(
      (failed) =>
        failed
          ? unreadable()
          : setJump((current) => (current?.at === jump.at ? { ...current, stage, reading: false } : current)),
      unreadable,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- steps on when the request or the rows change; the rest is read as it is then
  }, [jump, rows, hiddenTurns, builtAt])
  // Next goes to a waiting thread's question on its card here, and opens its form, rather than away to the thread.
  const [cardRow, setCardRow] = useState<string | null>(null)
  const showCard = (thread: WaitingThread) => {
    const first = thread.reasons?.[0]
    if (!chat || thread.host !== chat.computerId || first?.kind !== 'request' || first.blocker.kind !== 'question')
      return false
    const card = questionCard(chat.items ?? [], rows, { taskId: thread.taskId, requestId: first.request?.requestId })
    if (!card) return false
    for (const fold of card.folds) openRowsOf(chat.id).set(fold, true)
    // Its turn may be above the ones drawn: draw down to it first.
    if (hiddenTurns && card.index < turnStarts[hiddenTurns]!) setTurnsShown(turnsToReach(turnStarts, card.index))
    openQuestionCard(card.question)
    setCardRow(card.row)
    setTimeout(() => setCardRow((row) => (row === card.row ? null : row)), 700)
    return true
  }
  useEffect(() => {
    if (!cardRow) return
    const land = () => {
      const index = pageRows.findIndex((row) => row.id === cardRow)
      if (index >= 0) toTop(index, finding)
    }
    // A frame for rows just added to be on the list, and once more when they have their real heights.
    const frame = requestAnimationFrame(land)
    const settled = setTimeout(land, 350)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settled)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs for the card asked for and once its turn is drawn; the rest is read as it is then
  }, [cardRow, hiddenTurns])
  const drawnRows = useRef(pageRows)
  useLayoutEffect(() => {
    drawnRows.current = pageRows
  })
  // Find: a match scrolls into view and lights up, as a quote's source does.
  // Its folds open first, outermost first, as the person would open them; they can fold them again.
  const jumpToMatch = (match: FindMatch, query: string) => {
    if (chat) for (const fold of match.folds) openRowsOf(chat.id).set(fold, true)
    // A word still being typed waits a moment, so the list does not move on every letter.
    const typing = findQuery.current !== query
    findQuery.current = query
    // Its turn may be above the ones drawn: draw down to it first.
    const above = hiddenTurns > 0 && match.index < turnStarts[hiddenTurns]!
    if (above) setTurnsShown(turnsToReach(turnStarts, match.index))
    placement.jump(typing ? TYPING_MS : above ? DRAWN_MS : 0, () => {
      const index = drawnRows.current.findIndex((row) => row.id === match.id)
      if (index >= 0) toTop(index, true)
    })
    setFound({ id: match.id, at: Date.now(), mark: [query], match: { item: match.item, nth: match.nth, query } })
  }
  // A new turn folds again what Ramu opened by itself; what the person opened or closed stays. Before paint; the list
  // keeps what is read in place.
  const turnSeen = useRef<{ chat?: string; turn?: string }>({})
  useLayoutEffect(() => {
    const before = turnSeen.current.chat === chat?.id ? turnSeen.current.turn : undefined
    turnSeen.current = { chat: chat?.id, turn: turnNow }
    if (chat && before && turnNow && before !== turnNow) openRowsOf(chat.id).foldOwn()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the newest turn moves on; it reads the rows as they are then
  }, [chat?.id, turnNow])
  // The same map while its gaps are, so a reply streaming in does not draw every gap again.
  const gapsNow = JSON.stringify([...rowGaps(pageRows, chat?.items ?? [])])
  const gaps = useMemo(() => new Map(JSON.parse(gapsNow) as [string, number][]), [gapsNow])
  // Where each message sits in time and in its turn: date labels above turns, time and copy under each turn's last answer.
  const itemMeta = useMemo(() => {
    const map = new Map<string, ItemMeta>()
    let previous: number | undefined
    for (const row of pageRows) {
      if (row.kind !== 'user') continue
      const at = row.at || undefined
      const date = messageGroupLabel(at, previous, Date.now(), shown.language)
      if (date) map.set(row.id, { date })
      if (at) previous = at
    }
    for (const [id, footer] of replyFooters(pageRows, chat?.items ?? [], rowsRunning))
      map.set(id, { ...map.get(id), footer })
    for (const id of followingRows(pageRows, chat?.items ?? [])) map.set(id, { ...map.get(id), follows: true })
    return map
  }, [pageRows, shown.language, rowsRunning, chat?.items])
  // Send all is shown once: above the queued rows, or without any, under the first message waiting in the conversation.
  const sendAllOn = (chat?.queue ?? []).some(
    (message) => inQueueTray(message) && !inConversation(message, running || !chat?.queuePaused),
  )
    ? undefined
    : sendAllIds(chat?.queue ?? [])[0]
  const retryAt = useMemo(() => endingError(chat?.items ?? []), [chat?.items])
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
        found ? `${found.id}:${found.at}:${findTarget?.tick ?? ''}` : '',
        [...itemMeta]
          .map(([id, meta]) => `${id}:${meta.date ?? ''}:${meta.footer?.id ?? ''}${meta.follows ? 1 : 0}`)
          .join(','),
        sendAllOn ?? '',
        // Try again belongs to the newest error alone, so an older one is drawn again without it.
        retryAt ? `${retryAt}:${chat?.status}:${chat?.executionState ?? ''}` : '',
      ].join('|'),
    [itemMeta, found, findTarget, rowsRunning, rows, sendAllOn, retryAt, chat?.status, chat?.executionState],
  )
  // New rows fade in on their own (`fresh` below). A screen-wide layout animation is not used here: it left the list's
  // row positions behind their measured sizes, drawing a tall message over the reply under it.
  const renderRow = ({ item }: { item: ListRow; index: number }) => {
    const key = rowKey(item)
    const fresh = !settling && !seen.current.has(key)
    seen.current.add(key)
    // A message still on the phone is drawn as the sent message it becomes: the same row, the same
    // bubble (its native Markdown view included) and a footer line of the same height, given only the words that say
    // where the message is. When the host's copy takes the row's key, React keeps every view, so the text is not drawn
    // again a beat later and the bottom of the row does not move.
    const pending = item.kind === 'pending' ? item.outbox : undefined
    const steer = item.kind === 'steer' ? item : undefined
    // One the host holds: a steer, or a new thread's first message waiting on its checkout. Drawn from the same entry
    // as once delivered, whoever sent it.
    const held = item.kind === 'steer' || item.kind === 'opening' ? queuedAsSent(item.message) : undefined
    const message: TranscriptItem = held
      ? { ...held, id: item.id, text: visibleText(held.text), raw: held.text, at: 0 }
      : pending
        ? {
            kind: 'user',
            id: item.id,
            text: visibleText(pending.text),
            raw: pending.text,
            at: pending.createdAt,
            attachments: pending.files,
          }
        : (item as TranscriptItem)
    const date = pending ? (item.id === pendingDate?.id ? pendingDate.date : undefined) : itemMeta.get(item.id)?.date
    const row = (
      <RowKey.Provider value={key}>
        <TranscriptListRow
          found={found?.id === item.id ? found.at : undefined}
          mark={found?.id === item.id ? found.mark : undefined}
          target={found?.id === item.id ? findTarget : undefined}
          report={placement.report}
          item={message}
          chat={chat!}
          date={date}
          footer={itemMeta.get(item.id)?.footer}
          follows={itemMeta.get(item.id)?.follows}
          // The newest row of a running turn is live: reasoning streams, a tool keeps the height of the group it may become,
          // a group's headline follows its latest call, and a reply fades in block by block.
          streaming={
            ['thinking', 'text', 'tool', 'tools', 'summary'].includes(item.kind) && rowsRunning && item === rows.at(-1)
          }
          fresh={fresh && message.kind !== 'user'}
          waiting={
            pending
              ? !outboxDelivering(
                  pending,
                  reach,
                  computer?.access === 'viewer',
                  outboxBlocked(shown.outbox, pending, reach),
                )
              : undefined
          }
          userFooter={
            steer ? (
              <PendingSteerFooter
                message={steer.message}
                editing={queuedEdit.edit?.id === steer.message.id}
                {...(steer.local || viewOnly || offline
                  ? {}
                  : {
                      onSendNow: () => store.sendQueuedNow(chat!.id, steer.message.id),
                      ...(steer.message.id === sendAllOn
                        ? { onSendAll: () => store.sendAllQueued(chat!.id, 'send') }
                        : {}),
                      onEdit: () => queuedEdit.open(steer.message),
                      onRelease: () => store.holdQueued(chat!.id, steer.message.id, false),
                      onQueue: () => {
                        releaseSteer(steers.current, steer.key)
                        store.deferQueued(chat!.id, steer.message.id)
                      },
                      onCancel: () => {
                        forgetSteer(steers.current, steer.key)
                        store.removeQueued(chat!.id, steer.message.id)
                      },
                    })}
              />
            ) : item.kind === 'opening' ? (
              <QueuedOpeningFooter />
            ) : pending ? (
              <OutboxFooter item={pending} computer={computer?.name ?? 'the host'} onEdit={editPending} />
            ) : undefined
          }
          visibility={rowVisibility}
        />
      </RowKey.Provider>
    )
    // A message sent from here rises into place, and its row, still the same view once the host's copy has its key,
    // finishes that rise instead of starting another.
    // A new thread's first message left New thread's message box as this screen opened, so it rises from it here.
    return key.startsWith('pending:') && message.kind === 'user' ? (
      <SentArrive
        identity={key}
        start={
          (!!steer?.local && fresh) ||
          (!!pending &&
            fresh &&
            (pending.createdAt >= openedAt.current || (arrival === 'rise' && pending.kind === 'chat')))
        }
      >
        {row}
      </SentArrive>
    ) : (
      row
    )
  }
  // What this phone holds shows at once; while the host catches it up, the end of the thread says so. A first load
  // has the opening cover, and a host that is away says so in the header and the message box.
  const syncShown =
    useDelayedStatus(
      chat?.id ?? '',
      chat?.sessionId && chat.items?.length && store.isOnline(chat.computerId) && shown.syncing ? 'syncing' : null,
    ) !== null
  // A dropped host, such as an SSH host whose tunnel is reopening, is named over the thread; its agent keeps working.
  const reconnectShown =
    useDelayedStatus(
      chat?.id ?? '',
      chat?.items?.length && computer?.status === 'connecting' ? 'reconnecting' : null,
    ) !== null
  // Next or Catching up takes a row over the box; the list's end includes it so the last line is never covered.
  const pillRow = pillRowHeight(
    FLOATING_PILL_HEIGHT,
    space.s,
    nextShown || syncShown || reconnectShown || (jump?.chat === id && !!jump.reading),
  )
  const goneTitle = useGoneTitle()
  const missing = missingThread(listedOn.status, listedOn.read, lookup, late)
  const openProblem =
    openError ??
    (late
      ? tr('Its host is taking too long to answer. If the answer still comes, the conversation opens by itself.')
      : null)
  useEffect(() => {
    applyEndInset(measuredComposer.current, pillRow)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the pill row changing moves the end here
  }, [pillRow])
  if (!chat) {
    return (
      <Screen>
        <Header solid title={goneTitle(missing) || (listedOn.name ?? '')} name={listedOn.name ?? ''} />
        {isGone(missing) ? (
          <GoneThread missing={missing} />
        ) : (
          <ConversationState
            state={missing}
            hostName={listedOn.name ?? ''}
            error={openProblem}
            onLate={() => setLate(true)}
            onRetry={() => {
              // A host that left the question unanswered is connected to afresh, which reads its threads again.
              if (late) store.retry(id.slice(0, id.indexOf(':')))
              setLate(false)
              lookUpAgain()
            }}
          />
        )}
      </Screen>
    )
  }
  const sessionId = chat.sessionId
  const live = git?.chatId === chat.id ? git : undefined
  const branch = live?.branch ?? chat.branch
  const identity = projectIdentity(hostIdentities, chat?.projectId)
  const projectEntry = chat.projectId === STANDALONE ? undefined : shown.projects.find((p) => p.id === chat.projectId)
  const running = chat.status === 'running'
  // The turn's line while tool calls are hidden.
  const hiddenRow = workLine === undefined ? undefined : rows.findLast((row) => row.id === workLine)
  const turnCounts = rows.some((row) => row.kind === 'summary' && !!row.running)
  // Stopped by you or failed since the last message: the empty send button becomes Continue.
  const lastUser = chat.items.findLastIndex((item) => item.kind === 'user')
  const stopped =
    !running &&
    (chat.status === 'failed' || chat.items.slice(lastUser + 1).some((item) => item.kind === 'end' && item.interrupted))
  // Held at a usage limit: the tray, queue label and play button follow limitTrayModel, never a failed turn.
  const limitWait = limitWaitOf(chat.items, chat.doneAt)
  const limit = limitWait ? limitTrayModel(limitWait, chat.settings, shown.preferences?.fallback) : null
  // A change the host still holds is the person's choice, so the picker keeps naming it.
  const held = chat.items.findLast((item) => item.kind === 'note' && item.held)
  const heldSettings = held?.kind === 'note' ? held.settings : undefined
  const currentModel = parked.data
    ? parkedChoice(parked.data)
    : threadChoice(
        heldSettings
          ? {
              ...chat,
              provider: heldSettings.provider,
              model: heldSettings.model,
              effort: heldSettings.effort ?? '',
              settings: heldSettings,
            }
          : chat,
      )
  const changeModel = (m: import('../../../components/Composer').ModelChoice) => {
    followLimitMove.current?.(m)
    if (parked.data) return void parked.edit({ settings: parkedSettings(parked.data, m) })
    // As on the desktop: while the agent works, or is held at a usage limit (a change made to get unblocked, which the
    // next try or automatic resume must use), the change applies now; otherwise it waits for the next message.
    // A thread the host is still starting has no settings to change yet: the pick is kept here and goes with the next
    // message, and the chat says so.
    if (running || limitWait || chat.pending) {
      setStaged(null)
      void store.setModel(chat.id, m.provider, m.model, m.effort, m.settings)
    } else setStaged(keepsSettings(chat, m) ? null : { chatId: chat.id, model: m })
  }
  /** After changing a message took the thread back, the changed message goes out as an ordinary one, with the attachments it kept. */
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
  const attachBlocked =
    parked.data && !parked.data.takesFiles
      ? tr('Update Ramu on {0} to attach files to a waiting thread.', { 0: computer?.name ?? tr('the host') })
      : undefined
  // Keep the submitted text visible while the host accepts it. Only the host's copy replaces it: anything else stays
  // drawn, since it may hold back the messages behind it.
  const pending = unshown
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
  const going = pending.filter((item) =>
    outboxDelivering(item, reach, viewOnly, outboxBlocked(shown.outbox, item, reach)),
  )
  // A message sent while the agent works, to send now or when done, belongs in the queue tray from the moment it is sent,
  // as the host's copy will be, rather than at the end of the transcript and then jumping into the tray.
  const queueing = running
    ? pending.filter(
        (item) =>
          item.kind === 'message' &&
          (item.mode === 'queue' || item.mode === 'steer') &&
          (item.state === 'uncertain'
            ? going.includes(item)
            : item.state !== 'refused' && item.state !== 'review' && !outboxTryingAgain(item)),
      )
    : []
  // A steer goes straight to the end of the conversation, where it stays until the agent takes it.
  const localSteers = queueing
    .filter((item) => item.mode === 'steer')
    .map((item) => ({ ...outboxAsQueued(item), id: sentId(item) }))
  const inTranscript = queueing.length ? pending.filter((item) => !queueing.includes(item)) : pending
  // Until the host reports the new turn its top is a row of the list (see turnTopRow), so the counting row arriving with
  // the host's copy takes its key and place instead of adding a row and moving the chat. It counts from the host's time
  // for the message once that is here, as the turn's own row will; before, it does not count, so the count does not jump
  // back. The line under it then only says what the agent does, as it will once the turn is in.
  const turnStart: { since?: number } | undefined = turnCounts
    ? undefined
    : going.length
      ? {}
      : newest?.kind === 'user' && (running || turnStarting)
        ? { since: newest.at }
        : undefined
  // A message on its way is a row of the list, not a footer: the list follows it in like any row,
  // and when the host's copy arrives that row keeps the same key. The list then sees one row whose size it already
  // knows, instead of a bubble removed from the footer and a new row it must measure, which moved the chat up and down.
  // A paused queue keeps a steer the turn never took, to be sent from the tray.
  const steersRun = running || !chat.queuePaused
  const hostSteers = chat.items?.length
    ? (chat.queue ?? []).filter((message) => inConversation(message, steersRun))
    : []
  for (const item of inTranscript) releaseSteer(steers.current, sentId(item))
  const sent = pageRows.flatMap((row) => (row.kind === 'user' ? [{ ref: row.id, ids: messageIds(row) }] : []))
  const steering = steerRows(steers.current, localSteers, hostSteers, sent, Date.now())
  // Messages waiting for the turn to end sit in the tray above the message box until the agent takes them.
  const tray = queueRows(
    queueTray.current,
    (chat.queue ?? []).filter((message) => inQueueTray(message) && !inConversation(message, steersRun)),
    sent,
    Date.now(),
  )
  // One switched to Send now has left the tray for the conversation.
  for (const message of hostSteers) forgetQueued(queueTray.current, message.id)
  queueHeld.current = tray.waiting || steering.waiting
  // A message's row is named by its id, the name it was drawn with while on its way, so the host's copy takes that row
  // over, however often the thread is read again.
  const named = new Set<string>()
  for (const row of pageRows) {
    if (row.kind !== 'user' || !row.messageId || named.has(row.messageId)) continue
    named.add(row.messageId)
    aliases.current.set(row.id, `pending:${row.messageId}`)
  }
  // A row already on screen keeps its key: renaming it would lose its measured height and move the text.
  const drawn = new Set(shownKeys.current)
  const taken = (id: string) => aliases.current.has(id) || drawn.has(id)
  // The message a steer became keeps the key the steer was drawn with.
  for (const [row, key] of steers.current.delivered) if (!taken(row)) aliases.current.set(row, `pending:${key}`)
  for (const [row, key] of summaryAliases(pageRows, shownKeys.current, rowKey, (id) => aliases.current.has(id)))
    aliases.current.set(row, key)
  // A new thread whose first message waits on another thread in the same checkout still reads as started.
  const opening = pageRows.some((row) => row.kind === 'user')
    ? []
    : (chat.queue ?? []).filter((message) => message.mode !== 'steer' && queuedShows(message))
  const onTheWay: ListRow[] = [
    ...opening.map((message) => ({ kind: 'opening' as const, id: `pending:${message.id}`, message })),
    ...inTranscript.map((outbox) => ({ kind: 'pending' as const, id: `pending:${sentId(outbox)}`, outbox })),
  ]
  const lastSent = [...pageRows, ...onTheWay].findLast((row) => SENT_ROW_KINDS.has(row.kind))
  // Waiting steers come last: the agent takes them after its current step, and what it does until then goes above.
  const tail: ListRow[] = [
    ...onTheWay,
    ...(turnStart && lastSent
      ? [turnTopRow(rowKey(lastSent), tr, turnStart.since, chat.goal?.status === 'active')]
      : []),
    ...steering.rows
      .filter((row) => queuedShows(row.item))
      .map((row) => ({
        kind: 'steer' as const,
        id: `pending:${row.key}`,
        key: row.key,
        message: row.item,
        local: row.local,
      })),
  ]
  // The rows on their way are built anew on every render; the same list while none of them changed keeps the list from
  // taking each store update (another thread streaming) as new data and drawing those rows again.
  const listRows: ListRow[] = tail.length ? shareRows(shownRows.current, [...pageRows, ...tail]) : pageRows
  const leftAt = left ? listRows.findIndex((row) => row.id === left.row) : -1
  const clockRow = turnClockRow(listRows)
  shownRows.current = listRows
  // With no rows to draw, the screen says why in their place: that it loads, why it failed with Retry, or that its host
  // is away. Never an empty page.
  const body = threadView({
    rows: listRows.length > 0,
    rowsVisible,
    start: !!parked.data || !!hostStart.data,
    starting: !!chat.startSettings,
    sessionId: chat.sessionId,
    openReady,
    transcriptRead,
    status: computer?.status,
    error: openError,
    late,
  })
  const stated = (state: ConversationLoad) => (
    <ConversationState
      state={state}
      error={openProblem}
      hostName={hostName}
      onRetry={retryOpening}
      onLate={() => setLate(true)}
    />
  )
  // An approval comes up as its own sheet, the same one Needs you and a notification open; a question opens in the
  // activity row's sheet, answered there without losing the place in the transcript.
  const showRequest = () => {
    if (!pendingApproval(chat)) return false
    setApproving(true)
    return true
  }
  shownKeys.current = listRows.map(rowKey)
  place.current = () => {
    const list = scroll.current?.getState()
    const row = list && listRows[list.start]
    if (!list || !row || !holdsReadingRow(endGap.current)) return null
    return { row: row.id, into: list.scroll - list.positionAtIndex(list.start), turns: turnsShown }
  }
  // A message on its way carries the day label its own row will have (the rule `itemMeta` follows), so the host's copy
  // lands where it was drawn instead of a label appearing above it and pushing it down.
  const firstPending = pending[0]
  const lastUserAt = pageRows.findLast((row) => row.kind === 'user' && row.at)
  const pendingLabel = messageGroupLabel(
    firstPending?.createdAt,
    lastUserAt?.kind === 'user' ? lastUserAt.at : undefined,
    Date.now(),
    shown.language,
  )
  const pendingDate =
    firstPending && pendingLabel ? { id: `pending:${sentId(firstPending)}`, date: pendingLabel } : undefined
  const editPending = (item: OutboxItem) => queuedEdit.open(outboxAsQueued(item))
  const editQueued: QueuedEdit = {
    hold: (id, held) => store.holdQueued(chat.id, id, held),
    open: queuedEdit.open,
    editingId: queuedEdit.edit?.id ?? null,
  }
  const openThreads = () => onThreads(true)
  // The header's button stands for one thread at times: that one opens, or the list once it is gone.
  const openLed = (only: Chat | null) => {
    if (!isConversation(chat)) return onThreads(false)
    const held = only && latest().chats.find((other) => other.id === only.id && other.status !== 'archived')
    if (held) router.push({ pathname: '/chat/[id]', params: { id: held.id } })
    else openThreads()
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
      const done = await showProgress(tr('Working…'), fn())
      if (done !== null) say(done)
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
      setRefresh((n) => n + 1)
    }
  }
  // As on the desktop: the host writes a hand-off of this conversation, and a new one starts with it as its first
  // message, on this one's settings: a chat goes on in a new chat, a thread in a new thread on the same checkout.
  const continueInNewThread = () =>
    act(async () => {
      const host = chat.computerId
      if (isConversation(chat)) {
        const prompt = await store.invoke(host, 'agent.continuationPrompt', chat.sessionId!)
        const { taskId } = await store.invoke(host, 'chats.start')
        const title = `Continue: ${chat.title}`.slice(0, 60)
        await store.invoke(host, 'tasks.rename', taskId, title)
        await store.invoke(host, 'agent.start', taskId, prompt, chat.settings ?? undefined, [], [])
        await store.refresh(host, true)
        router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(host, taskId) } })
        return tr('Continued in {0}', { 0: title })
      }
      const projectId =
        chat.projectId === STANDALONE ? STANDALONE : chat.projectId.slice(chat.projectId.indexOf(':') + 1)
      const prompt = await store.invoke(host, 'agent.continuationPrompt', chat.sessionId!)
      const { task } = await store.invoke(
        host,
        'thread.begin',
        {
          projectId,
          title: `Continue: ${chat.title}`.slice(0, 60),
          mode: chat.mode,
          workspaceId: chat.workspaceId ?? undefined,
        },
        undefined,
        prompt,
        chat.settings ?? undefined,
        [],
        [],
      )
      await store.refresh(host)
      router.push({ pathname: '/chat/[id]', params: { id: `${host}:${task.id}` } })
      return tr('Continued in {0}', { 0: task.title })
    })
  const confirmContinue = () =>
    Alert.alert(
      isConversation(chat) ? tr('Continue in a new project?') : tr('Continue in a new thread?'),
      isConversation(chat)
        ? tr('Start a new project with a summary of this one, so you can carry on with a fresh conversation.')
        : tr('Start a new thread in this checkout using the current conversation as context.'),
      [
        { text: tr('Cancel'), style: 'cancel' },
        { text: tr('Continue'), onPress: () => void continueInNewThread() },
      ],
    )
  // Fork from here on a reply, as on the desktop: the host starts the fork in this checkout, and it opens.
  const forkFromReply = (seq: number) =>
    act(async () => {
      if (!chat.sessionId || viewerNow()) return null
      const host = chat.computerId
      const started = await store.invoke(host, 'threads.fork', chat.sessionId, seq)
      await store.refresh(host)
      router.push({ pathname: '/chat/[id]', params: { id: `${host}:${started.taskId}` } })
      return tr('Forked into {0}', { 0: started.title })
    })
  const startThreadFrom = (projectId: string) => {
    const text = startFrom
    setStartFrom(null)
    return act(async () => {
      if (!chat.sessionId || !chat.settings || !text || viewerNow()) return null
      const host = chat.computerId
      const started = await store.invoke(
        host,
        'threads.startFromChat',
        chat.sessionId,
        {
          projectId,
          title: firstSentenceTitle(text),
          prompt: `The person picked this reply in their conversation with Ramu and started this thread to work on it:\n\n${text}`,
        },
        chat.settings,
      )
      await store.refresh(host)
      return tr('Started {0}', { 0: started.title })
    })
  }
  // This thread is a fork: Merge back sends its latest reply to the thread it came from.
  const forkSourceId =
    forkedFrom(chat.startedFrom) && !chat.startedFrom?.host ? (chat.startedFrom?.taskId ?? null) : null
  const forkSource = forkSourceId
    ? latest().chats.find((entry) => entry.computerId === chat.computerId && entry.taskId === forkSourceId)
    : undefined
  const forkSourceTitle = forkSource?.title ?? chat.startedFrom?.title ?? ''
  const mergeBack = (choice: { done?: boolean }) =>
    act(async () => {
      if (viewerNow()) return null
      await store.invoke(chat.computerId, 'threads.mergeBack', chat.taskId, choice)
      // The fork and the thread it merged back into are what changed.
      await store.refresh(chat.computerId, new Set([chat.taskId, ...(forkSourceId ? [forkSourceId] : [])]))
      return tr('Merged back into {0}', { 0: forkSourceTitle })
    })
  const confirmMergeBack = () =>
    Alert.alert(
      tr('Merge back into {0}?', { 0: forkSourceTitle }),
      tr(
        'Sends this fork’s latest reply to “{0}” as one message, with a link back here. Its agent reads it and continues from it.',
        { 0: forkSourceTitle },
      ),
      [
        { text: tr('Cancel'), style: 'cancel' },
        { text: tr('Merge back and mark done'), onPress: () => void mergeBack({ done: true }) },
        { text: tr('Merge back'), onPress: () => void mergeBack({}) },
      ],
    )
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
  const changeMessage = (change: (draft: string) => string) => {
    const key = `${chat.computerId}:chat:${chat.taskId || chat.id}`
    const next = change(latest().drafts[key] ?? '')
    store.setDraft(key, next)
    setRestore((r) => ({ text: next, n: (r?.n ?? 0) + 1 }))
  }
  /** Puts words in the message box after what is written there; only the person sends them. */
  const addToMessage = (text: string) =>
    changeMessage((draft) => (draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text))
  const openTerminal = () => router.push({ pathname: '/chat/[id]/terminal', params: { id: chat.id } })
  // What belongs to this screen sits above the actions a thread has in every list, in the header's menu and in the sheet
  // other platforms open: `screenMenu` says which rows show and in what order.
  const say_ = (text: string) => translate(shown.language, text)
  const hostName = computer?.name ?? tr('Host unavailable')
  const hostStatus = hostStatusText(computer, tr)
  // One the person continued here links to its original, on a host this phone knows.
  const continuedFromThread = continuedFrom(chat.startedFrom)
  const continuedOn =
    continuedFromThread &&
    store.computers.find((pc) => pc.id === continuedFromThread.hostId || pc.hostId === continuedFromThread.hostId)?.id
  const lastRequest = chat.items.findLast((item) => item.kind === 'user')
  const otherHosts = rankHosts(
    shown.computers.filter((pc) => pc.id !== chat.computerId && pc.status === 'online'),
    lastRequest?.kind === 'user' ? lastRequest.text : '',
  )
  const inUse = new Set<'browser' | 'computer' | 'device'>([
    ...(browserTabs.tabs.some((tab) => tab.controller === 'agent' && !tab.paused) ? (['browser'] as const) : []),
    ...screens
      .filter((session) => session.controller.kind === 'agent' && !session.paused)
      .map((session) => (isTestDevice(session.runtime.id) ? ('device' as const) : ('computer' as const))),
  ])
  type ScreenRow = {
    icon: typeof Folder
    symbol: NonNullable<import('../../../components/Screen').HeaderMenuAction['icon']>
    label: string
    /** A second line under the label. */
    detail?: string
    onPress: () => void
  }
  /** A list of what the work made or used, on a page of its own. */
  const workRow = (
    place: OpenPlace,
    icon: ScreenRow['icon'],
    symbol: ScreenRow['symbol'],
    kind: WorkKind,
  ): ScreenRow => ({
    icon,
    symbol,
    label: say_(OPEN_PLACE_LABELS[place]),
    onPress: () => router.push({ pathname: '/chat/[id]/work', params: { id: chat.id, kind } }),
  })
  /** A screen the agent works on, which says so while it does. */
  const toolRow = (
    tool: 'browser' | 'computer' | 'device',
    icon: ScreenRow['icon'],
    symbol: ScreenRow['symbol'],
  ): ScreenRow => ({
    icon,
    symbol,
    label: say_(OPEN_PLACE_LABELS[tool]),
    ...(inUse.has(tool) ? { detail: tr('The agent is using it') } : {}),
    onPress: () => setTool(tool),
  })
  const screenRows: Record<ScreenMenuAction, ScreenRow> = {
    find: {
      icon: Search,
      label: tr('Find in conversation'),
      symbol: 'magnifyingglass',
      onPress: () => setFinding(true),
    },
    threads: {
      icon: ThreadGlyph,
      label: say_(OPEN_PLACE_LABELS.threads),
      symbol: 'bubble.left.and.bubble.right',
      onPress: openThreads,
    },
    files: {
      icon: Files,
      label: say_(OPEN_PLACE_LABELS.files),
      symbol: 'folder',
      onPress: () => router.push({ pathname: '/explorer', params: { computer: chat.computerId, ctx: chat.taskId } }),
    },
    terminal: {
      icon: SquareTerminal,
      label: say_(OPEN_PLACE_LABELS.terminal),
      symbol: 'terminal',
      onPress: openTerminal,
    },
    usage: {
      icon: Gauge,
      label: say_('Plan usage'),
      symbol: 'gauge.with.dots.needle.50percent',
      ...(usageLine ? { detail: usageLine } : {}),
      onPress: () => setUsageOpen(true),
    },
    // The same phone setting as Settings › Appearance, here where the person reads, for every chat or every thread at once, as this one is.
    'tool-calls': {
      icon: toolCalls === 'shown' ? EyeOff : Eye,
      label: tr(toolCalls === 'shown' ? 'Hide tool calls' : 'Show tool calls'),
      symbol: toolCalls === 'shown' ? 'eye.slash' : 'eye',
      onPress: () =>
        inChat
          ? store.setDraft(CHAT_TOOL_CALLS_KEY, toolCalls === 'shown' ? '' : CHAT_TOOL_CALLS_SHOWN)
          : store.setDraft(TOOL_CALLS_KEY, toolCalls === 'shown' ? TOOL_CALLS_HIDDEN : ''),
    },
    continue: {
      icon: isConversation(chat) ? ProjectGlyph : NewThreadGlyph,
      label: isConversation(chat) ? tr('Continue in new project') : tr('Continue in new thread'),
      symbol: isConversation(chat) ? 'rectangle.split.3x1' : 'plus.bubble',
      onPress: confirmContinue,
    },
    'continue-worktree': {
      icon: GitFork,
      label: tr('Continue in a new worktree'),
      symbol: 'arrow.triangle.branch',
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
                  const started = await store.invoke(chat.computerId, 'threads.continueInWorktree', chat.sessionId!)
                  return tr('Continued in {0}', { 0: started.title })
                }),
            },
          ],
        ),
    },
    // One entry however many hosts there are: the best match for the latest request, with the others to pick from in
    // the sheet it opens.
    'continue-host': {
      icon: ArrowUpRight,
      label:
        otherHosts.length === 1
          ? tr('Continue on {0}', { 0: otherHosts[0]!.host.name })
          : tr('Continue on another host…'),
      symbol: 'arrow.up.right',
      onPress: () => setContinueHost(otherHosts[0]!.host.id),
    },
    'merge-back': {
      icon: GitMerge,
      label: tr('Merge back into {0}', { 0: forkSourceTitle }),
      symbol: 'arrow.triangle.merge',
      onPress: confirmMergeBack,
    },
    pulls: workRow('pulls', GitPullRequest, 'arrow.triangle.pull', 'pulls'),
    changes: {
      icon: FileDiff,
      label: say_(OPEN_PLACE_LABELS.changes),
      symbol: 'plus.forwardslash.minus',
      onPress: openChanges,
    },
    outputs: workRow('outputs', AppWindow, 'macwindow', 'artifacts'),
    agents: workRow('agents', Bot, 'person.2', 'agents'),
    routines: workRow('routines', CalendarClock, 'calendar.badge.clock', 'routines'),
    sources: workRow('sources', Plug, 'powerplug', 'sources'),
    browser: toolRow('browser', Globe, 'globe'),
    computer: toolRow('computer', Monitor, 'desktopcomputer'),
    device: toolRow('device', Smartphone, 'iphone'),
    aside: {
      icon: MessageCircleDashed,
      label: say_(OPEN_PLACE_LABELS.aside),
      symbol: 'questionmark.bubble',
      onPress: () => router.push({ pathname: '/chat/[id]/aside', params: { id: chat.id } }),
    },
  }
  const submenus: Partial<Record<ScreenMenuGroup, import('../../../components/Screen').HeaderMenuAction['submenu']>> = {
    continue: { title: tr('Continue'), icon: 'arrow.triangle.branch' },
    open: { title: tr('Open'), icon: 'square.grid.2x2' },
  }
  const filesButton = chat.projectId === STANDALONE
  const chatExtras = screenMenu({
    viewOnly,
    project: inChat,
    header: new Set<OpenPlace>([
      filesButton ? 'files' : 'changes',
      ...(hasThreadsButton ? (['threads'] as const) : []),
    ]),
    has: everyAgent(chat).length ? new Set<FilledPlace>([...filled.has, 'agents']) : filled.has,
    started: !!chat.sessionId,
    onHost: !!chat.taskId,
    mayBrowse: store.mayUse(chat.computerId, 'browser'),
    fork: !!forkSourceId,
    ownCheckout: !!live && !live.isolated,
    otherHosts: otherHosts.length > 0,
  }).flatMap(({ group, sections }) =>
    sections.flatMap((actions, part) =>
      actions.map((action) => ({ group: `${group}-${part}`, part, submenu: submenus[group], ...screenRows[action] })),
    ),
  )

  // A chat nobody has written in yet looks like New chat: the greeting, with nothing to browse.
  const emptyChat = isConversation(chat) && body.state === 'empty' && !pending.length
  return (
    <RunCommandProvider chat={chat} enabled={computer?.access !== 'viewer' && shown.terminal}>
      <ConversationScope findWork={findWork}>
        <Screen covered={!contentScreenFocused}>
          <Header
            align="left"
            back
            solid
            title={chat.title}
            kind={threadKind(chat, tr)}
            subtitle={<ThreadSubtitle chat={chat} onThreads={openLed} />}
            onTitlePress={chat.pending ? undefined : () => setInfoOpen(true)}
            right={
              !chat.pending && !emptyChat ? (
                <>
                  {!filesButton ? (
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
                  <HeaderMenu
                    label={isConversation(chat) ? tr('Project actions') : tr('Thread actions')}
                    onPress={() => setActions('menu')}
                    actions={[
                      // The same groups as the sheet: this screen's own, then the thread itself, with Delete last.
                      ...chatExtras.map((extra) => ({
                        label: extra.label,
                        ...(extra.detail ? { detail: extra.detail } : {}),
                        onPress: extra.onPress,
                        icon: extra.symbol,
                        // Open and Continue share one section, each a row that opens its own submenu.
                        section: extra.submenu ? 'submenus' : extra.group,
                        submenu: extra.submenu,
                        part: extra.group,
                      })),
                      ...threadMenu.flatMap((group, index) =>
                        group.map((item) => ({
                          label: item.label,
                          icon: item.symbol,
                          section: `thread-${index}`,
                          ...(item.danger ? { destructive: true } : {}),
                          onPress: item.onPress,
                        })),
                      ),
                    ]}
                  />
                </>
              ) : null
            }
          />
          {filled.reader}
          <OnceOpen open={goalOpen}>
            {() => <ThreadGoal chat={chat} open={goalOpen} onClose={() => setGoalOpen(false)} />}
          </OnceOpen>
          <OnceOpen open={approving}>
            {() => (
              <ApprovalSheet
                chat={chat}
                open={approving}
                onClose={() => setApproving(false)}
                onOpenThread={() => setApproving(false)}
              />
            )}
          </OnceOpen>
          <OnceOpen open={usageOpen}>
            {() => (
              <PlanUsageSheet
                hosts={[chat.computerId]}
                open={usageOpen}
                onClose={() => setUsageOpen(false)}
                chosen={chat.settings ? chosenLogin(chat.settings, !!chat.sessionId) : undefined}
                context={
                  <View style={{ padding: space.m }}>
                    <ContextMeter computerId={chat.computerId} sessionId={chat.sessionId} />
                  </View>
                }
              />
            )}
          </OnceOpen>
          <MessageMenuProvider
            actions={{
              readOnly: viewOnly,
              offline,
              hasSession: !!chat.sessionId,
              inChat: isConversation(chat),
              showQuote: findQuote,
              ...(chat.goal ? { openGoal: () => setGoalOpen(true) } : {}),
              fork: (seq) => void forkFromReply(seq),
              continueElsewhere: confirmContinue,
              beforeRetry: applyStaged,
              // A chat has no branch to fork: its replies start threads in a project instead.
              ...(isConversation(chat) ? { startThread: (text: string) => setStartFrom(text.slice(0, 20_000)) } : {}),
              goTo: (itemId) => {
                const index = pageRows.findIndex((row) => row.id === itemId)
                if (index < 0) return
                pillEvent({ type: 'move' })
                // A row not laid out yet can refuse to be scrolled to.
                try {
                  scroll.current?.scrollToIndex({ index, animated: true, viewPosition: 0 })
                } catch {}
              },
              // Quote: "> line" blocks appended to the draft, as the desktop's Quote does.
              quote: (text) => changeMessage((draft) => withQuote(draft, text)),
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
              // Change a message, as on the desktop: the thread rewinds to before this message (stopping the agent first),
              // the agent's file changes since can be put back, and the message returns to the box to change and send.
              edit: async (seq, text, files) => {
                if (viewerNow() || !chat.sessionId) return
                if (!store.isOnline(chat.computerId)) {
                  Alert.alert(
                    tr('Change this message?'),
                    tr('Reconnect to {0} to change this message.', { 0: computer?.name ?? '' }),
                  )
                  return
                }
                const sessionId = chat.sessionId
                const words = visibleText(text)
                try {
                  await editFromHere({
                    invoke: (method, ...args) =>
                      looseInvoke(latestStore.current.invoke)(chat.computerId, method, ...args),
                    sessionId,
                    seq,
                    stillWritable: () => !viewerNow(),
                    confirm: (revertable) =>
                      new Promise((resolve) =>
                        Alert.alert(
                          tr('Change this message?'),
                          tr(
                            running
                              ? 'The agent stops and the thread goes back to just before this message, which returns to the message box for you to change and send again.'
                              : 'The thread goes back to just before this message, which returns to the message box for you to change and send again.',
                          ),
                          [
                            { text: tr('Cancel'), style: 'cancel', onPress: () => resolve(null) },
                            ...(revertable !== 0
                              ? [
                                  {
                                    text:
                                      revertable === null
                                        ? tr('Change and undo files')
                                        : revertable === 1
                                          ? tr('Change and undo 1 file')
                                          : tr('Change and undo {0} files', { 0: revertable }),
                                    onPress: () => resolve('revert' as const),
                                  },
                                ]
                              : []),
                            { text: tr('Change message'), onPress: () => resolve('keep' as const) },
                          ],
                          { cancelable: true, onDismiss: () => resolve(null) },
                        ),
                      ),
                    rewind: async (work) => {
                      const before = latestStore.current.drafts[chatDraftKey] ?? ''
                      setEditing({ seq, files: [] })
                      // Its files come back in the box with its text, to remove or add to before sending.
                      setRestore((r) => ({ text: words, files, n: (r?.n ?? 0) + 1 }))
                      try {
                        await latestStore.current.rewindThread(chat.id, seq, work)
                      } catch (error) {
                        setEditing(null)
                        // Words changed or sent meanwhile stay the person's.
                        if (latestStore.current.drafts[chatDraftKey] === words)
                          setRestore((r) => ({
                            text: before,
                            ...(files.length ? { files: [] } : {}),
                            n: (r?.n ?? 0) + 1,
                          }))
                        throw error
                      }
                    },
                  })
                } catch (error) {
                  Alert.alert(tr('Change this message?'), error instanceof Error ? error.message : String(error))
                }
              },
              quoteNew: (text) => {
                if (inChat) {
                  quoteInNewChat(latest(), chat.computerId, text.slice(0, 20_000))
                  return router.push({ pathname: '/new-chat', params: { host: chat.computerId } })
                }
                router.push({
                  pathname: '/new',
                  // Named too, since a thread in no project has none to tell its host by.
                  params: { computer: chat.computerId, project: chat.projectId, quote: text.slice(0, 20_000) },
                })
              },
              aside: (text, from) => {
                if (!viewerNow() && chat.sessionId)
                  router.push({
                    pathname: '/chat/[id]/aside',
                    params: { id: chat.id, quote: text.slice(0, 20_000), from },
                  })
              },
            }}
          >
            <OpenThreadViewer.Provider value={openViewer}>
              <SettlingContext.Provider value={settling}>
                <OpenHostPage.Provider value={openHostPage}>
                  <CancelPendingSettings.Provider value={() => setStaged(null)}>
                    <RowGaps.Provider value={gaps}>
                      <ImageGalleryProvider items={listRows.map((row) => row.id)}>
                        <RevealOpened.Provider value={revealOpened}>
                          <HoldRowContext.Provider value={holdOpened}>
                            <PageKeyboardLegendList
                              key={`${chat.id}:${listTry}`}
                              ref={scroll}
                              // The list owns its insets: the thread's header keeps its own height above it, so the list starts
                              // under it with none; the message box, the gap over it and the keyboard are its end, which it keeps
                              // in view itself.
                              contentInsetAdjustmentBehavior="never"
                              automaticallyAdjustsScrollIndicatorInsets={false}
                              scrollIndicatorInsets={{ top: 0, bottom: 0 }}
                              contentInsetEndAdjustment={endInset}
                              webEndInset={webEndInset}
                              keyboardOffset={keyboardSlack}
                              keyboardLiftBehavior="whenAtEnd"
                              // RN 0.81+ drops touches in the inset area, which left the blank room after sending unscrollable.
                              applyWorkaroundForContentInsetHitTestBug
                              // A thread with no rows yet shows its first message while its agent waits to start, or how its conversation is loading.
                              ListEmptyComponent={
                                parked.data ? (
                                  <ParkedConversation
                                    parked={parked.data}
                                    chat={chat}
                                    readOnly={viewer}
                                    onSave={parked.edit}
                                    onRemove={(index) => void parked.unqueue(index)}
                                  />
                                ) : hostStart.data ? (
                                  <StartingBrief start={hostStart.data} chat={chat} onRetry={hostStart.retry} />
                                ) : emptyChat ? (
                                  <ChatStartView />
                                ) : body.over || body.state === 'rows' || body.state === 'start' ? null : (
                                  stated(body.state)
                                )
                              }
                              ListHeaderComponent={
                                <View style={{ gap: space.s, paddingBottom: space.m }}>
                                  {chat.branchNamingFallback ? (
                                    <T size={font.caption} tone="text2">
                                      {t.branchNamingFallback}
                                    </T>
                                  ) : null}
                                  {hiddenTurns > 0 || earlierLeft ? (
                                    <Button
                                      kind="secondary"
                                      size="sm"
                                      title={tr('Show earlier turns')}
                                      busy={readingEarlier}
                                      onPress={() => {
                                        tap()
                                        showEarlier(true)
                                      }}
                                      style={{ alignSelf: 'center' }}
                                    />
                                  ) : null}
                                </View>
                              }
                              data={listRows}
                              // The rows on their way also read these from the screen.
                              extraData={`${rowContext}|${viewOnly || offline}|${queuedEdit.edit?.id ?? ''}|${pendingDate?.id ?? ''}:${pendingDate?.date ?? ''}|${computer?.name ?? ''}|${reach ?? ''}|${lasting}`}
                              viewabilityConfig={contentViewability}
                              onViewableItemsChanged={contentViewabilityChanged}
                              // Earlier turns arrive above what you are reading, and rows above grow as they are measured; neither moves it.
                              maintainVisibleContentPosition
                              // They come by themselves as the reader nears the top; a list only just opened is not read yet.
                              onStartReached={() => {
                                if (away && listReady) showEarlier(false)
                              }}
                              onStartReachedThreshold={1}
                              keyExtractor={rowKey}
                              renderItem={renderRow}
                              // Each kind keeps its own measured size, so unmeasured rows above and below are estimated closely.
                              // A message on its way is measured as the sent message it becomes.
                              // A tool or thought that becomes a group keeps its key; one type for all three keeps it in its place instead of
                              // moving it to another recycled container, which flashed the row as the group formed.
                              getItemType={(item) =>
                                item.kind === 'pending' || item.kind === 'steer'
                                  ? 'user'
                                  : item.kind === 'tool' || item.kind === 'tools' || item.kind === 'thinking'
                                    ? 'work'
                                    : // One event row becoming a run of several stays in its place too.
                                      item.kind === 'updates'
                                      ? 'note'
                                      : item.kind === 'events'
                                        ? item.family === 'started'
                                          ? 'threads'
                                          : 'note'
                                        : item.kind
                              }
                              estimatedItemSize={260}
                              drawDistance={400}
                              alwaysRender={alwaysDrawn}
                              // Lays out the newest rows first, and a chat shorter than the screen sits just above the message box.
                              {...(left && leftAt >= 0
                                ? { initialScrollIndex: { index: leftAt, viewOffset: -left.into } }
                                : { initialScrollAtEnd: true })}
                              alignItemsAtEnd
                              freeze={sendScroll.freeze}
                              // Stuck to the end without motion while the reader is there: a new row, a row
                              // growing (a reply streaming, a turn folding), the status line coming or going below them and a change of
                              // the list's own size each land where they end. It lets go once the reader scrolls up and picks up again
                              // at the end, or within a finger's nudge of it (2% of the view), so a reader a few points short of
                              // the end, where a row's growth or the message box's new size left them, is still followed.
                              // While finding, a running thread does not pull the reader back from the match.
                              maintainScrollAtEnd={finding ? false : sendScroll.follow}
                              maintainScrollAtEndThreshold={FOLLOW_END_THRESHOLD}
                              onReady={() => {
                                if (left && leftAt >= 0) pillEvent({ type: 'move' })
                                setListReady(true)
                              }}
                              ItemSeparatorComponent={RowSeparator}
                              refreshControl={
                                chat?.taskId ? (
                                  // A thread not started yet has no history to wait for: a pull reads its place again without spinning.
                                  <PullRefresh
                                    refreshing={pulling && !parked.data && !hostStart.data}
                                    onRefresh={pullToRefresh}
                                  />
                                ) : undefined
                              }
                              style={{ flex: 1 }}
                              contentContainerStyle={{ padding: space.l }}
                              onScroll={(event) => {
                                const { contentOffset, contentSize, layoutMeasurement, contentInset } =
                                  event.nativeEvent
                                settleReveal()
                                // How far the end is: past the content, the list's own end inset (message box, gap and keyboard).
                                const gap = feedEndGap({
                                  os: Platform.OS,
                                  contentHeight: contentSize.height,
                                  viewportHeight: layoutMeasurement.height,
                                  scrollOffset: contentOffset.y,
                                  contentInsetBottom: contentInset?.bottom,
                                  endInset: endInset.get(),
                                  keyboardInset: keyboard.height ? Math.max(0, keyboard.height - keyboardSlack) : 0,
                                })
                                // The web preview reports no drag, so nothing there could end the hold on the pill.
                                if (Platform.OS === 'web') pillEvent({ type: 'move' })
                                pillEvent({ type: 'scroll', gap })
                                endGap.current = gap
                                viewportHeight.current = layoutMeasurement.height
                              }}
                              scrollEventThrottle={16}
                              onScrollBeginDrag={() => {
                                scrollBusy.set(true)
                                pillEvent({ type: 'move' })
                                // The reader has taken over: nothing moves them back to the match.
                                placement.drag()
                              }}
                              onScrollEndDrag={(event) => {
                                if (event.nativeEvent.velocity?.y) return
                                scrollBusy.set(false)
                                holdReading()
                              }}
                              onMomentumScrollEnd={() => {
                                scrollBusy.set(false)
                                holdReading()
                              }}
                              keyboardDismissMode="on-drag"
                              keyboardShouldPersistTaps="handled"
                              ListFooterComponent={
                                // The running turn's status at its end, as on the desktop: a shimmering label that keeps its height, so
                                // the chat does not move as the agent turns from a step to a reply and back.
                                <View style={{ gap: space.m, paddingTop: space.m, zIndex: 2 }}>
                                  <WorkingLine
                                    inline
                                    clock={{
                                      rows: rowVisibility,
                                      id: clockRow && rowKey(clockRow),
                                      since: clockRow?.running?.since,
                                    }}
                                    callShown={toolCalls === 'hidden'}
                                    steps={
                                      hiddenRow?.kind === 'summary' && (hiddenRow.items.length || hiddenRow.under)
                                        ? {
                                            open: workOpen,
                                            toggle: () => openRows.set(`summary:${workLine}`, !workOpen),
                                          }
                                        : undefined
                                    }
                                    shownSteps={shownSteps}
                                    chat={chat}
                                    // Only a message going out now: one in doubt or waiting for a host says so on its own row.
                                    sending={going.length > 0}
                                    starting={turnStarting}
                                  />
                                </View>
                              }
                            />
                          </HoldRowContext.Provider>
                        </RevealOpened.Provider>
                      </ImageGalleryProvider>
                    </RowGaps.Provider>
                    {/* Covers the transcript while it settles at its end, then fades away; the composer stays above it. */}
                    <OpeningCover
                      visible={body.over}
                      // One just started from New thread takes over from that screen, so nothing fades.
                      fades={!arrival}
                      color={c.window}
                      top={0}
                      bottom={composerHeight}
                    >
                      {stated(body.state === 'error' ? 'error' : 'loading')}
                    </OpeningCover>
                    {finding ? (
                      <ChatFindBar
                        rows={rows}
                        lastSeen={() => pageRows[scroll.current?.getState().end ?? pageRows.length - 1]?.id}
                        top={space.s}
                        onSearch={setSearching}
                        onJump={jumpToMatch}
                        onHeight={(height) => (findBarHeight.current = height)}
                        onClose={() => {
                          setFinding(false)
                          // The highlight belongs to the find; closing it leaves plain text, where the reader is.
                          placement.stop()
                          findQuery.current = ''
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
                            <T tone="text2" style={{ flex: 1 }} accessibilityRole="text">
                              {archivedBy ??
                                (isConversation(chat)
                                  ? tr('This project is archived.')
                                  : tr('This thread is archived.'))}
                            </T>
                            <Button
                              kind="secondary"
                              title={tr('Unarchive')}
                              onPress={() =>
                                void runChatAction(
                                  () => latestStore.current,
                                  chat.id,
                                  { status: 'idle' },
                                  () =>
                                    latestStore.current.invoke(chat.computerId, 'tasks.archive', chat.taskId, false),
                                  `${chat.id}:archive`,
                                ).then((back) => {
                                  if (back) offerRoutines(() => latestStore.current, [chat])
                                })
                              }
                            />
                          </Glass>
                        ) : (
                          <Composer
                            onClearing={onComposerClearing}
                            onSendNext={() => nextWaitingGo.current?.()}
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
                                {inChat ? <ProjectFolderNote chat={chat} /> : null}
                                <ThreadStateStrip
                                  key={`${chat.id}:states`}
                                  chat={chat}
                                  asked={body.state === 'loading' || chat.items.some(isOpenRequest)}
                                  sending={going.length > 0}
                                  viewer={viewer}
                                  parked={parked.data}
                                  follow={setFollowLimitMove}
                                  onMoveOn={setMoveOn}
                                  onContinue={() => {
                                    followSend()
                                    return applyStaged()
                                  }}
                                  onShowGoal={() => setGoalOpen(true)}
                                >
                                  {(goalSaid) => (
                                    <ThreadChips
                                      key={`${chat.computerId}:${chat.taskId}`}
                                      inlineStatus
                                      onShowRequest={showRequest}
                                      openRequests={asks}
                                      // The goal chip opens the goal's own sheet.
                                      onShowGoal={() => {
                                        setGoalOpen(true)
                                        return true
                                      }}
                                      // The goal is a chip in this row, which opens its sheet. A done thread's goal is paused with
                                      // it, and one the strip already speaks of opens from there.
                                      chat={chat.doneAt || goalSaid ? { ...chat, goal: null } : chat}
                                      onEditQueued={offline ? undefined : editQueued}
                                      browserTabs={browserTabs.tabs}
                                      terminal={toolActivity.terminal}
                                      onTool={setTool}
                                      onAside={() =>
                                        router.push({ pathname: '/chat/[id]/aside', params: { id: chat.id } })
                                      }
                                      onTerminal={openTerminal}
                                      onOpenPage={(url) => {
                                        setPageToOpen(url)
                                        // iOS presents the browser only once the sheet has gone.
                                        setTimeout(() => setTool('browser'), 300)
                                      }}
                                    />
                                  )}
                                </ThreadStateStrip>
                              </>
                            }
                            running={running}
                            model={staged?.chatId === chat.id ? staged.model : currentModel}
                            onModel={changeModel}
                            onSend={async (text, mode, attachments, context, files) => {
                              if (queuedEdit.edit) return queuedEdit.submit(text, files)
                              if (editing) return submitEdit(text, mode, attachments, context)
                              // Its agent has not started: the message waits with the brief, shown as queued.
                              if (parked.data) {
                                if (attachBlocked && (attachments?.length || context?.length)) {
                                  showError(attachBlocked)
                                  return false
                                }
                                return (await parked.queue(text, await arrivedIds(attachments), context))
                                  ? undefined
                                  : false
                              }
                              const picked = staged?.chatId === chat.id ? staged.model : undefined
                              if (picked) setStaged(null)
                              // A thread with no session yet keeps its pick on this device; a started one's goes with the
                              // message, which shows at once instead of after the host has changed the model.
                              if (picked && !chat.sessionId)
                                await store.setModel(
                                  chat.id,
                                  picked.provider,
                                  picked.model,
                                  picked.effort,
                                  picked.settings,
                                )
                              // As on the desktop, a sent "/mcp" opens this thread's MCP servers instead of reaching the agent.
                              if (text.trim() === '/mcp' && !attachments?.length) {
                                setMcpOpen(true)
                                return
                              }
                              // "/aside question" (or "/btw") asks beside the chat: the agent keeps working and never sees it.
                              const side = /^\/(?:aside|btw)\s+(\S[\s\S]*)$/.exec(text.trim())
                              if (side && !attachments?.length && chat.sessionId) {
                                // The side chat opens at once and asks it there, continuing the thread's one side chat.
                                handOverAside(chat.id, side[1]!.trim())
                                return router.push({ pathname: '/chat/[id]/aside', params: { id: chat.id } })
                              }
                              const excerpts = readTerminalDraft(latest().drafts, terminalKey)
                              // Comments on the diff go out with this message, as one request to the agent, as on the desktop.
                              if (attachedComments.length) {
                                if (!store.isOnline(chat.computerId)) {
                                  showError(tr('Review comments need the host. Reconnect it to send them.'))
                                  return false
                                }
                                followSend()
                                const sends = commentSends(
                                  attachedComments.map((group) => ({ reviewId: group.review.id, ids: group.ids })),
                                  messageWithTerminal(text, excerpts),
                                  attachments ?? [],
                                  context ?? [],
                                )
                                for (const send of sends)
                                  await store.invoke(
                                    chat.computerId,
                                    'reviews.sendComments',
                                    send.reviewId,
                                    send.ids,
                                    send.note,
                                    send.attachments,
                                    send.context,
                                  )
                                if (excerpts.length) store.setDraft(terminalKey, '[]')
                                rereadReviews()
                                return
                              }
                              followSend()
                              const sent = await store.send(
                                chat.id,
                                messageWithTerminal(text, excerpts),
                                mode,
                                attachments,
                                context,
                                picked,
                              )
                              if (excerpts.length) store.setDraft(terminalKey, '[]')
                              return sent
                            }}
                            extraContent={
                              !!openAnswer ||
                              readTerminalDraft({ [terminalKey]: shown.terminalDraft ?? '' }, terminalKey).length > 0 ||
                              (attachedComments.length > 0 && !editing && !queuedEdit.edit)
                            }
                            header={
                              openAnswer ||
                              attachedComments.length ||
                              readTerminalDraft({ [terminalKey]: shown.terminalDraft ?? '' }, terminalKey).length ? (
                                <>
                                  {openAnswer && chat.sessionId ? (
                                    <OpenAnswerChip
                                      open={openAnswer}
                                      hostId={chat.computerId}
                                      sessionId={chat.sessionId}
                                    />
                                  ) : null}
                                  {!editing && !queuedEdit.edit ? (
                                    <PendingReviewComments
                                      groups={attachedComments}
                                      onOpenChanges={openChanges}
                                      onRemove={() =>
                                        void Promise.all(
                                          attachedComments.map((group) =>
                                            store.invoke(
                                              chat.computerId,
                                              'reviews.select',
                                              group.review.id,
                                              group.ids,
                                              false,
                                            ),
                                          ),
                                        )
                                          .then(rereadReviews)
                                          .catch((error) =>
                                            showError(error instanceof Error ? error.message : String(error)),
                                          )
                                      }
                                    />
                                  ) : null}
                                  {readTerminalDraft({ [terminalKey]: shown.terminalDraft ?? '' }, terminalKey)
                                    .length ? (
                                    <TerminalExcerpts draftKey={terminalKey} />
                                  ) : null}
                                </>
                              ) : undefined
                            }
                            taskId={chat.taskId || undefined}
                            chatId={chat.id}
                            onMcp={() => setMcpOpen(true)}
                            onFindQuote={(quote) => findQuote(quote)}
                            computerId={chat.computerId}
                            attachBlocked={attachBlocked}
                            draftKey={queuedEdit.draftKey}
                            nextMessages={nextMessages}
                            onStop={() => store.stop(chat.id)}
                            stopping={chat.stopping}
                            // The goal is pinned under the header instead of sitting in the message box's tray.
                            goal={null}
                            queue={[
                              ...tray.rows,
                              ...queueing.filter((item) => item.mode !== 'steer').map(outboxAsQueued),
                            ]}
                            queuePaused={chat.queuePaused}
                            queueStopped={chat.queueStopped}
                            queueSteers={chat.queueSteers}
                            onResumeQueue={
                              chat.sessionId
                                ? () =>
                                    void store
                                      .invoke(chat.computerId, 'agent.resumeQueue', chat.sessionId!)
                                      .then(() => store.refresh(chat.computerId))
                                      .catch((error) => showError(error, { again: true }))
                                : undefined
                            }
                            onToggleGoal={() => store.toggleGoal(chat.id)}
                            onClearGoal={() => confirmClearGoal(tr, () => store.clearGoal(chat.id))}
                            isQueuedOnPhone={onPhone}
                            onRemoveQueued={(q) => {
                              if (onPhone(q)) return store.cancelOutbox(q)
                              queuedEdit.drop(q)
                              forgetQueued(queueTray.current, q)
                              store.removeQueued(chat.id, q)
                            }}
                            // One still on its way to the host can only be acted on there once it has arrived.
                            onSendQueuedNow={
                              offline ? undefined : (q) => !onPhone(q) && store.sendQueuedNow(chat.id, q)
                            }
                            onSendAllQueued={
                              offline || !sendAllIds(chat.queue ?? []).length
                                ? undefined
                                : (kind) => store.sendAllQueued(chat.id, kind)
                            }
                            onSteerQueued={offline ? undefined : (q) => !onPhone(q) && store.steerQueued(chat.id, q)}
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
                                    store.reorderQueued(chat.id, order)
                                  }
                            }
                            offline={offline}
                            restore={restore}
                            limited={!!limit && !running}
                            asks={chat.channel?.asks}
                            loginPending={!chat.sessionId}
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
                                      // Tapped again before the host answers, it is still the one request.
                                      if (
                                        latestStore.current.outbox.some(
                                          (sent) => sent.chatId === chat.id && isResumePrompt(sent.text),
                                        )
                                      )
                                        return
                                      followSend()
                                      void store.send(chat.id, RESUME_PROMPT, 'steer')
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
                              offline && (!computer || hostAwayNow(computer))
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
                                  : parked.data
                                    ? tr('Message this thread. It reads it after the first message when it starts.')
                                    : emptyChat
                                      ? tr('Describe the work, or ask a question')
                                      : undefined
                            }
                          />
                        )}
                      </ComposerDock>
                      {/* One centered row floating just above the message box: Next, then Scroll to latest on its right, one
                      height, so neither stacks over the other; the list's end clears the pills (feedEndInset). */}
                      <View
                        pointerEvents="box-none"
                        style={{
                          position: 'absolute',
                          left: space.m,
                          right: space.m,
                          bottom: composerHeight + space.s,
                          flexDirection: 'row',
                          justifyContent: 'center',
                          alignItems: 'center',
                          gap: space.s,
                        }}
                      >
                        {/* Catching up: a quiet pill first in the row, so it never overlaps Next or Scroll to latest. */}
                        <Presence
                          visible={(jump?.chat === id && !!jump.reading) || syncShown || reconnectShown}
                          fade={false}
                          style={{ flexShrink: 1 }}
                        >
                          <SyncLine
                            label={jump?.chat === id && jump.reading ? jumpLoadingText(tr) : undefined}
                            reconnecting={reconnectShown ? (computer?.name ?? '') : undefined}
                          />
                        </Presence>
                        {chat.taskId && !chat.pending ? (
                          <NextWaitingPill
                            host={chat.computerId}
                            taskId={chat.taskId}
                            goRef={nextWaitingGo}
                            showCard={showCard}
                            onShown={setNextShown}
                          />
                        ) : null}
                        <Presence visible={away} fade={false}>
                          <NativePressable
                            accessibilityRole="button"
                            accessibilityLabel={
                              running ? tr('Agent is working. Scroll to latest') : tr('Scroll to latest')
                            }
                            // The send button's size, so the round controls match; the slop keeps the target at 44 points.
                            hitSlop={slopFor(control.floating)}
                            onPress={() => {
                              if (!pillEvent({ type: 'tap' })) return
                              tap()
                              toEnd(glidesToEnd(endGap.current, viewportHeight.current, reducedMotion))
                            }}
                          >
                            {({ pressed }) => (
                              <PressGrow pressed={pressed}>
                                {/* Not interactive glass: its press bulge balloons a button this small over the transcript. */}
                                <Glass
                                  floating
                                  radius={radius.full}
                                  style={{
                                    width: control.floating,
                                    height: control.floating,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  {running ? (
                                    // While the agent works it is a spinner, so a reader scrolled up still sees the turn runs.
                                    <LoadingDots color={c.text} />
                                  ) : (
                                    <ArrowDown size={18} color={c.text} strokeWidth={2.4} />
                                  )}
                                </Glass>
                              </PressGrow>
                            )}
                          </NativePressable>
                        </Presence>
                      </View>
                    </KeyboardLift>
                  </CancelPendingSettings.Provider>
                </OpenHostPage.Provider>
              </SettlingContext.Provider>
            </OpenThreadViewer.Provider>
          </MessageMenuProvider>
          {!chat.pending ? (
            <OnceOpen open={actions !== 'closed'}>
              {() => (
                <ChatActionsSheet
                  chat={chat}
                  extras={chatExtras.map((extra) => ({
                    ...extra,
                    heading: extra.part ? undefined : extra.submenu?.title,
                  }))}
                  onGone={() => goBackOrHome(router)}
                  open={actions === 'menu' || actions === 'rename'}
                  rename={actions === 'rename'}
                  follow={actions === 'follow'}
                  changeModel={actions === 'change-model'}
                  onClose={() => setActions('closed')}
                />
              )}
            </OnceOpen>
          ) : null}
          <OnceOpen open={tool === 'browser'}>
            {() => (
              <BrowserActivity
                key={`browser:${chat.computerId}:${chat.taskId}`}
                chat={chat}
                open={tool === 'browser'}
                onClose={() => {
                  setTool(null)
                  setPageToOpen(null)
                  setTabToShow(null)
                }}
                openUrl={pageToOpen}
                openTabId={tabToShow}
                onOpened={() => setPageToOpen(null)}
              />
            )}
          </OnceOpen>
          <OnceOpen open={tool === 'computer'}>
            {() => (
              <ComputerActivity
                key={`computer:${chat.computerId}:${chat.taskId}`}
                chat={chat}
                open={tool === 'computer'}
                onClose={() => setTool(null)}
              />
            )}
          </OnceOpen>
          <OnceOpen open={tool === 'device'}>
            {() => (
              <ComputerActivity
                key={`device:${chat.computerId}:${chat.taskId}`}
                chat={chat}
                open={tool === 'device'}
                onClose={() => setTool(null)}
                device
                {...(chat.status === 'archived' ? {} : { onAsk: addToMessage })}
              />
            )}
          </OnceOpen>
          <OnceOpen open={startFrom !== null}>
            {() => (
              <StartThreadSheet
                open={startFrom !== null}
                sections={
                  startFrom === null ? [] : repositorySections(projectRepositories(store, chat.computerId, chat.taskId))
                }
                onClose={() => setStartFrom(null)}
                onPick={(projectId) => void startThreadFrom(projectId)}
              />
            )}
          </OnceOpen>
          <OnceOpen open={sheet}>
            {() => (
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
            )}
          </OnceOpen>
          <OnceOpen open={continueHost !== null}>
            {() => <ContinueOnHostSheet chat={chat} targetId={continueHost} onClose={() => setContinueHost(null)} />}
          </OnceOpen>
          {!chat.pending ? (
            <OnceOpen open={infoOpen}>
              {() => (
                <ThreadInfoSheet
                  chat={chat}
                  open={infoOpen}
                  onClose={() => setInfoOpen(false)}
                  host={{ name: hostName, status: hostStatus }}
                  project={projectEntry?.name}
                  identity={identity?.name}
                  branch={branch}
                  worktree={!!live?.isolated}
                  viewOnly={viewOnly}
                  onReview={openChanges}
                  onThreads={openThreads}
                  onList={() => {
                    infoAgain.current = true
                  }}
                  onThread={(taskId, computerId = chat.computerId) =>
                    router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, taskId) } })
                  }
                  onArtifact={(id) =>
                    router.push({ pathname: '/artifact/[computer]/[id]', params: { computer: chat.computerId, id } })
                  }
                  onOrigin={
                    continuedOn && continuedFromThread
                      ? () =>
                          router.push({
                            pathname: '/chat/[id]',
                            params: { id: store.resolveChat(continuedOn, continuedFromThread.taskId) },
                          })
                      : chat.startedFrom?.taskId
                        ? () =>
                            router.push({
                              pathname: '/chat/[id]',
                              params: { id: store.resolveChat(chat.computerId, chat.startedFrom!.taskId!) },
                            })
                        : undefined
                  }
                />
              )}
            </OnceOpen>
          ) : null}
          {sessionId ? (
            <OnceOpen open={mcpOpen}>
              {() => (
                <McpStatusSheet
                  open={mcpOpen}
                  onClose={() => setMcpOpen(false)}
                  computerId={chat.computerId}
                  sessionId={sessionId}
                  readOnly={computer?.access === 'viewer'}
                />
              )}
            </OnceOpen>
          ) : null}
        </Screen>
      </ConversationScope>
    </RunCommandProvider>
  )
}

/**
 * A plain surface over the list while it cannot show its rows, saying what the thread does meanwhile, faded out in place
 * once the rows show.
 */
function OpeningCover({
  visible,
  fades,
  color,
  top,
  bottom,
  children,
}: {
  visible: boolean
  fades: boolean
  color: string
  /** Where the floating header ends and the composer begins, from the window's top and bottom edges. */
  top: number
  bottom: number
  children: ReactNode
}) {
  const window = useWindowDimensions()
  const cover = useRef<ComponentRef<typeof View>>(null)
  // The cover's own top in the window: it is not the screen's, and the cover runs past the bottom edge. What it says does
  // not wait for it (null until measured), so a measurement that never comes cannot leave the cover blank.
  const [offset, setOffset] = useState<number | null>(null)
  const reduced = useReducedMotion()
  const opacity = useSharedValue(visible ? 1 : 0)
  const [mounted, setMounted] = useState(visible)
  const since = useRef(0)
  useLayoutEffect(() => {
    since.current = Date.now()
  }, [])
  const hide = () => setMounted(false)
  // Before the frame is drawn: a cover that comes back starts out see-through from its last fade.
  useLayoutEffect(() => {
    if (visible) {
      opacity.value = 1
      setMounted(true)
      return
    }
    if (!fades || Date.now() - since.current < FADE_AFTER_MS) return hide()
    opacity.value = withTiming(0, { duration: motionMs(EXIT_MS, reduced), easing: ENTER_EASING }, (finished) => {
      if (finished) scheduleOnRN(hide)
    })
    return () => cancelAnimation(opacity)
  }, [visible, fades, reduced, opacity])
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }))
  // From the very render that needs it: added by the effect above, it would be missing for a frame or, busy, for longer.
  if (!mounted && !visible) return null
  return (
    <Reanimated.View
      ref={cover}
      pointerEvents={visible ? 'box-none' : 'none'}
      onLayout={() => cover.current?.measureInWindow((_, y) => setOffset(y))}
      style={[StyleSheet.absoluteFill, { backgroundColor: color }, fade]}
    >
      {/* Centered in what is visible between the floating header and the composer. */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          ...coverMarkBox(top, offset, window.height, bottom),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {children}
      </View>
    </Reanimated.View>
  )
}
