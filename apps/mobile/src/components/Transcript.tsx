import { cardTask } from '../runtime/chatSettings'
import { threadQuestionEnd } from '@ramu/shared/chat/threadQuestions'
import { PLAN_STEPS, planDone } from '@ramu/shared/chat/planSteps'
import {
  cardAgent,
  leadProvider,
  startedView,
  threadModelWords,
  threadNote,
  type ThreadNoteEvent,
} from '@ramu/shared/chat/threadCard'
import { ramuMessageShown } from '@ramu/shared/chat/ramuMessages'
import { inlineMedia } from '@ramu/shared/chat/agentContent'
import { threadsOnEarlierLogin } from '@ramu/shared/chat/bulkModelChange'
import { changedLogin, sameAgentSettings } from '@ramu/shared/chat/settingsChanges'
import { toolOutput } from '@ramu/shared/chat/toolLog'
import { keepsOpen, OpenMemory } from '@ramu/shared/chat/openFolds'
import { openKeysOf } from '../runtime/openFolds'
import {
  REPORT_ASK_LABELS,
  REPORT_GLYPHS,
  REPORT_STATES,
  reportStateLabel,
  reportWash,
  reportAsk,
  reportCommit,
  reportDelivery,
  reportPictures,
  reportPullRequests,
  reportShow,
  reportState,
  reportWords,
  shortReport,
  type ReportLive,
} from '@ramu/shared/chat/threadReport'
import { pullRequestRepo, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { parseToolPicture } from '@ramu/shared/chat/toolPictures'
import { copyText, openLink } from '../runtime/feedback'
import { hasScheme, transcript } from '../runtime/transcript'
import { knownRatio, rememberRatio } from '../runtime/imageRatio'
import { commandLine } from '@ramu/shared/chat/commandLine'
import { ImagePreview } from './ImagePreview'
import { GalleryItem } from './ImageGallery'
import { QuoteSheet } from './QuoteSheet'
import { pullRequestChipLink, quoteLink, shortQuote } from '../runtime/nativeMarkdownSource'
import { openPullRequestLink } from '../runtime/openPullRequest'
import { openThreadLink } from '../runtime/openThreadLink'
import { openLinkMenu, openWebLink, PULL_REQUEST_LINKS_DRAFT, tapPullRequest } from '../runtime/linkMenu'
import { OpenHostPage } from './LinkMenu'
import { ToolLogPreview, ToolLogSheet, type LogTab } from './ToolLog'
import { CommandSheet } from './CommandSheet'
import { MessageSelectionMenuContext, TextMarkContext, nativeMarkdown } from './NativeMarkdown'
import { markSource } from '../runtime/textMark'
import { ContinuedCard } from './ContinueOnHost'
import { CheckoutClashCard } from './CheckoutClashCard'
import { toolActivity } from '@ramu/shared/chat/toolActivity'
import { toolRowWords } from '@ramu/shared/chat/toolSummary'
import { ATTACHMENT_SIZE, attachmentTile } from '../runtime/attachmentPreviews'
import { useAttachmentThumbnail } from './useAttachmentThumbnail'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { GOAL_NOTE_LABELS } from '@ramu/shared/chat/goalHistory'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { thoughtEnding, thoughtLine, thoughtWorkRow } from '@ramu/shared/chat/thoughtLine'
import { toolWorkRow, type WorkRowIcon as WorkRowMark } from '@ramu/shared/chat/workRow'
import { FileIcon } from './FileIcon'
import { OutwardDetail } from './OutwardDetail'
import { isModelFile, ModelTile } from './ModelViewer'
import { translate, type Language } from '@ramu/shared/i18n'
import { queuedCall } from '@ramu/shared/chat/threadStatus'
import { toolVerb } from '@ramu/shared/chat/toolStatus'
import { answerPairs, parseAnswerMessage, questionPreview } from '@ramu/shared/chat/questions'
import { questionOptionRows } from '@ramu/shared/questionOptions'
import { DiffLines } from './DiffLines'
import { changedFile } from '../runtime/diff'
import { Helpers, ReportCard } from './Helpers'
import { InteractiveContent, InteractiveOlderVersion } from './InteractiveContent'
import {
  Fragment,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { ActionSheetIOS, Alert, Image, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import type { AgentQuestion, Attachment } from '@ramu/shared/types'
import { useFocusEffect, useRouter } from 'expo-router'
import {
  Check,
  Copy,
  Ellipsis,
  BellRing,
  GitCommitHorizontal,
  GitFork,
  MessageCircle,
  MessageCircleDashed,
  MessageSquareShare,
  GitPullRequest,
  ChevronRight,
  FileDiff,
  CircleCheck,
  Globe,
  Lightbulb,
  ArrowRightLeft,
  BookOpen,
  FileMinus2,
  FilePenLine,
  Image as ImageIcon,
  Settings2,
  FolderSearch,
  Link2,
  ShieldAlert,
  SquareTerminal,
  X,
  KeyRound,
  Target,
  Play,
  CirclePause,
  CircleAlert,
  AppWindow,
  FolderOpen,
  ArrowUp,
  CornerDownRight,
  MessageCircleQuestion,
  Pencil,
  Quote,
  Minimize2,
  RotateCcw,
  OctagonX,
  CalendarClock,
  Send,
  MousePointerClick,
  MessageSquareReply,
  MessageSquarePlus,
  SquarePen,
  FileText,
  Plug,
  Monitor,
  Smartphone,
  Rocket,
  FolderPlus,
  Server,
  Folder,
  GitBranch,
  Sparkles,
  ShieldCheck,
  ListChecks,
  FolderGit2,
  type LucideIcon,
  Archive,
  Square,
  Undo2,
} from '../icons'
import { TRANSLATED_FACTS, type ApprovalIcon } from '@ramu/shared/approvalCard'
import {
  approvalOutcome,
  resolvedApprovalDetail,
  type ResolvedApprovalInput,
} from '@ramu/shared/chat/resolvedApprovals'
import { elicitationAnswers, elicitationOutcome, secretFields, secretOutcome } from '@ramu/shared/chat/resolvedRequests'
import type { ApprovalFact } from '@ramu/shared/types'
import { FactChip, RequestCard, RequestCode, RequestDetails } from './RequestCard'
import { ResolvedBox, ResolvedPart, ResolvedRow } from './ResolvedRow'
import { pickFolder } from '../runtime/folderPick'
import { TEXT_SCALE, control, font, radius, space, useTheme } from '../theme'
import { phoneProse } from '../runtime/prose'
import { useSay } from '../i18n'
import { ReviewChanges } from './ReviewChanges'
import { CreatePullRequest } from './CreatePullRequest'
import { agentErrorView } from '@ramu/shared/chat/agentErrorView'
import { reportsHere } from '@ramu/shared/workspace/followTargets'
import { collapseReports, earlierReportLines, reportsHeadline } from '@ramu/shared/chat/threadReports'
import {
  REQUEST_SECTION_LABELS,
  requestHeadline,
  requestProgress,
  requestSections,
} from '@ramu/shared/chat/requestReport'
import { knownToolFailure } from '@ramu/shared/chat/toolFailure'
import { settledGroupRow, toolMark } from '../runtime/toolGroupLine'
import { earlierWorkRow } from '@ramu/shared/chat/earlierWork'
import { LoadingLine } from './LoadingLine'
import { endedOnError, reportAnswered } from '../runtime/turns'
import { sameRowChat } from '../runtime/rowRedraw'
import { limitWaitOf } from '../runtime/limitTray'
import { showError } from '../runtime/toast'
import { TurnDiff } from './TurnDiff'
import {
  STOP_STARTED_MAX,
  anyStoppable,
  followsStarted,
  openStartedIds,
  reportsBack,
  startedLive,
} from '../runtime/startedThreads'
import { useAccountLabel } from '../runtime/accountNames'
import {
  providerNames,
  type Chat,
  type NoteIcon,
  type TranscriptItem,
  type TranscriptToolApproval,
} from '../runtime/types'
import { useAppLanguage, useLatestStore, useStore, useStoreValue } from '../runtime/store'
import { Markdown, MarkdownThumbnail, ReferenceBadge, ReferenceContext } from './Markdown'
import { draftChip } from '@ramu/shared/chat/referenceChip'
import { formatChatDate } from '@ramu/shared/chat/chatDates'
import { hasSentContext, sentContext, type SentReviewComment } from '@ramu/shared/chat/sentContext'
import { terminalAttachmentLabel } from '@ramu/shared/chat/terminalContext'
import { elementAttachmentLabel } from '@ramu/shared/chat/elementContext'
import { composerDraft, type DraftChip } from '@ramu/shared/chat/composerDraft'
import { fileLinkChecksFor, useOpenFile } from '../runtime/openFile'
import {
  Button,
  Card,
  Chip,
  ClampedText,
  IconButton,
  SHEET_SETTLE_MS,
  Sheet,
  SheetScrollView,
  T,
  TextField,
  tap,
  type Icon,
} from './ui'
import { TouchRow } from './TouchRow'
import type { ElicitationField } from '@ramu/shared/types'
import { ActivityText, Arrive, Collapse, Disclosure } from './Motion'
import { StatusGlyph } from './StatusGlyph'
import {
  CardAction,
  CardActions,
  ThreadDetails,
  CardBody,
  CardFold,
  CardHeader,
  CardLine,
  IncomingCard,
  TranscriptCard,
  cardTone,
  isLongMessage,
} from './TranscriptCard'
import { messageSender, senderLabel } from '@ramu/shared/chat/messageSender'
import { Glow } from './Glow'
import { InteractiveVisibility } from './InteractiveVisibility'
import type { RowVisibility } from '../runtime/rowVisibility'
import { ProviderIcon } from './Logos'
import { ThemeProposal } from './ThemeProposal'
import { Option } from './ChoiceOption'
import { InlineUiCard } from './InlineUiCard'
import { SheetGroup, SheetOption } from './SheetOptions'
import {
  hasMoreMessageActions,
  messageActionEntries,
  type MessageActionContext,
  type MessageActionKind,
} from '../runtime/messageActions'

/** The icon for each mark a row of work can wear (see `workRowIcon`): the same icons the desktop draws. */
const workIcons: Record<Exclude<WorkRowMark, 'ramu'>, Icon> = {
  read: BookOpen,
  edit: FilePenLine,
  delete: FileMinus2,
  move: ArrowRightLeft,
  search: FolderSearch,
  execute: SquareTerminal,
  think: Lightbulb,
  fetch: Link2,
  switch_mode: Settings2,
  other: Plug,
  image: ImageIcon,
}

/** The mark of a row of work: its tool's kind, or Ramu's own. A failed call only tints it, and says so. */
function WorkRowIcon({ icon, color, failedLabel }: { icon: WorkRowMark; color: string; failedLabel?: string }) {
  const { c } = useTheme()
  const tint = failedLabel ? c.bad : color
  const I = icon === 'ramu' ? null : workIcons[icon]
  const mark = I ? <I size={14} color={tint} strokeWidth={1.8} /> : <RamuGlyph size={14} color={tint} />
  if (!failedLabel) return mark
  return (
    <View accessible accessibilityLabel={failedLabel} style={{ opacity: 0.6 }}>
      {mark}
    </View>
  )
}

import { messagePreview } from '@ramu/shared/chat/messagePreview'
import { RamuGlyph } from './AnimatedMark'
import { PullRequestWritesCard } from './PullRequestWritesCard'
import { SettingsChangeCard } from './SettingsChangeCard'
import { ToolSuggestionCard } from './ToolSuggestionCard'
import { AttachmentTextSheet } from './AttachmentTextSheet'
import { mediaKind } from '@ramu/shared/mediaFile'
import AttachmentMedia from './AttachmentMedia'
import { RecordingCard } from './Recording'
import { playableMedia } from '@ramu/shared/playableMedia'
import { MemoryTurnLine } from './MemoryTurnLine'
import { LearningTurnLine } from './LearningReviews'
import { SplitCard } from './SplitCard'
import { BulkModelSheet, type BulkModelSheetTarget } from './BulkModelSheet'
import { RoutineCard } from './RoutineCard'
import { ActionPlaceButton, actionAnswerLabel, OpenThreadViewer } from './ActionPlaceButton'
import { useOpenThread } from './paneContext'
import { afterDismissals, whenUncovered } from '../runtime/presentation'
import { SmoothImage } from './SmoothImage'

/** Drops the model change waiting for the next send; set by the chat screen that holds it. */
export const CancelPendingSettings = createContext<() => void>(() => {})

/**
 * Moves a running command to the background so the agent carries on (Claude only, while the turn is live); absent
 * where it can't, so rows don't offer it.
 */
const BackgroundTool = createContext<((toolUseId: string) => Promise<void>) | undefined>(undefined)

/**
 * Which rows of each chat the reader opened or closed, for as long as the app runs. A row leaves the list once it
 * scrolls far enough away, and a call becomes a group when the next one joins it, so state kept in the row alone was
 * lost and the row closed again.
 */
const openRowsByChat = new Map<string, OpenMemory>()
const OpenRows = createContext<OpenMemory | null>(null)

/** The disclosures open in a chat, which the chat screen folds and opens as its turns move on and Find leads in. */
export function openRowsOf(chatId: string) {
  let rows = openRowsByChat.get(chatId)
  if (!rows) openRowsByChat.set(chatId, (rows = new OpenMemory()))
  return rows
}

const silent = () => () => {}

function useRememberedOpen(key: string): [boolean, (open: boolean | ((open: boolean) => boolean)) => void] {
  const memory = useContext(OpenRows)
  const [local, setLocal] = useState(false)
  const read = () => memory?.get(key)
  const remembered = useSyncExternalStore(memory ? memory.subscribe : silent, read, read)
  const setOpen = useCallback(
    (next: boolean | ((open: boolean) => boolean)) => {
      if (!memory) return setLocal(next)
      memory.set(key, typeof next === 'function' ? next(memory.get(key) ?? false) : next)
    },
    [key, memory],
  )
  return [memory ? (remembered ?? false) : local, setOpen]
}

/** Whether a fold Ramu closes by itself stays open for something the person opened inside it (see `keepsOpen`). */
function useKeptOpen(own: string, inside: readonly string[]) {
  const memory = useContext(OpenRows)
  const kept = () => keepsOpen(memory, own, inside)
  return useSyncExternalStore(memory ? memory.subscribe : silent, kept, kept)
}

const NO_KEYS: readonly string[] = []

/** Gives every badge in a chat the chat's file opener. */
export function ChatReferences({ chat, children }: { chat: Chat; children: ReactNode }) {
  const files = useOpenFile(chat)
  const latestStore = useLatestStore()
  const router = useRouter()
  // The actions read the latest store and opener when called. Their identity changes only with the chat they act on,
  // so a store update does not redraw every link and badge in every mounted message.
  const latest = useRef(files)
  latest.current = files
  const { computerId, taskId } = chat
  const linkChecks = useMemo(
    () => (taskId ? fileLinkChecksFor(latestStore, computerId, taskId) : undefined),
    [computerId, taskId, latestStore],
  )
  // Files change while the thread is away; what a reply names is checked again as it is drawn on the next visit.
  useEffect(() => () => linkChecks?.invalidate(), [linkChecks])
  const openHostPage = useContext(OpenHostPage)
  const viewOnly = useStoreValue(
    (store) => store.computers.find((computer) => computer.id === computerId)?.access === 'viewer',
  )
  // The thread's browser is the host's: only where a chat screen can show it, and for someone who may drive it.
  const openInRamuBrowser = taskId && !viewOnly ? (openHostPage ?? undefined) : undefined
  const actions = useMemo(() => {
    // Ramu's own view when the host lists the pull request, as the Pull requests page opens it; the service otherwise.
    const openPullRequest = (url: string) => openPullRequestLink(latestStore(), router, computerId, url)
    // A tap follows the phone's setting; the long-press menu's Open in Ramu does not.
    const tappedPullRequest = (url: string) =>
      tapPullRequest(latestStore().drafts[PULL_REQUEST_LINKS_DRAFT], url, openPullRequest, (web) => void openLink(web))
    return {
      linkChecks,
      image: async (href: string) => {
        const store = latestStore()
        // A picture a tool returned, left out of the thread until its row is opened.
        const picture = parseToolPicture(href)
        if (picture) {
          const image = await store.invoke(computerId, 'agent.picture', picture)
          return (image && inlineMedia(image.mimeType, image.data, 'image')) ?? null
        }
        if (!taskId) return null
        const file = await store.invoke(computerId, 'files.resolveLink', taskId, href)
        return file ? (await store.invoke(computerId, 'files.media', taskId, file.repoId, file.path)).url : null
      },
      toolText: async (reference: string) => {
        const part = parseToolPicture(reference)
        return part ? latestStore().invoke(computerId, 'agent.toolText', part) : null
      },
      openFile: (href: string) => void latest.current.openLink(href),
      openUrl: (url: string) => openWebLink(url, { openPullRequest: tappedPullRequest }, (web) => void openLink(web)),
      linkMenu: (url: string) => openLinkMenu(url, { openPullRequest, openInRamuBrowser }),
      openThread: (threadId: string) =>
        openThreadLink(latestStore, router, computerId, threadId, (text) => translate(latestStore().language, text)),
      openPullRequest: tappedPullRequest,
      openSkill: (name: string) => {
        if (!taskId) return
        const store = latestStore()
        const files = latest.current
        const say = (text: string) => translate(store.language, text)
        void store.invoke(computerId, 'skills.list', taskId).then(
          (skills) => {
            const skill = skills.find((entry) => entry.name === name.replace(/^[$/]/, ''))
            if (!skill) return
            Alert.alert(skill.name, [skill.description, skill.path].filter(Boolean).join('\n\n'), [
              { text: say('Open'), onPress: () => void files.openLink(skill.path) },
              { text: say('Close'), style: 'cancel' },
            ])
          },
          () => {},
        )
      },
    }
  }, [computerId, taskId, latestStore, linkChecks, router, openInRamuBrowser])
  const openRows = openRowsOf(chat.id)
  const { sessionId } = chat
  const movable = chat.provider === 'claude-code' && chat.status === 'running' && !!sessionId && !viewOnly
  const background = useMemo(
    () =>
      movable
        ? (toolUseId: string) =>
            latestStore()
              .invoke(computerId, 'agent.backgroundTool', sessionId!, toolUseId)
              .then(() => {})
              .catch((error) => showError(error instanceof Error ? error.message : String(error)))
        : undefined,
    [movable, computerId, sessionId, latestStore],
  )
  return (
    <ReferenceContext.Provider value={actions}>
      <BackgroundTool.Provider value={background}>
        <OpenRows.Provider value={openRows}>{children}</OpenRows.Provider>
      </BackgroundTool.Provider>
    </ReferenceContext.Provider>
  )
}

interface MessageSheetTarget {
  /** When it was sent. The turn's group time sits above the messages; this one's own time is told here. */
  at?: number
  text: string
  from: 'user' | 'assistant'
  seq?: number
  files?: Attachment[]
  via?: string
}

/** What a message's More sheet or long-press menu can do, matching the desktop's message actions. */
interface MessageMenuActions {
  readOnly?: boolean
  offline?: boolean
  hasSession?: boolean
  inChat?: boolean
  quote(text: string): void
  quoteNew(text: string): void
  edit(seq: number, text: string, files: Attachment[]): void
  undo(seq: number): void
  aside(text: string, from: 'user' | 'assistant'): void
  /** Fork from here: a new thread from the reply at this event number. */
  fork?(seq: number): void
  /** Start a thread from this, in a chat: the reply becomes a thread's brief in a project the person picks. */
  startThread?(text: string): void
  /** Opens the bottom sheet of actions for a message. */
  openActions?(target: MessageSheetTarget): void
  /** Scrolls the chat to a row, such as a document's newest version. */
  goTo(itemId: string): void
  /** Leads a quote back to where it was said, before the row that quotes it. */
  showQuote(quote: string, before?: string): void
  /** Opens the thread's goal tray from a goal row. */
  openGoal?(): void
}
const MessageMenu = createContext<MessageMenuActions | null>(null)

function menuActionContext(menu: MessageMenuActions | null): MessageActionContext | null {
  if (!menu) return null
  return {
    readOnly: menu.readOnly,
    offline: menu.offline,
    hasSession: menu.hasSession,
    inChat: menu.inChat,
    canFork: !!menu.fork,
    canStartThread: !!menu.startThread,
  }
}

const MESSAGE_ACTION_ICONS: Record<MessageActionKind, Icon> = {
  copy: Copy,
  quote: Quote,
  aside: MessageCircleDashed,
  'quote-new': SquarePen,
  'start-thread': MessageSquarePlus,
  fork: GitBranch,
  edit: Pencil,
  undo: Undo2,
}

function MessageActionSheet({
  target,
  menu,
  onClose,
}: {
  target: MessageSheetTarget | null
  menu: MessageMenuActions
  onClose: () => void
}) {
  const say = useSay()
  const latestMenu = useRef(menu)
  latestMenu.current = menu
  const entries = target ? messageActionEntries(target, menuActionContext(menu)) : []
  const run = (kind: MessageActionKind) => {
    if (!target) return
    const execute = () => {
      const current = latestMenu.current
      if (kind === 'copy') void copyText(target.text)
      else if (kind === 'quote') !current.readOnly && current.quote(target.text)
      else if (kind === 'aside') !current.readOnly && current.aside(target.text, target.from)
      else if (kind === 'quote-new') current.quoteNew(target.text)
      else if (kind === 'start-thread') !current.readOnly && current.startThread?.(target.text)
      else if (kind === 'fork') target.seq !== undefined && !current.readOnly && current.fork?.(target.seq)
      else if (kind === 'edit')
        target.seq !== undefined && !current.readOnly && current.edit(target.seq, target.text, target.files ?? [])
      else if (kind === 'undo') target.seq !== undefined && !current.readOnly && current.undo(target.seq)
    }
    const entry = entries.find((item) => item.kind === kind)
    onClose()
    if (entry?.afterDismiss) afterDismissals(execute)
    else execute()
  }
  return (
    <Sheet open={!!target} onClose={onClose} title={say('Message actions')}>
      <SheetScrollView>
        {target?.at ? <MessageSentAt at={target.at} /> : null}
        <SheetGroup>
          {entries.map((entry) => (
            <SheetOption
              key={entry.kind}
              icon={MESSAGE_ACTION_ICONS[entry.kind]}
              title={say(entry.label)}
              onPress={() => run(entry.kind)}
            />
          ))}
        </SheetGroup>
      </SheetScrollView>
    </Sheet>
  )
}

/**
 * Gives every message what it can do. The chat passes its actions anew on each render; the messages get the same ones
 * until they may no longer change the thread, so a render of the chat does not draw every message again.
 */
export function MessageMenuProvider({ actions, children }: { actions: MessageMenuActions; children: ReactNode }) {
  const latest = useRef(actions)
  latest.current = actions
  const { readOnly, offline, hasSession, inChat } = actions
  const startsThreads = !!actions.startThread
  const opensGoal = !!actions.openGoal
  const [sheetTarget, setSheetTarget] = useState<MessageSheetTarget | null>(null)
  const menu = useMemo<MessageMenuActions>(
    () => ({
      readOnly,
      offline,
      hasSession,
      inChat,
      quote: (text) => latest.current.quote(text),
      quoteNew: (text) => latest.current.quoteNew(text),
      edit: (seq, text, files) => latest.current.edit(seq, text, files),
      undo: (seq) => latest.current.undo(seq),
      aside: (text, from) => latest.current.aside(text, from),
      fork: (seq) => latest.current.fork?.(seq),
      startThread: startsThreads ? (text) => latest.current.startThread?.(text) : undefined,
      openActions: (target) => {
        if (target.text.trim()) setSheetTarget(target)
      },
      goTo: (itemId) => latest.current.goTo(itemId),
      showQuote: (quote, before) => latest.current.showQuote(quote, before),
      openGoal: opensGoal ? () => latest.current.openGoal?.() : undefined,
    }),
    [readOnly, offline, hasSession, inChat, startsThreads, opensGoal],
  )
  return (
    <MessageMenu.Provider value={menu}>
      {children}
      <MessageActionSheet target={sheetTarget} menu={menu} onClose={() => setSheetTarget(null)} />
    </MessageMenu.Provider>
  )
}

/** When a message was sent, at the top of its menu: the one place a single message's time is shown. */
function MessageSentAt({ at }: { at: number }) {
  const language = useAppLanguage()
  return (
    <T
      size={font.caption}
      tone="text2"
      style={{ textAlign: 'center', paddingBottom: space.s, fontVariant: ['tabular-nums'] }}
    >
      {formatChatDate(at, Date.now(), language)}
    </T>
  )
}

/**
 * Selecting a message's text uses the system's own selection in the native Markdown view, with Quote, New thread, Ask
 * aside and More beside Copy, as on the desktop. "More" offers the whole message's actions. Where there is no native view
 * (the web build), a long press opens those actions instead.
 */
export function MessageActions({
  at,
  text,
  from,
  seq,
  files,
  via,
  children,
}: {
  at?: number
  text: string
  from: 'user' | 'assistant'
  seq?: number
  files?: Attachment[]
  via?: string
  children: ReactNode
}) {
  const menu = useContext(MessageMenu)
  const say = useSay()
  const latestMenu = useRef(menu)
  latestMenu.current = menu
  const openRef = useRef<() => void>(() => {})
  const canAsk = !!menu && !menu.readOnly
  // The same menu while what it offers is, so a message's native text is not given new menu items on every render.
  const selection = useMemo(
    () => ({
      quote: (picked: string) => latestMenu.current?.quote(picked),
      quoteNew: (picked: string) => latestMenu.current?.quoteNew(picked),
      aside: canAsk ? (picked: string) => latestMenu.current?.aside(picked, from) : undefined,
      more: () => openRef.current(),
    }),
    [canAsk, from],
  )
  const open = () => {
    if (!text.trim()) return
    if (latestMenu.current?.openActions) {
      latestMenu.current.openActions({ at, text, from, seq, files, via })
      return
    }
    const actions: [string, () => void][] = [[say('Copy'), () => void copyText(text)]]
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [...actions.map((a) => a[0]), say('Cancel')], cancelButtonIndex: actions.length },
        (index) => actions[index]?.[1](),
      )
    else
      Alert.alert(say('Message'), undefined, [
        ...actions.map(([label, run]) => ({ text: label, onPress: run })),
        { text: say('Cancel'), style: 'cancel' as const },
      ])
  }
  openRef.current = open
  if (!nativeMarkdown)
    return (
      <Pressable onLongPress={open} delayLongPress={350} accessibilityHint={say('Long-press for message actions')}>
        {children}
      </Pressable>
    )
  return <MessageSelectionMenuContext.Provider value={selection}>{children}</MessageSelectionMenuContext.Provider>
}

/** An image in the chat: fits the column, keeps its aspect ratio, and opens large when tapped. */
function ImageBlock({ uri: source, alt, size }: { uri: string; alt?: string; size?: number }) {
  const { c } = useTheme()
  const [ratio, setRatio] = useState(() => knownRatio(source))
  // Anything with a scheme draws as it is: inline data, a web address, and this phone's own copy of a picture (file:,
  // content:, ph:). Only a bare path is a file on the host, fetched through it as the desktop does.
  const direct = hasScheme(source)
  const references = useContext(ReferenceContext)
  const [resolved, setResolved] = useState<{ source: string; uri: string | null } | null>(null)
  useEffect(() => {
    if (direct) return
    let active = true
    void (references.image?.(source) ?? Promise.resolve(null)).then(
      (uri) => active && setResolved({ source, uri }),
      () => active && setResolved({ source, uri: null }),
    )
    return () => {
      active = false
    }
  }, [direct, source, references])
  const uri = direct ? source : resolved?.source === source ? resolved.uri : undefined
  useEffect(() => {
    if (!uri) return
    Image.getSize(
      uri,
      (w, h) => {
        const measured = rememberRatio(source, w, h)
        if (measured) setRatio(measured)
      },
      () => {},
    )
  }, [uri, source])
  const frame = size
    ? { width: size, height: size, borderRadius: radius.s, backgroundColor: c.fill }
    : { width: '100%' as const, maxWidth: 360, aspectRatio: ratio, borderRadius: radius.m, backgroundColor: c.fill }
  // Loading from the host, or a file it could not give: the space it will take, then its name.
  if (!uri)
    return (
      <View style={[frame, { alignItems: 'center', justifyContent: 'center', padding: space.s }]}>
        {uri === null && alt ? (
          <T size={font.caption} tone="text2" numberOfLines={2}>
            {alt}
          </T>
        ) : null}
      </View>
    )
  return (
    <ImagePreview uri={uri} alt={alt}>
      <SmoothImage
        uri={uri}
        fit="cover"
        style={
          size
            ? { width: size, height: size, borderRadius: radius.s, backgroundColor: c.fill }
            : { width: '100%', maxWidth: 360, aspectRatio: ratio, borderRadius: radius.m, backgroundColor: c.fill }
        }
      />
    </ImagePreview>
  )
}

/** A file you attached: images show as thumbnails (fetched from the computer), other files as a chip. */
function AttachmentTile({ file, computerId }: { file: Attachment; computerId: string }) {
  const { c } = useTheme()
  const say = useSay()
  const [reading, setReading] = useState(false)
  const { image, uri, failed } = useAttachmentThumbnail(file, computerId)
  const tile = attachmentTile(image, uri, failed)
  if (tile === 'picture') return <ImageBlock uri={uri!} alt={file.name} size={ATTACHMENT_SIZE} />
  // The frame the thumbnail will fill, so the conversation does not move when it arrives from the host.
  if (tile === 'loading')
    return (
      <View
        accessibilityLabel={file.name}
        style={{ width: ATTACHMENT_SIZE, height: ATTACHMENT_SIZE, borderRadius: radius.s, backgroundColor: c.fill }}
      />
    )
  if (playableMedia(file.mimeType) || mediaKind(file.name, file.mimeType) === 'pdf')
    return <AttachmentMedia file={file} computerId={computerId} />
  if (isModelFile(file)) return <ModelTile file={file} computerId={computerId} />
  // Any other file opens its text, as the desktop's preview does.
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={file.name}
        accessibilityHint={say('Opens the file')}
        onPress={() => {
          setReading(true)
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
          height: 26,
          paddingHorizontal: 8,
          borderRadius: radius.s,
          backgroundColor: c.fill,
          opacity: pressed ? 0.6 : 1,
          maxWidth: 220,
        })}
      >
        <FileIcon path={file.name} size={14} />
        <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {file.name}
        </T>
      </Pressable>
      <AttachmentTextSheet computerId={computerId} file={reading ? file : null} onClose={() => setReading(false)} />
    </>
  )
}

