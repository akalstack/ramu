import { createShownSteps, SHOWN_THOUGHT } from '@ramu/shared/chat/shownSteps'
import { isMovableCall } from '@ramu/shared/chat/workRow'
import { CutText } from './CutText'
import { HostLinkButton } from './HostLinkButton'
import { QuietLink } from './QuietLink'
import { useMoveCommand } from '../runtime/useMoveCommand'
import { planDone } from '@ramu/shared/chat/planSteps'
import { PlanSteps } from './PlanSteps'
import { ramuMessageShown } from '@ramu/shared/chat/ramuMessages'
import { RESUME_PROMPT } from '@ramu/shared/chat/visibleMessage'
import { itemMessageShown, rowGaps, rowShape } from '../runtime/eventRows'
import { inlineMedia } from '@ramu/shared/chat/agentContent'
import { changedLogin } from '@ramu/shared/chat/settingsChanges'
import { DIFF_LINES, toolOutput } from '@ramu/shared/chat/toolLog'
import { readToolLog } from '../runtime/toolLog'
import { hiddenLinesBefore, isHiddenLine, keysInside, openKeysOf, openRowsOf, runNames } from '../runtime/openFolds'
import { parseToolPicture } from '@ramu/shared/chat/toolPictures'
import { copyText, openLink } from '../runtime/feedback'
import { hasScheme } from '../runtime/transcript'
import { knownRatio, rememberRatio } from '../runtime/imageRatio'
import { commandLine } from '@ramu/shared/chat/commandLine'
import { ImagePreview } from './ImagePreview'
import { GalleryItem } from './ImageGallery'
import { QuoteSheet } from './QuoteSheet'
import { MessageTextSheet } from './MessageTextSheet'
import { pullRequestChipLink, quoteLink, shortQuote } from '../runtime/nativeMarkdownSource'
import { openPullRequestLink } from '../runtime/openPullRequest'
import { openIssueLink } from '../runtime/openIssue'
import { openThreadLink } from '../runtime/openThreadLink'
import { openLinkMenu, openWebLink, PULL_REQUEST_LINKS_DRAFT, tapPullRequest } from '../runtime/linkMenu'
import { OpenHostPage } from './LinkMenu'
import { ShowAll, ToolBlock, toolLogParts, ToolLogSheet, ToolPart, type LogTab } from './ToolLog'
import { CommandSheet } from './CommandSheet'
import { MessageSelectionMenuContext, TextMarkContext, nativeMarkdown } from './NativeMarkdown'
import { markSource } from '../runtime/textMark'
import { FindRow, FindStep, useFindTarget, type FindTarget, type ReportFind } from './FindTarget'
import { holdsOccurrence } from '../runtime/findPlace'
import { ContinuedCard } from './ContinueOnHost'
import { CheckoutClashCard } from './CheckoutClashCard'
import { ProjectContextRow } from './ProjectContextRow'
import { ProjectChosenRow } from './ProjectChosenRow'
import { ProjectStartedRow } from './ProjectStartedRow'
import { toolActivity } from '@ramu/shared/chat/toolActivity'
import { toolRowWords } from '@ramu/shared/chat/toolSummary'
import { ATTACHMENT_SIZE, attachmentTile } from '../runtime/attachmentPreviews'
import { useAttachmentThumbnail } from './useAttachmentThumbnail'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { GOAL_NOTE_LABELS, goalRunNote } from '@ramu/shared/chat/goalHistory'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { thoughtEnding, thoughtLine, thoughtWorkRow } from '@ramu/shared/chat/thoughtLine'
import { toolWorkRow, type WorkRowIcon as WorkRowMark } from '@ramu/shared/chat/workRow'
import { FileIcon } from './FileIcon'
import { OutwardDetail } from './OutwardDetail'
import { isModelFile, ModelTile } from './ModelViewer'
import { translate, type Language } from '@ramu/shared/i18n'
import { queuedCall } from '@ramu/shared/chat/threadStatus'
import { toolVerb } from '@ramu/shared/chat/toolStatus'
import { answerPairs, parseAnswerMessage, questionKey, questionPreview } from '@ramu/shared/chat/questions'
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { ActionSheetIOS, Alert, Image, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import type { AgentQuestion, AgentSettings, Attachment } from '@ramu/shared/types'
import { CHANNEL_APP_NAMES } from '@ramu/shared/types/channels'
import { threadDivider, type DividerEvent } from '@ramu/shared/chat/threadDivider'
import { modelDisplayName } from '@ramu/shared/providers/modelLabel'
import { effortName } from '@ramu/shared/providers/providers'
import { ThreadDividerLine } from './ThreadDividerLine'
import { useFocusEffect, useRouter } from 'expo-router'
import {
  AppWindow,
  ArrowRightLeft,
  ArrowUp,
  BellRing,
  BookOpen,
  CalendarClock,
  Check,
  CircleAlert,
  CirclePause,
  Copy,
  CornerDownRight,
  Ellipsis,
  FileDiff,
  FileMinus2,
  FilePenLine,
  FileText,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  GitBranch,
  GitFork,
  GitPullRequest,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Lightbulb,
  Link2,
  ListChecks,
  MessageCircle,
  MessageCircleDashed,
  MessageCircleQuestion,
  MessageSquareReply,
  Minimize2,
  Monitor,
  MousePointerClick,
  NewThreadGlyph,
  OctagonX,
  Pencil,
  Play,
  Plug,
  ProjectGlyph,
  Quote,
  RepositoryGlyph,
  Rocket,
  RotateCcw,
  Send,
  Server,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  SquareTerminal,
  Target,
  TextSelect,
  ThreadGlyph,
  Undo2,
  X,
  type LucideIcon,
} from '../icons'
import { settledApprovalSubject, TRANSLATED_FACTS, type ApprovalIcon } from '@ramu/shared/approvalCard'
import {
  approvalOutcome,
  resolvedApprovalDetail,
  type ResolvedApprovalInput,
} from '@ramu/shared/chat/resolvedApprovals'
import { elicitationAnswers, elicitationOutcome, secretFields, secretOutcome } from '@ramu/shared/chat/resolvedRequests'
import type { ApprovalFact } from '@ramu/shared/types'
import { ApprovalAnswers, AskActions, AskCard, FactChip, RequestCard, RequestCode, RequestDetails } from './RequestCard'
import { ResolvedBox, ResolvedPart } from './ResolvedDetail'
import {
  ROW_FILL,
  RowAction,
  RowActions,
  rowPreview,
  RowText,
  TranscriptRow,
  TranscriptRowGroup,
  useQuietRow,
} from './TranscriptRow'
import { pickFolder } from '../runtime/folderPick'
import { QuietText, TEXT_SCALE, control, font, iconButtonGlyph, radius, space, transcriptRow, useTheme } from '../theme'
import { phoneProse } from '../runtime/prose'
import { useSay } from '../i18n'
import { SWITCH_BACK } from '@ramu/shared/providers/askers'
import { agentErrorView } from '@ramu/shared/chat/agentErrorView'
import { knownToolFailure } from '@ramu/shared/chat/toolFailure'
import { settledGroupRow, toolMark } from '../runtime/toolGroupLine'
import { thoughtsIn } from '../runtime/chatFind'
import { FindWork, workSteps } from '../runtime/useFindWork'
import { earlierWorkRow, workKey } from '@ramu/shared/chat/earlierWork'
import { LoadingLine } from './LoadingLine'
import { endingError } from '../runtime/turns'
import { sameRowChat } from '../runtime/rowRedraw'
import { limitWaitOf } from '../runtime/limitTray'
import { showError } from '../runtime/toast'
import { TurnDiff } from './TurnDiff'
import { useAccountLabel } from '../runtime/accountNames'
import { EarlierLoginMove } from './LimitMoves'
import {
  providerNames,
  type Chat,
  type NoteIcon,
  type TranscriptItem,
  type TranscriptToolApproval,
} from '../runtime/types'
import { answerInThread } from '../runtime/questionForm'
import { useAppLanguage, useChat, useLatestStore, useStore, useStoreValue } from '../runtime/store'
import { canWriteHost } from '../runtime/viewerAccess'
import { Markdown, ReferenceBadge, ReferenceContext } from './Markdown'
import { draftChip } from '@ramu/shared/chat/referenceChip'
import { deviceClock } from '@ramu/shared/chat/deviceClock'
import { useMessageTime } from '../runtime/useMessageTime'
import { hasSentContext, sentContext, type SentReviewComment } from '@ramu/shared/chat/sentContext'
import { terminalAttachmentLabel } from '@ramu/shared/chat/terminalContext'
import { elementAttachmentLabel } from '@ramu/shared/chat/elementContext'
import { composerDraft, type DraftChip } from '@ramu/shared/chat/composerDraft'
import { fileLinkChecksFor, useOpenFile } from '../runtime/openFile'
import {
  Button,
  Card,
  Chip,
  IconButton,
  SHEET_SETTLE_MS,
  Sheet,
  SheetScrollView,
  T,
  TextField,
  tap,
  type Icon,
} from './ui'
import type { ElicitationField } from '@ramu/shared/types'
import { ActivityText, Arrive, Collapse, Disclosure } from './Motion'
import { isConversation } from '@ramu/shared/chat/conversations'
import { IncomingMessage } from './IncomingMessage'
import type { Inside } from '@ramu/shared/chat/openFolds'
import { OpenRows, RowsConversation, useFold, useRememberedOpen } from './openRows'
import { threadNote } from '@ramu/shared/chat/threadCard'
import { ThreadNotes, useNotedThreads } from './ThreadNotes'
import { ThreadPlaceLine, useThreadPlace } from './ThreadPlaceLine'
import { StartedThreadsCard, ThreadQuestionRow, ThreadReports, type ThreadQuestionItem } from './StartedThreads'
import { chatAppQuote, withChatAppQuote } from '@ramu/shared/chat/chatAppQuote'
import { copiedMessage, messageSender, senderLabel, senderName } from '@ramu/shared/chat/messageSender'
import { Glow } from './Glow'
import { InteractiveVisibility, ThreadRows } from './InteractiveVisibility'
import type { RowVisibility } from '../runtime/rowVisibility'
import { ThemeProposal } from './ThemeProposal'
import { Option, OptionGroup } from './ChoiceOption'
import { InlineUiCard } from './InlineUiCard'
import { SheetGroup, SheetOption } from './SheetOptions'
import {
  hasMoreMessageActions,
  messageActionEntries,
  type MessageActionContext,
  type MessageActionKind,
} from '@ramu/shared/chat/messageActions'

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
  message: Send,
  'pull-request': GitPullRequest,
}

/** The mark of a row of work: its tool's kind, or Ramu's own. A failed call only tints it, and says so. */
export function WorkRowIcon({ icon, color, failedLabel }: { icon: WorkRowMark; color: string; failedLabel?: string }) {
  const { c } = useTheme()
  const tint = failedLabel ? c.bad : color
  const I = icon === 'ramu' ? null : workIcons[icon]
  return (
    <View
      accessible={!!failedLabel}
      accessibilityLabel={failedLabel}
      style={{ width: transcriptRow.mark, alignItems: 'center', opacity: failedLabel ? 0.6 : 1 }}
    >
      {I ? <I size={14} color={tint} strokeWidth={1.8} /> : <RamuGlyph size={14} color={tint} />}
    </View>
  )
}

import { messagePreview } from '@ramu/shared/chat/messagePreview'
import { RamuGlyph } from './AnimatedMark'
import { PullRequestWritesCard } from './PullRequestWritesCard'
import { RepositoryRenameCard } from './RepositoryRenameCard'
import { SettingsChangeCard } from './SettingsChangeCard'
import { ToolSuggestionCard } from './ToolSuggestionCard'
import { AttachmentTextSheet } from './AttachmentTextSheet'
import { isDocumentKind, mediaKind } from '@ramu/shared/mediaFile'
import AttachmentMedia from './AttachmentMedia'
import { RecordingCard } from './Recording'
import { playableMedia } from '@ramu/shared/playableMedia'
import { TurnMemoryRow } from './TurnMemoryRow'
import { LearningSuggestion } from './LearningReviews'
import { SplitCard } from './SplitCard'
import { RoutineCard } from './RoutineCard'
import { useReadingScale } from '../runtime/useReadingScale'
import { actionRequest, answersFitRow, labelsFitRow } from '@ramu/shared/chat/answerRow'
import { ActionAnswers, OpenThreadViewer } from './ActionPlaceButton'
import { useOpenThread } from './paneContext'
import { afterDismissals, whenUncovered } from '../runtime/presentation'
import { SmoothImage } from './SmoothImage'
import { ClampedText } from './ClampedText'
import { ShowMore } from './ShowMore'
import { useRowResize } from './useRowResize'

/** Drops the model change waiting for the next send; set by the chat screen that holds it. */
export const CancelPendingSettings = createContext<() => void>(() => {})

/** The steps that have a row on screen, which the line at the end of the chat then leaves to them (see `ShownSteps`). */
export const shownSteps = createShownSteps()
/**
 * Moves a running command to the background so the agent carries on (Claude only, while the turn is live); absent
 * where it can't, so rows don't offer it.
 */
const BackgroundTool = createContext<{ move: (toolUseId: string) => Promise<void>; hold: Chat['hold'] } | undefined>(
  undefined,
)

const NO_KEYS: readonly Inside[] = []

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
    const openPullRequest = (url: string) =>
      openPullRequestLink(latestStore(), router, computerId, url, (text) => translate(latestStore().language, text))
    const openIssue = (url: string) =>
      openIssueLink(latestStore(), router, url, (text) => translate(latestStore().language, text))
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
      openUrl: (url: string) =>
        openWebLink(url, { openPullRequest: tappedPullRequest, openIssue }, (web) => void openLink(web)),
      linkMenu: (url: string) => openLinkMenu(url, { openPullRequest, openIssue, openInRamuBrowser }),
      openThread: (threadId: string) =>
        openThreadLink(latestStore, router, computerId, threadId, (text) => translate(latestStore().language, text)),
      isProject: (threadId: string) =>
        latestStore().chats.some(
          (other) => other.computerId === computerId && other.taskId === threadId && isConversation(other),
        ),
      openPullRequest: tappedPullRequest,
      openSkill: (name: string) => {
        if (!taskId) return
        const store = latestStore()
        const files = latest.current
        const say = (text: string) => translate(store.language, text)
        void store.invoke(computerId, 'skills.list', taskId).then(
          (skills) => {
            const skill = skills.find((entry) => entry.name === name.replace(/^[$/]/, ''))
            if (!skill) return showError(say('This skill is no longer on the host.'), { again: true })
            Alert.alert(skill.name, [skill.description, skill.path].filter(Boolean).join('\n\n'), [
              { text: say('Open'), onPress: () => void files.openLink(skill.path) },
              { text: say('Close'), style: 'cancel' },
            ])
          },
          (error) => showError(error, { again: true }),
        )
      },
    }
  }, [computerId, taskId, latestStore, linkChecks, router, openInRamuBrowser])
  const openRows = openRowsOf(useContext(RowsConversation) ?? chat.id)
  const move = useMoveCommand(chat)
  const background = useMemo(() => (move ? { move, hold: chat.hold } : undefined), [move, chat.hold])
  return (
    <ReferenceContext.Provider value={actions}>
      <BackgroundTool.Provider value={background}>
        <OpenRows.Provider value={openRows}>{children}</OpenRows.Provider>
      </BackgroundTool.Provider>
    </ReferenceContext.Provider>
  )
}

interface MessageSheetTarget {
  /** When it was sent, told at the top of the sheet. */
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
  /** Applies a model picked in the message box and not sent yet, so trying again runs on it. */
  beforeRetry?(): Promise<void>
  quote(text: string): void
  quoteNew(text: string): void
  edit(seq: number, text: string, files: Attachment[]): void
  undo(seq: number): void
  aside(text: string, from: 'user' | 'assistant'): void
  /** Fork from here: a new thread from the reply at this event number. */
  fork?(seq: number): void
  /** Asks to go on in a new thread (or chat) that opens with a summary of this one. */
  continueElsewhere?(): void
  /** Start a thread from this, in a chat: the reply becomes a thread's brief in a project the person picks. */
  startThread?(text: string): void
  /** Opens the whole message as plain text to select from. */
  selectText?(text: string): void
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
    canSelectText: !!menu.selectText,
  }
}

const MESSAGE_ACTION_ICONS: Record<MessageActionKind, Icon> = {
  copy: Copy,
  'select-text': TextSelect,
  quote: Quote,
  aside: MessageCircleDashed,
  'quote-new': NewThreadGlyph,
  'start-thread': NewThreadGlyph,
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
      else if (kind === 'select-text') current.selectText?.(target.text)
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
              icon={entry.kind === 'quote-new' && menu.inChat ? ProjectGlyph : MESSAGE_ACTION_ICONS[entry.kind]}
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
  const [selectingText, setSelectingText] = useState<string | null>(null)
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
      continueElsewhere: () => latest.current.continueElsewhere?.(),
      startThread: startsThreads ? (text) => latest.current.startThread?.(text) : undefined,
      selectText: setSelectingText,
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
      <MessageTextSheet text={selectingText} onClose={() => setSelectingText(null)} />
    </MessageMenu.Provider>
  )
}

/** When a message was sent, at the top of its menu. */
function MessageSentAt({ at }: { at: number }) {
  const language = useAppLanguage()
  return (
    <T
      size={font.caption}
      tone="text2"
      style={{ textAlign: 'center', paddingBottom: space.s, fontVariant: ['tabular-nums'] }}
    >
      {deviceClock(language).full(at)}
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
  const inChat = menu?.inChat
  const selection = useMemo(
    () => ({
      inChat,
      quote: (picked: string) => latestMenu.current?.quote(picked),
      quoteNew: (picked: string) => latestMenu.current?.quoteNew(picked),
      aside: canAsk ? (picked: string) => latestMenu.current?.aside(picked, from) : undefined,
      more: () => openRef.current(),
    }),
    [canAsk, from, inChat],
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
export function AttachmentTile({ file, computerId }: { file: Attachment; computerId: string }) {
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
  if (playableMedia(file.mimeType) || isDocumentKind(mediaKind(file.name, file.mimeType)))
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
        <T size={font.control} tone="text2" numberOfLines={1} ellipsizeMode="middle" style={{ flexShrink: 1 }}>
          {file.name}
        </T>
      </Pressable>
      <AttachmentTextSheet computerId={computerId} file={reading ? file : null} onClose={() => setReading(false)} />
    </>
  )
}

/** An incoming message's row has no place for files of its own, so they sit with its status. */
export function WithFiles({
  files,
  computerId,
  status,
}: {
  files?: Attachment[]
  computerId: string
  status: ReactNode
}) {
  if (!files?.length) return status
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {files.map((file) => (
          <AttachmentTile key={file.id} file={file} computerId={computerId} />
        ))}
      </View>
      {status}
    </View>
  )
}

/** Files that went with a reply to a chat app, shown as the ones people attach are. */
function FilesSentRow({ item, chat }: { item: Extract<TranscriptItem, { kind: 'files-sent' }>; chat: Chat }) {
  const say = useSay()
  return (
    <WithFiles
      files={item.files}
      computerId={chat.computerId}
      status={
        <T size={font.caption} tone="text2">
          {say('Sent on {0}', { 0: CHANNEL_APP_NAMES[item.app] })}
        </T>
      }
    />
  )
}

/** What the chat screen knows about an item's place in the conversation. */
export interface ItemMeta {
  /** A centred "Today 6:13 PM" above this message: the first one, a new day, or after a pause (the desktop's rule). */
  date?: string
  /** The last row of its turn: the turn's last reply, whose time and buttons stand underneath. */
  footer?: Extract<TranscriptItem, { kind: 'text' }>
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
  /** The message right above is from the same sender, whose header names both. */
  follows?: boolean
}

interface RowProps {
  follows?: boolean
  item: TranscriptItem
  chat: Chat
  date?: string
  footer?: ItemMeta['footer']
  streaming: boolean
  fresh: boolean
  waiting?: boolean
  userFooter?: ReactNode
  visibility: RowVisibility
  /** Set when a quote's Show in conversation or a find led here: the row lights up once per value. */
  found?: number
  /** The words that led here. A message highlights them in place; the whole row lights up only when it cannot. */
  mark?: readonly string[]
  /** Set on the row a find is on. */
  target?: FindTarget
  report: ReportFind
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
  follows,
  visibility,
  found,
  mark,
  target,
  report,
}: RowProps) {
  const visible = useSyncExternalStore(visibility.subscribe, () => visibility.has(item.id))
  const meta = useMemo(
    () => ({ date, footer, streaming, fresh, waiting, userFooter, follows }),
    [date, footer, streaming, fresh, waiting, userFooter, follows],
  )
  const inText = useMemo(() => {
    if (!mark?.length || !nativeMarkdown) return false
    // A report opens folded, so words inside it would not show; it lights up whole instead.
    const text = item.kind === 'user' || item.kind === 'text' ? item.text : null
    return text !== null && markSource(text, mark) !== null
  }, [item, mark])
  return (
    <Arrive animate={fresh}>
      <ThreadRows.Provider value={visibility}>
        <InteractiveVisibility.Provider value={visible}>
          <TextMarkContext.Provider value={inText || target ? (mark ?? null) : null}>
            {/* A find washes what it cannot mark itself; only a quote's jump lights the row. */}
            <Glow pulse={inText || target ? null : (found ?? null)} delay={350}>
              <FindRow target={target} report={report}>
                <TranscriptItemView item={item} chat={chat} meta={meta} />
              </FindRow>
            </Glow>
          </TextMarkContext.Provider>
        </InteractiveVisibility.Provider>
      </ThreadRows.Provider>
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
    previous.follows === next.follows &&
    previous.visibility === next.visibility &&
    previous.found === next.found &&
    previous.mark === next.mark &&
    previous.target === next.target &&
    previous.report === next.report &&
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

const LIVE_STEP: ItemMeta = { streaming: true }

export function TranscriptItemView({ item, chat, meta }: { item: TranscriptItem; chat: Chat; meta?: ItemMeta }) {
  return (
    <ChatReferences chat={chat}>
      {meta?.date ? <ChatDateLabel date={meta.date} /> : null}
      <GalleryItem.Provider value={item.id}>
        <FindStep item={item.id}>
          <TranscriptBlock item={item} chat={chat} meta={meta} />
        </FindStep>
      </GalleryItem.Provider>
      {meta?.footer && !meta.streaming ? (
        <ReplyFooter
          at={meta.footer.at}
          text={meta.footer.text}
          seq={meta.footer.seq}
          room={item === meta.footer ? undefined : footerRoom(rowShape(item))}
        />
      ) : null}
    </ChatReferences>
  )
}

/** How long ago a message was sent, then its day and time; a tap shows the full date, and another goes back. */
function MessageTime({ at }: { at: number }) {
  const language = useAppLanguage()
  const say = useSay()
  const text = useMessageTime(at, language)
  const [whole, setWhole] = useState(false)
  const full = deviceClock(language).full(at)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={full}
      accessibilityHint={say(whole ? 'Shows how long ago it was sent' : 'Shows the full date and time')}
      hitSlop={8}
      onPress={() => setWhole(!whole)}
      style={{ flexShrink: 1 }}
    >
      <T size={font.caption} tone="text2" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
        {whole ? full : text}
      </T>
    </Pressable>
  )
}

const FOOTER_BUTTON = 28
/** The room around a button's icon. Under a reply the icons stand where the marks and the words of the rows above do. */
const FOOTER_INSET = (FOOTER_BUTTON - iconButtonGlyph(FOOTER_BUTTON)) / 2
const FOOTER_ROOM = space.s - 2
/** The room above a reply's buttons under another row: from mark to mark it is the step the small rows keep. */
const footerRoom = (above: ReturnType<typeof rowShape>) =>
  above === 'line' ? (transcriptRow.quiet - FOOTER_BUTTON) / 2 : above === 'card' ? space.xs : FOOTER_ROOM

/**
 * The row under a message: its time, Copy and More (⋯) (or Edit for outbox); one height in every state. The time stands
 * on the open side of the row, so its changing width never moves the buttons.
 */
export const MessageFooter = memo(function MessageFooter({
  at,
  text,
  copyLabel,
  end = false,
  status,
  onEdit,
  onMore,
  room = FOOTER_ROOM,
}: {
  /** The room above the row. */
  room?: number
  /** When it was sent; without it the row has no time. */
  at?: number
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
  const time = at ? <MessageTime at={at} /> : null
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: end ? 'flex-end' : 'flex-start',
        gap: end ? space.s : 0,
        marginTop: room,
        minHeight: FOOTER_BUTTON,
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
          {end ? time : null}
          <IconButton
            icon={copied ? Check : Copy}
            tone={copied ? 'ok' : 'text2'}
            label={copied ? say('Copied') : copyLabel}
            size={FOOTER_BUTTON}
            style={end ? undefined : { marginLeft: -FOOTER_INSET }}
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
            <IconButton
              icon={Ellipsis}
              tone="text2"
              label={say('More actions')}
              size={FOOTER_BUTTON}
              style={end ? undefined : { marginLeft: transcriptRow.indent - FOOTER_BUTTON }}
              onPress={onMore}
            />
          ) : null}
          {end || !time ? null : <View style={{ marginLeft: space.xs, flexShrink: 1 }}>{time}</View>}
        </>
      )}
    </View>
  )
})