/** What the chat screen knows about an item's place in the conversation. */
export interface ItemMeta {
  /** A centred "Today 6:13 PM" above this message: the first one, a new day, or after a pause (the desktop's rule). */
  date?: string
  /** The last answer of its turn: shows its time and a copy button underneath. */
  footer?: boolean
  /** The reply is still arriving, so its cut-off last line is completed for display and each new block fades in. */
  streaming?: boolean
  /** The reply began while this chat was open, so its first block fades in too. */
  fresh?: boolean
  /** The person's message is still held on the phone, so its bubble is drawn as waiting. */
  waiting?: boolean
  /**
   * What sits under the person's message while it is on its way (a steer, or one still on the phone) in place of its
   * time and Copy. The bubble above it is the same view in every state, so the host's copy taking its place redraws
   * nothing but this one fixed-height line.
   */
  userFooter?: ReactNode
}

interface RowProps {
  item: TranscriptItem
  chat: Chat
  date?: string
  footer?: boolean
  streaming: boolean
  fresh: boolean
  waiting?: boolean
  userFooter?: ReactNode
  visibility: RowVisibility
  /** Set when a quote's Show in conversation or a find led here: the row lights up once per value. */
  found?: number
  /** The words that led here. A message highlights them in place; the whole row lights up only when it cannot. */
  mark?: readonly string[]
}

/**
 * A chat list row. It re-renders only when its own row, its place in the thread or what rows read from the chat
 * changes, so streaming into the last row or a status tick does not redraw the rest of a long thread.
 */
export const TranscriptListRow = memo(function TranscriptListRow({
  item,
  chat,
  date,
  footer,
  streaming,
  fresh,
  waiting,
  userFooter,
  visibility,
  found,
  mark,
}: RowProps) {
  const visible = useSyncExternalStore(visibility.subscribe, () => visibility.has(item.id))
  const meta = useMemo(
    () => ({ date, footer, streaming, fresh, waiting, userFooter }),
    [date, footer, streaming, fresh, waiting, userFooter],
  )
  const inText = useMemo(() => {
    if (!mark?.length || !nativeMarkdown) return false
    // A report opens folded, so words inside it would not show; it lights up whole instead.
    const text = item.kind === 'user' || item.kind === 'text' ? item.text : null
    return text !== null && markSource(text, mark) !== null
  }, [item, mark])
  return (
    <Arrive animate={fresh}>
      <InteractiveVisibility.Provider value={visible}>
        <TextMarkContext.Provider value={inText ? mark! : null}>
          <Glow pulse={inText ? null : (found ?? null)} delay={350}>
            <TranscriptItemView item={item} chat={chat} meta={meta} />
          </Glow>
        </TextMarkContext.Provider>
      </InteractiveVisibility.Provider>
    </Arrive>
  )
}, sameRow)

function sameRow(previous: RowProps, next: RowProps): boolean {
  return (
    previous.item === next.item &&
    previous.date === next.date &&
    previous.footer === next.footer &&
    previous.streaming === next.streaming &&
    previous.fresh === next.fresh &&
    previous.waiting === next.waiting &&
    previous.userFooter === next.userFooter &&
    previous.visibility === next.visibility &&
    previous.found === next.found &&
    previous.mark === next.mark &&
    sameRowChat(previous.chat, next.chat, next.item.kind)
  )
}

/** The day label above a turn, and above a message on its way that will start one. */
export function ChatDateLabel({ date }: { date: string }) {
  return (
    <T
      size={font.caption}
      tone="text2"
      style={{ textAlign: 'center', marginBottom: space.l, fontVariant: ['tabular-nums'] }}
      accessibilityRole="header"
    >
      {date}
    </T>
  )
}

export function TranscriptItemView({ item, chat, meta }: { item: TranscriptItem; chat: Chat; meta?: ItemMeta }) {
  return (
    <ChatReferences chat={chat}>
      {meta?.date ? <ChatDateLabel date={meta.date} /> : null}
      <GalleryItem.Provider value={item.id}>
        <TranscriptBlock item={item} chat={chat} meta={meta} />
      </GalleryItem.Provider>
    </ChatReferences>
  )
}

/** The row under a message: Copy and More (⋯) (or Edit for outbox); one height in every state. Its time is told by the message's menu, under the turn's group time. */
export const MessageFooter = memo(function MessageFooter({
  text,
  copyLabel,
  end = false,
  status,
  onEdit,
  onMore,
}: {
  text: string
  copyLabel: string
  /** Lined up at the right, under the person's own bubble. */
  end?: boolean
  /**
   * Said in place of the time and buttons while the message is still on its way ("Sending…", a steer's actions). It
   * keeps to one line, so the row keeps its height when the time and buttons take its place.
   */
  status?: ReactNode
  onEdit?: () => void
  onMore?: () => void
}) {
  const say = useSay()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: end ? 'flex-end' : 'flex-start',
        gap: space.xs,
        marginTop: space.xs,
        minHeight: 28,
      }}
    >
      {typeof status === 'string' ? (
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {status}
        </T>
      ) : status ? (
        status
      ) : (
        <>
          <IconButton
            icon={copied ? Check : Copy}
            tone={copied ? 'ok' : 'text2'}
            label={copied ? say('Copied') : copyLabel}
            size={28}
            onPress={() => {
              void Clipboard.setStringAsync(text).then(() => setCopied(true))
            }}
          />
          {onEdit ? (
            <IconButton
              icon={Pencil}
              label={say('Change message')}
              size={28}
              onPress={() => {
                onEdit()
              }}
            />
          ) : null}
          {onMore ? (
            <IconButton icon={Ellipsis} tone="text2" label={say('More actions')} size={28} onPress={onMore} />
          ) : null}
        </>
      )}
    </View>
  )
})

/** Under a turn's last answer: Copy and More (⋯). */
function ReplyFooter({ at, text, seq }: { at?: number; text: string; seq?: number }) {
  const say = useSay()
  const menu = useContext(MessageMenu)
  const showMore = !!menu && hasMoreMessageActions({ text, from: 'assistant', seq }, menuActionContext(menu))
  return (
    <MessageFooter
      text={text}
      copyLabel={say('Copy reply')}
      onMore={showMore ? () => menu.openActions?.({ at, text, from: 'assistant', seq }) : undefined}
    />
  )
}

/** The person's own message: Copy and More (⋯) with Change message and the rest. */
function UserFooter({
  at,
  text,
  seq,
  files,
  via,
}: {
  at?: number
  text: string
  seq?: number
  files?: Attachment[]
  via?: string
}) {
  const say = useSay()
  const menu = useContext(MessageMenu)
  const showMore = !!menu && hasMoreMessageActions({ text, from: 'user', seq, via }, menuActionContext(menu))
  return (
    <MessageFooter
      end
      text={text}
      copyLabel={say('Copy message')}
      onMore={showMore ? () => menu.openActions?.({ at, text, from: 'user', seq, files, via }) : undefined}
    />
  )
}

const RESUME_PROMPT = '\n\n<ramu-context>\nContinue where you left off.\n</ramu-context>'

/** "×3" after a notice shown once for a run of the same one; nothing for a single occurrence. */
function RepeatCount({ count }: { count: number | undefined }) {
  const say = useSay()
  if (!count || count < 2) return null
  return (
    <T
      size={font.caption}
      tone="text2"
      accessibilityLabel={say('Happened {0} times in a row', { 0: count })}
      style={{ fontVariant: ['tabular-nums'] }}
    >
      {say('×{0}', { 0: count })}
    </T>
  )
}

/** An error in the thread, in the same words as the desktop: what happened, then the provider's message. */
function ErrorCard({ message, last, chat, repeats }: { message: string; last: boolean; chat: Chat; repeats?: number }) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const { title, action } = agentErrorView(message)
  const retrying = useRef(false)
  // While a usage limit holds the thread, the tray above the composer owns trying again.
  const canRetry =
    action === 'retry' &&
    last &&
    !limitWaitOf(chat.items, chat.doneAt) &&
    !!chat.sessionId &&
    chat.status !== 'running' &&
    chat.status !== 'needs-input' &&
    chat.executionState !== 'running' &&
    chat.executionState !== 'starting' &&
    store.isOnline(chat.computerId) &&
    store.computers?.find((host) => host.id === chat.computerId)?.access !== 'viewer'
  return (
    <MessageActions text={message} from="assistant">
      <View
        accessibilityRole="alert"
        style={{
          flexDirection: 'row',
          gap: space.s,
          padding: space.m,
          borderRadius: radius.m,
          backgroundColor: c.raised,
        }}
      >
        <CircleAlert size={15} color={c.bad} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <T size={font.control} weight="600" style={{ flexShrink: 1 }}>
              {say(title)}
            </T>
            <RepeatCount count={repeats} />
          </View>
          {/* Drawn by the Markdown view so its words select with the same native menu as any reply. */}
          <Markdown text={message} density="compact" muted />
          {canRetry ? (
            <Button
              kind="link"
              size="sm"
              title={say('Try again')}
              onPress={() => {
                if (retrying.current) return
                retrying.current = true
                void store
                  .invoke(chat.computerId, 'agent.submit', chat.sessionId!, RESUME_PROMPT, 'steer', [], [])
                  .catch((error) => showError(error instanceof Error ? error.message : String(error)))
                  .finally(() => {
                    retrying.current = false
                  })
              }}
              style={{ alignSelf: 'flex-start', paddingVertical: space.s }}
            />
          ) : null}
        </View>
      </View>
    </MessageActions>
  )
}

/**
 * Under another sender's message that joined a running turn: it waited with a status line there, so it keeps a line of
 * that height once delivered.
 */
function DeliveredFooter({ text }: { text: string | undefined }) {
  const say = useSay()
  return <MessageFooter end text={text ?? ''} copyLabel={say('Copy message')} {...(text ? {} : { status: <View /> })} />
}

/** Above the person's bubble, the chat app they wrote it in. */
function ViaNote({ via }: { via: string }) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <View style={{ flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 4, marginBottom: 2 }}>
      <MessageCircle size={12} color={c.text2} />
      <T size={font.caption} tone="text2">
        {say('via {0}', { '0': via })}
      </T>
    </View>
  )
}

function TranscriptBlock({ item, chat, meta }: { item: TranscriptItem; chat: Chat; meta?: ItemMeta }) {
  switch (item.kind) {
    case 'user':
      if (item.from && (item.from.kind === 'ramu' || messageSender(item.from).kind !== 'person')) {
        // Written for the agent: nothing is drawn, so nothing goes under it either.
        if (item.from.kind === 'ramu' && !ramuMessageShown(item.from)) return null
        // One still waiting has no time yet.
        const at = item.at || undefined
        return (
          <>
            {item.from.kind === 'ramu' ? (
              <RamuEventRow from={item.from} at={at} />
            ) : (
              <ThreadMessageCards from={item.from} chat={chat} at={at} answered={reportAnswered(chat.items, item.id)} />
            )}
            {meta?.userFooter ??
              (item.steered ? (
                <DeliveredFooter text={item.from.kind === 'ramu' ? undefined : item.from.detail} />
              ) : null)}
          </>
        )
      }
      {
        const answers = parseAnswerMessage(item.raw ?? item.text)
        if (answers) return <AnsweredNote requestId={answers.requestId} body={answers.body} />
      }
      {
        // The person's own words from a chat app of theirs keep their bubble, showing what they wrote there.
        const sender = messageSender(item.from)
        const via = sender.kind === 'person' ? sender.via : undefined
        if (via && sender.kind === 'person')
          return (
            <MessageActions
              at={item.at || undefined}
              text={sender.text ?? item.text}
              from="user"
              seq={item.seq}
              files={item.attachments}
              via={via}
            >
              <ViaNote via={via} />
              <UserBubble text={sender.text ?? item.text} attachments={item.attachments} chat={chat} />
              {meta?.userFooter ?? (
                <UserFooter
                  at={item.at}
                  text={sender.text ?? item.text}
                  seq={item.seq}
                  files={item.attachments}
                  via={via}
                />
              )}
            </MessageActions>
          )
      }
      return (
        <MessageActions at={item.at || undefined} text={item.text} from="user" seq={item.seq} files={item.attachments}>
          <UserBubble text={item.text} attachments={item.attachments} chat={chat} waiting={meta?.waiting} />
          {item.raw ? <SentContextChips raw={item.raw} computer={chat.computerId} /> : null}
          {meta?.userFooter ?? <UserFooter at={item.at} text={item.text} seq={item.seq} files={item.attachments} />}
        </MessageActions>
      )
    case 'error':
      return (
        <ErrorCard message={item.message} last={endedOnError(chat.items, item.id)} chat={chat} repeats={item.repeats} />
      )
    case 'text':
      return (
        <MessageActions
          at={item.at || undefined}
          text={item.text}
          from="assistant"
          seq={meta?.streaming ? undefined : item.seq}
        >
          <Markdown text={item.text} streaming={meta?.streaming} fresh={meta?.fresh} />
          {meta?.footer && !meta.streaming ? <ReplyFooter at={item.at} text={item.text} seq={item.seq} /> : null}
        </MessageActions>
      )
    case 'thinking':
      return <ThinkingRow alone id={item.id} text={item.text} live={Boolean(meta?.streaming)} />
    case 'earlier-work':
      return <EarlierWork item={item} chat={chat} />
    case 'interactive':
      return item.replacedBy ? (
        <InteractiveVersionRow reference={item.reference} replacedBy={item.replacedBy} chat={chat} />
      ) : (
        <InteractiveBlock reference={item.reference} previous={item.previous} update={item.update} chat={chat} />
      )
    case 'image':
      return <ImageBlock uri={item.uri} alt={item.alt} />
    case 'theme':
      return (
        <ThemeProposal theme={item.theme} assets={item.assets} computerId={chat.computerId} fresh={!!meta?.fresh} />
      )
    case 'inline-ui':
      return <InlineUiCard surface={item.surface} chat={chat} />
    case 'threads':
      return <StartedThreadsCard threads={item.threads} request={item.request} chat={chat} />
    case 'pull-request-writes':
      return <PullRequestWritesCard computerId={chat.computerId} cardId={item.cardId} />
    case 'routine':
      return <RoutineCard routine={item.routine} computerId={chat.computerId} />
    case 'work-split':
      return <SplitCard splitId={item.splitId} computerId={chat.computerId} />
    case 'review-draft':
      return <ReviewDraftCard item={item} chat={chat} />
    case 'recording':
      return <RecordingCard recording={item.recording} chat={chat} />
    case 'settings-change':
      return <SettingsChangeCard computerId={chat.computerId} cardId={item.cardId} />
    case 'tool-suggestion':
      return <ToolSuggestionCard computerId={chat.computerId} cardId={item.cardId} />
    case 'continued':
      return <ContinuedCard event={item.event} chat={chat} />
    case 'checkout-clash':
      return <CheckoutClashCard path={item.path} taskId={item.taskId} chat={chat} />
    case 'turn-diff':
      return <TurnDiff diff={item.diff} />
    case 'tool':
      return <ToolRow item={item} chatId={chat.id} alone live={Boolean(meta?.streaming)} />
    case 'tools':
      return <ToolGroup item={item} chat={chat} live={Boolean(meta?.streaming)} />
    case 'plan':
      return <PlanCard item={item} />
    case 'agents':
      return <AgentsGroup item={item} chat={chat} />
    case 'report':
      return <ReportCard item={item} chat={chat} />
    case 'question':
      return <QuestionCard item={item} chatId={chat.id} />
    case 'thread-question':
      return <ThreadQuestionCard item={item} chat={chat} />
    case 'permission':
      return <PermissionSlot item={item} chatId={chat.id} />
    case 'elicitation':
      return <ElicitationCard item={item} chatId={chat.id} />
    case 'secret':
      return <SecretCard item={item} chatId={chat.id} />
    case 'changes':
      return <ChangesCard item={item} chatId={chat.id} />
    case 'goal':
      return <GoalDone item={item} />
    case 'summary':
      return (
        <TurnSummary
          label={item.label}
          memoryKey={item.id}
          running={item.running}
          empty={!item.items.length}
          inside={item.items.flatMap(openKeysOf)}
          computerId={chat.computerId}
        >
          {item.items.map((child) => (
            <TranscriptItemView key={child.id} item={child} chat={chat} />
          ))}
        </TurnSummary>
      )
    case 'note':
      // As on the desktop, the limit tray above the composer says when the thread resumes; a line here would repeat it.
      if (item.wait && item.limit) return null
      return item.thread ? (
        <ThreadNoteRow event={item.thread} chat={chat} />
      ) : item.goalNote ? (
        <GoalNote item={item} />
      ) : item.command ? (
        <CommandNote command={item.command} repeats={item.repeats} chat={chat} />
      ) : (
        <NoteRow item={item} chat={chat} />
      )
    case 'learning':
      return <LearningTurnLine item={item} computerId={chat.computerId} />
    case 'memory':
      return <MemoryTurnLine item={item} computerId={chat.computerId} />
    case 'end':
      return null
  }
}