/** Under a turn's last row: Copy, More (⋯) and the time of its last reply. */
function ReplyFooter({ at, text, seq, room }: { at?: number; text: string; seq?: number; room?: number }) {
  const say = useSay()
  const menu = useContext(MessageMenu)
  const showMore = !!menu && hasMoreMessageActions({ text, from: 'assistant', seq }, menuActionContext(menu))
  return (
    <MessageFooter
      at={at}
      text={text}
      copyLabel={say('Copy reply')}
      room={room}
      onMore={showMore ? () => menu.openActions?.({ at, text, from: 'assistant', seq }) : undefined}
    />
  )
}

/** The person's own message: its time, Copy and More (⋯) with Change message and the rest. */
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
      at={at}
      text={text}
      copyLabel={say('Copy message')}
      onMore={showMore ? () => menu.openActions?.({ at, text, from: 'user', seq, files, via }) : undefined}
    />
  )
}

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
  const menu = useContext(MessageMenu)
  const canContinue = action === 'continue' && !!menu && !menu.readOnly && !menu.offline && !!menu.hasSession
  const retrying = useRef(false)
  // While a usage limit holds the thread, the tray above the composer owns trying again.
  const canRetry =
    !!action &&
    ['retry', 'switch-back', 'continue'].includes(action) &&
    last &&
    !limitWaitOf(chat.items, chat.doneAt) &&
    !!chat.sessionId &&
    chat.status !== 'running' &&
    chat.status !== 'needs-input' &&
    chat.executionState !== 'running' &&
    chat.executionState !== 'starting' &&
    store.isOnline(chat.computerId) &&
    store.computers?.find((host) => host.id === chat.computerId)?.access !== 'viewer'
  const { first, more } = rowPreview(message)
  return (
    <MessageActions text={message} from="assistant">
      <TranscriptRow
        label={say(title)}
        alert
        icon={<CircleAlert size={14} color={c.bad} />}
        title={say(title)}
        aside={repeats && repeats > 1 ? <RepeatCount count={repeats} /> : undefined}
        ongoing
        line={{ text: first, tone: 'bad', preview: true }}
        actions={
          <>
            {canContinue ? (
              <RowAction
                label={menu.inChat ? say('Continue in new project') : say('Continue in new thread')}
                primary
                onPress={() => menu.continueElsewhere?.()}
              />
            ) : null}
            {canRetry ? (
              <RowAction
                label={say(action === 'switch-back' ? SWITCH_BACK : 'Try again')}
                primary={!canContinue}
                onPress={() => {
                  if (retrying.current) return
                  retrying.current = true
                  void Promise.resolve(menu?.beforeRetry?.())
                    .then(() =>
                      store.invoke(chat.computerId, 'agent.submit', chat.sessionId!, RESUME_PROMPT, 'steer', [], []),
                    )
                    .catch((error) => showError(error instanceof Error ? error.message : String(error)))
                    .finally(() => {
                      retrying.current = false
                    })
                }}
              />
            ) : null}
          </>
        }
      >
        {/* Drawn by the Markdown view so its words select with the same native menu as any reply. */}
        {more ? <Markdown text={message} density="compact" muted /> : null}
      </TranscriptRow>
    </MessageActions>
  )
}

/**
 * Under another sender's message that joined a running turn: it waited with a status line there, so it keeps a line of
 * that height once delivered.
 */
function DeliveredFooter({
  from,
  at,
}: {
  from: import('@ramu/shared/types').MessageOrigin
  /** Said here where the header that says it stands on the message above. */
  at?: number
}) {
  const say = useSay()
  // Ramu's own notice is worded for the agent, so there is nothing to copy.
  const text = from.kind === 'ramu' && messageSender(from).kind !== 'routine' ? '' : (from.detail ?? '')
  return (
    <MessageFooter
      end
      at={at}
      text={text && copiedMessage(from, text, say)}
      copyLabel={say('Copy message')}
      {...(text ? {} : { status: <View /> })}
    />
  )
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
  const say = useSay()
  switch (item.kind) {
    case 'user':
      // Written for the agent, or nothing but Ramu's own words: nothing is drawn, so nothing goes under it either.
      if (!itemMessageShown(item)) return null
      if (item.from && (item.from.kind === 'ramu' || messageSender(item.from).kind !== 'person')) {
        // One still waiting has no time yet.
        const at = item.at || undefined
        // Under a day's label it stands on its own, so it names its sender again.
        const follows = !!meta?.follows && !meta.date
        if (item.from.kind === 'thread-report')
          return (
            <ThreadReports from={item.from} chat={chat} at={at} itemId={item.id}>
              {meta?.userFooter ?? (item.steered ? <DeliveredFooter from={item.from} /> : null)}
            </ThreadReports>
          )
        return (
          <>
            {item.from.kind === 'ramu' ? (
              <RamuEventRow from={item.from} chat={chat} at={at} steered={item.steered} follows={follows} />
            ) : (
              <MessageCard
                from={item.from}
                chat={chat}
                at={at}
                steered={item.steered}
                follows={follows}
                status={
                  item.attachments?.length ? (
                    <WithFiles files={item.attachments} computerId={chat.computerId} status={null} />
                  ) : undefined
                }
              />
            )}
            {meta?.userFooter ??
              (item.steered || item.from.kind !== 'ramu' || item.from.routine ? (
                <DeliveredFooter from={item.from} at={follows ? at : undefined} />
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
        if (via && sender.kind === 'person') {
          const text = withChatAppQuote(item.from, sender.text ?? item.text, say)
          return (
            <MessageActions
              at={item.at || undefined}
              text={text}
              from="user"
              seq={item.seq}
              files={item.attachments}
              via={via}
            >
              <ViaNote via={via} />
              <UserBubble text={text} attachments={item.attachments} chat={chat} />
              {meta?.userFooter ?? (
                <UserFooter at={item.at} text={text} seq={item.seq} files={item.attachments} via={via} />
              )}
            </MessageActions>
          )
        }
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
        <ErrorCard
          message={item.message}
          last={endingError(chat.items) === item.id}
          chat={chat}
          repeats={item.repeats}
        />
      )
    case 'text':
      return (
        <MessageActions
          at={item.at || undefined}
          text={item.text}
          from="assistant"
          seq={meta?.streaming ? undefined : item.seq}
        >
          <QuietText on={!!item.quiet}>
            <Markdown text={item.text} streaming={meta?.streaming} fresh={meta?.fresh} />
          </QuietText>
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
      return <StartedThreadsCard items={[item]} chat={chat} answerForm={threadQuestionForm} />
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
    case 'repository-rename':
      return <RepositoryRenameCard computerId={chat.computerId} event={item.event} />
    case 'tool-suggestion':
      return <ToolSuggestionCard computerId={chat.computerId} cardId={item.cardId} />
    case 'continued':
      return <ContinuedCard event={item.event} chat={chat} />
    case 'checkout-clash':
      return <CheckoutClashCard path={item.path} taskId={item.taskId} chat={chat} />
    case 'files-sent':
      return <FilesSentRow item={item} chat={chat} />
    case 'project-started':
      return <ProjectStartedRow item={item} chat={chat} />
    case 'project-chosen':
      return <ProjectChosenRow item={item} chat={chat} />
    case 'project-context':
      return <ProjectContextRow item={item} chat={chat} />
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
      return <ThreadQuestionRow item={item} chat={chat} answerForm={threadQuestionForm} />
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
          asks={!!item.asks}
          waited={item.waited}
          empty={!item.items.length && !item.under}
          earlier={!!item.earlier}
          inside={keysInside(item)}
          before={isHiddenLine(item.id) ? hiddenLinesBefore(item.items).map((line) => `summary:${line}`) : undefined}
          computerId={chat.computerId}
        >
          <FoldedSteps items={item.items} chat={chat} streaming={meta?.streaming} />
        </TurnSummary>
      )
    case 'events':
      return item.family === 'divider' ? (
        <ThreadDividers item={item} chat={chat} />
      ) : (
        <EventRun item={item} chat={chat} />
      )
    case 'updates':
      return <UpdatesRow item={item} chat={chat} />
    case 'note':
      // As on the desktop, the limit tray above the composer says when the thread resumes; a line here would repeat it.
      if (item.wait && item.limit) return null
      if (item.settings && (item.pending || item.held))
        return <WaitingChange item={item} settings={item.settings} chat={chat} />
      if (item.divider) return <ThreadDividers item={item} chat={chat} />
      return item.thread ? (
        <ThreadNotes id={item.id} notes={[item.thread]} chat={chat} />
      ) : item.goalNote ? (
        <GoalNote item={item} />
      ) : item.command ? (
        <CommandNote command={item.command} repeats={item.repeats} chat={chat} />
      ) : (
        <NoteRow item={item} />
      )
    case 'learning':
      return <LearningSuggestion item={item} computerId={chat.computerId} />
    case 'memory':
      return <TurnMemoryRow item={item} computerId={chat.computerId} />
    case 'end':
      return null
  }
}

/** The agent's drafted review or replies are checked and sent from the pull request, which this row opens. */
function ReviewDraftCard({ item, chat }: { item: Extract<TranscriptItem, { kind: 'review-draft' }>; chat: Chat }) {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const title =
    item.drafts === 'review'
      ? say('Drafted a review of #{0}', { '0': item.number })
      : say('Drafted replies on #{0}', { '0': item.number })
  const open = () =>
    router.push({ pathname: '/chat/[id]/pull-request', params: { id: chat.id, repoId: item.repoId, url: item.url } })
  return (
    <TranscriptRow
      label={title}
      icon={<GitPullRequest size={14} color={c.text2} />}
      title={title}
      card
      meta={[say('Pull request'), say('Open the pull request to check and send it')]}
      ongoing
      onPress={open}
    />
  )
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
  status,
}: {
  from: import('@ramu/shared/types').MessageOrigin | undefined
  chat: Chat
  at?: number
  /** Where the message stands while it waits, with its actions. */
  status?: ReactNode
}) {
  if (!from || messageSender(from).kind === 'person') return null
  if (from.kind === 'ramu') return <RamuEventRow from={from} chat={chat} at={at} status={status} />
  return from.kind === 'thread-report' ? (
    <ThreadReports from={from} chat={chat} at={at}>
      {status}
    </ThreadReports>
  ) : (
    <MessageCard from={from} chat={chat} at={at} status={status} />
  )
}

/** A message from another thread or a linked chat app, as the desktop's incoming message: who and when, then its words. */
function MessageCard({
  from,
  chat,
  at,
  status,
  steered,
  follows,
}: {
  steered?: boolean
  /** The message right above is from the same sender, whose header names both. */
  follows?: boolean
  from: Exclude<import('@ramu/shared/types').MessageOrigin, { kind: 'ramu' | 'thread-report' }>
  chat: Chat
  at?: number
  /** Where the message stands while it waits, with its actions. */
  status?: ReactNode
}) {
  const say = useSay()
  const { c } = useTheme()
  const latestStore = useLatestStore()
  const router = useRouter()
  const detail = from.detail ?? ''
  const menu = useContext(MessageMenu)
  const row = useContext(GalleryItem)
  const quote = chatAppQuote(from, say)
  const [quoteOpen, setQuoteOpen] = useState(false)
  const openQuote = useCallback(() => setQuoteOpen(true), [])
  const thread = from.kind === 'channel-message' ? null : from
  const sender = messageSender(from) as Extract<ReturnType<typeof messageSender>, { kind: 'thread' | 'channel' }>
  const name = senderName(sender, say)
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
  const live = useStoreValue((store) =>
    taskId && !thread?.host
      ? store.chats.find((other) => other.computerId === chat.computerId && other.taskId === taskId)
      : undefined,
  )
  const { place, project } = useThreadPlace({
    live,
    computerId: chat.computerId,
    host: thread?.host,
    here: chat,
  })
  return (
    <>
      <IncomingMessage
        label={senderLabel(sender, say)}
        icon={
          from.kind === 'channel-message' ? (
            <MessageCircle size={14} color={c.text2} />
          ) : from.ramuChat || (live && isConversation(live)) ? (
            <ProjectGlyph size={14} color={c.text2} />
          ) : (
            <ThreadGlyph size={14} color={c.text2} />
          )
        }
        name={name}
        aside={
          from.kind === 'channel-message' ? (
            from.conversation ? (
              <T size={font.caption} tone="text2" numberOfLines={1}>
                {from.conversation}
              </T>
            ) : undefined
          ) : place.project || place.host ? (
            <ThreadPlaceLine place={place} project={project} />
          ) : undefined
        }
        at={at}
        steered={steered}
        follows={follows}
        onOpen={go}
        openHint={say('Open thread')}
        text={detail}
        quote={quote}
        onOpenQuote={openQuote}
        status={status}
      />
      {quote ? (
        <QuoteSheet
          quote={quoteOpen ? quote : undefined}
          onClose={() => setQuoteOpen(false)}
          onFind={menu ? (words) => void afterDismissals(() => menu.showQuote(words, row)) : undefined}
        />
      ) : null}
    </>
  )
}

/** The desktop's marks for the same status lines. */
const NOTE_ICONS: Record<NoteIcon, LucideIcon> = {
  folder: FolderInput,
  compaction: Minimize2,
  recovery: RotateCcw,
  stop: OctagonX,
  command: SquareTerminal,
  message: Send,
  answers: MessageSquareReply,
  card: MousePointerClick,
}

/** Small lines that came back to back, as one that counts them and opens to each. It says when one can be undone. */
function UpdatesRow({ item, chat }: { item: Extract<TranscriptItem, { kind: 'updates' }>; chat: Chat }) {
  const say = useSay()
  const { c } = useTheme()
  const { threadOf } = useNotedThreads(chat)
  const lines = item.items.flatMap((each) => (each.kind === 'events' ? each.items : [each]))
  const undo = lines.some(
    (line) => line.kind === 'note' && !!line.thread && threadNote(line.thread, threadOf(line.thread.taskId)).undoable,
  )
  return (
    <TranscriptRowGroup
      title={say('{0} updates', { 0: lines.length })}
      icon={<ListChecks size={14} color={c.text2} />}
      flags={undo ? [{ text: say('With Undo'), tone: 'muted' }] : undefined}
      memoryKey={item.id}
    >
      {item.items.map((child) => (
        <TranscriptItemView key={child.id} item={child} chat={chat} />
      ))}
    </TranscriptRowGroup>
  )
}

/** Small event rows of one family back to back, as the one row they read as. */
function EventRun({ item, chat }: { item: Extract<TranscriptItem, { kind: 'events' }>; chat: Chat }) {
  if (item.family === 'started')
    return (
      <StartedThreadsCard
        items={item.items.filter((each) => each.kind === 'threads')}
        chat={chat}
        answerForm={threadQuestionForm}
      />
    )
  const notes = item.items.filter((each) => each.kind === 'note')
  if (item.family === 'goal') return <GoalNote item={notes.at(-1)!} id={item.id} earlier={notes.slice(0, -1)} />
  return <ThreadNotes id={item.id} notes={notes.flatMap((note) => (note.thread ? [note.thread] : []))} chat={chat} />
}

/** The newest settings change of a transcript, inside a finished turn's folded steps too. */
const newestSettingsNote = (items: readonly TranscriptItem[]): string | undefined =>
  items
    .flatMap((item) => (item.kind === 'summary' ? item.items : [item]))
    .findLast((item) => item.kind === 'note' && !!item.settings && !!item.divider)?.id

/** What happened to the thread, with nothing between, as the one divider it reads as. */
function DividerRow({
  events,
  id,
  chat,
  note,
  memoryKey,
  back,
  busy = false,
  children,
}: {
  events: readonly DividerEvent[]
  id: string
  chat: Chat
  /** Words after the event's own, such as when a change that waits applies. */
  note?: string
  memoryKey?: string
  /** Goes back to the settings before; left out once it would change nothing. */
  back?: { label?: string; run: (settings: AgentSettings) => void }
  busy?: boolean
  children?: ReactNode
}) {
  const say = useSay()
  const catalogs = useStoreValue((store) => store.catalogs[chat.computerId]) ?? []
  const mention = useAccountLabel(chat.computerId, 'mention')
  const clock = deviceClock(useAppLanguage())
  const named = (settings: AgentSettings) => {
    const model = catalogs
      .flatMap((provider) => provider.models)
      .find(
        (entry) =>
          entry.provider === settings.provider && (entry.id === settings.model || (!settings.model && entry.isDefault)),
      )
    return {
      model: modelDisplayName(model?.name ?? (settings.model || providerNames[settings.provider])),
      effort: settings.effort ?? model?.defaultEffort ?? null,
    }
  }
  const divider = threadDivider(
    events,
    {
      model: (settings) => named(settings).model,
      effort: (settings) => {
        const { effort } = named(settings)
        return effort ? say(effortName(effort)) : ''
      },
      login: (settings) => mention(settings.provider, settings.accountId),
      access: (settings) => say(ACCESS_LABELS[settings.access]),
      range: (from, to) => clock.range(from, to, Date.now()),
    },
    say,
  )
  if (!divider) return null
  const undo = back && divider.back
  const undoLabel = undo && (back.label ?? say('Change back to {0}', { 0: undo.label }))
  return (
    <ThreadDividerLine
      divider={divider}
      note={note}
      memoryKey={memoryKey ?? `note:${id}`}
      action={
        undo && undoLabel ? <RowAction label={undoLabel} busy={busy} onPress={() => back.run(undo.settings)} /> : null
      }
    >
      {children}
    </ThreadDividerLine>
  )
}

/** A run of dividers in the conversation, with the way back while the thread still runs on what the last one changed. */
function ThreadDividers({ item, chat }: { item: Extract<TranscriptItem, { kind: 'note' | 'events' }>; chat: Chat }) {
  const say = useSay()
  const store = useStore()
  const [undoing, setUndoing] = useState(false)
  const notes = (item.kind === 'events' ? item.items : [item]).filter((each) => each.kind === 'note')
  const newest = newestSettingsNote(chat.items)
  const last = notes.findLast((note) => note.id === newest)
  const moves =
    last?.chosen && last.settings && changedLogin(last.settings, last.previous) ? (
      <EarlierLoginMove chat={chat} settings={last.settings} at={last.chosen.at} />
    ) : null
  return (
    <DividerRow
      id={item.id}
      memoryKey={item.kind === 'events' ? `events:${item.id}` : undefined}
      events={notes.flatMap((note) => note.divider ?? [])}
      chat={chat}
      busy={undoing}
      back={
        last && chat.sessionId
          ? {
              run: (settings) => {
                setUndoing(true)
                void store
                  .invoke(chat.computerId, 'agent.configure', chat.sessionId!, { accountId: 'default', ...settings })
                  .then(() => store.refresh(chat.computerId, true))
                  .catch((error) =>
                    Alert.alert(say('Could not switch back'), error instanceof Error ? error.message : String(error)),
                  )
                  .finally(() => setUndoing(false))
              },
            }
          : undefined
      }
    >
      {moves}
    </DividerRow>
  )
}

/** A change that waits: for the next message, or for the host to let it through. It is drawn as the divider it becomes. */
function WaitingChange({
  item,
  settings,
  chat,
}: {
  item: Extract<TranscriptItem, { kind: 'note' }>
  settings: AgentSettings
  chat: Chat
}) {
  const say = useSay()
  const store = useStore()
  const cancelPending = useContext(CancelPendingSettings)
  const [busy, setBusy] = useState(false)
  const configure = (next: AgentSettings, when?: 'now') => {
    setBusy(true)
    void store
      .invoke(chat.computerId, 'agent.configure', chat.sessionId!, next, when)
      .then(() => store.refresh(chat.computerId, true))
      .catch((error) => Alert.alert(say('Model'), error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  return (
    <DividerRow
      id={item.id}
      events={[{ kind: 'settings', settings, previous: item.previous, reason: '', handoff: false }]}
      note={item.detail ? say(item.detail) : undefined}
      chat={chat}
      back={item.pending ? { label: say('Cancel the model change'), run: () => cancelPending() } : undefined}
    >
      {item.held && chat.sessionId ? (
        <RowActions>
          <RowAction label={say('Change now and stop them')} busy={busy} onPress={() => configure(settings, 'now')} />
          {item.previous ? (
            <RowAction
              label={say('Cancel')}
              spoken={say('Cancel the model change')}
              busy={busy}
              onPress={() => configure(item.previous!)}
            />
          ) : null}
        </RowActions>
      ) : null}
    </DividerRow>
  )
}

function NoteRow({ item }: { item: Extract<TranscriptItem, { kind: 'note' }> }) {
  const say = useSay()
  const { c } = useTheme()
  const Icon = item.icon ? NOTE_ICONS[item.icon] : null
  const title = item.titleCopy
    ? say(item.titleCopy.text, item.titleCopy.values)
    : say(item.goalNote ? GOAL_NOTE_LABELS[item.goalNote] : item.title)
  const detail = item.detail ? (item.detailIsCopy ? say(item.detail, item.detailValues) : item.detail) : ''
  const { first, more } = rowPreview(detail)
  return (
    <TranscriptRow
      label={title}
      icon={Icon ? <Icon size={14} color={item.failed ? c.bad : c.text2} /> : undefined}
      title={title}
      titleLines={2}
      aside={item.repeats && item.repeats > 1 ? <RepeatCount count={item.repeats} /> : undefined}
      ongoing={!!item.failed}
      line={first ? { text: first, tone: 'muted', preview: true } : undefined}
      memoryKey={`note:${item.id}`}
    >
      {more ? <RowText>{detail}</RowText> : null}
    </TranscriptRow>
  )
}

/** The steps behind a turn's line, spaced by the rule the conversation's own rows keep. */
function FoldedSteps({
  items,
  chat,
  streaming = false,
}: {
  items: readonly TranscriptItem[]
  chat: Chat
  streaming?: boolean
}) {
  const gaps = rowGaps(items, chat.items, true)
  return items.map((child, index) => (
    <View key={child.id} style={{ marginBottom: gaps.get(child.id) ?? 0 }}>
      <TranscriptItemView
        item={child}
        chat={chat}
        // As outside the line: the newest step of a running turn is live.
        meta={streaming && index === items.length - 1 ? LIVE_STEP : undefined}
      />
    </View>
  ))
}

/** "Worked for 12m 48s": a finished turn's routine steps, collapsed until tapped. */
function TurnSummary({
  label,
  memoryKey,
  running,
  asks = false,
  waited,
  empty = false,
  earlier = false,
  computerId,
  inside = NO_KEYS,
  before,
  children,
}: {
  label: string
  /** The summary's id, which stays the same as the turn grows. */
  memoryKey: string
  computerId: string
  running?: Extract<TranscriptItem, { kind: 'summary' }>['running']
  /** The turn stands still until the person answers. */
  asks?: boolean
  /** What the turn's time leaves out, told on press and hold. */
  waited?: string
  /** A turn still running: its steps show under this row instead of folding into it, so there is nothing to open. */
  empty?: boolean
  /** The older steps of a turn at work: a plain line among its steps, not a heading over them. */
  earlier?: boolean
  /** The disclosures of the steps it folds. */
  inside?: readonly Inside[]
  /** Names it may have gone by earlier (see `useFold`). */
  before?: readonly string[]
  children: ReactNode
}) {
  const say = useSay()
  const quietRow = useQuietRow()
  const { c } = useTheme()
  // A step the person opened while the turn ran keeps the steps in view when it ends.
  const [open, setOpen] = useFold([`summary:${memoryKey}`], inside, before)
  // Unreachable, the host cannot say the turn still runs, so nothing counts; back online it reads the true time at once.
  const online = useStoreValue((store) => store.isOnline(computerId))
  const since = online ? running?.since : undefined
  const still = running?.worked !== undefined
  const [told, setTold] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (since === undefined || still) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since, still])
  return (
    <View style={{ gap: earlier ? 0 : space.m }}>
      <Pressable
        accessibilityRole={empty ? 'text' : 'button'}
        accessibilityState={empty ? undefined : { expanded: open }}
        disabled={empty && !waited}
        accessibilityHint={waited}
        onPress={() => {
          if (empty) return
          tap()
          setOpen(!open)
        }}
        onLongPress={
          waited
            ? () => {
                tap()
                setTold((shown) => !shown)
              }
            : undefined
        }
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          ...(earlier
            ? { minHeight: quietRow }
            : {
                paddingTop: 6,
                paddingBottom: 8,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: c.line,
              }),
        }}
      >
        {/* A section heading over the steps, so its chevron stays beside the label as on the desktop; the row is the target. */}
        <T size={font.control} tone={asks ? 'need' : 'text2'} style={{ flexShrink: 1, fontVariant: ['tabular-nums'] }}>
          {!running
            ? told && waited
              ? `${label} · ${waited}`
              : label
            : since !== undefined
              ? (() => {
                  const time = elapsedText(running.worked ?? Math.max(0, now - since))
                  const at = running.text.lastIndexOf('{0}')
                  return at >= 0 ? `${running.text.slice(0, at)}${time}${running.text.slice(at + 3)}` : running.text
                })()
              : `${say('Last known')} · ${label}`}
        </T>
        {empty ? null : <Disclosure open={open} color={c.text2} />}
      </Pressable>
      <Collapse open={open && !empty}>
        <View>{children}</View>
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
  const [quoteOpen, setQuoteOpen] = useState<string>()
  const menu = useContext(MessageMenu)
  // The row this message is; one still on its way has none, and comes after every row.
  const row = useContext(GalleryItem)
  const [expanded, setExpanded] = useRememberedOpen(row && `text:${row}`)
  useRowResize(expanded, expanded, 'foot')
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
  // Code and tables scroll sideways, so their bubble is as wide as it can be, whatever its lines need.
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
              <LongMessage text={plain} expanded={expanded} onToggle={() => setExpanded((open) => !open)} />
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
              {chipsLong ? <ShowMore open={expanded} onToggle={() => setExpanded((open) => !open)} /> : null}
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
  useRowResize(`${open}:${openElement}`, open !== null || openElement !== null)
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
          <CutText size={font.caption} tone="text2">
            {comment.path} · {where(comment)}
          </CutText>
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
function LongMessage({ text, expanded, onToggle }: { text: string; expanded: boolean; onToggle: () => void }) {
  const preview = useMemo(() => messagePreview(text), [text])
  const marks = useContext(TextMarkContext)
  const target = useFindTarget()
  // Words a find or quote led to past the preview show the whole message, or they would be highlighted out of sight.
  const reveal = useMemo(
    () =>
      Boolean(
        preview &&
        marks?.length &&
        (target ? !holdsOccurrence(preview, target.query, target.nth) : markSource(preview, marks) === null),
      ),
    [preview, marks, target],
  )
  if (!preview) return <Markdown text={text} />
  return (
    <>
      <Markdown text={expanded || reveal ? text : preview} />
      {reveal && !expanded ? null : <ShowMore open={expanded} onToggle={onToggle} />}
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
): { verb: string; subject: string; code?: string; failureSaid?: boolean } {
  const failed = item.status === 'failed'
  if (item.ramu)
    return {
      verb: translate(language, running || failed ? item.ramu.running : item.ramu.done),
      subject: item.ramu.subject ?? '',
    }
  const say = (text: string, values?: Record<string, string | number>) => translate(language, text, values)
  // Reads, edits and writes name the file; every other call reads as the desktop's row does.
  if (item.file)
    return {
      verb: say(toolVerb(item.verb, running, failed)),
      subject: `${item.file.name}${item.file.others ? ` ${say('+{count} more', { count: item.file.others })}` : ''}`,
      code: item.file.name,
      failureSaid: true,
    }
  const words = toolRowWords(item.source, item.source.kind, running, say, failed)
  return {
    verb: words.verb,
    subject: words.subject,
    ...(words.failureSaid ? { failureSaid: true } : {}),
    ...(words.code ? { code: words.subject } : {}),
  }
}

/** `live`: the newest group of a running turn, so its headline names the latest call, as the desktop's does. */
/** Longer settled work keeps its headline even where steps are listed, so opening a long turn stays quick. */
const MAX_LISTED = 50

function ToolGroup({
  item,
  chat,
  live,
}: {
  item: Extract<TranscriptItem, { kind: 'tools' }>
  chat: Chat
  live: boolean
}) {
  const quietRow = useQuietRow()
  const { c } = useTheme()
  const language = useAppLanguage()
  const say = useSay()
  // Settled for good when the group is first drawn: one that grew long under the reader does not fold away again.
  const [listed] = useState(() => !!item.listed && (live || item.entries.length <= MAX_LISTED))
  // A call or thought the person opened stays in view when a later step joins it into this group.
  const [open, setOpen] = useFold(runNames(item), item.entries.flatMap(openKeysOf))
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
        : // A settled group reads as the desktop's does: "Ran pnpm test, read 3 files".
          settled.title
  // While it works the group wears its newest call's mark; settled, its own (see `settledGroupRow`).
  const markIcon: WorkRowMark = live || running ? (shown ? toolMark(shown) : 'other') : settled.icon
  // While working, only the words shimmer; the icon stays still, as on the desktop.
  const tint = c.text2
  const failedLabel = failed > 1 ? say('{0} failed', { 0: failed }) : failed ? say('Failed') : undefined
  const steps = (
    <View>
      {item.entries.map((entry, index) => (
        <FindStep key={entry.id} item={entry.id}>
          {entry.kind === 'thinking' ? (
            <ThinkingRow id={entry.id} text={entry.text} live={live && index === item.entries.length - 1} />
          ) : entry.kind === 'note' ? (
            <CommandNote command={entry.command!} repeats={entry.repeats} chat={chat} />
          ) : (
            <ToolRow item={entry} chatId={chat.id} />
          )}
        </FindStep>
      ))}
    </View>
  )
  if (listed) return steps
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen(!open)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: quietRow }}
      >
        <WorkRowIcon icon={thought ? 'think' : markIcon} color={tint} failedLabel={thought ? undefined : failedLabel} />
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* The line changes in place: the next call, a new paragraph of thought or the summary once the group settles
              takes its place at once, so the row never seems to jump between tools. */}
          <ActivityText immediate={live} active={(running > 0 || live) && !queued}>
            {headline}
          </ActivityText>
        </View>
        <Disclosure open={open} color={c.text2} />
      </Pressable>
      {/* While the group is live its latest thought stays under the headline. The line is kept even when empty, so the
          end of the chat does not move as thoughts and steps come and go; it leaves with the newer row that ends the
          group's turn. */}
      {!open && live ? (
        <View style={{ marginTop: space.xs }}>
          <LiveLine thought={lastThoughtLine} />
        </View>
      ) : null}
      <Collapse open={open}>{steps}</Collapse>
    </View>
  )
}

function PlanCard({ item }: { item: Extract<TranscriptItem, { kind: 'plan' }> }) {
  const { c } = useTheme()
  const say = useSay()
  const done = planDone(item.entries)
  const all = item.entries.length
  return (
    <TranscriptRow
      label={`${say('Plan')}, ${done}/${all}`}
      icon={<ListChecks size={14} color={c.text2} />}
      state={{ text: `${done}/${all}`, tone: done === all ? 'good' : 'accent' }}
      title={say('Plan')}
      ongoing={done < all}
      memoryKey={`plan:${item.id}`}
      card
      startsOpen
    >
      <PlanSteps entries={item.entries} />
    </TranscriptRow>
  )
}

/** A refusal by Ramu's own tools in the person's words, under its closed row, as on the desktop. */
function ToolRefusal({ output }: { output: string | undefined }) {
  const say = useSay()
  const line = knownToolFailure(output, say)
  if (!line) return null
  return (
    <CutText size={font.caption} tone="text2" lines={2} style={{ marginLeft: transcriptRow.indent, marginBottom: 4 }}>
      {line}
    </CutText>
  )
}

/** Where no host can be asked, an output left on it cannot be read. */
const noToolText = () => Promise.resolve(null)

/** An opened thought, under its row's words, with more room after it than before. */
const THOUGHT_BODY = { paddingTop: space.xs, paddingBottom: space.m, paddingLeft: transcriptRow.indent } as const

/**
 * The line under the newest closed row of work while the turn runs: its latest thought, or room for one. A call, a
 * thought and a group all keep it, so the chat does not move when one becomes another.
 */
function LiveLine({ thought = '' }: { thought?: string }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: transcriptRow.gap }}>
      <View style={{ width: transcriptRow.mark, alignItems: 'center' }}>
        {thought ? <Lightbulb size={12} color={c.text2} /> : null}
      </View>
      <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
        {thought || ' '}
      </T>
    </View>
  )
}