/** Threads this thread's agent started, as on the desktop: one row each, opening that thread. */
/** The agent's drafted review or replies are checked and sent from the pull request, which this row opens. */
function ReviewDraftCard({ item, chat }: { item: Extract<TranscriptItem, { kind: 'review-draft' }>; chat: Chat }) {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const title =
    item.drafts === 'review'
      ? say('Drafted a review of #{0}', { '0': item.number })
      : say('Drafted replies on #{0}', { '0': item.number })
  return (
    <Card style={{ marginVertical: space.s, padding: 0 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={() => {
          router.push({
            pathname: '/chat/[id]/pull-request',
            params: { id: chat.id, repoId: item.repoId, url: item.url },
          })
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, padding: space.m }}
      >
        <GitPullRequest size={16} color={c.text} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={font.cardTitle} weight="600" numberOfLines={1}>
            {title}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={2}>
            {say('Open the pull request to check and send it')}
          </T>
        </View>
        <ChevronRight size={16} color={c.text2} />
      </Pressable>
    </Card>
  )
}

/**
 * Don't report back on a started thread's row and on its report: asked first, then gone here before the host's list
 * says so; a refusal brings it back.
 */
function useStopReporting(computerId: string) {
  const say = useSay()
  const store = useStore()
  const [letGo, setLetGo] = useState<ReadonlySet<string>>(new Set())
  /** A card's ⋯ menu as the phone's own sheet: what it does, under the thread's name. */
  const offerAction = (name: string, label: string, hint: string, run: () => void) => {
    tap()
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        { title: name, message: hint, options: [label, say('Cancel')], cancelButtonIndex: 1 },
        (index) => index === 0 && run(),
      )
    else
      Alert.alert(name, hint, [
        { text: say('Cancel'), style: 'cancel' },
        { text: label, onPress: run },
      ])
  }
  const stopReporting = (taskId: string) => {
    setLetGo((current) => new Set(current).add(taskId))
    void store.invoke(computerId, 'threads.stopReporting', taskId).catch((reason: unknown) => {
      setLetGo((current) => {
        const next = new Set(current)
        next.delete(taskId)
        return next
      })
      showError(reason instanceof Error ? reason.message : String(reason), { again: true })
    })
  }
  const offerStopReporting = (taskId: string, name: string) =>
    offerAction(
      name,
      say("Don't report back"),
      say('It becomes your own thread and keeps running if this thread stops'),
      () => stopReporting(taskId),
    )
  return { letGo, offerStopReporting, offerAction }
}

/**
 * Threads this thread's agent started, as on the desktop: one card, a row per thread with its glyph, each opening it,
 * with Stop and Undo for those still going at its foot. A started thread this one follows offers Unfollow on its row,
 * so its reports stop coming here; a long press on one that reports back offers Don't report back, making it the
 * person's own.
 */
function StartedThreadsCard({
  threads,
  request,
  chat,
}: {
  threads: import('@ramu/shared/types').StartedThread[]
  request?: import('@ramu/shared/types').ReportRequest
  chat: Chat
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const latestStore = useLatestStore()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [undone, setUndone] = useState(false)
  // Unfollowed here before the host's list says so; a refusal takes the entry out again.
  const [unfollowed, setUnfollowed] = useState<ReadonlySet<string>>(new Set())
  const { letGo, offerStopReporting, offerAction } = useStopReporting(chat.computerId)
  const followed = threads.every((thread) => thread.followed)
  // Threads started together for one request are headed by it, with how many have settled, in one line that changes
  // in place; their one combined report follows when the last settles.
  const progress = request
    ? requestProgress(
        threads.flatMap((thread) => {
          const live = startedLive(thread, store.chats, chat.computerId)
          return live ? [threadLifecycle(live, live.goal ?? live.goalState, live.lifecycle)] : []
        }),
      )
    : null
  const title = request
    ? request.text
    : followed
      ? threads.length === 1
        ? say('Following a thread')
        : say('Following {0} threads', { '0': threads.length })
      : threads.length === 1
        ? say('Started a thread')
        : say('Started {0} threads', { '0': threads.length })
  const open = openStartedIds(threads, store.chats, chat.computerId)
  const single = threads.length === 1 ? { live: startedLive(threads[0]!, store.chats, chat.computerId) } : undefined
  const canAct = !store.computers.some((pc) => pc.id === chat.computerId && pc.access === 'viewer')
  const failed = (reason: unknown) =>
    showError(reason instanceof Error ? reason.message : String(reason), { again: true })
  const stop = async (undo: boolean) => {
    for (let at = 0; at < open.length; at += STOP_STARTED_MAX)
      await store.invoke(chat.computerId, 'threads.stopStarted', open.slice(at, at + STOP_STARTED_MAX), undo)
  }
  const act = (undo: boolean) => {
    setBusy(true)
    if (undo) setUndone(true)
    void stop(undo)
      .catch((reason: unknown) => {
        if (undo) setUndone(false)
        failed(reason)
      })
      .finally(() => setBusy(false))
  }
  const confirmUndo = () =>
    Alert.alert(
      open.length === 1 ? say('Undo this thread?') : say('Undo {0} threads?', { 0: open.length }),
      say('Stops them and marks them done'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Undo'), style: 'destructive', onPress: () => act(true) },
      ],
    )
  const unfollow = (taskId: string) => {
    tap()
    setUnfollowed((current) => new Set(current).add(taskId))
    void store.invoke(chat.computerId, 'threads.unfollow', taskId, chat.taskId).catch((reason: unknown) => {
      setUnfollowed((current) => {
        const next = new Set(current)
        next.delete(taskId)
        return next
      })
      failed(reason)
    })
  }
  return (
    <TranscriptCard label={title}>
      <CardHeader
        icon={<GitFork size={16} color={c.text2} />}
        title={title}
        {...(request
          ? {
              meta: progress
                ? say(progress.text, progress.values)
                : say('{0} threads · one report when all settle', { '0': threads.length }),
            }
          : {})}
      />
      <View style={{ gap: space.xs, paddingHorizontal: space.xs, paddingBottom: space.xs }}>
        {threads.map((thread, index) => {
          const live = startedLive(thread, store.chats, chat.computerId)
          const following = canAct && live && !unfollowed.has(live.taskId) && followsStarted(live, chat.taskId)
          const reporting = !!live && !letGo.has(live.taskId) && reportsBack(live)
          const name = live?.title || thread.title
          const offer = canAct && live && reporting ? () => offerStopReporting(live.taskId, name) : undefined
          return (
            <StartedThreadRow
              key={thread.taskId || index}
              thread={thread}
              live={live}
              name={name}
              reporting={reporting}
              onMenu={
                following
                  ? () =>
                      offerAction(name, say('Unfollow'), say('Its reports no longer come to this thread'), () =>
                        unfollow(live.taskId),
                      )
                  : offer
              }
              onOpen={
                live
                  ? () => {
                      router.push({
                        pathname: '/chat/[id]',
                        params: { id: latestStore().resolveChat(chat.computerId, live.taskId) },
                      })
                    }
                  : undefined
              }
              onOffer={offer}
              computerId={chat.computerId}
              actions={live && !single ? <ReviewChanges thread={live} filled /> : null}
            />
          )
        })}
      </View>
      <CardActions>
        {single && single.live ? <ReviewChanges thread={single.live} filled /> : null}
        {canAct && undone ? (
          <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.s, paddingVertical: space.m }}>
            {say('Undone')}
          </T>
        ) : canAct && open.length ? (
          <>
            {anyStoppable(threads, store.chats, chat.computerId) ? (
              <CardAction
                label={open.length > 1 ? say('Stop all') : say('Stop')}
                icon={Square}
                onPress={() => act(false)}
                busy={busy}
                primary
              />
            ) : null}
            <CardAction
              label={open.length > 1 ? say('Undo all') : say('Undo')}
              icon={Undo2}
              onPress={confirmUndo}
              busy={busy}
              primary
            />
          </>
        ) : null}
      </CardActions>
    </TranscriptCard>
  )
}

/**
 * One started thread, as on the desktop: its status glyph, its title on up to two lines with the status word beside it,
 * where it runs and on what, why it stands there (a press opens the whole story), then its actions. The surface stays
 * neutral; one still going or owed an answer reads brighter by its title weight and status word alone.
 */
function StartedThreadRow({
  thread,
  live,
  name,
  reporting,
  onOpen,
  onOffer,
  onMenu,
  actions,
  computerId,
}: {
  computerId: string
  /** The ⋯ button at the row's top right: Don't report back, or Unfollow. */
  onMenu?: () => void
  thread: import('@ramu/shared/types').StartedThread
  live: Chat | undefined
  name: string
  reporting: boolean
  onOpen?: () => void
  onOffer?: () => void
  actions: ReactNode
}) {
  const say = useSay()
  const { c } = useTheme()
  const [expanded, setExpanded] = useState(false)
  const view = startedView(thread, live, live ? (live.goal ?? live.goalState) : undefined, say)
  const agent = cardAgent(cardTask(live), thread)
  const mention = useAccountLabel(computerId, 'mention')
  const provider = agent.provider
  const model = threadModelWords({ name, model: agent.model, effort: agent.effort, provider }, say)
  // A login the agent named is shown, on the one the thread is on now.
  const named = thread.namedLogin?.provider === provider ? thread.namedLogin : undefined
  const login = named && mention(named.provider, live?.accountId ?? named.accountId)
  const words = [
    model,
    login ? say('Login: {0}', { 0: login }) : '',
    thread.host ? say('on {0}', { '0': thread.host }) : '',
    live && !reporting ? say("Doesn't report back") : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const reasonTone = view.phase === 'failed' ? 'bad' : view.phase === 'needs-you' ? 'need' : 'text2'
  const expandable = !!view.detail || (view.reason?.length ?? 0) > LONG_STARTED_REASON
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space.s,
        paddingHorizontal: space.s,
        paddingVertical: space.s,
        borderRadius: radius.control,
      }}
    >
      <View style={{ width: 16, height: 20, alignItems: 'center', justifyContent: 'center' }}>
        <StatusGlyph status={view.glyph} label={null} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
        <Pressable
          onPress={onOpen}
          onLongPress={onOffer}
          delayLongPress={350}
          disabled={!onOpen && !onOffer}
          accessibilityRole={onOpen ? 'button' : undefined}
          accessibilityActions={onOffer ? [{ name: 'stopReporting', label: say("Don't report back") }] : undefined}
          onAccessibilityAction={(event) => event.nativeEvent.actionName === 'stopReporting' && onOffer?.()}
          style={{ gap: 2 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
            <T
              size={font.control}
              weight={view.ongoing ? '600' : '400'}
              tone={view.ongoing ? 'text' : 'text2'}
              numberOfLines={2}
              style={{ flex: 1, minWidth: 0 }}
            >
              {name}
            </T>
            <T size={font.caption} weight="600" tone={cardTone(view.tone)} style={{ marginTop: 1 }}>
              {view.status}
            </T>
            {onMenu ? (
              <IconButton
                icon={Ellipsis}
                tone="text2"
                label={say('Actions for {0}', { '0': name })}
                size={28}
                onPress={onMenu}
                style={{ marginTop: -4, marginBottom: -4 }}
              />
            ) : null}
          </View>
          <ThreadDetails before={thread.projectName} provider={model ? provider : undefined} words={words} lines={1} />
        </Pressable>
        {view.reason ? (
          <Pressable
            disabled={!expandable}
            onPress={() => {
              tap()
              setExpanded((value) => !value)
            }}
            accessibilityRole={expandable ? 'button' : undefined}
            accessibilityState={expandable ? { expanded } : undefined}
            hitSlop={8}
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs }}
          >
            <T size={font.caption} tone={reasonTone} numberOfLines={expanded ? undefined : 2} style={{ flexShrink: 1 }}>
              {view.reason}
            </T>
            {expandable ? (
              <View style={{ marginTop: 3 }}>
                <Disclosure open={expanded} size={12} color={c.text2} flip />
              </View>
            ) : null}
          </Pressable>
        ) : null}
        {expanded && view.detail ? (
          <T size={font.caption} tone="text2" selectable>
            {view.detail}
          </T>
        ) : null}
        {actions ? (
          // The actions carry their own touch padding; their fill lines up with the words above.
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space.xs }}>{actions}</View>
        ) : null}
      </View>
    </View>
  )
}

/** A reason longer than this is clamped until opened. */
const LONG_STARTED_REASON = 90

const REPORT_TITLES: Record<import('@ramu/shared/types').ThreadReportOutcome, string> = {
  completed: '{0} finished',
  'needs-input': '{0} is waiting for you',
  failed: '{0} failed',
  interrupted: '{0} was interrupted',
  cancelled: '{0} was stopped',
}

/**
 * A message the thread reads that the person did not write, drawn as the transcript draws it once sent; null for the
 * person's own, which keep their bubble. A waiting thread draws its first message with this, so it does not move
 * when its agent starts.
 */
export function IncomingRow({
  from,
  chat,
  at,
}: {
  from: import('@ramu/shared/types').MessageOrigin | undefined
  chat: Chat
  at?: number
}) {
  if (!from || messageSender(from).kind === 'person') return null
  if (from.kind === 'ramu') return <RamuEventRow from={from} at={at} />
  return <ThreadMessageCards from={from} chat={chat} at={at} answered={false} />
}

/** Reports that reached this chat close together arrive as one update: a line saying so, then a card per thread. */
function ThreadMessageCards({
  from,
  chat,
  answered,
  at,
}: {
  from: Exclude<import('@ramu/shared/types').MessageOrigin, { kind: 'ramu' }>
  chat: Chat
  at?: number
  /** A report the agent answered since, folded to its result line. */
  answered: boolean
}) {
  const say = useSay()
  if (from.kind !== 'thread-report' || !from.also?.length)
    return <ThreadMessageCard from={from} chat={chat} answered={answered} at={at} />
  const { also, request, ...first } = from
  // Chats recorded before reports were joined by thread can hold one thread twice.
  const all = collapseReports([first, ...also])
  if (request) return <RequestReportCard request={request} reports={all} chat={chat} at={at} answered={answered} />
  if (all.length === 1) return <ThreadMessageCard from={all[0]!} chat={chat} answered={answered} at={at} />
  const headline = reportsHeadline(all)
  return (
    <View style={{ marginVertical: space.s, gap: space.s }}>
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.xs }}>
        {say(headline.text, headline.values)}
      </T>
      {all.map((report) => (
        <ThreadMessageCard key={report.taskId} from={report} chat={chat} answered={answered} at={at} grouped />
      ))}
    </View>
  )
}

/**
 * Every report of threads started together for one request, as one card, as on the desktop: the request and how it
 * went, then what needs the person, what landed, what is done and what was skipped, a folded line a thread that opens
 * to its full report.
 */
function RequestReportCard({
  request,
  reports,
  chat,
  answered,
  at,
}: {
  request: import('@ramu/shared/types').ReportRequest
  reports: import('@ramu/shared/types').ThreadReportOrigin[]
  chat: Chat
  answered: boolean
  at?: number
}) {
  const say = useSay()
  const { c } = useTheme()
  const headline = requestHeadline(reports)
  return (
    <TranscriptCard label={request.text}>
      <CardHeader
        icon={<GitFork size={16} color={c.text2} />}
        title={request.text}
        meta={say(headline.text, headline.values)}
        at={at}
      />
      <View style={{ gap: space.s, paddingHorizontal: space.s, paddingBottom: space.s }}>
        {requestSections(reports).map(({ section, reports: entries }) => (
          <View key={section} style={{ gap: space.xs }} accessibilityLabel={say(REQUEST_SECTION_LABELS[section])}>
            <T
              size={font.caption}
              tone={section === 'needs-you' ? 'need' : 'text2'}
              style={{ paddingHorizontal: space.xs }}
            >
              {say(REQUEST_SECTION_LABELS[section])}
            </T>
            {entries.map((report) => (
              <ThreadMessageCard key={report.taskId} from={report} chat={chat} answered={answered} grouped />
            ))}
          </View>
        ))}
      </View>
    </TranscriptCard>
  )
}

/**
 * A note another thread sent this one, or a message from a linked chat app: who sent it and a way
 * there, with its words open unless long. A thread's report is a card of its own.
 */
function ThreadMessageCard({
  from,
  chat,
  answered,
  grouped = false,
  at,
}: {
  from: Exclude<import('@ramu/shared/types').MessageOrigin, { kind: 'ramu' }>
  chat: Chat
  answered: boolean
  grouped?: boolean
  at?: number
}) {
  if (from.kind === 'thread-report')
    return <ThreadReportCard report={from} chat={chat} answered={answered} grouped={grouped} at={at} />
  return <MessageCard from={from} chat={chat} at={at} />
}

/** A message from another thread or a linked chat app, as the desktop's incoming message: who and when, then its words. */
function MessageCard({
  from,
  chat,
  at,
}: {
  from: Exclude<import('@ramu/shared/types').MessageOrigin, { kind: 'ramu' | 'thread-report' }>
  chat: Chat
  at?: number
}) {
  const say = useSay()
  const { c } = useTheme()
  const latestStore = useLatestStore()
  const router = useRouter()
  const detail = from.detail ?? ''
  const thread = from.kind === 'channel-message' ? null : from
  const sender = messageSender(from)
  const label = senderLabel(sender as Exclude<typeof sender, { kind: 'person' }>, say)
  const taskId = thread?.taskId
  const go =
    taskId && !thread.host && !thread.ramuChat
      ? () => {
          router.push({
            pathname: '/chat/[id]',
            params: { id: latestStore().resolveChat(chat.computerId, taskId) },
          })
        }
      : undefined
  const Icon = from.kind === 'channel-message' ? MessageCircle : MessageSquareShare
  const provider = useStoreValue((store) =>
    leadProvider(
      cardTask(
        taskId && !thread?.host
          ? store.chats.find((other) => other.computerId === chat.computerId && other.taskId === taskId)
          : undefined,
      ),
    ),
  )
  return (
    <IncomingCard
      label={label}
      icon={
        provider ? (
          <View accessible accessibilityLabel={providerNames[provider]}>
            <ProviderIcon provider={provider} size={14} />
          </View>
        ) : (
          <Icon size={14} color={c.text2} />
        )
      }
      sender={label}
      meta={
        thread?.host
          ? say('on {0}', { '0': thread.host })
          : from.kind === 'channel-message'
            ? from.conversation
            : undefined
      }
      at={at}
      onPress={go}
      hint={go ? say('Open thread') : undefined}
      body={detail ? <Markdown text={detail} density="compact" /> : undefined}
      more={isLongMessage(detail) ? 'long' : undefined}
    />
  )
}

/** The thread's words longer than this, or on more lines, show clamped until Show more. */
const LONG_REPORT_WORDS = 240

/**
 * A thread's report as the desktop's thread card: the thread's status glyph, title, state word and time, its branch
 * under them; where its work stands, how its checks went and why it stopped, one line each; its words, clamped. The
 * next step leads the action row (Review request or Answer), Review changes and Open thread follow, Show more
 * ends it.
 */
function ThreadReportCard({
  report,
  chat,
  answered,
  grouped,
  at,
}: {
  report: import('@ramu/shared/types').ThreadReportOrigin
  chat: Chat
  answered: boolean
  grouped: boolean
  at?: number
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const latestStore = useLatestStore()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const show = reportShow(report, { answered, grouped })
  const thread = report.host
    ? undefined
    : store.chats.find((other) => other.computerId === chat.computerId && other.taskId === report.taskId)
  const lifecycle = thread ? threadLifecycle(thread, thread.goal ?? thread.goalState, thread.lifecycle) : null
  const live: ReportLive | null = lifecycle && thread ? { lifecycle } : null
  const prs = reportPullRequests(thread)
  const viewOnly = store.computers.some((pc) => pc.id === chat.computerId && pc.access === 'viewer')
  const mergeable = viewOnly ? [] : prs.filter((pr) => pr.merge)
  const stateKey = reportState(report, live)
  const state = REPORT_STATES[stateKey]
  const wash = reportWash(stateKey, live)
  const where = reportDelivery(report, say, live)
  const commit = reportCommit(report)
  const words = reportWords(report)
  const short = shortReport(report, say)
  const pullRequest = short.link?.kind === 'url' ? short.link : null
  const folded = show === 'line' && !open
  const pictures = folded ? [] : reportPictures(report)
  const message = words.message ?? ''
  const longMessage = message.length > LONG_REPORT_WORDS || message.split('\n').length > 3
  const expandable = folded || longMessage
  const ask = reportAsk(report, live)
  const [creating, setCreating] = useState(false)
  const writable = store.computers.find((computer) => computer.id === chat.computerId)?.access !== 'viewer'
  const createRepo = writable && lifecycle ? pullRequestRepo(lifecycle) : null
  const { letGo, offerStopReporting } = useStopReporting(chat.computerId)
  const reporting = writable && !!thread && !letGo.has(report.taskId) && reportsHere(thread, chat.taskId)
  const title = say(
    report.unconfirmed
      ? 'Can’t confirm {0} is still running'
      : report.midWork
        ? '{0} stopped mid-work'
        : REPORT_TITLES[report.outcome],
    { '0': report.title },
  )
  const go = thread
    ? () => {
        router.push({
          pathname: '/chat/[id]',
          params: { id: latestStore().resolveChat(chat.computerId, report.taskId) },
        })
      }
    : undefined
  const provider = leadProvider(cardTask(thread))
  const meta = [
    provider ? providerNames[provider] : '',
    report.branch,
    report.host ? say('on {0}', { '0': report.host }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <TranscriptCard label={title} style={grouped ? { marginVertical: 0 } : undefined} wash={wash}>
      <CardHeader
        icon={<StatusGlyph status={REPORT_GLYPHS[stateKey]} label={null} />}
        title={report.title}
        meta={meta || undefined}
        mark={provider}
        muted={!wash}
        trailing={
          <T size={font.caption} weight="600" tone={cardTone(state.tone)}>
            {say(reportStateLabel(report, stateKey))}
          </T>
        }
        at={at}
        onPress={go}
        hint={go ? say('Open thread') : undefined}
        menu={
          reporting ? (
            <IconButton
              icon={Ellipsis}
              tone="text2"
              label={say('Actions for {0}', { '0': report.title })}
              size={28}
              onPress={() => offerStopReporting(report.taskId, report.title)}
            />
          ) : undefined
        }
      />
      {!folded ? (
        <CardBody>
          {where || commit ? (
            <CardLine
              icon={<GitCommitHorizontal size={13} color={c.text2} />}
              tone={where ? cardTone(where.tone) : 'text2'}
            >
              {where?.text ?? ''}
              {where && commit ? ' · ' : ''}
              {commit ? (
                <T size={font.caption} tone="text2" mono>
                  {commit.slice(0, 7)}
                </T>
              ) : null}
            </CardLine>
          ) : null}
          {prs.map((pr) => (
            <TouchRow
              key={pr.url}
              height={32}
              onPress={() => void openLink(pr.url)}
              accessibilityRole="link"
              style={{ minHeight: 32, justifyContent: 'center', paddingLeft: 16 + space.s }}
            >
              <T size={font.caption} tone="accent">
                {`#${pr.number} · ${pr.status.map((key) => say(key)).join(' · ')}`}
              </T>
            </TouchRow>
          ))}
          {pullRequest && !prs.length ? (
            <TouchRow
              height={32}
              onPress={() => void openLink(pullRequest.url)}
              accessibilityRole="link"
              style={{ minHeight: 32, justifyContent: 'center', paddingLeft: 16 + space.s }}
            >
              <T size={font.caption} tone="accent">
                {pullRequest.text}
              </T>
            </TouchRow>
          ) : null}
          {words.reason ? (
            <View accessibilityRole="alert">
              <CardLine
                icon={<CircleAlert size={13} color={report.outcome === 'failed' ? c.bad : c.need} />}
                tone={report.outcome === 'failed' ? 'bad' : 'need'}
              >
                {words.reason}
              </CardLine>
            </View>
          ) : null}
          {earlierReportLines(report).map((line, index) => (
            <CardLine key={`earlier-${index}`} icon={<CircleAlert size={13} color={c.text2} />} tone="text2">
              {say(line.text, line.values)}
            </CardLine>
          ))}
          {message ? (
            <CardFold folded={longMessage && !open}>
              <Markdown text={message} density="compact" />
            </CardFold>
          ) : null}
          {pictures.length ? (
            <View
              accessibilityLabel={say('Screenshots')}
              style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}
            >
              {pictures.map((picture) => (
                <MarkdownThumbnail key={picture.src} src={picture.src} alt={picture.alt} />
              ))}
            </View>
          ) : null}
        </CardBody>
      ) : null}
      <CardActions more={expandable ? { open, onToggle: () => setOpen((value) => !value) } : undefined}>
        {ask && go ? <CardAction label={say(REPORT_ASK_LABELS[ask])} onPress={go} tone="need" primary /> : null}
        {thread
          ? mergeable.map((pr) => (
              <CardAction
                key={pr.url}
                label={mergeable.length > 1 ? say('Merge #{0}…', { 0: pr.number }) : say('Merge…')}
                onPress={() =>
                  router.push({
                    pathname: '/chat/[id]/pull-request',
                    params: { id: thread.id, repoId: pr.repoId, url: pr.url, merge: '1' },
                  })
                }
                primary
              />
            ))
          : null}
        {createRepo ? (
          <CardAction label={say('Create pull request')} onPress={() => setCreating(true)} primary />
        ) : null}
        {thread ? <ReviewChanges thread={thread} filled /> : null}
        {go && !ask ? <CardAction label={say('Open thread')} onPress={go} primary /> : null}
      </CardActions>
      {createRepo && thread ? (
        <CreatePullRequest
          computerId={thread.computerId}
          taskId={thread.taskId}
          repoId={createRepo}
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            void store.refresh(thread.computerId, new Set([thread.taskId]))
          }}
        />
      ) : null}
    </TranscriptCard>
  )
}

/** The desktop's marks for the same status lines. */
const NOTE_ICONS: Record<NoteIcon, LucideIcon> = {
  compaction: Minimize2,
  recovery: RotateCcw,
  stop: OctagonX,
  command: SquareTerminal,
  message: Send,
  answers: MessageSquareReply,
  card: MousePointerClick,
}

/** A thread an agent marked done, archived or saw start, as on the desktop: one line with Undo where it applies. */
function ThreadNoteRow({ event, chat }: { event: ThreadNoteEvent; chat: Chat }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [undone, setUndone] = useState(false)
  const thread = store.chats.find((other) => other.computerId === chat.computerId && other.taskId === event.taskId)
  const note = threadNote(event, thread, undone)
  const provider = leadProvider(cardTask(thread))
  const Icon = event.kind === 'thread-done' ? CircleCheck : event.kind === 'thread-archived' ? Archive : Play
  const viewer = store.computers.some((pc) => pc.id === chat.computerId && pc.access === 'viewer')
  const undo = () => {
    setBusy(true)
    const method = event.kind === 'thread-done' ? 'tasks.done' : 'tasks.archive'
    void store
      .invoke(chat.computerId, method, event.taskId, false)
      .then(() => setUndone(true))
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error), { again: true }))
      .finally(() => setBusy(false))
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: WORK_ROW }}>
      {provider ? (
        <View accessible accessibilityLabel={providerNames[provider]}>
          <ProviderIcon provider={provider} size={14} />
        </View>
      ) : (
        <Icon size={14} color={c.text2} />
      )}
      <T size={font.caption} tone="text2" numberOfLines={2} style={{ flex: 1, minWidth: 0 }}>
        {say(note.text, note.values)}
      </T>
      {note.undoable ? (
        <Button kind="secondary" size="sm" title={say('Undo')} disabled={busy || viewer} onPress={undo} />
      ) : null}
    </View>
  )
}

/** The newest settings line of a transcript, inside a finished turn's folded steps too. */
const newestSettingsNote = (items: readonly TranscriptItem[]): string | undefined =>
  items
    .flatMap((item) => (item.kind === 'summary' ? item.items : [item]))
    .findLast((item) => item.kind === 'note' && !!item.settings && !item.pending && !item.held)?.id

/**
 * As on the desktop, under the line that says the person changed a chat's login: the threads it started before that
 * still wait on another one, with a button that opens the change sheet on them. Nothing moves until they apply it.
 */
function WaitingThreadsLogin({
  chat,
  noteId,
  settings,
  at,
}: {
  chat: Chat
  noteId: string
  settings: import('@ramu/shared/types').AgentSettings
  at: number | undefined
}) {
  const say = useSay()
  const store = useStore()
  const [target, setTarget] = useState<BulkModelSheetTarget | null>(null)
  const [open, setOpen] = useState(false)
  const viewer = store.computers.some((pc) => pc.id === chat.computerId && pc.access === 'viewer')
  const newest = newestSettingsNote(chat.items) === noteId
  const move = useMemo(
    () =>
      newest && !viewer
        ? threadsOnEarlierLogin(
            chat,
            { settings, ...(at ? { at } : {}) },
            store.chats,
            (entry) => entry.computerId,
            (entry) => entry.taskId,
          )
        : null,
    [newest, viewer, chat, settings, at, store.chats],
  )
  return (
    <>
      {move ? (
        <View style={{ alignItems: 'center', marginTop: 2 }}>
          <T size={font.caption} tone="text2" style={{ textAlign: 'center' }}>
            {move.taskIds.length === 1
              ? say('1 waiting thread is still on another login.')
              : say('{0} waiting threads are still on another login.', { 0: move.taskIds.length })}
          </T>
          <Button
            kind="link"
            size="sm"
            title={say('Change login…')}
            onPress={() => {
              setTarget({ kind: 'chat', chat, move })
              setOpen(true)
            }}
          />
        </View>
      ) : null}
      {target ? <BulkModelSheet target={target} open={open} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function NoteRow({ item, chat }: { item: Extract<TranscriptItem, { kind: 'note' }>; chat: Chat }) {
  const mention = useAccountLabel(chat.computerId, 'mention')
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [undoing, setUndoing] = useState(false)
  const cancelPending = useContext(CancelPendingSettings)
  const loginChange = item.chosen && item.settings && changedLogin(item.settings, item.previous) ? item.settings : null
  // As on the desktop: a settings change can be undone, restoring the previous settings for the next message.
  const configure = (settings: import('@ramu/shared/types').AgentSettings, when?: 'now') => {
    setUndoing(true)
    void store
      .invoke(chat.computerId, 'agent.configure', chat.sessionId!, settings, when)
      .then(() => store.refresh(chat.computerId, true))
      .catch((error) => Alert.alert(say('Model'), error instanceof Error ? error.message : String(error)))
      .finally(() => setUndoing(false))
  }
  // A worktree move or a handoff records the same settings as before: nothing to switch back to.
  const changed = !!item.previous && !!item.settings && !sameAgentSettings(item.previous, item.settings)
  const undo =
    changed && chat.sessionId && !item.pending && !item.held
      ? () => {
          setUndoing(true)
          void store
            .invoke(chat.computerId, 'agent.configure', chat.sessionId!, { accountId: 'default', ...item.previous! })
            .then(() => store.refresh(chat.computerId, true))
            .catch((error) =>
              Alert.alert(say('Could not switch back'), error instanceof Error ? error.message : String(error)),
            )
            .finally(() => setUndoing(false))
        }
      : undefined
  const catalogs = store.catalogs[chat.computerId] ?? []
  const named = (s: import('@ramu/shared/types').AgentSettings) => {
    const model = catalogs
      .flatMap((p) => p.models)
      .find((m) => m.provider === s.provider && (m.id === s.model || (!s.model && m.isDefault)))
    const name = (model?.name ?? (s.model || providerNames[s.provider])).replace(/^gpt-/i, 'GPT-')
    const effort = s.effort ?? model?.defaultEffort
    return { name, effort: effort ? `${effort.charAt(0).toUpperCase()}${effort.slice(1)}` : '' }
  }
  const label = (s: import('@ramu/shared/types').AgentSettings) => {
    const { name, effort } = named(s)
    return effort ? `${name} ${effort}` : name
  }
  // As every inline mention names a login: only with several, and only while account names are shown.
  const loginName = (s: import('@ramu/shared/types').AgentSettings) => mention(s.provider, s.accountId)
  // What "Switch back" returns to: the earlier login when only the login changed, else the earlier model.
  const backTo = (s: import('@ramu/shared/types').AgentSettings) =>
    item.settings &&
    s.provider === item.settings.provider &&
    label(s) === label(item.settings) &&
    (s.accountId ?? 'default') !== (item.settings.accountId ?? 'default')
      ? (loginName(s) ?? say('the earlier login'))
      : label(s)
  const Icon = item.icon ? NOTE_ICONS[item.icon] : null
  const title = item.titleCopy
    ? say(item.titleCopy.text, item.titleCopy.values)
    : say(item.goalNote ? GOAL_NOTE_LABELS[item.goalNote] : item.title)
  // As on the desktop, each model carries its provider's mark: "[Claude] Opus Medium → [Codex] GPT-5.5 High".
  let change: ReactNode = null
  if (item.settings) {
    const next = item.settings,
      before = item.previous
    const model = (s: import('@ramu/shared/types').AgentSettings) => (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <ProviderIcon provider={s.provider} size={13} />
        <T size={font.caption} tone="text2">
          {label(s)}
        </T>
      </View>
    )
    const modelChanged = !!before && (before.provider !== next.provider || label(before) !== label(next))
    // Only the effort changed: the model is named once, as in "Opus Medium → High".
    const effortOnly =
      modelChanged && before && before.provider === next.provider && named(before).name === named(next).name
        ? named(next).effort
        : ''
    // The login is part of what runs the model: a switch between two logins of one model says which, by name.
    const accountChanged =
      !!before &&
      before.provider === next.provider &&
      (before.accountId ?? 'default') !== (next.accountId ?? 'default') &&
      !!loginName(before) &&
      !!loginName(next)
    const others = (
      before
        ? [
            ...([[say(ACCESS_LABELS[before.access]), say(ACCESS_LABELS[next.access])]] as const)
              .filter(([a, b]) => a !== b)
              .map(([a, b]) => `${a} → ${b}`),
            ...(accountChanged ? [`${loginName(before!)} → ${loginName(next)}`] : []),
          ]
        : [say(ACCESS_LABELS[next.access])]
    ).join(' · ')
    change = (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {modelChanged ? (
          <>
            {model(before!)}
            <T size={font.caption} tone="text2">
              →
            </T>
          </>
        ) : null}
        {effortOnly ? (
          <T size={font.caption} tone="text2">
            {effortOnly}
          </T>
        ) : modelChanged || !before || !others ? (
          model(next)
        ) : (
          <ProviderIcon provider={next.provider} size={13} />
        )}
        {others ? (
          <T size={font.caption} tone="text2">
            {modelChanged || !before ? `· ${others}` : others}
          </T>
        ) : null}
      </View>
    )
  }
  return (
    <View
      // One element for the screen reader, unless it holds buttons, which that would hide from it.
      accessible={!undo && !item.pending && !item.held && !loginChange}
      accessibilityRole="text"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, marginVertical: space.s }}
    >
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.line2 }} />
      <View style={{ maxWidth: '88%', alignItems: 'center', gap: 2 }}>
        {change ?? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s }}>
            {Icon ? <Icon size={13} color={item.failed ? c.bad : c.text2} style={{ flexShrink: 0 }} /> : null}
            <T
              size={font.caption}
              tone={item.failed ? 'bad' : 'text2'}
              numberOfLines={2}
              style={{ textAlign: 'center', flexShrink: 1 }}
            >
              {title}
            </T>
            <RepeatCount count={item.repeats} />
          </View>
        )}
        {item.detail ? (
          <T size={font.caption} tone="text3" style={{ textAlign: 'center' }}>
            {item.detailIsCopy ? say(item.detail) : item.detail}
          </T>
        ) : null}
        {item.pending ? (
          <Button
            kind="link"
            size="sm"
            title={say('Cancel')}
            accessibilityLabel={say('Cancel the model change')}
            onPress={() => {
              cancelPending()
            }}
            style={{ marginTop: 2 }}
          />
        ) : null}
        {item.held && item.settings && chat.sessionId ? (
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.l, marginTop: 2 }}
          >
            <Button
              kind="link"
              size="sm"
              title={say('Change now and stop them')}
              disabled={undoing}
              onPress={() => configure(item.settings!, 'now')}
            />
            {item.previous ? (
              <Button
                kind="link"
                size="sm"
                title={say('Cancel')}
                accessibilityLabel={say('Cancel the model change')}
                disabled={undoing}
                onPress={() => configure(item.previous!)}
              />
            ) : null}
          </View>
        ) : null}
        {loginChange ? (
          <WaitingThreadsLogin chat={chat} noteId={item.id} settings={loginChange} at={item.chosen?.at} />
        ) : null}
        {undo ? (
          <Button
            kind="link"
            size="sm"
            title={undoing ? say('Switching back…') : say('Switch back')}
            accessibilityLabel={item.previous ? say('Switch back to {0}', { 0: backTo(item.previous) }) : undefined}
            disabled={undoing}
            onPress={undo}
            style={{ marginTop: 2 }}
          />
        ) : null}
      </View>
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.line2 }} />
    </View>
  )
}

/** "Worked for 12m 48s": a finished turn's routine steps, collapsed until tapped. */
function TurnSummary({
  label,
  memoryKey,
  running,
  empty = false,
  computerId,
  inside = NO_KEYS,
  children,
}: {
  label: string
  /** The summary's id, which stays the same as the turn grows. */
  memoryKey: string
  computerId: string
  running?: Extract<TranscriptItem, { kind: 'summary' }>['running']
  /** A turn still running: its steps show under this row instead of folding into it, so there is nothing to open. */
  empty?: boolean
  /** The disclosures of the steps it folds. */
  inside?: readonly string[]
  children: ReactNode
}) {
  const say = useSay()
  const { c } = useTheme()
  const [chosen, setOpen] = useRememberedOpen(`summary:${memoryKey}`)
  // A step the person opened while the turn ran keeps the steps in view when it ends.
  const open = useKeptOpen(`summary:${memoryKey}`, inside) || chosen
  // Unreachable, the host cannot say the turn still runs, so nothing counts; back online it reads the true time at once.
  const online = useStoreValue((store) => store.isOnline(computerId))
  const since = online ? running?.since : undefined
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (since === undefined) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
  return (
    <View style={{ gap: space.m }}>
      <Pressable
        accessibilityRole={empty ? 'text' : 'button'}
        accessibilityState={empty ? undefined : { expanded: open }}
        disabled={empty}
        onPress={() => {
          tap()
          setOpen(!open)
        }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingTop: 6,
          paddingBottom: 8,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: c.line,
        }}
      >
        {/* A section heading over the steps, so its chevron stays beside the label as on the desktop; the row is the target. */}
        <T size={font.control} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
          {!running
            ? label
            : since !== undefined
              ? (() => {
                  const time = elapsedText(Math.max(0, now - since))
                  const at = running.text.lastIndexOf('{0}')
                  return at >= 0 ? `${running.text.slice(0, at)}${time}${running.text.slice(at + 3)}` : running.text
                })()
              : `${say('Last known')} · ${label}`}
        </T>
        {empty ? null : <Disclosure open={open} color={c.text2} />}
      </Pressable>
      <Collapse open={open && !empty}>
        {/* Folded steps read as one list, as tool rows inside a group do. */}
        <View style={{ gap: space.xs }}>{children}</View>
      </Collapse>
    </View>
  )
}

/**
 * The person's message. A message still on its way is drawn by this same bubble, so the host's copy taking its place
 * changes nothing on screen; `waiting` marks one held on the phone.
 */