/** An action at the foot of an opened call: the box's width and a full touch target. */
const BLOCK_ACTION = {
  minHeight: 44,
  justifyContent: 'center',
  alignItems: 'flex-start',
  paddingLeft: space.xs,
} as const

/** What a call was given, without the path its block already names on a line of its own. */
function askedBeside(
  ask: Extract<TranscriptItem, { kind: 'tool' }>['ask'],
  path: string | undefined,
): Extract<TranscriptItem, { kind: 'tool' }>['ask'] {
  if (!ask || !path) return ask
  return { ...ask, fields: ask.fields.filter(({ value }) => value !== path && !value.endsWith(`/${path}`)) }
}

/** One file's change in an opened call: its first lines, and the rest in place. */
function ToolDiff({ diff }: { diff: { path: string; oldText?: string | null; newText: string } }) {
  const say = useSay()
  const [whole, setWhole] = useState(false)
  useRowResize(whole)
  const file = useMemo(
    () => changedFile(diff.path, '', diff.oldText ?? '', diff.newText),
    [diff.path, diff.oldText, diff.newText],
  )
  const count = file.lines.length
  const shown = useMemo(() => (whole ? file : { ...file, lines: file.lines.slice(0, DIFF_LINES) }), [file, whole])
  return (
    <>
      <DiffLines file={shown} />
      {count > DIFF_LINES && !whole ? (
        <ShowAll label={say('Show all {0} lines', { 0: count })} onPress={() => setWhole(true)} />
      ) : null}
    </>
  )
}