export function UserBubble({
  text,
  attachments,
  chat,
  computerId,
  waiting = false,
}: {
  text: string
  attachments?: Attachment[]
  chat?: Chat
  /** The host of a message still on its way, which has no thread item yet. */
  computerId?: string
  waiting?: boolean
}) {
  const { c, textSize } = useTheme()
  // The same line height as a reply, when the message is drawn as plain text.
  const prose = phoneProse('reply', TEXT_SCALE[textSize], font)
  const say = useSay()
  const [expanded, setExpanded] = useState(false)
  const [quoteOpen, setQuoteOpen] = useState<string>()
  const menu = useContext(MessageMenu)
  // The row this message is; one still on its way has none, and comes after every row.
  const row = useContext(GalleryItem)
  const actions = useContext(ReferenceContext)
  const segments = composerDraft(text + ' ').segments
  const quotes = segments.filter((part): part is DraftChip => part.kind === 'quote')
  const quoteLabels = useRef<string[]>([])
  quoteLabels.current = quotes.map((part) => part.label)
  // The same actions while the message is, so its Markdown is not drawn again on every render.
  const quoteActions = useMemo(
    () => ({
      ...actions,
      openQuote: (index: number) => {
        setQuoteOpen(quoteLabels.current[index])
      },
    }),
    [actions],
  )
  // A quote is a chip where it was written, as on the desktop, and what was written after it sits beside it.
  const afterQuote = (index: number) => segments[index - 1]?.kind === 'quote'
  const last = segments.length - 1
  const words = (source: string, index: number) =>
    (index === last ? source.slice(0, -1) : source).replace(/^\n+/, afterQuote(index) ? '' : '$&')
  let quoteIndex = 0
  const body = segments.map((part, index) => {
    if (part.kind === 'text') return words(part.source, index)
    if (part.kind === 'quote') {
      const at = quoteIndex++
      return (
        <Fragment key={index}>
          <ReferenceBadge
            chip={{ ...draftChip(part), label: shortQuote(part.label), title: `${say('Quote')}: ${part.label}` }}
            onPress={() => quoteActions.openQuote(at)}
          />
          {index < last ? ' ' : null}
        </Fragment>
      )
    }
    if (part.kind === 'thread')
      return <ReferenceBadge key={index} chip={draftChip(part)} onPress={() => actions.openThread?.(part.target!)} />
    if (part.kind === 'pull-request')
      return (
        <ReferenceBadge
          key={index}
          chip={draftChip(part)}
          onPress={() => (actions.openPullRequest ?? actions.openUrl)(part.target!)}
          onHold={() => (actions.linkMenu ?? openLinkMenu)(part.target!)}
        />
      )
    return part.kind === 'file' ? (
      <ReferenceBadge key={index} chip={draftChip(part)} onPress={() => actions.openFile(part.target ?? part.label)} />
    ) : (
      <ReferenceBadge key={index} chip={draftChip(part)} />
    )
  })
  const hasText = segments.some((part) => part.kind !== 'text' || part.source.trim())
  // Markdown lays out blocks, so a message with inline badges stays one line of text and keeps them in place. The native
  // Markdown view draws references and quotes as chips itself, so there the message stays Markdown and selectable.
  quoteIndex = 0
  const plain =
    hasText && (nativeMarkdown || segments.every((part) => part.kind === 'text'))
      ? segments
          .map((part, index) => {
            if (part.kind === 'text') return words(part.source, index)
            // A saved secret reads as its name, as in the message box; its file is for the agent.
            if (part.kind === 'secret') return `🔑 ${part.label.replace(/[\\`*_[\]<>]/g, '\\$&')}`
            // A pull request is a web link the native view would draw as one; its own scheme draws it as a chip.
            if (part.kind === 'pull-request') return pullRequestChipLink(part.source, part.target!)
            if (part.kind !== 'quote') return part.source
            const before = segments[index - 1]
            // Its own paragraph: a line right above it would otherwise run into the chip.
            const lead = before?.kind === 'text' && before.source.trim() && !before.source.endsWith('\n\n') ? '\n' : ''
            // What was written after it sits beside it, as the message box shows it.
            return `${lead}${quoteLink(part.label, quoteIndex++)}${index < last ? ' ' : ''}`
          })
          .join('')
          .trim()
      : null
  // Code and tables scroll sideways, which needs a width to scroll within: a bubble that only fits its content gave
  // them none, so it came out shorter than its own content and was drawn over the reply below.
  const wide = plain !== null && /^\s*(```|~~~|\|.*\|)/m.test(plain)
  const chipsLong =
    plain === null &&
    hasText &&
    messagePreview(segments.map((part) => (part.kind === 'text' ? part.source : part.label)).join('')) !== null
  return (
    <View
      style={{
        alignSelf: 'flex-end',
        ...(wide ? { width: '86%' } : { maxWidth: '86%' }),
        gap: space.s,
        alignItems: wide ? 'stretch' : 'flex-end',
      }}
    >
      {attachments?.length && (chat?.computerId ?? computerId) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
          {attachments.map((file) => (
            <AttachmentTile key={file.id} file={file} computerId={(chat?.computerId ?? computerId)!} />
          ))}
        </View>
      ) : null}
      {hasText ? (
        <View
          style={{
            backgroundColor: c.raised,
            opacity: waiting ? 0.6 : 1,
            borderRadius: radius.m,
            borderBottomRightRadius: radius.xs,
            paddingHorizontal: space.m + 2,
            paddingVertical: space.s + 2,
            gap: space.s,
            // Drawn on every bubble, so marking one held on the phone does not change its size; a hairline, as the
            // phone's cards draw theirs, so the edge stays as light as theirs on a dense screen.
            borderWidth: StyleSheet.hairlineWidth,
            borderStyle: waiting ? 'dashed' : 'solid',
            borderColor: waiting ? c.line2 : c.line,
          }}
        >
          {plain !== null ? (
            <ReferenceContext.Provider value={quoteActions}>
              <LongMessage
                text={plain}
                expanded={expanded}
                label={expanded ? say('Show less') : say('Show more')}
                accent={c.accent}
                onToggle={() => {
                  tap()
                  setExpanded((open) => !open)
                }}
              />
            </ReferenceContext.Provider>
          ) : hasText ? (
            <>
              {/* Inline chips keep this one run of text, so a long one folds by lines, by the same rule as plain text. */}
              <T
                tone="text"
                size={prose.size}
                style={{ lineHeight: prose.lineHeight }}
                numberOfLines={chipsLong && !expanded ? FOLDED_LINES : undefined}
              >
                {body}
              </T>
              {chipsLong ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  hitSlop={8}
                  onPress={() => {
                    tap()
                    setExpanded((open) => !open)
                  }}
                >
                  <T size={font.control} weight="500" style={{ color: c.accent }}>
                    {expanded ? say('Show less') : say('Show more')}
                  </T>
                </Pressable>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}
      {quotes.length ? (
        <QuoteSheet
          quote={quoteOpen}
          onClose={() => setQuoteOpen(undefined)}
          // Once the sheet has closed: going there can take this row, and its sheet, off the page.
          onFind={menu ? (quote) => void afterDismissals(() => menu.showQuote(quote, row)) : undefined}
        />
      ) : null}
    </View>
  )
}

/** Terminal output, picked elements, artifacts and review comments a sent message carried, under its bubble as on the desktop. */
function SentContextChips({ raw, computer }: { raw: string; computer: string }) {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const context = useMemo(() => sentContext(raw), [raw])
  const [open, setOpen] = useState<number | null>(null)
  const [openElement, setOpenElement] = useState<number | null>(null)
  if (!hasSentContext(context)) return null
  const where = (comment: SentReviewComment) => {
    if (comment.scope === 'file') return say('File')
    const lines = comment.endLine !== comment.line ? `${comment.line}–${comment.endLine}` : String(comment.line)
    const many = comment.endLine !== comment.line
    if (comment.side === 'old') return say(many ? 'Old lines {0}' : 'Old line {0}', { 0: lines })
    return say(many ? 'Lines {0}' : 'Line {0}', { 0: lines })
  }
  const shown = open === null ? null : context.terminal[open]
  const shownElement = openElement === null ? null : context.elements[openElement]
  return (
    <View
      style={{ alignSelf: 'flex-end', maxWidth: '86%', gap: space.xs, alignItems: 'flex-end', marginTop: space.xs }}
    >
      {context.comments.map((comment, index) => (
        <View
          key={`comment-${index}`}
          style={{ backgroundColor: c.fill, borderRadius: radius.m, padding: space.s, gap: 2, alignSelf: 'stretch' }}
        >
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {comment.path} · {where(comment)}
          </T>
          <T size={font.control}>{comment.text}</T>
        </View>
      ))}
      {context.artifacts.length || context.terminal.length || context.elements.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, justifyContent: 'flex-end' }}>
          {context.artifacts.map((item) => (
            <Chip
              key={`${item.id}:${item.version}`}
              small
              icon={AppWindow}
              label={`${item.title} v${item.version}`}
              maxLabelWidth={220}
              accessibilityLabel={say('Asked about {0}', { 0: item.title })}
              onPress={() => {
                router.push({ pathname: '/artifact/[computer]/[id]', params: { computer, id: item.id } })
              }}
            />
          ))}
          {context.terminal.map((item, index) => (
            <Chip
              key={`terminal-${index}`}
              small
              icon={SquareTerminal}
              label={terminalAttachmentLabel(item, say)}
              selected={open === index}
              maxLabelWidth={220}
              accessibilityHint={say('Shows the terminal output sent with this message')}
              onPress={() => {
                setOpen((current) => (current === index ? null : index))
              }}
            />
          ))}
          {context.elements.map((item, index) => (
            <Chip
              key={`element-${index}`}
              small
              icon={MousePointerClick}
              label={elementAttachmentLabel(item)}
              selected={openElement === index}
              maxLabelWidth={220}
              accessibilityHint={say('Shows the page element sent with this message')}
              onPress={() => {
                setOpenElement((current) => (current === index ? null : index))
              }}
            />
          ))}
        </View>
      ) : null}
      {shown ? (
        <View style={{ backgroundColor: c.fill, borderRadius: radius.m, padding: space.s, alignSelf: 'stretch' }}>
          <T size={font.caption} style={{ fontFamily: font.mono }} numberOfLines={30} selectable>
            {shown.text}
          </T>
        </View>
      ) : null}
      {shownElement ? (
        <View
          style={{ backgroundColor: c.fill, borderRadius: radius.m, padding: space.s, gap: 2, alignSelf: 'stretch' }}
        >
          <T size={font.caption} tone="text2" numberOfLines={2} selectable>
            {shownElement.component
              ? `${shownElement.component.name}${shownElement.component.source ? ` · ${shownElement.component.source}` : ''}`
              : shownElement.title || shownElement.url}
          </T>
          <T size={font.caption} style={{ fontFamily: font.mono }} numberOfLines={3} selectable>
            {shownElement.selector}
          </T>
          <T size={font.caption} style={{ fontFamily: font.mono }} tone="text2" numberOfLines={20} selectable>
            {shownElement.html}
          </T>
        </View>
      ) : null}
    </View>
  )
}

/** The lines a long sent message with inline chips keeps folded, as many as a plain one's preview. */
const FOLDED_LINES = 12

/** A sent message, or only its beginning with a control to show the rest when it is long. */
function LongMessage({
  text,
  expanded,
  label,
  accent,
  onToggle,
}: {
  text: string
  expanded: boolean
  label: string
  accent: string
  onToggle: () => void
}) {
  const preview = useMemo(() => messagePreview(text), [text])
  const marks = useContext(TextMarkContext)
  // Words a find or quote led to past the preview show the whole message, or they would be highlighted out of sight.
  const reveal = useMemo(
    () => Boolean(preview && marks?.length && markSource(preview, marks) === null),
    [preview, marks],
  )
  if (!preview) return <Markdown text={text} />
  return (
    <>
      <Markdown text={expanded || reveal ? text : preview} />
      {reveal && !expanded ? null : (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} hitSlop={8} onPress={onToggle}>
          <T size={font.control} weight="500" style={{ color: accent }}>
            {label}
          </T>
        </Pressable>
      )}
    </>
  )
}

type ToolItem = Extract<TranscriptItem, { kind: 'tool' }>

/**
 * What a tool says: Ramu's own tools what they did (Saved memory “…”), file tools verb and file name, the rest as sent.
 * A failed file or untitled call says what it could not do ("Couldn’t run pnpm test").
 */
function toolWords(
  item: ToolItem,
  language: Language,
  running: boolean,
): { verb: string; subject: string; code?: string } {
  const failed = item.status === 'failed'
  if (item.ramu)
    return { verb: translate(language, running ? item.ramu.running : item.ramu.done), subject: item.ramu.subject ?? '' }
  const say = (text: string, values?: Record<string, string | number>) => translate(language, text, values)
  // Reads, edits and writes name the file; every other call reads as the desktop's row does.
  if (item.file)
    return {
      verb: say(toolVerb(item.verb, running, failed)),
      subject: `${item.file.name}${item.file.others ? ` ${say('+{count} more', { count: item.file.others })}` : ''}`,
      code: item.file.name,
    }
  const words = toolRowWords(item.source, item.source.kind, running, say, failed)
  return { verb: words.verb, subject: words.subject, ...(words.code ? { code: words.subject } : {}) }
}

/** `live`: the newest group of a running turn, so its headline names the latest call, as the desktop's does. */
function ToolGroup({
  item,
  chat,
  live,
}: {
  item: Extract<TranscriptItem, { kind: 'tools' }>
  chat: Chat
  live: boolean
}) {
  const { c } = useTheme()
  const language = useAppLanguage()
  const say = useSay()
  const groupKey = `tools:${item.tools[0]?.id ?? item.id}`
  const [chosen, setOpen] = useRememberedOpen(groupKey)
  // A call or thought the person opened stays in view when a later step joins it into this group.
  const open = useKeptOpen(groupKey, item.entries.flatMap(openKeysOf)) || chosen
  const { current, running, failed } = toolActivity(item.tools, (tool) =>
    tool.status === 'in_progress' ? 'running' : tool.status === 'failed' ? 'failed' : 'done',
  )
  const shown = live && !running ? (item.tools.at(-1) ?? current) : current
  const words = shown ? toolWords(shown, language, shown.status === 'in_progress') : null
  // A heavy command waiting for room on the host says so, and how many are ahead, instead of reading as running.
  const queued = shown?.status === 'in_progress' ? queuedCall(chat.hold, shown.id) : null
  // The live group's newest step may be a thought, so its headline reads what the agent is considering now.
  const latest = item.entries.at(-1)
  const thought = live && !running && latest?.kind === 'thinking' ? latest : undefined
  // Until the live group settles, its latest thought stays under the headline, between calls too, instead of hiding in
  // the closed group the moment a call finishes.
  const lastThought = live && !thought ? item.entries.findLast((entry) => entry.kind === 'thinking') : undefined
  const lastThoughtLine = lastThought ? thoughtEnding(lastThought.text) : ''
  const settled = useMemo(() => settledGroupRow(item.tools, say), [item.tools, say])
  const headline = thought
    ? thoughtLine(thought.text, true) || say('Thinking')
    : queued
      ? say(queued.full, queued.values)
      : live || running || failed
        ? `${words?.verb ?? ''} ${words?.subject ?? ''}`.trim()
        : // A settled group reads as the desktop's does: "Ran pnpm test, Read 3 files".
          settled.title
  // While it works the group wears its newest call's mark; settled, its own (see `settledGroupRow`).
  const markIcon: WorkRowMark = live || running ? (shown ? toolMark(shown) : 'other') : settled.icon
  // While working, only the words shimmer; the icon stays still, as on the desktop.
  const tint = c.text2
  const failedLabel = failed > 1 ? say('{0} failed', { 0: failed }) : failed ? say('Failed') : undefined
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen(!open)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: WORK_ROW }}
      >
        <WorkRowIcon icon={thought ? 'think' : markIcon} color={tint} failedLabel={thought ? undefined : failedLabel} />
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* The line changes in place: the next call, a new paragraph of thought or the summary once the group settles
              takes its place at once, so the row never seems to jump between tools. */}
          <ActivityText active={(running > 0 || live) && !queued}>{headline}</ActivityText>
        </View>
        <Disclosure open={open} color={c.text2} />
      </Pressable>
      {/* While the group is live its latest thought stays under the headline. The line is kept even when empty, so the
          end of the chat does not move as thoughts and steps come and go; it leaves with the newer row that ends the
          group's turn. */}
      {!open && live ? <LiveLine thought={lastThoughtLine} /> : null}
      <Collapse open={open}>
        <View style={{ gap: space.xs }}>
          {item.entries.map((entry, index) =>
            entry.kind === 'thinking' ? (
              <ThinkingRow
                key={entry.id}
                id={entry.id}
                text={entry.text}
                live={live && index === item.entries.length - 1}
              />
            ) : entry.kind === 'note' ? (
              <CommandNote key={entry.id} command={entry.command!} repeats={entry.repeats} chat={chat} />
            ) : (
              <ToolRow key={entry.id} item={entry} chatId={chat.id} />
            ),
          )}
        </View>
      </Collapse>
    </View>
  )
}

function PlanCard({ item }: { item: Extract<TranscriptItem, { kind: 'plan' }> }) {
  const { c } = useTheme()
  const language = useAppLanguage()
  const [open, setOpen] = useState(true)
  return (
    <View style={{ gap: space.s }}>
      <TouchRow
        height={32}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen((value) => !value)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}
      >
        <T weight="600" size={font.control} style={{ flex: 1 }}>
          {translate(language, 'Plan')} · {planDone(item.entries)}/{item.entries.length}
        </T>
        <Disclosure open={open} color={c.text2} />
      </TouchRow>
      <Collapse open={open}>
        <View style={{ gap: space.s }}>
          {item.entries.map((entry, index) => (
            <View key={index} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
              <View style={{ paddingTop: 1 }}>
                <StatusGlyph status={PLAN_STEPS[entry.status].glyph} label={null} />
              </View>
              <T
                size={font.control}
                tone="text2"
                style={{ flex: 1 }}
                accessibilityLabel={`${entry.content}, ${translate(language, PLAN_STEPS[entry.status].label)}`}
              >
                {entry.content}
              </T>
            </View>
          ))}
        </View>
      </Collapse>
    </View>
  )
}

/** A refusal by Ramu's own tools in the person's words, under its closed row, as on the desktop. */
function ToolRefusal({ output }: { output: string | undefined }) {
  const say = useSay()
  const line = knownToolFailure(output, say)
  if (!line) return null
  return (
    <T size={font.caption} tone="text2" numberOfLines={2} style={{ marginLeft: 22, marginBottom: 4 }}>
      {line}
    </T>
  )
}

/** Where no host can be asked, an output left on it cannot be read. */
const noToolText = () => Promise.resolve(null)

/** The height of a closed row of work in the transcript: a call, a thought or a group. */
const WORK_ROW = 32

/**
 * The line under the newest closed row of work while the turn runs: its latest thought, or room for one. A call, a
 * thought and a group all keep it, so the chat does not move when one becomes another.
 */
function LiveLine({ thought = '' }: { thought?: string }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, marginLeft: 1 }}>
      {thought ? <Lightbulb size={12} color={c.text2} /> : null}
      <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
        {thought || ' '}
      </T>
    </View>
  )
}

/** `alone`: a row of its own in the transcript, as tall as the group it may become; inside a group it is compact. */
function ToolRow({
  item,
  chatId,
  alone = false,
  live = false,
}: {
  item: Extract<TranscriptItem, { kind: 'tool' }>
  chatId?: string
  alone?: boolean
  /** The newest row of a running turn. */
  live?: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const storeLanguage = useAppLanguage()
  const [open, setOpen] = useRememberedOpen(`tool:${item.id}`)
  const [log, setLog] = useState<LogTab | null>(null)
  // Once opened the sheet stays mounted, so it can leave the screen when it closes.
  const logOpened = useRef(false)
  if (log) logOpened.current = true
  const references = useContext(ReferenceContext)
  // Reads and edits name a file; tapping it opens that file like the desktop's tool rows do.
  const filePath =
    item.file?.path ??
    (item.tool === 'read' || item.tool === 'edit'
      ? item.subject.match(/[\w@~./-]+\.[A-Za-z0-9]+(?::\d+(?::\d+)?)?/)?.[0]
      : undefined)
  const diffs = item.diffs ?? []
  const images = item.images ?? []
  const output = useMemo(() => item.output ?? toolOutput(undefined, item.detail), [item.output, item.detail])
  const openable = Boolean(
    item.detail ||
    output.parts.length ||
    item.input ||
    diffs.length ||
    item.file ||
    item.ramu?.facts.length ||
    images.length ||
    item.approval,
  )
  const approvalInfo = item.approval ? approvalOutcome(item.approval.outcome, item.approval.pattern) : null
  const running = item.status === 'in_progress'
  const failed = item.status === 'failed'
  const words = toolWords(item, storeLanguage, running)
  const title = `${words.verb} ${words.subject}`.trim()
  const facts = item.ramu?.facts ?? []
  const background = useContext(BackgroundTool)
  const openGoal = useContext(MessageMenu)?.openGoal
  const goalTool =
    item.source.ramu === 'set_goal' || item.source.ramu === 'update_goal' || item.source.ramu === 'get_goal'
  const movable = !!background && running && !item.ramu && item.verb === 'Bash'
  // The row as the desktop draws it too: its mark, its line, how it stands and the quiet tag beside it.
  const model = toolWorkRow({
    name: item.source.name,
    kind: item.source.kind,
    title,
    ramu: !!item.ramu,
    image: images.length > 0,
    failed,
    running,
    ended: !running,
    movable,
    code: words.code,
  })
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open, disabled: !openable }}
          disabled={!openable}
          onPress={() => {
            tap()
            setOpen((o) => !o)
          }}
          // Compact like the rows around it; the full-width row and the slop keep it easy to hit.
          hitSlop={{ top: 4, bottom: 4 }}
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            ...(alone ? { minHeight: WORK_ROW } : { paddingVertical: 4 }),
          }}
        >
          {/* The call's own mark, running or done, as on the desktop: only its words shimmer while it runs. */}
          <WorkRowIcon icon={model.icon} color={c.text2} failedLabel={failed ? say('Failed') : undefined} />
          {/* One line in one quiet colour, as the desktop's tool rows read: the verb in the chat's sans, then what it ran
            or touched in the code face, cut at the end. */}
          <View accessible accessibilityLabel={title} style={{ flex: 1, minWidth: 0 }}>
            <ActivityText active={model.shimmer} code={model.code}>
              {model.title}
            </ActivityText>
          </View>
          {item.file?.added || item.file?.removed ? (
            <T size={font.caption} mono>
              {item.file.added ? <T size={font.caption} mono tone="ok">{`+${item.file.added}`}</T> : null}
              {item.file.added && item.file.removed ? ' ' : null}
              {item.file.removed ? <T size={font.caption} mono tone="bad">{`−${item.file.removed}`}</T> : null}
            </T>
          ) : null}
          {approvalInfo ? (
            <View
              accessibilityLabel={say(approvalInfo.label)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
            >
              {approvalInfo.state === 'allowed' ? (
                <Check size={12} color={c.ok} />
              ) : (
                <X size={12} color={approvalInfo.state === 'denied' ? c.bad : c.text2} />
              )}
              <T
                size={font.caption}
                tone={approvalInfo.state === 'allowed' ? 'ok' : approvalInfo.state === 'denied' ? 'bad' : 'text2'}
              >
                {say(approvalInfo.markLabel)}
              </T>
            </View>
          ) : null}
          {openable ? <Disclosure open={open} color={c.text2} /> : null}
        </Pressable>
        {/* A quiet tag beside the line, in the row's own muted tone: pressing it sends the command to the background.
            It sits beside the row's button rather than in it, so pressing it never opens the row. */}
        {model.tag?.action === 'background' && background ? (
          <QuietLink
            label={say(model.tag.label)}
            busyLabel={say('Moving to background…')}
            hint={say('Let the agent carry on while this keeps running')}
            onPress={() => background(item.id)}
          />
        ) : null}
        {goalTool && openGoal ? <GoalLink onPress={openGoal} /> : null}
      </View>
      {open ? null : failed ? (
        <ToolRefusal output={item.detail} />
      ) : alone && live ? (
        <View style={{ marginTop: space.xs }}>
          <LiveLine />
        </View>
      ) : null}
      <Collapse open={open}>
        <>
          {item.approval ? <ToolApprovalSection approval={item.approval} chatId={chatId} /> : null}
          {/* Opened, a file tool shows where the file lives and opens it; an edit shows its diff instead of raw input. */}
          {filePath ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${translate(storeLanguage, 'Open file')} ${filePath}`}
              onPress={() => {
                references.openFile(filePath)
              }}
              hitSlop={6}
              style={{ marginTop: 2, flexDirection: 'row', gap: space.s, alignItems: 'center' }}
            >
              <T size={font.caption} mono tone="text2" numberOfLines={1} ellipsizeMode="head" style={{ flexShrink: 1 }}>
                {filePath}
              </T>
              <T size={font.caption} weight="600" tone="accent">
                {translate(storeLanguage, 'Open file')}
              </T>
            </Pressable>
          ) : null}
          {facts.length ? (
            <View style={{ marginTop: 4, gap: 4 }}>
              {facts.map((fact) => (
                <View key={fact.label} style={{ flexDirection: 'row', gap: space.m }}>
                  <T size={font.caption} tone="text2" style={{ width: 64 }}>
                    {translate(storeLanguage, fact.label)}
                  </T>
                  <View style={{ flex: 1 }}>
                    <ClampedText text={fact.value} lines={4} size={font.caption} tone="text2" />
                  </View>
                </View>
              ))}
            </View>
          ) : null}
          {diffs.map((diff, index) => (
            <View key={index} style={{ marginTop: 4 }}>
              <DiffLines file={changedFile(diff.path, '', diff.oldText ?? '', diff.newText)} />
            </View>
          ))}
          {item.cleared !== undefined ? (
            <T size={font.caption} tone="text2" style={{ marginTop: 4 }}>
              {translate(storeLanguage, 'Details cleared after {0} days', { 0: String(item.cleared) })}
            </T>
          ) : null}
          {!diffs.length || failed ? (
            <ToolLogPreview
              input={item.input}
              output={output}
              summary={item.detail}
              failed={failed}
              running={running}
              onOpen={setLog}
            />
          ) : null}
          {images.length ? (
            <View style={{ gap: space.s, marginTop: space.s }}>
              {images.map((image, n) => (
                <ImageBlock key={`${image.uri.slice(0, 80)}-${n}`} uri={image.uri} alt={image.alt} />
              ))}
            </View>
          ) : null}
        </>
      </Collapse>
      {logOpened.current ? (
        <ToolLogSheet
          tab={log}
          onTab={setLog}
          onClose={() => setLog(null)}
          title={title}
          input={item.input}
          output={output}
          read={references.toolText ?? noToolText}
        />
      ) : null}
    </View>
  )
}

function AgentsGroup({ item, chat }: { item: Extract<TranscriptItem, { kind: 'agents' }>; chat: Chat }) {
  return <Helpers item={item} chat={chat} />
}

/**
 * A sent answer, read like the agent's other activity as on the desktop: one line that leads back to the question's
 * card, then each question with the answer given under it, so the thread reads what was decided without scrolling up.
 */
function AnsweredNote({ requestId, body }: { requestId: string; body: string }) {
  const { c } = useTheme()
  const say = useSay()
  const menu = useContext(MessageMenu)
  const pairs = answerPairs(body)
  return (
    <View style={{ gap: space.xs, maxWidth: '100%' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={say('Show the question')}
        hitSlop={6}
        onPress={() => {
          menu?.goTo(requestId)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 }}
      >
        <MessageCircleQuestion size={14} color={c.text2} />
        <T size={font.control} tone="text2">
          {pairs.length === 1 ? say('Answered 1 question') : say('Answered {0} questions', { 0: pairs.length })}
        </T>
        <ArrowUp size={13} color={c.text2} />
      </Pressable>
      <View style={{ gap: space.s, paddingLeft: 20 }}>
        {pairs.map((pair, index) => (
          <View key={index} style={{ gap: 2, minWidth: 0 }}>
            {pair.question ? (
              <T size={font.caption} tone="text2" numberOfLines={2}>
                {questionPreview(pair.question)}
              </T>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, minWidth: 0 }}>
              <CornerDownRight size={12} color={c.text2} style={{ marginTop: 3 }} />
              <T size={font.caption} numberOfLines={3} copyable={pair.answer} style={{ flex: 1 }}>
                {pair.answer}
              </T>
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

/** An answered question, as on the desktop: one line with how it ended, opening to each question and its answer. */
function QuestionHistory({ item, chatId }: { item: QuestionItem; chatId: string }) {
  const { c } = useTheme()
  const say = useSay()
  const [open, setOpen] = useRememberedOpen(`question:${item.id}`)
  const outcome =
    item.outcome === 'dismissed'
      ? 'Dismissed'
      : item.outcome === 'obsolete'
        ? 'No longer needed'
        : item.outcome === 'cancelled'
          ? 'Cancelled'
          : 'Answered'
  const count =
    item.questions.length === 1 ? say('Asked a question') : say('Asked {0} questions', { 0: item.questions.length })
  const summary = questionPreview(item.questions[0]?.question ?? '')
  return (
    <ResolvedRow
      icon={<MessageCircleQuestion size={14} color={c.text2} />}
      label={`${count} · ${say(outcome)}${item.reason ? `: ${item.reason}` : ''}${summary ? ` · ${summary}` : ''}`}
      open={open}
      onOpenChange={setOpen}
    >
      <Card style={{ padding: space.m, gap: space.m, backgroundColor: c.fill }}>
        <QuestionFiles chatId={chatId}>
          {item.questions.map((question) => (
            <QuestionHistoryEntry
              key={question.id ?? question.question}
              question={question}
              answer={item.answers?.[question.id ?? question.question]}
            />
          ))}
        </QuestionFiles>
      </Card>
    </ResolvedRow>
  )
}

function QuestionHistoryEntry({ question, answer }: { question: AgentQuestion; answer?: string }) {
  const { c } = useTheme()
  const language = useAppLanguage()
  const [open, setOpen] = useState(false)
  const selected = new Set(answer ? (question.multiSelect ? answer.split(', ') : [answer]) : [])
  return (
    <View style={{ gap: space.s }}>
      <QuestionText text={question.question} muted />
      {question.options.length ? (
        // Apart from the question, whose links and pictures take their own taps.
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          onPress={() => {
            tap()
            setOpen((value) => !value)
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start' }}
        >
          <T size={font.caption} tone="text2">
            {translate(language, 'Choices')}
          </T>
          <Disclosure open={open} color={c.text2} />
        </Pressable>
      ) : null}
      <Collapse open={open}>
        <View style={{ gap: space.s }}>
          {question.options.map((option) => (
            <Option
              key={option.label}
              label={option.label}
              description={optionDescription(option.description)}
              selected={selected.has(option.label)}
              multi={question.multiSelect}
            />
          ))}
        </View>
      </Collapse>
      {answer ? (
        <View style={{ gap: space.xs, backgroundColor: c.raised, padding: space.m, borderRadius: radius.s }}>
          <T size={font.caption} tone="text2">
            {translate(language, 'Answer')}
          </T>
          <T size={font.control} weight="600" copyable={answer}>
            {answer}
          </T>
        </View>
      ) : (
        <T size={font.control} tone="text2">
          {translate(language, 'No answer')}
        </T>
      )}
    </View>
  )
}

type QuestionItem = Extract<TranscriptItem, { kind: 'question' }>

/** How tall a picture on a question draws: the choices under it stay on screen, and a tap opens it whole. */
const QUESTION_PICTURE_HEIGHT = 200

/** What was asked, drawn as a reply is. */
function QuestionText({ text, muted }: { text: string; muted?: boolean }) {
  return <Markdown text={text} density="compact" muted={muted} pictureHeight={QUESTION_PICTURE_HEIGHT} />
}

/**
 * A choice's description under its label. Words stay plain, so a tap anywhere on them picks the choice; one with a
 * picture is drawn, so the picture can be seen.
 */
const optionDescription = (text: string | undefined) =>
  !text ? undefined : text.includes('![') ? <QuestionText text={text} muted /> : questionPreview(text, text.length)

/**
 * Set where a request is answered in place (the activity sheet, Needs you): there is no message box to compete with, and
 * a sheet would open over a sheet.
 */
export const InlineRequests = createContext(false)

/**
 * Set on the thread screen, which opens a waiting approval as its sheet: the transcript then leaves it out, so it is
 * answered in one place, and keeps the answered line where it happened.
 */
export const ApprovalsAboveComposer = createContext(false)

/** Runs a step that needs its own screen; a sheet holding the card steps aside meanwhile and comes back. */
export const StepAside = createContext<(step: () => Promise<void>) => void>((step) => void step())
/** A project folder picked for a waiting request, kept while the sheet holding its card steps aside. */
const pickedParents = new Map<string, string>()

function PermissionSlot({ item, chatId }: { item: Extract<TranscriptItem, { kind: 'permission' }>; chatId: string }) {
  const above = useContext(ApprovalsAboveComposer)
  if (above && item.decision === undefined) return null
  return <PermissionCard item={item} chatId={chatId} />
}

/** Questions that already opened their sheet by themselves, so closing one never brings it back on its own. */
const autoOpenedQuestions = new Set<string>()

/**
 * The question whose sheet is open. Several waiting questions open one at a time: the next opens by itself once the
 * person closes or answers the one before.
 */
let openQuestion: string | null = null
const openQuestionListeners = new Set<() => void>()
function setOpenQuestion(key: string | null) {
  openQuestion = key
  for (const listener of openQuestionListeners) listener()
}
function useOpenQuestion() {
  return useSyncExternalStore(
    (listener) => {
      openQuestionListeners.add(listener)
      return () => openQuestionListeners.delete(listener)
    },
    () => openQuestion,
  )
}

/**
 * A question a thread this one started asks the person, shown where that thread was started as well: the same question,
 * answered in place, and the answer goes to the asking thread. The header opens that thread. Once the question no longer
 * waits, the card is one line saying how it ended.
 */
function ThreadQuestionCard({
  item,
  chat,
}: {
  item: Extract<TranscriptItem, { kind: 'thread-question' }>
  chat: Chat
}) {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const latestStore = useLatestStore()
  const asking = useStoreValue((store) =>
    store.chats.find((other) => other.computerId === chat.computerId && other.taskId === item.taskId),
  )
  const openThread = useOpenThread()
  const go = () =>
    router.push({ pathname: '/chat/[id]', params: { id: latestStore().resolveChat(chat.computerId, item.taskId) } })
  const first = questionPreview(item.dependsOn || item.questions[0]?.question || '')
  const provider = leadProvider(cardTask(asking))
  return (
    <TranscriptCard label={say('{0} asks', { 0: item.title })} wash={item.open ? 'need' : null}>
      <CardHeader
        icon={<MessageCircleQuestion size={14} color={c.text2} />}
        title={item.title}
        meta={item.open ? (provider ? providerNames[provider] : undefined) : first}
        mark={item.open ? provider : undefined}
        muted={!item.open}
        trailing={
          <T size={font.caption} weight={item.open ? '600' : '400'} tone={item.open ? 'need' : 'text2'}>
            {say(item.open ? 'Needs you' : threadQuestionEnd(item.outcome))}
          </T>
        }
        onPress={go}
        hint={say('Open thread')}
      />
      {item.open && asking ? (
        <CardBody>
          <InlineRequests.Provider value>
            {/* A place it asks the person to go is the asking thread's browser or screen, not this thread's. */}
            <OpenThreadViewer.Provider value={(viewer, tabId) => openThread(asking.id, { viewer, tabId })}>
              <QuestionCard
                item={{
                  kind: 'question',
                  id: item.requestId,
                  questions: item.questions,
                  ...(item.responseMode ? { responseMode: item.responseMode } : {}),
                  ...(item.grouping ? { grouping: item.grouping } : {}),
                }}
                chatId={asking.id}
              />
            </OpenThreadViewer.Provider>
          </InlineRequests.Provider>
        </CardBody>
      ) : null}
    </TranscriptCard>
  )
}

function QuestionCard({ item, chatId }: { item: QuestionItem; chatId: string }) {
  const inline = useContext(InlineRequests)
  if (item.answers) return <QuestionHistory item={item} chatId={chatId} />
  return inline ? <QuestionInline item={item} chatId={chatId} /> : <QuestionPrompt item={item} chatId={chatId} />
}

/**
 * A question may be answered away from its thread (Needs you, or the thread that started the asking one); its pictures
 * and links are still the asking thread's files.
 */
function QuestionFiles({ chatId, children }: { chatId: string; children: ReactNode }) {
  const chat = useStoreValue((store) => store.chats.find((entry) => entry.id === chatId))
  return chat ? <ChatReferences chat={chat}>{children}</ChatReferences> : children
}

/** The picks and typed answers for one request, kept as a draft until it is answered. */
function useQuestionAnswer(item: QuestionItem, chatId: string) {
  const store = useStore()
  const chat = store.chats.find((c) => c.id === chatId)
  const draftKey = `${chat?.computerId}:input:${chat?.sessionId}:${item.id}`
  let draft: { picked?: Record<string, string[]>; other?: Record<string, string> } = {}
  try {
    draft = JSON.parse(store.drafts[draftKey] ?? '{}')
  } catch {}
  const [picked, setPicked] = useState<Record<string, string[]>>(draft.picked ?? {})
  const [other, setOther] = useState<Record<string, string>>(draft.other ?? {})
  useEffect(() => {
    store.setDraft(draftKey, JSON.stringify({ picked, other }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [draftKey, picked, other] by design; the values it reads beyond these are current as of that run
  }, [draftKey, picked, other])
  const key = (q: AgentQuestion) => q.id ?? q.question
  const answered = (q: AgentQuestion) => (picked[key(q)]?.length ?? 0) > 0 || Boolean(other[key(q)]?.trim())
  const value = (q: AgentQuestion) => [...(picked[key(q)] ?? []), other[key(q)]?.trim()].filter(Boolean).join(', ')
  return {
    picked,
    other,
    started: item.questions.some(answered),
    ready: item.questions.every(answered),
    /** Separate questions can go back in one message with only the ones answered so far; related ones never can. */
    partial:
      item.grouping === 'independent' && !item.questions.every(answered) ? item.questions.filter(answered).length : 0,
    pick(q: AgentQuestion, label: string) {
      const selected = picked[key(q)]?.includes(label) ?? false
      setOther((old) => ({ ...old, [key(q)]: '' }))
      setPicked((old) => {
        const current = old[key(q)] ?? []
        const next = q.multiSelect
          ? selected
            ? current.filter((x) => x !== label)
            : [...current, label]
          : selected
            ? []
            : [label]
        return { ...old, [key(q)]: next }
      })
    },
    type(q: AgentQuestion, value: string) {
      setPicked((old) => ({ ...old, [key(q)]: [] }))
      setOther((old) => ({ ...old, [key(q)]: value }))
    },
    answered,
    submit() {
      store.answer(chatId, item.id, Object.fromEntries(item.questions.filter(answered).map((q) => [key(q), value(q)])))
    },
    /** Questions the agent marked as separate can each be sent on their own, as on the desktop. */
    sendOne(q: AgentQuestion) {
      store.answer(chatId, item.id, { [key(q)]: value(q) })
    },
    dismiss() {
      store.answer(chatId, item.id, { _: 'Dismissed' })
    },
  }
}

type QuestionAnswer = ReturnType<typeof useQuestionAnswer>

/**
 * A waiting question in the transcript: what is asked and one way to answer it. The answer is written in a sheet, which
 * covers the thread's message box, so only one field takes the keyboard and Submit clearly sends the answer.
 */
function QuestionPrompt({ item, chatId }: { item: QuestionItem; chatId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const state = useQuestionAnswer(item, chatId)
  const autoKey = `${chatId}:${item.id}`
  const openNow = useOpenQuestion()
  const open = openNow === autoKey
  const close = () => {
    if (openQuestion === autoKey) setOpenQuestion(null)
  }
  // An answered or vanished question frees the sheet for the next one.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- releases only on unmount
  useEffect(() => close, [autoKey])
  const [focused, setFocused] = useState(false)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => {
        setFocused(false)
        // Leaving the thread takes its question sheet with it.
        if (openQuestion === autoKey) setOpenQuestion(null)
      }
    }, [autoKey]),
  )
  const show = () => {
    // The message box may hold the keyboard; the sheet's field takes it instead.
    Keyboard.dismiss()
    setOpenQuestion(autoKey)
  }
  // Typing an answer brings Submit into view above the keyboard: the sheet keeps the field there, and Submit, below it,
  // stayed behind the keys.
  const form = useRef<import('react-native').ScrollViewInstance>(null)
  useEffect(() => {
    if (!open) return
    const shown = Keyboard.addListener('keyboardDidShow', () => form.current?.scrollToEnd({ animated: true }))
    return () => shown.remove()
  }, [open])
  // A question waiting while its thread is on screen opens once by itself, so answering takes no extra tap. Never
  // over a viewer or another sheet, or while one is leaving: it waits until the screen is clear.
  useEffect(() => {
    if (!focused || openQuestion !== null || autoOpenedQuestions.has(autoKey)) return
    return whenUncovered(() => {
      // Read live: questions arriving together wait side by side, and the first one takes the sheet.
      if (openQuestion !== null || autoOpenedQuestions.has(autoKey)) return
      autoOpenedQuestions.add(autoKey)
      show()
    }, SHEET_SETTLE_MS)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- show reads only autoKey; openNow re-runs it when a sheet closes
  }, [focused, openNow, autoKey])
  const [first, ...rest] = item.questions
  const asked = questionPreview(first?.question ?? '')
  const many = item.questions.length > 1
  return (
    <>
      <Card style={{ padding: space.m, gap: space.s, backgroundColor: c.raised2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <MessageCircleQuestion size={14} color={c.need} />
          <T size={font.caption} weight="600" tone="need" style={{ flex: 1 }}>
            {many ? say('{0} questions for you', { 0: item.questions.length }) : say('Question for you')}
          </T>
        </View>
        <T size={font.body} numberOfLines={3} style={{ lineHeight: 21 }}>
          {asked}
        </T>
        {rest.length ? (
          <T size={font.control} tone="text2" numberOfLines={2}>
            {rest.map((q) => questionPreview(q.question)).join(' · ')}
          </T>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Button
            title={say(state.started ? 'Continue answering' : 'Answer')}
            accessibilityLabel={`${say(state.started ? 'Continue answering' : 'Answer')}: ${asked}`}
            onPress={show}
          />
        </View>
      </Card>
      <Sheet
        open={open}
        onClose={close}
        title={
          many ? say('{0} questions for you', { 0: item.questions.length }) : first?.header || say('Question for you')
        }
        scroll={false}
        // Always full height: a question, its choices and a typed answer get the whole screen, not half of it.
        presentation="screen"
      >
        <SheetScrollView ref={form} style={{ flexGrow: 0 }}>
          <View style={{ paddingHorizontal: space.l, gap: space.l }}>
            <QuestionFiles chatId={chatId}>
              <QuestionForm item={item} state={state} headers={many} onLeave={close} />
            </QuestionFiles>
            <QuestionActions state={state} onDone={close} />
          </View>
        </SheetScrollView>
      </Sheet>
    </>
  )
}

/** The whole form in place, where nothing else on screen takes typing. */
function QuestionInline({ item, chatId }: { item: QuestionItem; chatId: string }) {
  const { c } = useTheme()
  const state = useQuestionAnswer(item, chatId)
  return (
    <Card style={{ padding: space.m, gap: space.m, backgroundColor: c.raised2 }}>
      <QuestionFiles chatId={chatId}>
        <QuestionForm item={item} state={state} headers />
      </QuestionFiles>
      <QuestionActions state={state} />
    </Card>
  )
}

/**
 * A question's options in the card: under each group's heading, the recommended one tagged, and the ones it keeps for
 * later behind "More options" until opened or picked.
 */
function QuestionOptions({
  q,
  picked,
  onPick,
}: {
  q: AgentQuestion
  picked: readonly string[]
  onPick: (label: string) => void
}) {
  const say = useSay()
  const [expanded, setExpanded] = useState(false)
  const { rows, hidden } = questionOptionRows(q.options, { expanded, picked: new Set(picked) })
  return (
    <>
      {rows.map(({ option, heading }) => (
        <Fragment key={option.label}>
          {heading ? (
            <T size={font.caption} weight="600" tone="text2" style={{ marginTop: space.xs }}>
              {heading}
            </T>
          ) : null}
          <Option
            label={q.open ? actionAnswerLabel(option.label, say) : option.label}
            {...(q.recommended === option.label ? { tag: say('Recommended') } : {})}
            description={optionDescription(option.description)}
            multi={q.multiSelect}
            selected={picked.includes(option.label)}
            onPress={() => onPick(option.label)}
          />
        </Fragment>
      ))}
      {hidden > 0 || expanded ? (
        <Button
          kind="ghost"
          title={hidden > 0 ? say('More options') : say('Show less')}
          onPress={() => setExpanded(!expanded)}
        />
      ) : null}
    </>
  )
}

function QuestionForm({
  item,
  state,
  headers,
  onLeave,
}: {
  item: QuestionItem
  state: QuestionAnswer
  headers: boolean
  /** Closes the sheet the form is in, so a place a question names can open over the thread. */
  onLeave?: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  // The last question left is sent with Submit, so it needs no button of its own.
  const separate = item.grouping === 'independent' && item.questions.length > 1
  return (
    <>
      {item.submitted ? (
        <T tone="text2" size={font.caption}>
          {say('Already submitted: {0}', { 0: Object.values(item.submitted).join(' · ') })}
        </T>
      ) : null}
      {item.questions.map((q) => {
        const key = q.id ?? q.question
        return (
          <View key={key} style={{ gap: space.s }}>
            {headers && q.header ? (
              <T
                size={font.caption}
                weight="600"
                tone="need"
                style={{ textTransform: 'uppercase', letterSpacing: 0.4 }}
              >
                {q.header}
              </T>
            ) : null}
            <QuestionText text={q.question} />
            {q.detail ? (
              <ScrollView
                nestedScrollEnabled
                style={{ maxHeight: 260, backgroundColor: c.raised, borderRadius: radius.s }}
                contentContainerStyle={{ padding: space.m }}
              >
                <Markdown text={q.detail} density="compact" />
              </ScrollView>
            ) : null}
            {q.open ? <ActionPlaceButton place={q.open} onLeave={onLeave} /> : null}
            <QuestionOptions q={q} picked={state.picked[key] ?? []} onPick={(label) => state.pick(q, label)} />
            <TextField
              placeholder={say(q.options.length ? 'Other answer…' : 'Your answer…')}
              value={state.other[key] ?? ''}
              accessibilityLabel={questionPreview(q.question)}
              multiline
              onChangeText={(value) => state.type(q, value)}
              style={{ minHeight: control.field, maxHeight: 160 }}
            />
            {separate && state.answered(q) ? (
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                <Button kind="secondary" title={say('Send answer')} onPress={() => state.sendOne(q)} />
              </View>
            ) : null}
          </View>
        )
      })}
    </>
  )
}

function QuestionActions({ state, onDone }: { state: QuestionAnswer; onDone?: () => void }) {
  const say = useSay()
  return (
    <View style={{ flexDirection: 'row', gap: space.s, justifyContent: 'flex-end' }}>
      <Button
        kind="ghost"
        title={say('Dismiss')}
        onPress={() => {
          state.dismiss()
          onDone?.()
        }}
      />
      <Button
        title={state.partial > 1 ? say('Send {0} answers', { 0: state.partial }) : say('Submit')}
        disabled={!state.ready && state.partial < 2}
        onPress={() => {
          state.submit()
          onDone?.()
        }}
      />
    </View>
  )
}

/** Expanded detail for a resolved approval, shared by standalone rows and approvals folded into a tool row. */
function ResolvedApprovalDetailView({
  request,
  outcome,
  pattern,
  embedded = false,
  onForget,
}: {
  request: ResolvedApprovalInput
  outcome: string | undefined
  pattern?: string
  embedded?: boolean
  onForget?: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const detail = resolvedApprovalDetail(request, outcome, pattern)
  const allowed = detail.outcome.state === 'allowed'
  const denied = detail.outcome.state === 'denied'
  const targetLabel = detail.targetKind === 'command' ? 'Command' : detail.targetKind === 'path' ? 'Path' : 'Input'
  const copyAriaLabel =
    detail.targetKind === 'command' ? 'Copy command' : detail.targetKind === 'path' ? 'Copy path' : 'Copy input'
  const hasReasons = detail.reasons.length > 0 || !!detail.fullAccess || !!detail.reviewRule
  return (
    <View
      style={{
        marginTop: embedded ? 4 : 0,
        marginBottom: embedded ? 4 : 0,
        padding: space.s + 2,
        backgroundColor: c.code,
        borderRadius: radius.s,
        gap: space.s,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: space.s,
          flexWrap: 'wrap',
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flexShrink: 1 }}>
          {embedded ? (
            <T size={font.caption} weight="600" tone="text2">
              {say('Approval')}
            </T>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {allowed ? <Check size={12} color={c.ok} /> : <X size={12} color={denied ? c.bad : c.text2} />}
            <T size={font.caption} weight="600" tone={allowed ? 'ok' : denied ? 'bad' : 'text2'}>
              {say(detail.outcome.detailLabel)}
            </T>
          </View>
          {detail.outcome.pattern ? (
            <T size={font.caption} mono tone="text" copyable={detail.outcome.pattern}>
              {detail.outcome.pattern}
            </T>
          ) : null}
          {detail.toolName ? (
            <T size={font.caption} tone="text2">
              {`· ${detail.toolName}`}
            </T>
          ) : null}
        </View>
        {embedded && onForget ? (
          <Button
            kind="link"
            size="sm"
            title={say('Forget')}
            onPress={() => {
              tap()
              onForget()
            }}
          />
        ) : null}
      </View>
      {detail.target ? (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s }}>
            <T size={font.caption} weight="600" tone="text2">
              {say(targetLabel)}
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={say(copyAriaLabel)}
              hitSlop={8}
              onPress={() => {
                tap()
                void copyText(detail.target!)
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
            >
              <Copy size={12} color={c.text2} />
              <T size={font.caption} tone="text2">
                {say('Copy')}
              </T>
            </Pressable>
          </View>
          <T size={font.caption} mono tone="text" copyable={detail.target} selectable>
            {detail.target}
          </T>
        </View>
      ) : null}
      {hasReasons ? (
        <View style={{ gap: 4 }}>
          <T size={font.caption} weight="600" tone="text2">
            {say('Reason')}
          </T>
          {detail.reasons.map((reason, index) => (
            <T key={index} size={font.caption} tone="text2" selectable>
              {reason}
            </T>
          ))}
          {detail.fullAccess ? (
            <T size={font.caption} tone="text2">
              {detail.fullAccess.reason
                ? say('Full access still asks: {0}.', { 0: detail.fullAccess.reason.replace(/\.$/, '') })
                : say('Full access still asks before this.')}
            </T>
          ) : null}
          {detail.reviewRule ? (
            <T size={font.caption} tone="text2">
              {`${say('Always ask')}: ${detail.reviewRule}`}
            </T>
          ) : null}
        </View>
      ) : null}
      {!embedded && request.outward ? (
        <View style={{ gap: 4 }}>
          <T size={font.caption} weight="600" tone="text2">
            {`${request.outward.destination}${request.outward.recipients.length ? ` → ${request.outward.recipients.join(', ')}` : ''}`}
          </T>
          {request.outward.content && request.outward.content.trim() !== detail.target ? (
            <T size={font.caption} mono tone="text2" copyable={request.outward.content} selectable>
              {request.outward.content}
            </T>
          ) : null}
        </View>
      ) : null}
      {!embedded && detail.extraDetails ? (
        <T size={font.caption} mono={detail.extraDetails.kind === 'code'} tone="text2" selectable>
          {detail.extraDetails.text}
        </T>
      ) : null}
    </View>
  )
}

/** Approval section embedded inside an expanded tool row; reads `forgetApproval` only when rendered. */
function ToolApprovalSection({ approval, chatId }: { approval: TranscriptToolApproval; chatId?: string }) {
  const { forgetApproval } = useStore()
  return (
    <ResolvedApprovalDetailView
      request={{
        toolName: approval.toolName,
        title: approval.title,
        detail: approval.detail,
        approvalCommand: approval.approvalCommand,
        brief: approval.brief,
        approvalFullAccess: approval.fullAccess,
        approvalReviewRule: approval.reviewRule,
        outward: approval.outward,
        cwd: approval.cwd,
      }}
      outcome={approval.outcome}
      pattern={approval.pattern}
      embedded
      onForget={chatId && approval.saved ? () => forgetApproval(chatId, approval.id, approval.saved!) : undefined}
    />
  )
}

function PermissionCard({ item, chatId }: { item: Extract<TranscriptItem, { kind: 'permission' }>; chatId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const { decide, forgetApproval } = store
  const router = useRouter()
  const [open, setOpen] = useRememberedOpen(`approval:${item.id}`)
  // A new project's folder: what the host proposed until the person picks another.
  const [parent, setParent] = useState(pickedParents.get(item.id) ?? item.projectLocation?.parent ?? null)
  const stepAside = useContext(StepAside)
  const chat = store.chats.find((entry) => entry.id === chatId)
  const viewer = store.computers?.find((host) => host.id === chat?.computerId)?.access === 'viewer'
  const [problem, setProblem] = useState<string | null>(null)
  // As on the desktop: sensitive data goes out only after the person says they checked it.
  const [confirmed, setConfirmed] = useState(false)
  const sensitive = !!item.outward?.sensitive.length
  const view = item.view
  const question = say(view.question.text, view.question.values)
  const createProject = () => {
    if (!chat?.sessionId || !parent || parent === item.projectLocation?.parent) return decide(chatId, item.id, 'allow')
    setProblem(null)
    void store
      .invoke(chat.computerId, 'agent.createProjectIn', chat.sessionId, item.id, parent)
      .then(() => store.refresh(chat.computerId))
      .catch((reason: unknown) => setProblem(reason instanceof Error ? reason.message : String(reason)))
  }
  const resolvedOutcome =
    item.outcome ??
    (item.decision === 'allow'
      ? item.saved
        ? `allowed-${item.saved}`
        : 'allowed'
      : item.decision === 'deny'
        ? 'denied'
        : undefined)
  if (resolvedOutcome) {
    const outcomeInfo = approvalOutcome(resolvedOutcome, item.pattern)
    const allowed = outcomeInfo.state === 'allowed'
    const denied = outcomeInfo.state === 'denied'
    const what = item.outward
      ? `${item.outward.destination}${item.outward.recipients.length ? ` → ${item.outward.recipients.join(', ')}` : ''}`
      : view.subject
        ? `${question.replace(/\?$/, '')}: ${view.subject}`
        : view.label
    return (
      <ResolvedRow
        icon={allowed ? <Check size={14} color={c.ok} /> : <X size={14} color={denied ? c.bad : c.text2} />}
        label={`${say(outcomeInfo.label)} · ${what}`}
        open={open}
        onOpenChange={setOpen}
        action={
          item.saved ? (
            <Button
              kind="link"
              size="sm"
              title={say('Forget')}
              onPress={() => {
                forgetApproval(chatId, item.id, item.saved!)
              }}
            />
          ) : null
        }
      >
        <ResolvedApprovalDetailView
          request={{
            toolName: item.toolName,
            title: item.title,
            detail: item.command,
            approvalCommand: item.approvalCommand,
            brief: item.brief,
            approvalFullAccess: item.fullAccess,
            approvalReviewRule: item.reviewRule,
            outward: item.outward,
            cwd: item.cwd,
          }}
          outcome={resolvedOutcome}
          pattern={item.pattern}
        />
      </ResolvedRow>
    )
  }
  // Saved approvals and wider grants sit behind one quiet Always allow…, as on the desktop.
  const always: [string, () => void][] = [
    ...(item.outward && !sensitive
      ? ([[say('Always allow this destination'), () => decide(chatId, item.id, 'allow', 'destination')]] as [
          string,
          () => void,
        ][])
      : []),
    ...(item.rememberable
      ? ['exact', ...(item.patterns ?? [])].flatMap((rule): [string, () => void][] => {
          const pattern = rule === 'exact' ? undefined : rule
          const named = (label: string) =>
            item.patterns?.length ? `${label} · ${rule === 'exact' ? say('This exact request') : rule}` : label
          return [
            ...(item.rememberable!.project
              ? ([
                  [named(say('Allow for this project')), () => decide(chatId, item.id, 'allow', 'project', pattern)],
                ] as [string, () => void][])
              : []),
            [named(say('Allow for this user')), () => decide(chatId, item.id, 'allow', 'user', pattern)],
          ]
        })
      : []),
    ...(item.always && !sensitive
      ? ([[say('Always allow'), () => decide(chatId, item.id, 'allow', 'user')]] as [string, () => void][])
      : []),
  ]
  const chooseAlways = () => {
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: say('Always allow…'),
          options: [...always.map((a) => a[0]), say('Cancel')],
          cancelButtonIndex: always.length,
        },
        (index) => always[index]?.[1](),
      )
    else
      Alert.alert(say('Always allow…'), undefined, [
        ...always.map(([label, run]) => ({ text: label, onPress: run })),
        { text: say('Cancel'), style: 'cancel' as const },
      ])
  }
  // An outward action's card shows its content in full, so a clipped summary of it would only repeat it.
  const summary = item.outward && view.summary?.kind === 'text' ? null : view.summary
  const details = view.details ?? (item.outward && item.command ? { kind: 'code' as const, text: item.command } : null)
  return (
    <RequestCard
      icon={APPROVAL_ICONS[view.icon]}
      question={question}
      subject={view.subject}
      facts={
        view.facts.length
          ? view.facts.map((fact, index) => (
              <FactChip
                key={index}
                icon={FACT_ICONS[fact.kind]}
                label={TRANSLATED_FACTS.has(fact.kind) ? say(fact.text) : fact.text}
                {...(fact.provider ? { provider: fact.provider } : {})}
              />
            ))
          : null
      }
      details={
        details ? (
          <RequestDetails>
            {details.kind === 'code' ? (
              <T size={font.control} mono tone="text2" selectable>
                {details.text}
              </T>
            ) : (
              <Markdown text={details.text} density="compact" />
            )}
          </RequestDetails>
        ) : null
      }
      actions={
        <>
          {item.hostLink ? (
            <Button title={say('Continue')} onPress={() => decide(chatId, item.id, 'allow')} />
          ) : item.projectLocation ? (
            <Button title={say('Create project')} onPress={createProject} />
          ) : (
            <Button
              title={say('Allow once')}
              accessibilityLabel={`${say('Allow once')}. ${say('Applies to this request only.')}`}
              disabled={sensitive && !confirmed}
              onPress={() => decide(chatId, item.id, 'allow')}
            />
          )}
          {item.inThread ? (
            <Button
              kind="secondary"
              title={say(item.productionDeploy ? 'Allow production deploys in this thread' : 'Always in this thread')}
              onPress={() => decide(chatId, item.id, 'allow', 'thread')}
            />
          ) : null}
          <Button
            kind="secondary"
            title={say(item.projectLocation || item.hostLink ? 'Not now' : 'Deny')}
            onPress={() => decide(chatId, item.id, 'deny')}
          />
          {always.length ? <Button kind="ghost" title={say('Always allow…')} onPress={chooseAlways} /> : null}
          {sensitive ? (
            <T size={font.caption} tone="text2">
              {say('Sensitive data is never allowed in advance; each send asks.')}
            </T>
          ) : item.outward ? (
            <T size={font.caption} tone="text2">
              {say(
                'Always allow this destination covers only this place and these recipients. Remove it under Saved approvals in Settings.',
              )}
            </T>
          ) : null}
          {item.hostLink ? (
            <T size={font.caption} tone="text2">
              {say(
                'Link it in Ramu on the computer this thread runs on (Settings → Hosts and phones → Linked hosts), then tap Continue.',
              )}
            </T>
          ) : null}
        </>
      }
    >
      {summary ? (
        summary.kind === 'code' ? (
          <RequestCode>{summary.text}</RequestCode>
        ) : summary.kind === 'file' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <T size={font.control} mono numberOfLines={1} ellipsizeMode="middle" style={{ flexShrink: 1 }}>
              {summary.path}
            </T>
            {summary.added ? <T size={font.caption} mono tone="ok">{`+${summary.added}`}</T> : null}
            {summary.removed ? <T size={font.caption} mono tone="bad">{`−${summary.removed}`}</T> : null}
          </View>
        ) : (
          <T size={font.control} tone="text2" numberOfLines={3}>
            {plainSummary(summary.text)}
          </T>
        )
      ) : null}
      {item.outward ? (
        <OutwardDetail action={item.outward} pending confirmed={confirmed} onConfirm={setConfirmed} />
      ) : null}
      {view.reason ? (
        <T size={font.caption} tone="text2" numberOfLines={2}>
          {view.reason}
        </T>
      ) : null}
      {item.reviewRule ? (
        <T size={font.caption} tone="text2">
          {say('Always ask')}: {item.reviewRule}
        </T>
      ) : null}
      {item.fullAccess ? <FullAccessWhy reason={item.fullAccess.reason} /> : null}
      {item.projectLocation && parent ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <FolderOpen size={14} color={c.text2} />
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {say('In {0}', { 0: parent })}
          </T>
          {chat && !viewer ? (
            <Button
              kind="ghost"
              title={say('Change…')}
              accessibilityLabel={say('Change where the project goes')}
              onPress={() =>
                stepAside(async () => {
                  const path = await pickFolder(() =>
                    router.push({
                      pathname: '/folders',
                      params: { purpose: 'parent', computer: chat.computerId, start: parent },
                    }),
                  )
                  if (!path) return
                  pickedParents.set(item.id, path)
                  setParent(path)
                })
              }
            />
          ) : null}
        </View>
      ) : null}
      {problem ? (
        <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
          {problem}
        </T>
      ) : null}
    </RequestCard>
  )
}

/** A summary's Markdown read as plain text, for the few lines a card shows: bold marks, list dashes and code ticks go. */
const plainSummary = (text: string) =>
  text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')

const APPROVAL_ICONS: Record<ApprovalIcon, LucideIcon> = {
  thread: MessageSquarePlus,
  command: SquareTerminal,
  file: FileText,
  tool: Plug,
  browser: Globe,
  computer: Monitor,
  device: Smartphone,
  'pull-request': GitPullRequest,
  deploy: Rocket,
  project: FolderPlus,
  host: Server,
  access: ShieldAlert,
}

const FACT_ICONS: Record<ApprovalFact['kind'], LucideIcon> = {
  project: Folder,
  checkout: GitFork,
  branch: GitBranch,
  model: Sparkles,
  access: ShieldCheck,
  goal: Target,
  check: ListChecks,
  host: Server,
  server: Plug,
  repo: FolderGit2,
}

/** As on the desktop: why Full access still asks, in one line, so the person decides at a glance. */
function FullAccessWhy({ reason }: { reason?: string }) {
  const say = useSay()
  return (
    <T size={font.caption} tone="text2">
      {reason
        ? say('Full access still asks: {0}.', { 0: reason.replace(/\.$/, '') })
        : say('Full access still asks before this.')}
    </T>
  )
}

function ChangesCard({ item, chatId }: { item: Extract<TranscriptItem, { kind: 'changes' }>; chatId: string }) {
  const { c } = useTheme()
  const router = useRouter()
  const language = useAppLanguage()
  const [expanded, setExpanded] = useState(false)
  const say = (text: string, values?: Record<string, string | number>) => translate(language, text, values)
  const open = (file?: { id: string; reviewId: string }) => {
    router.push({
      pathname: '/chat/[id]/changes',
      params: { id: chatId, review: file?.reviewId ?? item.reviewId, ...(file ? { file: file.id } : {}) },
    })
  }
  const single = item.files.length === 1
  const name = (path: string) => path.split('/').pop() ?? path
  const visible = expanded ? item.files : item.files.slice(0, 3)
  const stats = (added: number, removed: number) => (
    <T size={font.caption} mono>
      <T size={font.caption} mono tone="ok">{`+${added}`}</T> <T size={font.caption} mono tone="bad">{`−${removed}`}</T>
    </T>
  )
  // The desktop's end-of-turn card: what changed, its line totals and View changes; several files are listed below.
  return (
    <Card style={{ marginVertical: space.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={say('View changes')}
        onPress={() => open()}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s + 2,
          paddingVertical: space.s,
          paddingHorizontal: space.m,
          backgroundColor: pressed ? c.pressed : undefined,
        })}
      >
        <View
          style={{
            width: 28,
            height: 28,
            borderRadius: radius.s,
            backgroundColor: c.fill,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {single ? (
            <FileIcon path={item.files[0]!.path} size={15} />
          ) : (
            <FileDiff size={15} color={c.text2} strokeWidth={1.7} />
          )}
        </View>
        <T size={font.control} weight="500" numberOfLines={1} style={{ flexShrink: 1 }}>
          {single
            ? say('Edited {0}', { '0': name(item.files[0]!.path) })
            : say('Edited {0} files', { '0': item.files.length })}
        </T>
        {item.undone ? (
          <T size={font.caption} tone="text2">
            {say('Changes undone')}
          </T>
        ) : item.files.every((file) => file.binary) ? (
          <T size={font.caption} tone="text2">
            {say('Binary')}
          </T>
        ) : (
          stats(item.additions, item.deletions)
        )}
        <View style={{ flex: 1 }} />
        <T size={font.caption} weight="600" tone="accent">
          {say('View')}
        </T>
        <ChevronRight size={14} color={c.accent} />
      </Pressable>
      {single
        ? null
        : visible.map((file) => (
            <Pressable
              key={`${file.reviewId}:${file.id}`}
              accessibilityRole="button"
              accessibilityLabel={file.path}
              onPress={() => open(file)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.s,
                minHeight: 32,
                paddingHorizontal: space.m,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: c.line,
                backgroundColor: pressed ? c.pressed : undefined,
              })}
            >
              <FileIcon path={file.path} size={14} />
              <T size={font.caption} numberOfLines={1} ellipsizeMode="head" style={{ flex: 1 }}>
                {file.path}
              </T>
              {file.binary ? (
                <T size={font.caption} tone="text2">
                  {say('Binary')}
                </T>
              ) : (
                stats(file.additions, file.deletions)
              )}
            </Pressable>
          ))}
      {!single && item.files.length > 3 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            tap()
            setExpanded((value) => !value)
          }}
          style={{
            minHeight: 32,
            justifyContent: 'center',
            paddingHorizontal: space.m,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: c.line,
          }}
        >
          <T size={font.control} tone="text2">
            {expanded ? say('Show fewer files') : say('Show {0} more files', { '0': item.files.length - 3 })}
          </T>
        </Pressable>
      ) : null}
    </Card>
  )
}

/**
 * A turning point in a goal's life (set, paused, failed check…), left where it happened as the same quiet activity row
 * as a finished goal, as on the desktop; tapping it shows the goal and what happened.
 */
/**
 * A background command that finished, failed or was asked to stop, as a goal's note reads: its icon, what happened,
 * the command's first line beside it, and the whole command when opened, as on the desktop.
 */
function CommandNote({
  command,
  repeats,
  chat,
}: {
  command: NonNullable<Extract<TranscriptItem, { kind: 'note' }>['command']>
  repeats?: number
  chat: Chat
}) {
  const { c } = useTheme()
  const say = useSay()
  const [open, setOpen] = useRememberedOpen(command.id ? `command:${command.id}` : `command-text:${command.text}`)
  const [output, setOutput] = useState(false)
  // Once opened the sheet stays mounted, so it can leave the screen when it closes.
  const outputOpened = useRef(false)
  if (output) outputOpened.current = true
  const Icon = command.state === 'stop' ? OctagonX : SquareTerminal
  const title =
    command.state === 'stop'
      ? say('Stop requested')
      : command.state === 'failed'
        ? say('Command failed')
        : say('Command finished')
  return (
    <View style={{ gap: space.s }}>
      <TouchRow
        height={32}
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${commandLine(command.text)}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen((value) => !value)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}
      >
        <Icon size={14} color={command.state === 'failed' ? c.bad : c.text2} strokeWidth={1.8} />
        <T size={font.control} tone={command.state === 'failed' ? 'bad' : 'text2'}>
          {title}
        </T>
        <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
          {commandLine(command.text)}
        </T>
        {repeats && repeats > 1 ? (
          <T size={font.caption} tone="text2">
            {`×${repeats}`}
          </T>
        ) : null}
        <Disclosure open={open} color={c.text2} />
      </TouchRow>
      <Collapse open={open}>
        <View
          style={{ marginLeft: 14 + space.s, padding: space.s + 2, backgroundColor: c.code, borderRadius: radius.s }}
        >
          <T size={font.caption} mono tone="text2" copyable={command.text}>
            {command.text}
          </T>
          {command.id ? (
            <Button
              kind="link"
              size="sm"
              title={say('Show output')}
              onPress={() => {
                setOutput(true)
              }}
              style={{ alignSelf: 'flex-start', paddingTop: space.s }}
            />
          ) : null}
        </View>
      </Collapse>
      {command.id && outputOpened.current ? (
        <CommandSheet
          command={{ id: command.id, name: command.text }}
          open={output}
          onClose={() => setOutput(false)}
          chat={chat}
        />
      ) : null}
    </View>
  )
}

/** The quiet tag on a goal row that opens the thread's goal tray. */
function GoalLink({ onPress }: { onPress: () => void }) {
  const say = useSay()
  return <QuietLink label={say('Goal')} onPress={onPress} />
}

/**
 * A quiet link beside a work row's line: muted underlined words with no fill or border, and a faint rounded fill only
 * while pressed. The press area is padded out to 44pt without making the row taller. A press that takes a moment
 * (`busyLabel`) says so in the same place until it answers.
 */
function QuietLink({
  label,
  busyLabel,
  hint,
  onPress,
}: {
  label: string
  busyLabel?: string
  hint?: string
  onPress: () => void | Promise<void>
}) {
  const { c } = useTheme()
  const [busy, setBusy] = useState(false)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ busy }}
      disabled={busy}
      hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
      onPress={() => {
        tap()
        if (!busyLabel) return void onPress()
        setBusy(true)
        void Promise.resolve(onPress()).finally(() => setBusy(false))
      }}
      style={({ pressed }) => ({
        flexShrink: 0,
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: radius.s,
        backgroundColor: pressed ? c.pressed : undefined,
      })}
    >
      <T
        size={font.caption}
        tone="text2"
        numberOfLines={1}
        style={busy ? undefined : { textDecorationLine: 'underline' }}
      >
        {busy && busyLabel ? busyLabel : label}
      </T>
    </Pressable>
  )
}

function GoalNote({ item }: { item: Extract<TranscriptItem, { kind: 'note' }> }) {
  const { c } = useTheme()
  const say = useSay()
  const openGoal = useContext(MessageMenu)?.openGoal
  const [open, setOpen] = useState(false)
  const type = item.goalNote!
  const warn = type === 'blocked' || type === 'stalled' || type === 'turn-limit'
  const Icon = warn
    ? CircleAlert
    : type === 'paused'
      ? CirclePause
      : type === 'resumed'
        ? Play
        : type === 'cleared'
          ? X
          : Target
  const color = warn ? c.need : type === 'paused' || type === 'cleared' || type === 'waiting' ? c.text2 : c.accent
  const title = item.titleCopy ? say(item.titleCopy.text, item.titleCopy.values) : say(GOAL_NOTE_LABELS[type])
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <TouchRow
          height={32}
          accessibilityRole="button"
          accessibilityLabel={item.objective ? `${title}: ${item.objective}` : title}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            tap()
            setOpen((value) => !value)
          }}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}
        >
          <Icon size={14} color={color} strokeWidth={1.8} />
          <T size={font.control} tone="text2">
            {title}
          </T>
          <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {item.objective ?? ''}
          </T>
          <Disclosure open={open} color={c.text2} />
        </TouchRow>
        {openGoal ? <GoalLink onPress={openGoal} /> : null}
      </View>
      <Collapse open={open}>
        <View style={{ gap: space.s, paddingLeft: 14 + space.s }}>
          {item.objective ? <ClampedText text={item.objective} /> : null}
          {item.detail ? <ClampedText text={item.detail} size={font.caption} tone={warn ? 'need' : 'text2'} /> : null}
        </View>
      </Collapse>
    </View>
  )
}

/** A finished goal, as the desktop shows it: "Goal completed" and its objective on one line, the rest folded below. */
function GoalDone({ item }: { item: Extract<TranscriptItem, { kind: 'goal' }> }) {
  const { c } = useTheme()
  const say = useSay()
  const openGoal = useContext(MessageMenu)?.openGoal
  const [open, setOpen] = useState(false)
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <TouchRow
          height={32}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => {
            tap()
            setOpen((value) => !value)
          }}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}
        >
          <CircleCheck size={14} color={c.ok} strokeWidth={1.8} />
          <T size={font.control} tone="text2">
            {say('Goal completed')}
          </T>
          <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {item.objective}
          </T>
          <Disclosure open={open} color={c.text2} />
        </TouchRow>
        {openGoal ? <GoalLink onPress={openGoal} /> : null}
      </View>
      <Collapse open={open}>
        <View style={{ gap: space.s, paddingLeft: 14 + space.s }}>
          <ClampedText text={item.objective} />
          {item.detail ? <ClampedText text={item.detail} size={font.caption} tone="text2" /> : null}
        </View>
      </Collapse>
    </View>
  )
}

function ElicitationCard({ item, chatId }: { item: Extract<TranscriptItem, { kind: 'elicitation' }>; chatId: string }) {
  const say = useSay()
  const { elicitation } = useStore()
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(item.request.fields.map((f) => [f.id, f.defaultValue ?? ''])),
  )
  if (item.outcome) return <ResolvedElicitation item={item} />
  return (
    <Card style={{ padding: space.m, gap: space.m }}>
      <T weight="600">{item.request.serverName}</T>
      <T>{item.request.message}</T>
      {item.request.mode === 'url' && item.request.url ? (
        <Button
          title={say('Open request')}
          onPress={() => {
            const url = item.request.url!
            if (/^https?:\/\//i.test(url)) void openLink(url)
          }}
        />
      ) : null}
      {item.request.fields.map((f) => (
        <View key={f.id} style={{ gap: space.s }}>
          <T>
            {f.label}
            {f.required ? ' *' : ''}
          </T>
          {f.description ? (
            <T size={font.caption} tone="text2">
              {f.description}
            </T>
          ) : null}
          <ElicitationInput
            field={f}
            value={answers[f.id] ?? ''}
            onChange={(v) => setAnswers((old) => ({ ...old, [f.id]: v }))}
          />
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: space.s }}>
        <Button kind="secondary" title={say('Decline')} onPress={() => elicitation(chatId, item.id, 'decline', {})} />
        <Button
          title={say('Submit')}
          disabled={item.request.fields.some((f) => f.required && !elicitationAnswered(f, answers[f.id] ?? ''))}
          onPress={() => elicitation(chatId, item.id, 'accept', answers)}
        />
      </View>
    </Card>
  )
}

/**
 * One masked secret, or several that go together and are saved with one Save. Keeping one as an environment variable is
 * offered only on the host itself.
 */
function SecretCard({ item, chatId }: { item: Extract<TranscriptItem, { kind: 'secret' }>; chatId: string }) {
  const say = useSay()
  const { answerSecret } = useStore()
  const fields = [item.request, ...(item.request.more ?? [])]
  const several = fields.length > 1
  const [secrets, setSecrets] = useState<string[]>(() => fields.map(() => ''))
  const filled = fields.every((_, index) => !!secrets[index]?.trim())
  if (item.outcome) return <ResolvedSecret item={item} />
  return (
    <Card style={{ padding: space.m, gap: space.m }}>
      <T weight="600">{item.request.label}</T>
      <T>{item.request.reason}</T>
      {[...new Set(fields.flatMap((field) => (field.url ? [field.url] : [])))].map((url) => (
        <Button
          key={url}
          kind="secondary"
          title={say('Open {0}', { 0: new URL(url).host })}
          onPress={() => void openLink(url)}
        />
      ))}
      {fields.map((field, index) => (
        <View key={index} style={{ gap: space.xs }}>
          {/* With one value the card's title names it; with several each field says which it is. */}
          {several ? (
            <T size={font.caption} tone="text2">
              {field.label}
            </T>
          ) : null}
          <TextField
            accessibilityLabel={field.label}
            placeholder={field.placeholder}
            value={secrets[index] ?? ''}
            maxLength={64 * 1024}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            onChangeText={(text) => setSecrets((list) => list.map((entry, i) => (i === index ? text : entry)))}
          />
        </View>
      ))}
      <T size={font.caption} tone="text2">
        {say('The agent gets a private file with the value, never the value itself. The file is deleted after a day.')}
      </T>
      <View style={{ flexDirection: 'row', gap: space.s }}>
        <Button
          kind="secondary"
          title={say('Decline')}
          onPress={() => answerSecret(chatId, item.id, { type: 'decline' })}
        />
        <Button
          title={several ? say('Save all') : say('Save')}
          disabled={!filled}
          onPress={() => {
            answerSecret(chatId, item.id, {
              type: 'save',
              secret: secrets[0]!,
              ...(several ? { more: secrets.slice(1).map((secret) => ({ secret })) } : {}),
            })
            setSecrets(fields.map(() => ''))
          }}
        />
      </View>
    </Card>
  )
}

/** A settled MCP form, as on the desktop: how it ended, opening to the full message and what was sent. */
function ResolvedElicitation({ item }: { item: Extract<TranscriptItem, { kind: 'elicitation' }> }) {
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useRememberedOpen(`elicitation:${item.id}`)
  const ended = elicitationOutcome(item.outcome)
  const sent = item.outcome === 'answered' ? elicitationAnswers(item.request, item.answers) : []
  return (
    <ResolvedRow
      icon={ended.done ? <Check size={14} color={c.ok} /> : <X size={14} color={c.text2} />}
      label={`${say(ended.text, ended.values)} · ${item.request.serverName}: ${item.request.message}`}
      open={open}
      onOpenChange={setOpen}
    >
      <ResolvedBox>
        <ResolvedPart label={item.request.serverName}>
          <T size={font.caption} tone="text2" selectable>
            {item.request.message}
          </T>
        </ResolvedPart>
        {item.request.mode === 'url' && item.request.url ? (
          <ResolvedPart label={say('Web page')}>
            <T size={font.caption} mono tone="text2" copyable={item.request.url} selectable>
              {item.request.url}
            </T>
          </ResolvedPart>
        ) : null}
        {item.request.mode === 'form' && item.request.fields.length ? (
          <ResolvedPart label={sent.length ? say('Sent') : say('Fields')}>
            {(sent.length
              ? sent
              : item.request.fields.map((field) => ({ label: field.label, value: '', translate: false }))
            ).map((entry) => (
              <T key={entry.label} size={font.caption} tone="text2" selectable>
                {entry.value ? `${entry.label}: ${entry.translate ? say(entry.value) : entry.value}` : entry.label}
              </T>
            ))}
          </ResolvedPart>
        ) : null}
        <ResolvedPart label={say('Outcome')}>
          <T size={font.caption} tone="text2">
            {say(ended.text, ended.values)}
          </T>
        </ResolvedPart>
      </ResolvedBox>
    </ResolvedRow>
  )
}

/** A settled secret request, as on the desktop: how it ended, opening to what was asked and why, never the values. */
function ResolvedSecret({ item }: { item: Extract<TranscriptItem, { kind: 'secret' }> }) {
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useRememberedOpen(`secret:${item.id}`)
  const ended = secretOutcome(item.request, item.outcome)
  return (
    <ResolvedRow
      icon={ended.done ? <KeyRound size={14} color={c.ok} /> : <X size={14} color={c.text2} />}
      label={`${say(ended.text, ended.values)} · ${item.request.label}`}
      open={open}
      onOpenChange={setOpen}
    >
      <ResolvedBox>
        <ResolvedPart label={say('Reason')}>
          <T size={font.caption} tone="text2" selectable>
            {item.request.reason}
          </T>
        </ResolvedPart>
        {secretFields(item.request).map((field, index) => (
          <ResolvedPart key={index} label={field.label}>
            {field.envName ? (
              <T size={font.caption} tone="text2">
                {`${say('Environment variable')}: `}
                <T size={font.caption} mono tone="text">
                  {field.envName}
                </T>
              </T>
            ) : null}
            {field.url ? (
              <T size={font.caption} mono tone="text2" copyable={field.url} selectable>
                {field.url}
              </T>
            ) : null}
          </ResolvedPart>
        ))}
        <ResolvedPart label={say('Outcome')}>
          <T size={font.caption} tone="text2">
            {say(ended.text, ended.values)}
          </T>
        </ResolvedPart>
      </ResolvedBox>
    </ResolvedRow>
  )
}

/** A required answer is present: a non-empty text or number, a yes/no, or at least one choice of a list. */
export function elicitationAnswered(field: ElicitationField, value: string) {
  if (field.type === 'array') return selectedChoices(value).length > 0
  return value.trim().length > 0
}

const selectedChoices = (value: string): string[] => {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

/**
 * One form field as the matching control, encoded as the desktop encodes it: a choice's value, `true`/`false`, digits
 * on a number keyboard, or a JSON list for several choices.
 */
function ElicitationInput({
  field,
  value,
  onChange,
}: {
  field: ElicitationField
  value: string
  onChange(value: string): void
}) {
  const say = useSay()
  const choices =
    field.type === 'boolean'
      ? [
          { value: 'true', label: say('Yes') },
          { value: 'false', label: say('No') },
        ]
      : field.options
  if (choices.length) {
    const selected = field.type === 'array' ? selectedChoices(value) : []
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        {choices.map((choice) => {
          const on = field.type === 'array' ? selected.includes(choice.value) : value === choice.value
          return (
            <Chip
              key={choice.value}
              label={choice.label}
              selected={on}
              onPress={() =>
                onChange(
                  field.type === 'array'
                    ? JSON.stringify(
                        on ? selected.filter((entry) => entry !== choice.value) : [...selected, choice.value],
                      )
                    : on && !field.required
                      ? ''
                      : choice.value,
                )
              }
            />
          )
        })}
      </View>
    )
  }
  const numeric = field.type === 'number' || field.type === 'integer'
  return (
    <TextField
      accessibilityLabel={field.label}
      value={value}
      maxLength={10000}
      keyboardType={field.type === 'integer' ? 'number-pad' : field.type === 'number' ? 'decimal-pad' : 'default'}
      autoCapitalize={numeric ? 'none' : 'sentences'}
      onChangeText={(next) => onChange(field.type === 'integer' ? next.replace(/[^\d-]/g, '') : next)}
    />
  )
}

function InteractiveBlock({
  reference,
  previous,
  update,
  chat,
}: {
  reference: import('@ramu/shared/interactive').InteractiveReference
  previous?: import('@ramu/shared/interactive').InteractiveReference
  update?: import('@ramu/shared/interactiveRevisions').InteractiveUpdate
  chat: Chat
}) {
  const menu = useContext(MessageMenu)
  return (
    <InteractiveContent
      key={`${reference.id}:${reference.version}`}
      reference={reference}
      previous={previous}
      update={update}
      chat={chat}
      onAsk={(text) => menu?.quote(text)}
    />
  )
}

function InteractiveVersionRow({
  reference,
  replacedBy,
  chat,
}: {
  reference: import('@ramu/shared/interactive').InteractiveReference
  replacedBy: { itemId: string; version: number; changes?: string }
  chat: Chat
}) {
  const menu = useContext(MessageMenu)
  return (
    <InteractiveOlderVersion
      reference={reference}
      replacedBy={replacedBy}
      chat={chat}
      readOnly={menu?.readOnly}
      onLatest={() => menu?.goTo(replacedBy.itemId)}
    />
  )
}

/**
 * A message Ramu sent the thread by itself (a check failed, a review came, a routine ran), as the desktop's incoming
 * message: "Ramu" or "Routine · <name>", what happened, and the message the agent read one Show more away. A routine's
 * words are the person's own for it, so they show, clamped when long.
 */
function RamuEventRow({
  from,
  at,
}: {
  from: Extract<import('@ramu/shared/types').MessageOrigin, { kind: 'ramu' }>
  at?: number
}) {
  const { c } = useTheme()
  const say = useSay()
  const sender = messageSender(from)
  const label = senderLabel(sender as Exclude<typeof sender, { kind: 'person' }>, say)
  const detail = from.detail ?? ''
  // Written for the agent: only news the person sees nowhere else shows.
  if (!ramuMessageShown(from)) return null
  const body = detail ? <Markdown text={detail} density="compact" /> : undefined
  if (sender.kind === 'routine')
    return (
      <IncomingCard
        label={label}
        icon={<CalendarClock size={14} color={c.text2} />}
        sender={label}
        at={at}
        body={body}
        more={isLongMessage(detail) ? 'long' : undefined}
      />
    )
  return <RamuNote summary={say(from.title, from.values)} sender={label} detail={detail} />
}

/**
 * Anything else Ramu sends a thread, as one quiet system line like the compaction divider: what happened, said to the
 * person, with the instructions the agent read behind Details, since they are written for the agent.
 */
function RamuNote({ summary, sender, detail }: { summary: string; sender: string; detail: string }) {
  const { c } = useTheme()
  const say = useSay()
  const [open, setOpen] = useState(false)
  const rule = (
    <View style={{ height: StyleSheet.hairlineWidth, minWidth: space.m, flex: 1, backgroundColor: c.line2 }} />
  )
  return (
    <View accessibilityLabel={`${sender}: ${summary}`} style={{ marginVertical: space.s, gap: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        {rule}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 }}>
          <BellRing size={13} color={c.text2} />
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {summary}
          </T>
          {detail ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              hitSlop={10}
              onPress={() => {
                tap()
                setOpen((shown) => !shown)
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: space.xs }}
            >
              <T size={font.caption} tone="text2" weight="500">
                {say('Details')}
              </T>
              <ChevronRight size={12} color={c.text2} style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
            </Pressable>
          ) : null}
        </View>
        {rule}
      </View>
      {open && detail ? (
        <View
          style={{
            borderRadius: radius.m,
            backgroundColor: c.fill,
            paddingHorizontal: space.m,
            paddingVertical: space.s,
          }}
        >
          <Markdown text={detail} density="compact" />
        </View>
      ) : null}
    </View>
  )
}

/**
 * Work from earlier in a long thread, drawn as the folded group of its calls (or the thought) it stands for, as on the
 * desktop. The only difference is that its steps are read from the host when it is opened: a read that takes a while
 * says it is loading, and one that fails says so with a way to try again.
 */
function EarlierWork({ item, chat }: { item: Extract<TranscriptItem, { kind: 'earlier-work' }>; chat: Chat }) {
  const { c } = useTheme()
  const say = useSay()
  const store = useLatestStore()
  const [open, setOpen] = useRememberedOpen(`work:${item.from}`)
  const [work, setWork] = useState<TranscriptItem[] | 'loading' | 'failed' | null>(null)
  const reading = useRef(false)
  const read = async () => {
    if (reading.current || !chat.sessionId) return
    reading.current = true
    setWork('loading')
    try {
      const rows = await store().invoke(chat.computerId, 'agent.work', chat.sessionId, item.from, item.to)
      setWork(
        transcript(
          rows.map((row) => row.event),
          rows.map((row) => row.seq),
        ),
      )
    } catch {
      setWork('failed')
    } finally {
      reading.current = false
    }
  }
  // Opened, or left open when the row was drawn again: what it holds is read then.
  useEffect(() => {
    if (open && work === null) void read()
  })
  const row = earlierWorkRow(item, say)
  // A group of Ramu's own tools wears its mark, as a settled group of them does.
  const icon = item.tools?.length && item.tools.every((tool) => tool.ramu) ? 'ramu' : row.icon
  const loaded = Array.isArray(work) ? work : null
  return (
    <View style={{ gap: row.thought ? 0 : space.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={row.title}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen(!open)
        }}
        hitSlop={row.thought ? { top: 4, bottom: 4 } : undefined}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          ...(row.thought ? { paddingVertical: 4 } : { minHeight: WORK_ROW }),
        }}
      >
        <WorkRowIcon icon={icon} color={c.text2} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <ActivityText active={false}>{row.thought && open ? say('Thought') : row.title}</ActivityText>
        </View>
        <Disclosure open={open} color={c.text2} />
      </Pressable>
      <Collapse open={open}>
        {loaded ? (
          row.thought ? (
            <View style={{ paddingTop: space.xs }}>
              <Markdown
                text={loaded.flatMap((step) => (step.kind === 'thinking' ? [step.text.trim()] : [])).join('\n\n')}
                density="compact"
                muted
              />
            </View>
          ) : (
            <View style={{ gap: space.xs }}>
              {loaded.map((step) =>
                step.kind === 'tool' ? (
                  <ToolRow key={step.id} item={step} chatId={chat.id} />
                ) : step.kind === 'thinking' ? (
                  <ThinkingRow key={step.id} id={step.id} text={step.text} live={false} />
                ) : null,
              )}
            </View>
          )
        ) : work === 'failed' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: WORK_ROW }}>
            <T size={font.caption} tone="text2">
              {say('Couldn’t load')} ·
            </T>
            <Button kind="link" size="sm" title={say('Retry')} onPress={() => void read()} />
          </View>
        ) : work === 'loading' ? (
          <LoadingLine />
        ) : null}
      </Collapse>
    </View>
  )
}

/**
 * Reasoning as one quiet line in the tool rows' style, as on the desktop: "Thought · <its first sentence>", cut at the
 * end, or "Thinking · <the newest paragraph the agent has finished>" shimmering while it streams. Opened, the line is
 * only its label and the whole thought follows inline.
 */
function ThinkingRow({ id, text, live, alone = false }: { id: string; text: string; live: boolean; alone?: boolean }) {
  const { c } = useTheme()
  const say = useSay()
  // Named by its item, so it stays as the person left it when its turn folds or its row is drawn again.
  const [open, setOpen] = useRememberedOpen(`thinking:${id}`)
  const row = useMemo(() => thoughtWorkRow(text, live, say), [text, live, say])
  const label = say(live ? 'Thinking' : 'Thought')
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={row.title}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen((value) => !value)
        }}
        hitSlop={{ top: 4, bottom: 4 }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          ...(alone ? { minHeight: WORK_ROW } : { paddingVertical: 4 }),
        }}
      >
        <WorkRowIcon icon={row.icon} color={c.text2} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <ActivityText active={row.shimmer}>{open ? label : row.title}</ActivityText>
        </View>
        <Disclosure open={open} color={c.text2} />
      </Pressable>
      {alone && live && !open ? (
        <View style={{ marginTop: space.xs }}>
          <LiveLine />
        </View>
      ) : null}
      <Collapse open={open}>
        <View style={{ paddingTop: space.xs }}>
          <Markdown text={text} density="compact" muted streaming={live} />
        </View>
      </Collapse>
    </View>
  )
}