/** `alone`: a row of its own in the transcript, which keeps the line under it while the turn runs. */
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
  const quietRow = useQuietRow()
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
  const openGoal = useContext(MessageMenu)?.openGoal
  const goalTool =
    item.source.ramu === 'set_goal' || item.source.ramu === 'update_goal' || item.source.ramu === 'get_goal'
  const openable = Boolean(
    item.detail ||
    output.parts.length ||
    item.input ||
    diffs.length ||
    item.file ||
    item.ramu?.facts.length ||
    images.length ||
    item.approval ||
    item.ramu?.terminal ||
    (goalTool && openGoal),
  )
  const approvalInfo = item.approval ? approvalOutcome(item.approval.outcome, item.approval.pattern) : null
  const running = item.status === 'in_progress'
  const failed = item.status === 'failed'
  const words = toolWords(item, storeLanguage, running)
  const title = `${words.verb} ${words.subject}`.trim()
  const facts = item.ramu?.facts ?? []
  const background = useContext(BackgroundTool)
  useLayoutEffect(() => shownSteps.show(item.id), [item.id])
  const movable =
    !!background && running && !item.ramu && isMovableCall(item.source.name, !!queuedCall(background.hold, item.id))
  /** Copies the whole of a part; an output that cannot be read whole opens instead, which says so and tries again. */
  const copyLog = async (tab: LogTab) => {
    const text =
      tab === 'input'
        ? (item.ask?.command ?? item.ask?.source ?? item.ask?.text ?? item.input)
        : await readToolLog(output.parts, references.toolText ?? noToolText)
    if (text) await copyText(text)
    else setLog(tab)
  }
  // The row as the desktop draws it too: its mark, its line and how it stands.
  const model = toolWorkRow({
    name: item.source.name,
    kind: item.source.kind,
    title,
    ramu: !!item.ramu,
    image: images.length > 0,
    failed,
    failureSaid: words.failureSaid,
    running,
    ended: !running,
    movable,
    code: words.code,
  })
  const line = (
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
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        minHeight: quietRow,
        flex: 1,
        minWidth: 0,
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
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
        >
          {approvalInfo.state === 'allowed' ? <Check size={12} color={c.ok} /> : <X size={12} color={c.text2} />}
          <T size={font.caption} tone={approvalInfo.state === 'allowed' ? 'ok' : 'text2'}>
            {say(approvalInfo.markLabel)}
          </T>
        </View>
      ) : null}
      {failed && model.tag ? (
        // The mark's own label already says it to a screen reader.
        <T size={font.caption} tone="text2" accessibilityElementsHidden importantForAccessibility="no">
          {say(model.tag.label)}
        </T>
      ) : null}
      {openable && !movable ? <Disclosure open={open} color={c.text2} /> : null}
    </Pressable>
  )
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        {line}
        {/* Beside the row's own button, not inside it, and before the chevron, which stays in every row's column. */}
        {movable && background ? (
          <>
            <QuietLink
              label={say('Run in background')}
              busyLabel={say('Moving to background…')}
              hint={say('Let the agent carry on while this keeps running')}
              onPress={() => background.move(item.id)}
            />
            {openable ? (
              <Pressable
                accessible={false}
                hitSlop={{ top: 14, bottom: 14, right: 10 }}
                onPress={() => {
                  tap()
                  setOpen((o) => !o)
                }}
              >
                <Disclosure open={open} color={c.text2} />
              </Pressable>
            ) : null}
          </>
        ) : null}
      </View>
      {open ? null : failed ? (
        <ToolRefusal output={item.detail} />
      ) : alone && live ? (
        <View style={{ marginTop: space.xs }}>
          <LiveLine />
        </View>
      ) : null}
      <Collapse open={open}>
        {/* Its parts are worked out only while it is open, so a long thread's closed rows cost their line alone. */}
        {open ? (
          <ToolBlock empty={say(running ? 'Running…' : 'No output')}>
            {item.approval ? <ToolApprovalSection approval={item.approval} chatId={chatId} /> : null}
            {/* A file tool shows where the file lives and opens it; an edit shows its diff instead of raw input. */}
            {filePath && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${translate(storeLanguage, 'Open file')} ${filePath}`}
                onPress={() => {
                  references.openFile(filePath)
                }}
                style={{
                  minHeight: 44,
                  paddingHorizontal: space.m,
                  flexDirection: 'row',
                  gap: space.s,
                  alignItems: 'center',
                }}
              >
                <T size={font.caption} mono tone="text2" numberOfLines={1} ellipsizeMode="head" style={{ flex: 1 }}>
                  {filePath}
                </T>
                <T size={font.caption} weight="600" tone="accent">
                  {translate(storeLanguage, 'Open file')}
                </T>
              </Pressable>
            )}
            {item.ramu?.terminal && chatId ? (
              <LaunchedOutput chatId={chatId} id={item.ramu.terminal} name={item.ramu.subject ?? ''} />
            ) : null}
            {facts.length > 0 && (
              <ToolPart>
                <View style={{ gap: 4 }}>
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
              </ToolPart>
            )}
            {diffs.map((diff, index) => (
              <ToolDiff key={index} diff={diff} />
            ))}
            {item.cleared !== undefined && (
              <ToolPart>
                <T size={font.caption} tone="text2">
                  {translate(storeLanguage, 'Details cleared after {0} days', { 0: String(item.cleared) })}
                </T>
              </ToolPart>
            )}
            {!diffs.length || failed
              ? toolLogParts({
                  // The path has its own line above, and an edit's words are its diff.
                  ask: diffs.length ? undefined : askedBeside(item.ask, filePath),
                  tool: item.source.name,
                  file: filePath,
                  read: item.file?.verb === 'Read',
                  output,
                  summary: knownToolFailure(item.detail, say) ?? item.detail,
                  failed,
                  say,
                  onCopy: (tab) => void copyLog(tab),
                  onOpen: setLog,
                })
              : null}
            {images.length > 0 && (
              <ToolPart>
                <View style={{ gap: space.s }}>
                  {images.map((image, n) => (
                    <ImageBlock key={`${image.uri.slice(0, 80)}-${n}`} uri={image.uri} alt={image.alt} />
                  ))}
                </View>
              </ToolPart>
            )}
            {goalTool && openGoal && (
              <View style={BLOCK_ACTION}>
                <QuietLink label={say('Open goal')} onPress={openGoal} />
              </View>
            )}
          </ToolBlock>
        ) : null}
      </Collapse>
      {logOpened.current ? (
        <ToolLogSheet
          tab={log}
          onTab={setLog}
          onClose={() => setLog(null)}
          title={title}
          input={item.input}
          output={output}
          ask={item.ask}
          tool={item.source.name}
          file={item.file?.verb === 'Read' ? filePath : undefined}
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
  const quietRow = useQuietRow()
  const { c } = useTheme()
  const say = useSay()
  const menu = useContext(MessageMenu)
  const pairs = answerPairs(body)
  return (
    <View style={{ maxWidth: '100%', paddingBottom: space.s }}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={say('Show the question')}
        onPress={() => {
          menu?.goTo(requestId)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: transcriptRow.gap, minHeight: quietRow }}
      >
        <View style={{ width: transcriptRow.mark, alignItems: 'center' }}>
          <MessageCircleQuestion size={14} color={c.text2} />
        </View>
        <T size={font.control} tone="text2">
          {pairs.length === 1 ? say('Answered 1 question') : say('Answered {0} questions', { 0: pairs.length })}
        </T>
        <ArrowUp size={13} color={c.text2} />
      </Pressable>
      <View style={{ gap: space.s, paddingLeft: transcriptRow.indent }}>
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
    <TranscriptRow
      label={[count, say(outcome), item.reason, summary].filter(Boolean).join(' · ')}
      icon={<MessageCircleQuestion size={14} color={c.text2} />}
      state={{ text: say(outcome), tone: outcome === 'Answered' ? 'good' : 'muted' }}
      title={summary || count}
      note={count}
      line={item.reason ? { text: item.reason, tone: 'muted' } : undefined}
      memoryKey={`question:${item.id}`}
      card
    >
      <Card style={{ padding: space.m, gap: space.m, backgroundColor: c.fill }}>
        <QuestionFiles chatId={chatId}>
          {item.questions.map((question) => (
            <QuestionHistoryEntry
              key={question.id ?? question.question}
              memoryKey={`choices:${item.id}:${question.id ?? question.question}`}
              question={question}
              answer={item.answers?.[question.id ?? question.question]}
            />
          ))}
        </QuestionFiles>
      </Card>
    </TranscriptRow>
  )
}

function QuestionHistoryEntry({
  memoryKey,
  question,
  answer,
}: {
  memoryKey: string
  question: AgentQuestion
  answer?: string
}) {
  const { c } = useTheme()
  const language = useAppLanguage()
  const [open, setOpen] = useRememberedOpen(memoryKey)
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
/** What of a reason shows before Show more: about four lines on a phone. */
const REASON_LETTERS = 180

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

/** How long a question whose row went keeps its sheet, for a list that is only being drawn again. */
const ROW_AWAY_MS = 600
let away: { key: string; timer: ReturnType<typeof setTimeout> } | null = null
const rowIsBack = (key: string) => {
  if (away?.key !== key) return
  clearTimeout(away.timer)
  away = null
}

/** The row in this thread's transcript whose answer sheet is open, which has to stay drawn however far it scrolls. */
export function useAnsweringRow(chatId: string): string | undefined {
  const open = useOpenQuestion()
  return open?.startsWith(`${chatId}:`) ? open.slice(chatId.length + 1) : undefined
}

/** The asking thread's own question, answered from the row that shows it. */
const threadQuestionForm = (item: ThreadQuestionItem, asking: Chat) => (
  <ThreadQuestionForm item={item} asking={asking} />
)

function ThreadQuestionForm({ item, asking }: { item: ThreadQuestionItem; asking: Chat }) {
  const openThread = useOpenThread()
  return (
    <InlineRequests.Provider value>
      {/* A place it asks the person to go is the asking thread's browser or screen, not this thread's. */}
      <OpenThreadViewer.Provider value={(viewer, tabId) => openThread(asking.id, { viewer, tabId })}>
        <QuestionInline
          framed={false}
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
  )
}

function QuestionCard({ item, chatId }: { item: QuestionItem; chatId: string }) {
  const inline = useContext(InlineRequests)
  if (item.answers) return <QuestionHistory item={item} chatId={chatId} />
  if (actionRequest('', item.id, item.questions)) return <ActionCard item={item} chatId={chatId} />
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

/**
 * Something to go and do, whole on its card wherever it shows: what and why, then the place and the answers in one row,
 * with nothing to fill in or send.
 */
function ActionCard({ item, chatId }: { item: QuestionItem; chatId: string }) {
  const chat = useStoreValue((store) => store.chats.find((entry) => entry.id === chatId))
  const [open, setOpen] = useRememberedOpen(`why:${item.id}`)
  const { question, detail } = item.questions[0]!
  const request = chat?.sessionId ? actionRequest(chat.sessionId, item.id, item.questions) : null
  return (
    <AskCard gap={space.s}>
      <QuestionFiles chatId={chatId}>
        <QuestionText text={question} />
        {detail ? <ActionReason text={detail} open={open} onToggle={() => setOpen(!open)} /> : null}
      </QuestionFiles>
      {request && chat ? <ActionAnswers request={request} computerId={chat.computerId} /> : null}
    </AskCard>
  )
}

/** Why the person is asked, small and quiet; a long one shows its start until it is opened. */
function ActionReason({ text, open, onToggle }: { text: string; open: boolean; onToggle: () => void }) {
  useRowResize(open, open, 'foot')
  if (text.trim().length <= REASON_LETTERS) return <Markdown text={text} density="compact" muted />
  return (
    <View style={{ gap: space.xs }}>
      {open ? (
        <Markdown text={text} density="compact" muted />
      ) : (
        <T size={font.control} tone="text2">
          {questionPreview(text, REASON_LETTERS)}
        </T>
      )}
      <ShowMore open={open} onToggle={onToggle} />
    </View>
  )
}

/** The picks and typed answers for one request, kept as a draft until it is answered. */
function useQuestionAnswer(item: QuestionItem, chatId: string, onCard = false) {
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
  const changing = () => {
    if (!onCard) answerInThread(item.id, chatId)
  }
  const answered = (q: AgentQuestion) => (picked[key(q)]?.length ?? 0) > 0 || Boolean(other[key(q)]?.trim())
  const value = (q: AgentQuestion) => [...(picked[key(q)] ?? []), other[key(q)]?.trim()].filter(Boolean).join(', ')
  return {
    /** Takes what another form of the same question left, for one that stayed drawn meanwhile. */
    reread() {
      setPicked(draft.picked ?? {})
      setOther(draft.other ?? {})
    },
    picked,
    other,
    started: item.questions.some(answered),
    ready: item.questions.every(answered),
    /** Separate questions can go back in one message with only the ones answered so far; related ones never can. */
    partial:
      item.grouping === 'independent' && !item.questions.every(answered) ? item.questions.filter(answered).length : 0,
    pick(q: AgentQuestion, label: string) {
      changing()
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
      changing()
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
  const state = useQuestionAnswer(item, chatId)
  const autoKey = `${chatId}:${item.id}`
  const openNow = useOpenQuestion()
  const open = openNow === autoKey
  const close = () => {
    if (openQuestion === autoKey) setOpenQuestion(null)
  }
  // An answered or vanished question frees the sheet for the next one; one whose row is only drawn again keeps it.
  useEffect(() => {
    rowIsBack(autoKey)
    return () => {
      if (openQuestion !== autoKey) return
      const timer = setTimeout(() => {
        away = null
        if (openQuestion === autoKey) setOpenQuestion(null)
      }, ROW_AWAY_MS)
      away = { key: autoKey, timer }
    }
  }, [autoKey])
  const [focused, setFocused] = useState(false)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )
  // Leaving the thread takes its question sheet with it. A row that only goes never gets here.
  const wasFocused = useRef(false)
  useEffect(() => {
    if (wasFocused.current && !focused && openQuestion === autoKey) setOpenQuestion(null)
    wasFocused.current = focused
  }, [focused, autoKey])
  // The question can have been answered in part on its thread's card since this screen was last looked at.
  useEffect(() => {
    if (focused) state.reread()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time the screen comes back
  }, [focused])
  const show = () => {
    // The message box may hold the keyboard; the sheet's field takes it instead.
    Keyboard.dismiss()
    setOpenQuestion(autoKey)
  }
  const ask = () => {
    answerInThread(item.id, chatId)
    show()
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
  const heading = many ? say('{0} questions for you', { 0: item.questions.length }) : say('Question for you')
  return (
    <>
      <TranscriptRow
        label={`${asked}, ${heading}`}
        glyph="needs-you"
        state={{ text: heading, tone: 'warn' }}
        asks
        title={asked}
        titleLines={3}
        ongoing
        line={
          rest.length ? { text: rest.map((q) => questionPreview(q.question)).join(' · '), tone: 'muted' } : undefined
        }
        onPress={ask}
        actions={
          <RowAction
            label={say(state.started ? 'Continue answering' : 'Answer')}
            spoken={`${say(state.started ? 'Continue answering' : 'Answer')}: ${asked}`}
            primary
            tone="need"
            onPress={ask}
          />
        }
      />
      <Sheet
        open={open}
        onClose={close}
        title={many ? heading : first?.header || heading}
        scroll={false}
        // Always full height: a question, its choices and a typed answer get the whole screen, not half of it.
        presentation="screen"
      >
        <SheetScrollView ref={form} style={{ flexGrow: 0 }}>
          <View style={{ paddingHorizontal: space.l, gap: space.l }}>
            <QuestionFiles chatId={chatId}>
              <QuestionForm item={item} state={state} />
            </QuestionFiles>
            <QuestionActions state={state} onDone={close} />
          </View>
        </SheetScrollView>
      </Sheet>
    </>
  )
}

/** The whole form in place, where nothing else on screen takes typing: on a card of its own, or `framed` by another. */
function QuestionInline({ item, chatId, framed = true }: { item: QuestionItem; chatId: string; framed?: boolean }) {
  const state = useQuestionAnswer(item, chatId, !framed)
  const form = (
    <>
      <QuestionFiles chatId={chatId}>
        <QuestionForm item={item} state={state} />
      </QuestionFiles>
      <QuestionActions state={state} />
    </>
  )
  return framed ? <AskCard gap={space.m}>{form}</AskCard> : <View style={{ gap: space.m }}>{form}</View>
}

/**
 * A question's options in the card: under each group's heading, the recommended one tagged, and the ones it keeps for
 * later behind "More options" until opened or picked.
 */
function QuestionOptions({
  q,
  row,
  picked,
  onPick,
}: {
  q: AgentQuestion
  /** Short answers stand side by side. */
  row: boolean
  picked: readonly string[]
  onPick: (label: string) => void
}) {
  const say = useSay()
  const [expanded, setExpanded] = useRememberedOpen(`more:${questionKey(q)}`)
  useRowResize(expanded, expanded, 'foot')
  const { rows, hidden } = questionOptionRows(q.options, { expanded, picked: new Set(picked) })
  // A heading starts a list of its own, so the choices under it stay together.
  const groups: { heading?: string; options: AgentQuestion['options'] }[] = []
  for (const { option, heading } of rows) {
    if (heading || !groups.length) groups.push({ heading, options: [] })
    groups.at(-1)!.options.push(option)
  }
  return (
    <>
      {groups.map(({ heading, options }) => (
        <Fragment key={options[0]!.label}>
          {heading ? (
            <T size={font.caption} weight="600" tone="text2" style={{ marginTop: space.xs }}>
              {heading}
            </T>
          ) : null}
          <OptionGroup radio={!q.multiSelect} row={row}>
            {options.map((option) => (
              <Option
                key={option.label}
                label={option.label}
                {...(q.recommended === option.label ? { tag: say('Recommended') } : {})}
                description={optionDescription(option.description)}
                multi={q.multiSelect}
                selected={picked.includes(option.label)}
                onPress={() => onPick(option.label)}
              />
            ))}
          </OptionGroup>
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

function QuestionForm({ item, state }: { item: QuestionItem; state: QuestionAnswer }) {
  const say = useSay()
  const scale = useReadingScale()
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
            {item.questions.length > 1 && q.header ? (
              <T size={font.caption} tone="text2">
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
            <QuestionOptions
              q={q}
              row={answersFitRow(item.questions, scale)}
              picked={state.picked[key] ?? []}
              onPick={(label) => state.pick(q, label)}
            />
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
    <AskActions>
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
    </AskActions>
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
        // Inside a call's box it is one more part of it; on its own it is such a box.
        ...(embedded ? null : { borderWidth: 1, borderColor: c.line, borderRadius: radius.row }),
        paddingHorizontal: space.m,
        paddingVertical: space.s,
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
    const what = item.outward
      ? `${item.outward.destination}${item.outward.recipients.length ? ` → ${item.outward.recipients.join(', ')}` : ''}`
      : settledApprovalSubject(view, say)
    return (
      <TranscriptRow
        label={`${say(outcomeInfo.label)} · ${what}`}
        icon={allowed ? <Check size={14} color={c.text2} /> : <X size={14} color={c.text2} />}
        state={{ text: say(outcomeInfo.label), tone: 'muted' }}
        title={what}
        memoryKey={`approval:${item.id}`}
        actions={
          item.saved ? (
            <RowAction label={say('Forget')} onPress={() => forgetApproval(chatId, item.id, item.saved!)} />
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
      </TranscriptRow>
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
                  [named(say('Allow for this repository')), () => decide(chatId, item.id, 'allow', 'project', pattern)],
                ] as [string, () => void][])
              : []),
            [named(say('Allow for this user')), () => decide(chatId, item.id, 'allow', 'user', pattern)],
          ]
        })
      : []),
    ...(item.always && !sensitive
      ? ([
          [
            item.asker ? say('Always for {0}', { 0: item.asker.name }) : say('Always allow this tool'),
            () => decide(chatId, item.id, 'allow', 'user'),
          ],
        ] as [string, () => void][])
      : []),
    ...(item.alwaysServer && !sensitive
      ? ([
          [
            say('Always allow all tools of {0}, later ones too', { 0: item.alwaysServer }),
            () => decide(chatId, item.id, 'allow', 'server'),
          ],
        ] as [string, () => void][])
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
  const notNow = <Button kind="secondary" title={say('Not now')} onPress={() => decide(chatId, item.id, 'deny')} />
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
            <HostLinkButton
              name={item.hostLink.name}
              fromName={item.hostLink.fromName}
              hostId={chat?.computerId}
              onLinked={() => decide(chatId, item.id, 'allow')}
            >
              {notNow}
            </HostLinkButton>
          ) : item.projectLocation ? (
            <AskActions start>
              <Button title={say('Create repository')} onPress={createProject} />
              {notNow}
            </AskActions>
          ) : (
            <ApprovalAnswers
              item={item}
              allowDisabled={sensitive && !confirmed}
              onAllow={() => decide(chatId, item.id, 'allow')}
              onAlways={() => decide(chatId, item.id, 'allow', 'thread')}
              onDeny={() => decide(chatId, item.id, 'deny')}
            >
              {always.length ? <Button kind="ghost" title={say('Always allow…')} onPress={chooseAlways} /> : null}
            </ApprovalAnswers>
          )}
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
          <T size={font.control} tone="text2" numberOfLines={item.hostLink ? undefined : 3}>
            {plainSummary(summary.text)}
          </T>
        )
      ) : null}
      {/* Their words and the call's values are theirs, so both stay plain text. */}
      {item.asker?.values ? <T size={font.control}>{item.asker.values}</T> : null}
      {item.asker?.wrote ? (
        <T size={font.caption} tone="text2">
          {say('{0} wrote:', { 0: item.asker.name })} “{item.asker.wrote}”
        </T>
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
              size="sm"
              title={say('Change…')}
              accessibilityLabel={say('Change where the repository goes')}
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
  thread: NewThreadGlyph,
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
  project: RepositoryGlyph,
  checkout: GitFork,
  branch: GitBranch,
  model: Sparkles,
  access: ShieldCheck,
  goal: Target,
  check: ListChecks,
  host: Server,
  server: Plug,
  repo: RepositoryGlyph,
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

/** How many files a turn's changes list before Show more. */
const FIRST_FILES = 5

/** What a turn changed, as on the desktop: a card that opens the changes, with each file under its arrow. */
function ChangesCard({ item, chatId }: { item: Extract<TranscriptItem, { kind: 'changes' }>; chatId: string }) {
  const { c } = useTheme()
  const router = useRouter()
  const language = useAppLanguage()
  const say = (text: string, values?: Record<string, string | number>) => translate(language, text, values)
  const open = (file?: { id: string; reviewId: string }) => {
    router.push({
      pathname: '/chat/[id]/changes',
      params: { id: chatId, review: file?.reviewId ?? item.reviewId, ...(file ? { file: file.id } : {}) },
    })
  }
  const [all, setAll] = useState(false)
  useRowResize(all)
  const shown = all ? item.files : item.files.slice(0, FIRST_FILES)
  const single = item.files.length === 1
  const name = (path: string) => path.split('/').pop() ?? path
  const stats = (added: number, removed: number) => (
    <T size={font.caption} mono>
      <T size={font.caption} mono tone="ok">{`+${added}`}</T> <T size={font.caption} mono tone="bad">{`−${removed}`}</T>
    </T>
  )
  const title = !single
    ? say('Edited {0} files', { '0': item.files.length })
    : item.undone
      ? say('Edited {0}', { '0': name(item.files[0]!.path) })
      : name(item.files[0]!.path)
  const folder = single ? item.files[0]!.path.split('/').slice(0, -1).join('/') : ''
  const binary = item.files.every((file) => file.binary)
  return (
    <TranscriptRow
      label={title}
      icon={
        single ? (
          <FileIcon path={item.files[0]!.path} size={15} />
        ) : (
          <FileDiff size={15} color={c.text2} strokeWidth={1.7} />
        )
      }
      title={title}
      ongoing={!item.undone}
      card={!item.undone}
      lead={item.undone ? say('Changes undone') : undefined}
      beside={binary ? undefined : stats(item.additions, item.deletions)}
      meta={single ? [say('Edited'), folder, binary && say('Binary')] : undefined}
      hint={say('View changes')}
      memoryKey={`changes:${item.id}`}
      onPress={() => open()}
    >
      {single ? null : (
        <View>
          {shown.map((file) => (
            <Pressable
              key={`${file.reviewId}:${file.id}`}
              accessibilityRole="button"
              accessibilityLabel={file.path}
              onPress={() => open(file)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.s,
                minHeight: 36,
                ...ROW_FILL,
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
          {shown.length < item.files.length ? (
            <RowActions>
              <RowAction
                label={say('Show {0} more', { 0: item.files.length - shown.length })}
                onPress={() => setAll(true)}
              />
            </RowActions>
          ) : null}
        </View>
      )}
    </TranscriptRow>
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
    <>
      <TranscriptRow
        label={`${title}: ${commandLine(command.text)}`}
        icon={<Icon size={14} color={command.state === 'failed' ? c.bad : c.text2} strokeWidth={1.8} />}
        state={{ text: title, tone: command.state === 'failed' ? 'bad' : 'muted' }}
        title={commandLine(command.text)}
        aside={repeats && repeats > 1 ? <RepeatCount count={repeats} /> : undefined}
        memoryKey={command.id ? `command:${command.id}` : `command-text:${command.text}`}
      >
        <ToolBlock empty="">
          <ToolPart>
            <T size={font.caption} mono copyable={command.text}>
              {command.text}
            </T>
          </ToolPart>
          {command.id ? <ShowAll label={say('Show output')} onPress={() => setOutput(true)} /> : null}
        </ToolBlock>
      </TranscriptRow>
      {command.id && outputOpened.current ? (
        <CommandSheet
          command={{ id: command.id, name: command.text }}
          open={output}
          onClose={() => setOutput(false)}
          chat={chat}
        />
      ) : null}
    </>
  )
}

/** What a command Ramu runs in the background printed, still there once it ended and left the Running chip. */
function LaunchedOutput({ chatId, id, name }: { chatId: string; id: string; name: string }) {
  const say = useSay()
  const chat = useChat(chatId)
  const writable = useStoreValue((store) =>
    canWriteHost(store.computers.find((computer) => computer.id === chat?.computerId)),
  )
  const [open, setOpen] = useState<boolean | null>(null)
  // A view-only device is refused what runs in a thread's terminals.
  if (!chat || !writable) return null
  return (
    <>
      <ShowAll label={say('Show output')} onPress={() => setOpen(true)} />
      {/* Once opened the sheet stays mounted, so it can leave the screen when it closes. */}
      {open === null ? null : (
        <CommandSheet command={{ id, name, terminal: true }} open={open} onClose={() => setOpen(false)} chat={chat} />
      )}
    </>
  )
}

type GoalNoteItem = Extract<TranscriptItem, { kind: 'note' }>

const goalNoteTitle = (item: GoalNoteItem, say: ReturnType<typeof useSay>) =>
  item.titleCopy ? say(item.titleCopy.text, item.titleCopy.values) : say(GOAL_NOTE_LABELS[item.goalNote!])

/**
 * A turning point in a goal's life. Several with no work between them are one row, as on the desktop: the newest, how
 * many there were, and the `earlier` ones when it is opened.
 */
function GoalNote({
  item,
  id,
  earlier = [],
}: {
  item: GoalNoteItem
  /** Names the row's fold: a run keeps its first change's, so it stays open as more arrive. */
  id?: string
  earlier?: readonly GoalNoteItem[]
}) {
  const { c } = useTheme()
  const say = useSay()
  const openGoal = useContext(MessageMenu)?.openGoal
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
  const title = goalNoteTitle(item, say)
  const run = goalRunNote([...earlier, item].map((each) => ({ type: each.goalNote! })))
  return (
    <TranscriptRow
      label={item.objective ? `${title}: ${item.objective}` : title}
      icon={<Icon size={14} color={color} strokeWidth={1.8} />}
      state={{ text: title, tone: warn ? 'warn' : 'muted' }}
      title={item.objective ?? title}
      aside={
        run ? (
          <T size={font.caption} tone={run.troubled ? 'need' : 'text2'}>
            {say(run.text, run.values)}
          </T>
        ) : undefined
      }
      memoryKey={`goal:${id ?? item.id}`}
    >
      {item.objective ? <ClampedText text={item.objective} /> : null}
      {item.detail ? <ClampedText text={item.detail} size={font.caption} tone={warn ? 'need' : 'text2'} /> : null}
      {earlier.length ? (
        <View>
          {earlier.map((each) => (
            <T key={each.id} size={font.caption} tone="text2">
              {goalNoteTitle(each, say)}
            </T>
          ))}
        </View>
      ) : null}
      {openGoal ? (
        <View style={BLOCK_ACTION}>
          <QuietLink label={say('Open goal')} onPress={openGoal} />
        </View>
      ) : null}
    </TranscriptRow>
  )
}

/** A finished goal, as the desktop shows it: "Goal completed" and its objective on one line, the rest folded below. */
function GoalDone({ item }: { item: Extract<TranscriptItem, { kind: 'goal' }> }) {
  const say = useSay()
  const openGoal = useContext(MessageMenu)?.openGoal
  return (
    <TranscriptRow
      label={`${say('Goal completed')}: ${item.objective}`}
      glyph="done"
      state={{ text: say('Goal completed'), tone: 'good' }}
      title={item.objective}
      memoryKey={`goal:${item.id}`}
    >
      <ClampedText text={item.objective} />
      {item.detail ? <ClampedText text={item.detail} size={font.caption} tone="text2" /> : null}
      {openGoal ? (
        <View style={BLOCK_ACTION}>
          <QuietLink label={say('Open goal')} onPress={openGoal} />
        </View>
      ) : null}
    </TranscriptRow>
  )
}

function ElicitationCard({ item, chatId }: { item: Extract<TranscriptItem, { kind: 'elicitation' }>; chatId: string }) {
  const say = useSay()
  const { elicitation } = useStore()
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(item.request.fields.map((f) => [f.id, f.defaultValue ?? ''])),
  )
  const [opened, setOpened] = useState(false)
  if (item.outcome) return <ResolvedElicitation item={item} />
  const link =
    item.request.mode === 'url' && /^https?:\/\//i.test(item.request.url ?? '') ? new URL(item.request.url!) : null
  return (
    <TranscriptRow
      label={`${item.request.serverName}, ${say('Waiting for your input')}`}
      glyph="needs-you"
      state={{ text: say('Waiting for your input'), tone: 'warn' }}
      asks
      title={item.request.serverName}
      ongoing
      below={
        <View style={{ gap: space.m }}>
          <T>{item.request.message}</T>
          {link ? (
            <T size={font.caption} tone="text2">
              {link.host} · {say('Complete the request in your browser, then continue here.')}
            </T>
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
          <AskActions start={!!link}>
            {/* As a request to act does: the page first, and once it has been opened, saying it is done. */}
            {link ? (
              <Button
                kind={opened ? 'secondary' : 'primary'}
                title={say('Open request')}
                onPress={() => {
                  setOpened(true)
                  void openLink(link.href)
                }}
              />
            ) : null}
            <Button
              kind="secondary"
              title={say('Decline')}
              onPress={() => elicitation(chatId, item.id, 'decline', {})}
            />
            <Button
              kind={link && !opened ? 'secondary' : 'primary'}
              title={say(item.request.mode === 'url' ? 'Continue' : 'Submit')}
              disabled={item.request.fields.some((f) => f.required && !elicitationAnswered(f, answers[f.id] ?? ''))}
              onPress={() => elicitation(chatId, item.id, 'accept', answers)}
            />
          </AskActions>
        </View>
      }
    />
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
  const links = [...new Set(fields.flatMap((field) => (field.url ? [field.url] : [])))]
  const [secrets, setSecrets] = useState<string[]>(() => fields.map(() => ''))
  const filled = fields.every((_, index) => !!secrets[index]?.trim())
  if (item.outcome) return <ResolvedSecret item={item} />
  return (
    <TranscriptRow
      label={`${item.request.label}, ${say('Waiting for your input')}`}
      glyph="needs-you"
      state={{ text: say('Waiting for your input'), tone: 'warn' }}
      asks
      title={item.request.label}
      ongoing
      below={
        <View style={{ gap: space.m }}>
          <T>{item.request.reason}</T>
          {links.length ? (
            <AskActions start>
              {links.map((url) => (
                <Button
                  key={url}
                  kind="secondary"
                  title={say('Open {0}', { 0: new URL(url).host })}
                  onPress={() => void openLink(url)}
                />
              ))}
            </AskActions>
          ) : null}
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
            {say(
              'The agent gets a private file with the value, never the value itself. The file is deleted after a day.',
            )}
          </T>
          <AskActions>
            <Button
              kind="secondary"
              title={say('Decline')}
              onPress={() => void answerSecret(chatId, item.id, { type: 'decline' })}
            />
            <Button
              title={several ? say('Save all') : say('Save')}
              disabled={!filled}
              onPress={() => {
                void answerSecret(chatId, item.id, {
                  type: 'save',
                  secret: secrets[0]!,
                  ...(several ? { more: secrets.slice(1).map((secret) => ({ secret })) } : {}),
                }).then((saved) => saved && setSecrets(fields.map(() => '')))
              }}
            />
          </AskActions>
        </View>
      }
    />
  )
}

/** A settled MCP form, as on the desktop: how it ended, opening to the full message and what was sent. */
function ResolvedElicitation({ item }: { item: Extract<TranscriptItem, { kind: 'elicitation' }> }) {
  const say = useSay()
  const { c } = useTheme()
  const ended = elicitationOutcome(item.outcome)
  const sent = item.outcome === 'answered' ? elicitationAnswers(item.request, item.answers) : []
  return (
    <TranscriptRow
      label={`${say(ended.text, ended.values)} · ${item.request.serverName}: ${item.request.message}`}
      icon={ended.done ? <Check size={14} color={c.ok} /> : <X size={14} color={c.text2} />}
      state={{ text: say(ended.text, ended.values), tone: ended.done ? 'good' : 'muted' }}
      title={item.request.serverName}
      note={item.request.message}
      memoryKey={`elicitation:${item.id}`}
      card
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
    </TranscriptRow>
  )
}

/** A settled secret request, as on the desktop: how it ended, opening to what was asked and why, never the values. */
function ResolvedSecret({ item }: { item: Extract<TranscriptItem, { kind: 'secret' }> }) {
  const say = useSay()
  const { c } = useTheme()
  const ended = secretOutcome(item.request, item.outcome)
  return (
    <TranscriptRow
      label={`${say(ended.text, ended.values)} · ${item.request.label}`}
      icon={ended.done ? <KeyRound size={14} color={c.ok} /> : <X size={14} color={c.text2} />}
      state={{ text: say(ended.text, ended.values), tone: ended.done ? 'good' : 'muted' }}
      title={item.request.label}
      memoryKey={`secret:${item.id}`}
      card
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
    </TranscriptRow>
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
  const scale = useReadingScale()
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
      <OptionGroup
        radio={field.type !== 'array'}
        row={
          field.type !== 'array' &&
          labelsFitRow(
            choices.map((choice) => choice.label),
            scale,
          )
        }
      >
        {choices.map((choice) => {
          const on = field.type === 'array' ? selected.includes(choice.value) : value === choice.value
          return (
            <Option
              key={choice.value}
              label={choice.label}
              multi={field.type === 'array'}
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
      </OptionGroup>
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
 * A message Ramu sent the thread by itself. A routine's words are the person's own for it, so they show whole under the
 * routine's name; Ramu's own notice (a check failed, a review came) says to the person what happened and keeps the
 * instructions the agent read behind Show more, since they are written for the agent.
 */
function RamuEventRow({
  from,
  chat,
  at,
  status,
  steered,
  follows,
}: {
  from: Extract<import('@ramu/shared/types').MessageOrigin, { kind: 'ramu' }>
  chat: Chat
  at?: number
  /** Where the message stands while it waits, with its actions. */
  status?: ReactNode
  steered?: boolean
  follows?: boolean
}) {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const sender = messageSender(from) as Extract<ReturnType<typeof messageSender>, { kind: 'ramu' | 'routine' }>
  // Written for the agent: only news the person sees nowhere else shows.
  if (!ramuMessageShown(from)) return null
  const shared = { name: senderName(sender, say), at, status, steered, follows }
  const detail = from.detail ?? ''
  if (sender.kind === 'routine') {
    const { routineId } = sender
    return (
      <IncomingMessage
        {...shared}
        label={senderLabel(sender, say)}
        icon={<CalendarClock size={14} color={c.text2} />}
        text={detail}
        onOpen={
          routineId
            ? () => router.push({ pathname: '/routines/[id]', params: { id: routineId, computer: chat.computerId } })
            : undefined
        }
        openHint={say('Open routine')}
      />
    )
  }
  const summary = say(from.title, from.values)
  return (
    <IncomingMessage
      {...shared}
      label={`${senderLabel(sender, say)}: ${summary}`}
      icon={<BellRing size={14} color={c.text2} />}
      text={summary}
      read={detail}
    />
  )
}

/**
 * Work from earlier in a long thread, drawn as the folded group of its calls (or the thought) it stands for, as on the
 * desktop. The only difference is that its steps are read from the host when it is opened: a read that takes a while
 * says it is loading, and one that fails says so with a way to try again.
 */
function EarlierWork({ item, chat }: { item: Extract<TranscriptItem, { kind: 'earlier-work' }>; chat: Chat }) {
  const quietRow = useQuietRow()
  const { c } = useTheme()
  const say = useSay()
  const store = useLatestStore()
  // Once read, it goes by the names its steps will have when the turn is loaded in full, so it is still open then.
  const [steps, setSteps] = useState<readonly string[]>([])
  const [open, setOpen] = useFold([`work:${item.from}`, ...steps], [])
  const [work, setWork] = useState<readonly TranscriptItem[] | 'loading' | 'failed' | null>(null)
  // What it holds arrives after it is opened.
  useRowResize(work, Array.isArray(work))
  const reading = useRef(false)
  // Read by Find already, when a match of it is what opens this row.
  const readByFind = useContext(FindWork).get(workKey(item))
  const take = (items: readonly TranscriptItem[]) => {
    const tools = items.flatMap((each) => (each.kind === 'tools' ? each.tools : each.kind === 'tool' ? [each] : []))
    const thought = items.find((each) => each.kind === 'thinking')
    setWork(items)
    setSteps(tools.length ? runNames({ id: item.id, tools }) : thought ? [`thinking:${thought.id}`] : [])
  }
  const read = async () => {
    if (reading.current || !chat.sessionId) return
    reading.current = true
    setWork('loading')
    try {
      take(workSteps(await store().invoke(chat.computerId, 'agent.work', chat.sessionId, item.from, item.to)))
    } catch {
      setWork('failed')
    } finally {
      reading.current = false
    }
  }
  // Opened, or left open when the row was drawn again: what it holds is read then.
  useEffect(() => {
    if (!open || work !== null) return
    if (readByFind) take(readByFind)
    else void read()
  })
  const row = earlierWorkRow(item, say)
  // A group of Ramu's own tools wears its mark, as a settled group of them does.
  const icon = item.tools?.length && item.tools.every((tool) => tool.ramu) ? 'ramu' : row.icon
  const loaded = Array.isArray(work) ? work : null
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={row.title}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen(!open)
        }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          minHeight: quietRow,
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
            <View style={THOUGHT_BODY}>
              <FindStep item={loaded[0]?.id ?? ''}>
                <Markdown text={thoughtsIn(loaded)} density="compact" muted />
              </FindStep>
            </View>
          ) : (
            <View>
              {loaded.map((step) =>
                step.kind === 'tool' ? (
                  <FindStep key={step.id} item={step.id}>
                    <ToolRow item={step} chatId={chat.id} />
                  </FindStep>
                ) : step.kind === 'thinking' ? (
                  <FindStep key={step.id} item={step.id}>
                    <ThinkingRow id={step.id} text={step.text} live={false} />
                  </FindStep>
                ) : null,
              )}
            </View>
          )
        ) : work === 'failed' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: quietRow }}>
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
  const quietRow = useQuietRow()
  const { c } = useTheme()
  const say = useSay()
  // Named by its item, so it stays as the person left it when its turn folds or its row is drawn again.
  const [open, setOpen] = useRememberedOpen(`thinking:${id}`)
  const row = useMemo(() => thoughtWorkRow(text, live, say), [text, live, say])
  useLayoutEffect(() => (live ? shownSteps.show(`${SHOWN_THOUGHT}:${id}`) : undefined), [live, id])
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
          minHeight: quietRow,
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
        <View style={THOUGHT_BODY}>
          <Markdown text={text} density="compact" muted streaming={live} />
        </View>
      </Collapse>
    </View>
  )
}
