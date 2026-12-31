import { useRestartingHosts } from '../workspace/restartingHosts'
import { archivedByText } from '../work/archivedThreads'
import { useViewOnly } from '../composer/useViewOnly'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import { usePullRequestCreations } from '../git/pullRequestCreations'
import { useAsideMark } from './agent/hooks/useAsideMark'
import { finishedStateKeys, threadStates } from '@ramu/shared/chat/threadStates'
import { nextMessagePoint } from '@ramu/shared/chat/nextMessage'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { McpStatusDialog } from './agent/components/McpStatusDialog'
import { ComputerActivity, ComputerGrantDialog, useComputerActivity } from '../chat/ComputerActivity'
import { BrowserActivity, OpenAskedBrowser, useBrowserActivity } from '../chat/BrowserActivity'
import { sendAllIds, withQueueActions, type QueueAction, type SendAllKind } from '@ramu/shared/chat/queueActions'
import { offerRoutines } from '../chat/ThreadRoutinesDialog'
import { RecordingNote } from '../chat/RecordingNote'
import { useRecording } from '../chat/useRecording'
import { useFollowLiveUse } from '../liveView/useFollowLiveUse'
import { backgroundCommands, type BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import { useBackgroundTerminals } from '../chat/BackgroundCommands'
import { CommandThread } from '../chat/CommandOutput'
import { RunningSection } from '../chat/RunningSection'
import { useThreadServers } from '../chat/ThreadServers'
import { ConfirmStopDialog } from '../chat/ConfirmStopDialog'
import { helperActive, holdsTurn } from '@ramu/shared/chat/helperPresentation'
import { useDeferredRequests } from './agent/hooks/useDeferredRequests'
import { HelperBreadcrumb } from './HelperBreadcrumb'
import { NO_PROJECT } from '@ramu/shared/types'
import { focusComposer } from '../composer/ComposerInput'
import { jumpLoadingText } from '@ramu/shared/chat/messageJump'
import { linkedMarkdown, ShowQuote } from '../chat/ChatReferences'
import { MarkdownLinks } from '../chat/MarkdownText'
import { ThreadAgents } from './agent/lib/threadAgents'
import { Archive } from '@/icons'
import { t as translate, useLanguage } from '../i18n'
import { Button } from '@/components/desktop-button'
import { reportedStop } from '@ramu/shared/chat/turnResult'
import { TranscriptList } from './agent/components/TranscriptList'
import { SENT_ROW, sentRowKey, turnRowKey, withStatusRow, type TranscriptRow } from './agent/lib/transcriptRows'
import type { FileContext } from '@ramu/shared/types'
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { conversationInUse } from '../lib/conversationInUse'
import { useHandler, useSameFields } from '../lib/steadyProps'
import type { Attachment, AgentEvent, AgentSettings } from '@ramu/shared/types'
import {
  agentActivityLabel,
  isTurnThinking,
  latestCall,
  messageLast,
  turnStartedAt,
} from '@ramu/shared/chat/agentActivity'
import { keepPauses, NO_PAUSES, pausedSince, turnPauses, workClock } from '@ramu/shared/chat/turnPauses'
import { canMoveCommands } from '@ramu/shared/chat/workRow'
import { moveToBackground } from './agent/lib/moveToBackground'
import { useReviewChanges, useReviewShortcut } from './agent/reviewChanges'
import { GoalChip, useShownGoal } from '../chat/GoalChip'
import { PermissionRequestCard } from './agent/components/PermissionRequestCard'
import { waitsOnThreads } from '@ramu/shared/chat/goalHistory'
import { AgentControls } from '../chat/AgentControls'
import { useAppSettings } from '../settings/AppSettings'
import { reviewsByTurn } from '@ramu/shared/review/reviewGroups'
import { useReviews } from '../git/reviews'
import { useChatDrop } from '../composer/useChatDrop'
import { takeParkedDraft } from '../composer/parkedDraft'
import { TranscriptFind } from './agent/components/TranscriptFind'
import { FindingText, includesEvent } from '../chat/unfold'
import { EventSequences, hiddenTurnKey, useSteadySequences } from './agent/lib/openRows'
import { ShownRows } from './agent/lib/shownSteps'
import { TranscriptShown } from './agent/lib/transcriptShown'
import { createShownSteps } from '@ramu/shared/chat/shownSteps'
import { effectiveStatus, parseTaskMessage, parseTaskStop } from '@ramu/shared/chat/agentTasks'
import type { AgentTask } from '@ramu/shared/types'
import { ProviderRouteChip } from '../models/ProviderRoute'
import { limitPlaceholder, limitResume } from '../models/limitCopy'
import { ContextMeter, useContextUsage, useThreadCost } from '../settings/Usage'
import { CommentsChip } from '../git/ReviewChip'
import { commentSends, pendingComments } from '@ramu/shared/review/pendingComments'
import { usePaneShown } from '../workspace/paneShown'
import { errorText } from '../workspace/TaskPane'
import { useWorkspaceActions, useWorkspaceTask } from '../workspace/workspace'
import { QuestionDock } from '../chat/QuestionCard'
import { useQuestionDockOpen, type QuestionFocus } from '../chat/questionForms'
import { parseAnswerMessage } from '@ramu/shared/chat/questions'
import { promptHistory } from '@ramu/shared/chat/promptHistory'
import { notifyError } from '../chat/Notifications'
import { draftKey, draftStore, loadDraft, saveDraft } from '../composer/drafts'
import { createDraftState } from '../composer/draftState'
import { DraftComposer, DraftPersistence, type DrawnDraft } from '../composer/DraftComposer'
import { useHost } from '../workspace/HostProvider'
import { RunCommandProvider } from '../chat/runCommand'
import { outbox, useOutbox, type OutboxItem } from '../composer/outbox'
import { bridge } from '../ipc'
import { useHostConnection } from '../workspace/HostProvider'
import { HostWaitNote } from '../models/ProviderWait'
import { useLimitRoute } from '../models/useLimitRoute'
import { useHasWaitingThreads } from './agent/components/WaitingThreads'
import { ComposerTray } from '../composer/ComposerTray'
import { ComposerStack } from '../composer/ComposerStack'
import { TrayStack } from '../composer/TrayStack'
import { limitTrayView } from '@ramu/shared/chat/providerWait'
import { useAutoResume } from '../models/useAutoResume'
import { useLimitRetry } from '../models/useLimitRetry'

import { LIVE } from './agent/constants'
import { savedChat, useChatPresentation } from './agent/hooks/useChatPresentation'
import { useAgentStream } from './agent/hooks/useAgentStream'
import { useTranscriptScroll } from './agent/hooks/useTranscriptScroll'
import { useTranscriptReach } from './agent/hooks/useTranscriptReach'
import { useChatFind } from './agent/hooks/useChatFind'
import { FindScope, useEarlierWork } from './agent/hooks/useEarlierWork'
import { useEarlierRead } from './agent/hooks/useEarlierRead'
import { useFindSource } from './agent/hooks/useFindSource'
import { useTurnFolds } from './agent/hooks/useTurnFolds'
import { useAgentsTab } from './agent/hooks/useAgentsTab'
import { registerAgentsHost, updateAgentsHost, type AgentsHost } from '../chat/agentTabs'
import { registerAsideHost, type AsideHost } from '../chat/asideTabs'
import { useAsides } from './agent/hooks/useAsides'
import { useAsideTab } from './agent/hooks/useAsideTab'
import { useTurnPaging } from './agent/hooks/useTurnPaging'
import { useContinueInNewChat } from './agent/hooks/useContinueInNewChat'
import { useThreadFork } from './agent/hooks/useThreadFork'
import { ContinueOnHostDialog } from './agent/components/ContinueOnHostDialog'
import { AgentsSection } from './agent/components/AgentsSection'
import { useModelChange } from './agent/hooks/useModelChange'
import { ThreadPlaceRow } from '../composer/ThreadPlaceRow'
import { useJsonDraft } from '../composer/useJsonDraft'
import { sameAgentSettings, sameRoute } from '@ramu/shared/chat/settingsChanges'
import { useTranscriptModel } from './agent/hooks/useTranscriptModel'
import { nextTurnDate, openingLanded, pageTurnDate, turnDatesOf, turnSequences } from './agent/lib/derive'
import { outboxFullError, visibleText, waitingSendNote } from './agent/lib/messages'
import { withQuote } from '@ramu/shared/chat/asideDraft'
import { useThreadViewing } from './agent/lib/threadViewing'
import { RESUME_PROMPT, withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { interactiveAttachmentBlock, type InteractiveAttachment } from '@ramu/shared/interactive'
import {
  addInteractiveAttachment,
  INTERACTIVE_FOLLOWUP_EVENT,
  type InteractiveFollowupDetail,
} from '../interactive/followup'
import { InteractiveAttachmentChip } from '../interactive/InteractiveAttachmentChip'
import { TerminalAttachmentChip } from '../chat/TerminalAttachmentChip'
import { TERMINAL_CONTEXT_EVENT, terminalDraftKey, type TerminalContextDetail } from '../chat/terminalToChat'
import { ELEMENT_CONTEXT_EVENT, elementDraftKey, type ElementContextDetail } from '../chat/elementToChat'
import { ElementAttachmentChip } from '../chat/ElementAttachmentChip'
import {
  addElementAttachment,
  elementAttachmentBlock,
  isElementAttachmentList,
  type ElementAttachment,
} from '@ramu/shared/chat/elementContext'
import {
  addTerminalAttachment,
  isTerminalAttachmentList,
  terminalAttachmentBlock,
  type TerminalAttachment,
} from '@ramu/shared/chat/terminalContext'
import type { AgentViewDesc, AsideTarget, MessageEdit, TranscriptContext } from './agent/types'
import { useFolderNotice } from '../workspace/ProjectPlace'
import { useSummaryActions } from '../workspace/summaryPane'
import { AgentHeader } from './agent/components/AgentHeader'
import { ContinueChatDialog } from './agent/components/ContinueChatDialog'
import { NEW_CHAT } from '../workspace/workspaceModel'
import { openedChatOn } from '../chat/newChat'
import { notify } from '@/components/app-toaster'
import { MergeBackDialog } from './agent/components/MergeBackDialog'
import { StartThreadDialog } from './agent/components/StartThreadDialog'
import { firstSentenceTitle } from '@ramu/shared/text'
import { isConversation } from '@ramu/shared/chat/conversations'

import { PendingQuestionsBar } from './agent/components/PendingQuestionsBar'
import { QueuedMessages } from './agent/components/QueuedMessages'
import { QueuedOpening } from './agent/components/QueuedOpening'
import { TranscriptTurn, TurnDate, turnFinished } from './agent/components/TranscriptTurn'
import { OpeningTurn } from './agent/components/StartingThread'
import { useQueueHandover } from './agent/hooks/useQueueHandover'
import { sameSender } from '@ramu/shared/chat/messageSender'
import { inQueueTray } from '@ramu/shared/chat/queueHandover'
import { inConversation } from '@ramu/shared/chat/steerRows'
import { usePendingSteers } from './agent/hooks/usePendingSteers'
import { PendingSteer } from './agent/components/PendingSteer'
import { composerInset } from './agent/lib/composerInset'
import { findInset } from './agent/lib/findInset'
import { WorkRowIcon } from './agent/components/ToolIcon'
import { COMPOSER_DOCK_CLASS, TOOL_ICON_CLASS, TURN_CLASS, WORKING_CLASS } from './agent/styles'
import type { StartingThread } from '../workspace/startingThreads'
import { useSettling } from './agent/hooks/useSettling'
import { useTranscriptArrival } from './agent/hooks/useTranscriptArrival'
import { ChatSyncStatus } from '../chat/ChatMotion'
import type { StatusLineState } from '@ramu/shared/chat/turnHeadline'
import { TurnStatus } from './agent/components/TurnStatus'
import { conversationBlocks } from './agent/lib/conversationBlocks'
import { createTurnClock } from './agent/lib/turnClock'
import { useToolCallDisplay } from '../chat/toolCallDisplay'
import { holdStatus, queuedCall } from '@ramu/shared/chat/threadStatus'
import { useDelayedStatus } from '../lib/useDelayedStatus'
import { conversationLoad } from '@ramu/shared/chat/conversationLoad'
import { showsThread } from '@ramu/shared/chat/reportPlaces'
import { askKey } from '@ramu/shared/asksOnScreen'
import { revealFound } from '../lib/revealFound'
import { ConversationState } from '../chat/ConversationState'
import { SelectionActions } from './agent/components/SelectionActions'
import { EditFromHereDialog } from './agent/components/EditFromHereDialog'
import { OpenAnswerChip } from './agent/components/OpenAnswerChip'
import { QueuedEditChip } from './agent/components/QueuedEditChip'
import { AskerModels } from '../models/ModelSets'
import {
  addWaitingSend,
  changeWaitingSend,
  cancelWaitingSend,
  dropMissing,
  holdWaitingSend,
  isWaitingSend,
  sendReady,
  subscribeWaitingSends,
} from './agent/lib/waitingSends'
import { resumeUpload, uploadOf } from '../composer/uploads'
import { isUploading } from '@ramu/shared/outbox'
import { hostReachable } from '../workspace/computers'
import { useQueuedEdit } from './agent/hooks/useQueuedEdit'
import { MESSAGE_ACTION_EVENT, type MessageActionDetail } from './agent/components/MessageMore'
import { PendingSettingsChange } from './agent/components/PendingSettingsChange'
import { PendingSubmission } from './agent/components/PendingSubmission'
import { NextWaitingPill, sendThenNext, useGoToNextWaiting } from '../needs-you/NextWaiting'
import { useSpeaksForHost } from '../needs-you/onScreen'
import { useCardsOnPage } from '../needs-you/cardsOnPage'
import { markStatesSeen, useStateSeen } from '../needs-you/seenStates'
import { ThreadStateStrip, ThreadStateWatch, type LimitActions } from '../needs-you/ThreadStateStrip'
import { useLineReasons, type OpenCard } from '../needs-you/useLineReasons'
import {
  placeSubmissions,
  sendWaitsFor,
  sentId,
  submissionEchoes,
  type PendingSubmission as Submission,
  type SubmissionPayload,
} from './agent/lib/pendingSubmission'
import { DropOverlay } from '@/components/drop-overlay'
import {
  loadUnsentSubmissions,
  saveUnsentSubmissions,
  sendUnderway,
  settleUnsent,
  trackSend,
  type SendResult,
} from './agent/lib/unsentSubmissions'
import { useHostSelection } from '../workspace/HostSelection'

/** Device preference: whether a thread's goal strip shows its details. The key is the one the inspector used. */

/** A chat with an agent: its transcript, the message box and its actions. */

/** Suggestions each thread got for its latest turn, so opening the thread again shows them without asking again. */
const shownNextMessages = new Map<string, { at: number; list: string[] }>()
const rememberNextMessages = (sessionId: string, at: number, list: string[]) => {
  shownNextMessages.delete(sessionId)
  shownNextMessages.set(sessionId, { at, list })
  // Only the threads opened lately are kept.
  if (shownNextMessages.size > 50) shownNextMessages.delete(shownNextMessages.keys().next().value!)
}

const pageVisible = () => globalThis.document?.visibilityState !== 'hidden'
function subscribePageVisibility(changed: () => void) {
  globalThis.document?.addEventListener('visibilitychange', changed)
  return () => globalThis.document?.removeEventListener('visibilitychange', changed)
}

export const AgentView = memo(function AgentView({
  view,
  history,
  visible = true,
  opening,
  onOpeningLanded,
}: {
  view: AgentViewDesc
  history?: React.ReactNode
  visible?: boolean
  /** The first message of a thread New thread just started, drawn where it will stay until the host's copy arrives. */
  opening?: StartingThread
  onOpeningLanded?: () => void
}) {
  useLanguage()
  const host = useHost()
  const { select } = useHostSelection()
  // Every call of this chat goes to its own host.
  const { invoke } = host
  const viewOnly = useViewOnly()
  const { preferences } = useAppSettings()
  const {
    openQuotedWork,
    readHistory,
    session,
    setSession,
    events: sourceEvents,
    eventSequences,
    liveText,
    queued,
    queuePaused,
    queueStopped,
    queueSteers,
    hydrating,
    catchingUp,
    seeded,
    readEarlier,
    earlierLeft,
    fresh,
    syncing,
    error,
    setError,
    loadError,
    sessionError,
    retry: retryLoad,
  } = useAgentStream(view.sessionId, visible)
  const { reviews } = useReviews(session?.taskId)
  useThreadViewing(host.id, view.sessionId, visible)
  // Something the person did here that failed is a notice, as every other failure is: it is read once and goes,
  // instead of a card above the message box that stayed until the next send or a trip to another thread.
  useEffect(() => {
    if (!error || !visible) return
    notifyError(translate('That didn’t work'), errorText(error))
    setError(null)
  }, [error, visible, setError])
  // Uploaded files wait with the text for the next send, across chat switches and restarts.
  const [attachments, setAttachments] = useJsonDraft<Attachment[]>(
    `files:${view.sessionId}`,
    host.id,
    [],
    (value): value is Attachment[] => Array.isArray(value) && value.every((file) => typeof file?.id === 'string'),
    (files) => files.length === 0,
  )
  const [mcpOpen, setMcpOpen] = useState(false)
  useEffect(() => {
    const open = () => {
      if (conversationInUse(root.current)) setMcpOpen(true)
    }
    window.addEventListener('ramu:mcp-status', open)
    return () => window.removeEventListener('ramu:mcp-status', open)
  }, [])
  // The message box's text lives outside this view's state: a key typed redraws the box, not the thread.
  const [draft] = useState(() =>
    createDraftState(
      savedChat(view.sessionId, host.id)?.draft ?? loadDraft(draftKey.chat(view.sessionId), draftStore(host.id)),
    ),
  )
  const drawnDraft = useRef<DrawnDraft>(null)
  // What was left unsent while the thread waited to start belongs to its conversation now.
  const startedTask = session && !session.parentId ? session.taskId : null
  useEffect(() => {
    if (!startedTask) return
    const left = takeParkedDraft(startedTask, host.id)
    if (left.files.length)
      setAttachments((current) => [...current, ...left.files.filter((file) => !current.some((f) => f.id === file.id))])
    if (left.text && !draft.get().trim()) draft.set(left.text)
  }, [startedTask, host.id, draft, setAttachments])
  /** What Send takes: the text as last drawn in the box, and what clears exactly that text from storage. */
  const takeDraft = () => drawnDraft.current!
  const events = useDeferredRequests(sourceEvents, draft.subscribe)
  /** The sent message being edited in place. The composer and its draft are left alone. */
  const [editing, setEditing] = useState<MessageEdit | null>(null)
  const [scrollButtonSlot, setScrollButtonSlot] = useState<HTMLDivElement | null>(null)
  // Messages shown the moment they are sent, until the host echoes them; a failed one waits for Retry, Edit or Remove.
  const [submissions, setSubmissions] = useState<Submission[]>(() =>
    loadUnsentSubmissions(draftStore(host.id), view.sessionId),
  )
  // A send the host has not taken holds the only copy of its text, so leaving the thread or restarting keeps it.
  useEffect(
    () => saveUnsentSubmissions(draftStore(host.id), view.sessionId, submissions),
    [submissions, host.id, view.sessionId],
  )
  const echoes = useMemo(() => submissionEchoes(submissions, sourceEvents, queued), [submissions, sourceEvents, queued])
  const shownSubmissions = useMemo(() => submissions.filter((item) => !echoes.has(item.id)), [submissions, echoes])
  useEffect(() => {
    if (shownSubmissions.length === submissions.length) return
    const echoed = new Set(submissions.filter((item) => !shownSubmissions.includes(item)).map((item) => item.id))
    setSubmissions((current) => current.filter((item) => !echoed.has(item.id)))
  }, [shownSubmissions, submissions])
  // Reordering the host's queue waits while a send is on its way, so the new message lands where it was sent.
  // One waiting for its files is not on its way yet.
  const configuring = submissions.some((item) => item.state === 'sending' && !sendWaitsFor(item, submissions))
  // Steer and Send now move a queued message into the conversation at once; a refusal puts it back.
  const [queueActions, setQueueActions] = useState<Readonly<Record<string, QueueAction>>>({})
  const hostQueue = withQueueActions(queued, queueActions)
  // What a new thread's opening waits behind: its first message is queued, never a steer.
  const openingQueue = hostQueue.filter((message) => message.mode !== 'steer')
  // While the thread is still loading its queued copy is not drawn yet, so the copy New thread sent stays until the message
  // itself is here: handing over then left the new thread with no message at all for a few frames.
  const landed = openingLanded(sourceEvents, hydrating ? [] : openingQueue)
  const openingShown = opening && !landed ? opening : undefined
  // Only the view on screen lets the copy from New thread go. A hidden view of the same thread can hear from the host first;
  // letting go then took the message away from the visible one before its own copy arrived, and the new thread showed
  // nothing for a few frames.
  useEffect(() => {
    if (opening && landed && visible) onOpeningLanded?.()
  }, [opening, landed, visible, onOpeningLanded])
  const drop = useChatDrop()
  const root = useRef<HTMLDivElement>(null)
  const savedPosition = savedChat(view.sessionId, host.id)
  const chatKey = `${host.id}:${view.sessionId}`
  const { scroller, attach, stick, anchor } = useTranscriptScroll({ root, chat: chatKey, saved: savedPosition })
  const scrollToEnd = useRef<(() => void) | null>(null)
  const { reach, everything: reaching, pinned } = useTranscriptReach(scroller)
  useChatPresentation({ sessionId: view.sessionId, session, events, draft: draft.get, attachments, stick, anchor })
  const { finding, findRequest, findQuery, found, setFound, searching, setSearching, openFind, closeFind } =
    useChatFind(root)
  const earlier = useEarlierWork(view.sessionId, sourceEvents, searching, () =>
    setError(translate('Earlier steps could not be loaded, so Find may miss some.')),
  )

  // Every row's lookups, read on from the last update: a reply streaming rebuilds only the newest turn.
  const model = useTranscriptModel(events)
  const { outcomes, resolutions, toolApprovals, questionStates, askedQuestions, interactive } = model
  const [showQuestions, setShowQuestions] = useState(false)
  // Questions float above the message box; the transcript row opens them.
  const [questionFocus, setQuestionFocus] = useState<QuestionFocus | null>(null)
  const openQuestion = (requestId: string) => setQuestionFocus({ requestId, at: Date.now() })
  const { results, blocks, goalNotes, latestAssistant, reports, requests } = model
  const steadySequences = useSteadySequences(eventSequences)
  const live = session ? LIVE.includes(session.state) : false
  const pendingApprovals = live
    ? requests.filter(
        (e): e is Extract<AgentEvent, { kind: 'permission-request' }> =>
          e.kind === 'permission-request' && !outcomes.has(e.requestId),
      )
    : []
  const pendingQuestions = requests.filter(
    (e): e is Extract<AgentEvent, { kind: 'question' | 'elicitation' | 'secret-request' }> =>
      (e.kind === 'question' || e.kind === 'elicitation' || e.kind === 'secret-request') &&
      !outcomes.has(e.requestId) &&
      (e.kind === 'question' ? e.responseMode === 'message' || live : live),
  )
  const dockQuestions = useMemo(
    () => pendingQuestions.filter((e): e is Extract<AgentEvent, { kind: 'question' }> => e.kind === 'question'),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [requests, live, outcomes] by design; the values it reads beyond these are current as of that run
    [requests, live, outcomes],
  )
  // A new question opens the dock, even after "Answer later".
  const [questionDockOpen, setQuestionDockOpen] = useQuestionDockOpen(
    chatKey,
    dockQuestions.map((e) => e.requestId),
  )
  const { helpers: helperSelection, tasks: allTasks } = model
  const tasks = useMemo(() => allTasks.filter((task) => task.taskType !== 'local_bash'), [allTasks])
  const compacts = session?.provider === 'claude-code'
  const composerHelpers = useMemo(() => ({ compact: compacts }), [compacts])
  const agentsTab = useAgentsTab({ taskId: session?.taskId ?? '', sessionId: view.sessionId, root })
  const asides = useAsides(view.sessionId)
  const aside = useAsideTab({ taskId: session?.taskId ?? '', sessionId: view.sessionId, root })
  const setOpenAside = (target: AsideTarget) => aside.open(target)
  const asideMarkNow = useAsideMark(host.id, view.sessionId, asides, aside.showing)
  const goalEvent = model.goal
  const goal = goalEvent?.kind === 'goal' ? goalEvent.goal : null
  // Read from the live store, so unarchiving brings the composer back at once; only this thread changing redraws.
  const thread = useWorkspaceTask(host.id, session?.taskId ?? '')
  const folderNotice = useFolderNotice(thread)
  const threadArchived = thread?.status === 'archived'
  const threadDoneAt = thread?.doneAt ?? null
  // A done thread waits on no usage limit: it resumes only when the person reopens it or sends a message.
  const eventsWait = model.providerWait
  const providerWait = threadDoneAt ? null : eventsWait
  // A done thread's goal is paused with it; its bar shows again when the thread is reopened.
  const liveGoal = goal && goal.status !== 'completed' && !threadDoneAt ? goal : null
  // The summary's goal row: an open goal, or one that just completed, for a moment.
  const shownGoal = useShownGoal(goal, !!threadDoneAt)
  const [goalOpen, setGoalOpen] = useState(false)
  const { setOpen: openSummary } = useSummaryActions(session?.taskId)
  // The goal's row lives in the summary card, so opening the goal opens the card that holds it.
  const toggleGoal = useCallback(
    () =>
      setGoalOpen((current) => {
        if (!current) openSummary(true)
        return !current
      }),
    [openSummary],
  )
  useEffect(() => {
    if (!visible) return
    const onToggle = () => {
      if (conversationInUse(root.current)) toggleGoal()
    }
    window.addEventListener('ramu:toggle-inspector', onToggle)
    return () => window.removeEventListener('ramu:toggle-inspector', onToggle)
  }, [visible, toggleGoal])
  const reviewChanges = useReviewChanges(view.sessionId, session?.taskId)
  useReviewShortcut(reviewChanges, visible)
  const reportError = useCallback((reason: unknown) => setError(errorText(reason)), [setError])
  const autoResume = useAutoResume(view.sessionId, session?.settings ?? {}, setSession, reportError)
  // Assigned once the pending-settings helpers exist below; a retry sends a just-chosen login before trying.
  const prepareRetry = useRef<() => Promise<void>>(async () => {})
  const prepareLimitRetry = useCallback(() => prepareRetry.current(), [])
  const limitRetry = useLimitRetry(view.sessionId, providerWait, reportError, prepareLimitRetry)
  const runningTasks = helperSelection.selected.filter(helperActive)
  // A model change the host holds until the provider's own sub-agents and background commands finish.
  const heldSettings = model.held?.settings ?? null
  // The agents working beside the main agent. Commands the agent moved to the background are processes, so they are
  // listed with the background commands instead.
  // The summary lists them too; the chip stays, so opening the summary moves nothing by the message box.
  const agentsChip = !!session && runningTasks.length > 0
  const act = async (fn: () => Promise<unknown>, propagate = false) => {
    setError(null)
    try {
      if (viewOnly) throw new Error(translate(VIEW_ONLY_WRITE_NOTICE))
      await fn()
    } catch (e) {
      if (propagate) throw e
      setError(errorText(e))
    }
  }
  const backgroundTool = (toolUseId: string) => act(() => moveToBackground(invoke, view.sessionId, toolUseId))
  const browserActivity = useBrowserActivity(session && !session.parentId ? session.taskId : undefined, visible)
  const backgroundTerminals = useBackgroundTerminals(session?.taskId)
  const providerCommands = allTasks.filter((task) => task.taskType === 'local_bash' && task.background)
  const commands = backgroundCommands(
    backgroundTerminals.running,
    providerCommands.filter((task) => effectiveStatus(task, live) === 'running'),
  )
  const threadServers = useThreadServers(session?.taskId, visible)
  const computerActivity = useComputerActivity(session && !session.parentId ? session.taskId : undefined, visible)
  const recording = useRecording(session?.taskId, visible)
  useFollowLiveUse({ taskId: session && !session.parentId ? session.taskId : undefined, sessionId: view.sessionId })
  const sendQueued = (messageId: string, interrupt: boolean) =>
    void act(async () => {
      setQueueActions((current) => ({ ...current, [messageId]: busyAgent && !interrupt ? 'steer' : 'send' }))
      try {
        await invoke('agent.sendQueuedNow', view.sessionId, messageId, ...(interrupt ? ([true] as const) : []))
      } catch (error) {
        // Back in the queue, so its row is not held for a message on its way.
        queueTray.forget(messageId)
        throw error
      } finally {
        setQueueActions(({ [messageId]: _done, ...rest }) => rest)
      }
    })
  const sendableNow = sendAllIds(hostQueue)
  const sendAllQueued = (kind: SendAllKind) =>
    void act(async () => {
      setQueueActions((current) => ({
        ...current,
        ...Object.fromEntries(sendableNow.map((id) => [id, kind])),
      }))
      try {
        await invoke(kind === 'steer' ? 'agent.steerAllQueued' : 'agent.sendAllQueuedNow', view.sessionId, sendableNow)
      } catch (error) {
        sendableNow.forEach((id) => queueTray.forget(id))
        throw error
      } finally {
        setQueueActions((current) =>
          Object.fromEntries(Object.entries(current).filter(([id]) => !sendableNow.includes(id))),
        )
      }
    })
  const queueSteer = (key: string, messageId: string) =>
    void act(async () => {
      pendingSteers.release(key)
      setQueueActions((current) => ({ ...current, [messageId]: 'queue' }))
      try {
        await invoke('agent.deferQueued', view.sessionId, messageId)
      } finally {
        setQueueActions(({ [messageId]: _done, ...rest }) => rest)
      }
    })
  const [stopping, setStopping] = useState<{ command: BackgroundCommand; force: boolean } | null>(null)
  const runStopTask = (task: AgentTask) => void act(() => invoke('agent.stopTask', view.sessionId, task.agentId))
  // Background commands are processes, so ending one is confirmed; sub-agents stop at once.
  const stopCommand = (command: BackgroundCommand, force: boolean) => setStopping({ command, force })
  const working = session?.state === 'running' || session?.state === 'starting'
  // A predicted next message, asked for only while this thread is on screen and its last turn ended cleanly: a view kept
  // for a quick switch back, or a window in the background, asks nothing. The host makes one per turn for every device.
  const pageShown = useSyncExternalStore(subscribePageVisibility, pageVisible, () => true)
  // A chat that stays open is not read again, so a card can outlive a request whose closing rows this window missed.
  // Coming back to one that still waits on the person reads what it missed.
  const openCards: OpenCard[] = [
    ...pendingApprovals.map(({ requestId }) => ({ requestId, place: 'approval' as const })),
    ...pendingQuestions.map(({ kind, requestId }) => ({
      requestId,
      place: kind === 'question' ? ('questions' as const) : ('transcript' as const),
    })),
  ]
  const lineReasons = useLineReasons({
    hostId: host.id,
    taskId: session && !session.parentId ? session.taskId : null,
    failed:
      session && thread?.status === 'failed' && !threadDoneAt && !shownSubmissions.length
        ? { sessionId: session.id, ...(thread.failure ? { error: thread.failure } : {}) }
        : null,
    root,
    scroller,
    visible,
    sessionId: view.sessionId,
    cards: openCards,
    settled: (requestId) => outcomes.has(requestId),
    loading: hydrating || catchingUp,
  })
  const cardsInView = visible && pageShown && pendingQuestions.length + pendingApprovals.length > 0
  useEffect(() => {
    if (!cardsInView) return
    const read = () => void readHistory().catch(() => {})
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [cardsInView, readHistory])
  const nextPoint = useMemo(
    () =>
      session && !viewOnly && !hydrating && visible && pageShown
        ? (nextMessagePoint(events, session.state)?.at ?? null)
        : null,
    [events, session, viewOnly, hydrating, visible, pageShown],
  )
  const [nextMessages, setNextMessages] = useState<string[]>()
  useEffect(() => {
    const known = shownNextMessages.get(view.sessionId)
    // Coming back to a thread shows what it already suggested for this turn at once, without asking the host again.
    if (nextPoint !== null && known?.at === nextPoint) return setNextMessages(known.list)
    setNextMessages(undefined)
    if (nextPoint === null) return
    let current = true
    void Promise.resolve(invoke('agent.nextMessages', view.sessionId)).then(
      (list) => {
        rememberNextMessages(view.sessionId, nextPoint, list)
        if (current) setNextMessages(list)
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [nextPoint, view.sessionId, invoke])
  const compacting = session?.state !== 'stopped' && session?.state !== 'failed' && model.compacting
  // From the moment a message is sent, so the end of the chat does not wait for the host to report the turn.
  const reportedActivity = compacting
    ? 'Compacting context…'
    : (agentActivityLabel(session?.state) ??
      (shownSubmissions.some((item) => item.state !== 'failed') ? 'Sending…' : null))
  // The host's copy of a message can arrive a frame before the thread reports itself busy. The line stays through that
  // gap instead of going out and coming back.
  const [heldActivity, setHeldActivity] = useState(reportedActivity)
  useEffect(() => {
    if (reportedActivity) return setHeldActivity(reportedActivity)
    const timer = setTimeout(() => setHeldActivity(null), 300)
    return () => clearTimeout(timer)
  }, [reportedActivity])
  const activityLabel = reportedActivity ?? heldActivity
  // Until the thread reports more than starting, the line keeps saying what the start is doing (setup, the agent).
  // Waiting its turn on the screen or an app says why the turn is not moving, in place of "Working".
  // Waiting for room, for the turn or for its heavy commands, is said above the message box.
  const turnHold =
    thread?.hold && thread.hold.kind !== 'room' && thread.hold.kind !== 'command' ? holdStatus(thread.hold) : null
  const statusLabel = turnHold
    ? translate(turnHold.full, turnHold.values)
    : openingShown && (!session || session.state === 'starting')
      ? openingShown.status
      : activityLabel && translate(activityLabel)
  const turns = model.turns
  // The answer is in and nothing was sent since: the host reports the thread idle a moment later, and a status line
  // drawn for that moment flashed under the answer. It shows only when the thread really stays busy (work picked up
  // again, sub-agents still running).
  const afterResult = !!turns.at(-1)?.ended && !shownSubmissions.length && !compacting
  const [stayedBusy, setStayedBusy] = useState(false)
  useEffect(() => {
    if (!afterResult || !statusLabel) return
    const timer = setTimeout(() => setStayedBusy(true), 400)
    return () => {
      clearTimeout(timer)
      setStayedBusy(false)
    }
  }, [afterResult, statusLabel])
  const { offline: hostOffline, connecting: hostConnecting, name: hostName } = useHostConnection()
  // One still being connected to is not said to be away; a restart someone asked for has its own words.
  const hostRestarting = useRestartingHosts().has(host.id)
  const hostAway = hostOffline && (!hostConnecting || hostRestarting)
  // Hidden, loading or behind its host: what gets drawn now was written while the reader was away.
  const settling = useSettling(!visible || !pageShown || hydrating || catchingUp || hostConnecting || hostOffline)
  const { claim: claimArrival, fresh: freshArrival } = useTranscriptArrival(eventSequences, settling)
  const {
    hiddenTurns,
    pageTurns,
    showEarlierTurns,
    fillTurns,
    readingEarlier,
    showAllTurns,
    showQuote,
    jumpNeedle,
    jumping,
  } = useTurnPaging({
    view,
    visible,
    taskId: session?.taskId,
    events,
    eventSequences,
    onOpenQuestion: (requestId) => {
      setQuestionDockOpen(true)
      openQuestion(requestId)
    },
    blocks,
    turns,
    scroller,
    stick,
    reach,
    readHistory,
    earlierLeft: earlierLeft && !hostOffline,
    readEarlier,
    openQuotedWork,
    hostName,
  })
  const moreTurns = hiddenTurns > 0 || (earlierLeft && !hostOffline)
  // Next goes to a waiting thread's card here rather than away to the thread, and opens its form.
  useCardsOnPage(host.id, visible, (taskId, missing) => {
    if (!events.some((event) => showsThread(event, taskId))) return false
    const find = () =>
      [
        ...(scroller.current?.querySelectorAll<HTMLElement>(
          `[data-thread-asks="${CSS.escape(askKey({ host: host.id, taskId }))}"]`,
        ) ?? []),
      ].at(-1) ?? null
    if (hiddenTurns > 0 && !find()) showAllTurns()
    reach({
      find,
      missing,
      reveal: (card) => {
        stick.current = false
        revealFound(card)
        card.querySelector<HTMLElement>('[data-row-ask][aria-expanded="false"]')?.click()
      },
    })
    return true
  })
  // The turn that holds Find's current match is on the page and drawn, wherever the reader is.
  const foundTurn = useMemo(
    () => (found ? turns.find((turn) => includesEvent([turn.user, turn.items], found)) : undefined),
    [found, turns],
  )
  const foundHidden = !!foundTurn && !pageTurns.includes(foundTurn)
  useEffect(() => {
    if (foundHidden) showAllTurns()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the match is in a turn not on the page; the rest is read as it is then
  }, [foundHidden])
  const foundRow = foundTurn && turnRowKey(foundTurn, eventSequences)
  const statusGroup =
    working && !turns.at(-1)?.ended ? turns.at(-1)?.items.findLast((block) => block.kind === 'tools') : undefined
  const toolCalls = useToolCallDisplay(thread && isConversation(thread) ? 'chats' : 'threads')
  const completedGoals = model.completedGoals
  const turnReviews = useMemo(
    () =>
      reviewsByTurn(
        reviews,
        view.sessionId,
        turns.map((turn) => ({ key: turn.key, sequences: turnSequences(turn, eventSequences) })),
      ),
    [reviews, turns, view.sessionId, eventSequences],
  )
  // Relative day labels stay current when a chat remains open across midnight.
  const [dateNow, setDateNow] = useState(() => Date.now())
  const paneShown = usePaneShown()
  useEffect(() => {
    if (!paneShown) return
    const now = Date.now()
    // A thread shown again at the same minute is not drawn a second time for it.
    setDateNow((shown) => (now - shown < 60_000 ? shown : now))
    const timer = setInterval(() => setDateNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [paneShown])
  const turnDates = useMemo(() => turnDatesOf(turns), [turns])

  const busyAgent = working || session?.state === 'needs-input'
  const findSource = useFindSource({
    blocks,
    sequences: steadySequences,
    reports,
    questionStates,
    results,
    cwd: session?.cwd ?? '',
    active: busyAgent,
    work: earlier.work,
  })
  // At a usage limit the thread is idle but not stopped: the composer queues messages and offers Try again.
  const limitView =
    providerWait && !busyAgent
      ? limitTrayView(limitRetry.wait ?? providerWait, autoResume.effective.value, dateNow)
      : null
  // A stopped turn can be picked up again: Stop in this view, or a turn the provider reports as interrupted.
  const [interrupted, setInterrupted] = useState(false)
  const lastResult = model.lastResult
  const stopped =
    interrupted || session?.state === 'stopped' || (lastResult?.kind === 'result' && reportedStop(lastResult))
  useEffect(() => {
    if (working) setInterrupted(false)
  }, [working])
  const ws = useWorkspaceActions()
  // A goal blocked only on the threads it started has nothing for the person to answer, so its bar says so quietly.
  const goalWaitsOnThreads = useMemo(
    () =>
      !!liveGoal &&
      waitsOnThreads(liveGoal, events, (thread) => {
        // A thread on another host is not in this list; it counts as running until the agent hears back.
        const status = thread.host ? undefined : ws.task(thread.taskId)?.status
        return !status || status === 'running' || status === 'idle' || status === 'needs-input'
      }),
    [liveGoal, events, ws],
  )
  // Find looks through the whole thread, and a blocked goal may wait on a thread started long ago.
  useEarlierRead(
    earlierLeft && !hostOffline && (searching || (visible && liveGoal?.status === 'blocked' && !goalWaitsOnThreads)),
    readEarlier,
    () => searching && setError(translate('Earlier steps could not be loaded, so Find may miss some.')),
  )
  // A thread opened from what this client holds says so while the host catches it up, so a person does not act on
  // a transcript that may be behind. A first load has its spinner, and a host that is away has its own note below.
  const syncShown =
    useDelayedStatus(view.sessionId, syncing && !hydrating && !hostOffline && turns.length > 0 ? 'syncing' : null) !==
    null
  // A dropped host, such as an SSH host whose tunnel is being reopened, is named over a transcript that stays readable;
  // its agent keeps working there, and the thread catches up once the host answers again.
  const reconnectShown =
    useDelayedStatus(view.sessionId, hostConnecting && turns.length > 0 ? 'reconnecting' : null) !== null
  const pending = useOutbox(view.sessionId, host.id)
  // A message sent behind a running turn goes straight where it will wait, a steer to the end of the conversation and a
  // queued one to the tray, instead of showing as the next turn and jumping when the host's copy arrives.
  const {
    tray: queueing,
    steers: steering,
    transcript: transcriptSubmissions,
  } = placeSubmissions(shownSubmissions, busyAgent)
  // A paused queue keeps a steer the turn never took, to be sent from the tray.
  const steersRun = busyAgent || !queuePaused
  const hostSteers = hostQueue.filter((message) => inConversation(message, steersRun))
  const pendingSteers = usePendingSteers({
    local: steering.map((item) => ({
      id: sentId(item),
      text: item.payload.outgoing,
      attachments: item.attachments,
      mode: 'steer' as const,
    })),
    elsewhere: transcriptSubmissions.map(sentId),
    host: hydrating ? [] : hostSteers,
    events: sourceEvents,
    sequences: eventSequences,
  })
  // Messages waiting for the turn to end sit in the tray above the message box until the agent takes them; each then
  // moves into the transcript in one step.
  const queueTray = useQueueHandover(
    hostQueue.filter((message) => inQueueTray(message) && !inConversation(message, steersRun)),
    sourceEvents,
  )
  // One switched to Send now has left the tray for the conversation.
  for (const message of hostSteers) queueTray.forget(message.id)
  const trayPending: (OutboxItem & { submission?: string })[] = [
    ...queueing.map((item) => ({
      id: sentId(item),
      submission: item.id,
      sessionId: view.sessionId,
      text: item.text,
      attachments: item.attachments,
      context: item.payload.context,
      createdAt: item.sentAt,
      state: 'sending' as const,
    })),
    ...pending,
    // Once the host lists one it queued, its own row stands for it.
  ].filter((item) => !queueTray.rows.some((message) => message.id === (('key' in item && item.key) || item.id)))
  const supportsSteering = !!session
  const action = supportsSteering ? preferences.busyMessageAction : 'queue'
  const opposite = action === 'queue' ? 'steer' : 'queue'
  // ⌘Enter steers or queues against a busy agent; ⌘⇧Enter sends and moves to the next thread that needs you.
  const goToNextWaiting = useGoToNextWaiting()
  const speaksForHost = useSpeaksForHost(host.id, session?.taskId)
  const { pendingSettings, setPendingSettings, changeSettings } = useModelChange({
    sessionId: view.sessionId,
    setSession,
    // At a usage limit nothing is running, but a change is made to get unblocked: it applies at once, so the next try or
    // automatic resume uses it.
    applyNow: busyAgent || !!providerWait,
  })
  // A choice left for the next message when the thread comes to a usage limit goes now: the turn waiting there takes it.
  const atWait = !!providerWait && !busyAgent && !viewOnly
  useEffect(() => {
    if (atWait && pendingSettings && session && !sameAgentSettings(pendingSettings, session.settings))
      changeSettings(pendingSettings)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once as the wait begins; a pick during it is sent by changeSettings itself
  }, [atWait])
  // A model or login picked while a limit holds the chat takes along the held threads ticked beside its limit line.
  const followLimitMove = useRef<((next: AgentSettings) => void) | null>(null)
  const pickSettings = (next: AgentSettings) => {
    const now = session?.settings
    if (now && !sameRoute(now, next)) followLimitMove.current?.(next)
    changeSettings(next)
  }
  const atLimit = !!providerWait && !providerWait.network && !!session && !session.parentId
  const limitRoute = useLimitRoute(
    atLimit ? view.sessionId : null,
    [session?.settings.provider, session?.settings.model, session?.settings.accountId, providerWait?.retryAt].join(),
  )
  // Threads held with the chat go along with its own move, offered on its line.
  const movedWith = atLimit && !viewOnly ? session.settings : undefined
  const waiting = useHasWaitingThreads(host.id, session && !session.parentId ? session.taskId : '', movedWith)
  const asked = creationFor(usePullRequestCreations(), thread?.id ?? '')
  const stateSeen = useStateSeen(host.id, thread?.id ?? '')
  // What the strip above the message box says of the thread. Gone in the frame a sent message appears, not when the
  // host answers, which dropped it and raised it again.
  const states = thread
    ? threadStates(
        {
          task: thread,
          goal: liveGoal,
          reasons: lineReasons,
          creation: asked,
          atLimit: !!providerWait,
          threadsAtLimit: waiting,
          pausedQueue: queuePaused ? { count: queueTray.rows.length, stopped: queueStopped } : null,
          queued: queued.length,
          busy: busyAgent || shownSubmissions.length > 0,
          goalWaitsOnThreads,
          helper: !!session?.parentId,
          readOnly: viewOnly,
        },
        stateSeen,
      )
    : []
  const failureSaid = states.some((state) => state.kind === 'reason' && state.reason.kind === 'failure')
  const limitActions: LimitActions = {
    retry: limitRetry,
    autoResume,
    route: limitRoute,
    settings: atLimit ? session.settings : null,
    follow: followLimitMove,
  }
  const context = useContextUsage(view.sessionId)
  const plan = useMemo(
    () =>
      events.findLast(
        (event): event is Extract<AgentEvent, { kind: 'plan' }> =>
          event.kind === 'plan' && !('agentId' in event && event.agentId),
      )?.entries ?? null,
    [events],
  )
  const threadCost = useThreadCost(view.sessionId, lastResult)
  const [continueHost, setContinueHost] = useState<string | null>(null)
  const { continuing, confirmContinue, setConfirmContinue, continueInNewChat, canUseWorktree } = useContinueInNewChat({
    session,
    pendingSettings,
    setError,
  })
  const threadFork = useThreadFork(session)
  // Start a thread from this, on a reply in a chat: the reply waits here while the person picks its project.
  const inChat = !!thread && isConversation(thread)
  const [startFrom, setStartFrom] = useState<{ text: string; seq?: number } | null>(null)
  const [startingThread, setStartingThread] = useState(false)
  const [startThreadError, setStartThreadError] = useState<string | null>(null)
  const startThreadFrom = async (projectId: string) => {
    if (!session || !startFrom) return
    setStartingThread(true)
    setStartThreadError(null)
    try {
      const started = await invoke(
        'threads.startFromChat',
        session.id,
        {
          projectId,
          title: firstSentenceTitle(startFrom.text),
          prompt: `The person picked this reply in their conversation with Ramu and started this thread to work on it:\n\n${startFrom.text}`,
        },
        session.settings,
      )
      setStartFrom(null)
      await ws.refresh()
      notify.add({
        title: translate('Thread started'),
        actionProps: {
          children: translate('Open thread'),
          onClick: () => select(host.id, { kind: 'task', taskId: started.taskId }),
        },
      })
    } catch (error) {
      setStartThreadError(errorText(error))
    } finally {
      setStartingThread(false)
    }
  }
  const attached = pendingComments(reviews, view.sessionId)
  // Editing keeps history and offers a provider-independent file restore before resending.
  /** Sends a pending settings change to the host before the message that follows it. */
  const applyPendingSettings = async () => {
    if (!pendingSettings) return
    setSession(await invoke('agent.configure', view.sessionId, pendingSettings))
    setPendingSettings(null)
  }
  prepareRetry.current = applyPendingSettings
  const showSentQuote = useHandler(showQuote)
  /** Adds a Markdown quote to the message box and puts the cursor after it. */
  const quoteIntoDraft = (text: string) => {
    // The phone's Quote writes it the same way.
    draft.set((current) => withQuote(current, text))
    requestAnimationFrame(() => {
      focusComposer(root.current, Number.MAX_SAFE_INTEGER)
    })
  }
  /** Opens a new chat, or a new thread in this thread's project, with `text` already in the box. Nothing is sent. */
  const draftIntoNewChat = (text: string) => {
    const project = inChat ? NEW_CHAT : (ws.task(session?.taskId ?? '')?.projectId ?? NO_PROJECT)
    saveDraft(draftKey.newChat(project), text, draftStore(host.id))
    if (inChat) openedChatOn(host.id)
    ws.newTask(project)
  }
  const quoteIntoNewChat = (text: string) => draftIntoNewChat(withQuote('', text))
  // The Aside tab beside this chat adds to its message, starts a thread from it, and answers with its model choice.
  const asideHost = useRef<Pick<AsideHost, 'onQuote' | 'onPromote'>>({ onQuote: () => {}, onPromote: () => {} })
  asideHost.current = { onQuote: quoteIntoDraft, onPromote: draftIntoNewChat }
  const asideSettings = pendingSettings ?? session?.settings
  useEffect(
    () =>
      registerAsideHost(view.sessionId, {
        settings: asideSettings,
        onQuote: (text) => asideHost.current.onQuote(text),
        onPromote: (draft) => asideHost.current.onPromote(draft),
      }),
    [view.sessionId, asideSettings],
  )
  // Agents and background command tabs read this conversation's live data without duplicating streams.
  const agentsHostActions = useRef<
    Pick<AgentsHost, 'onStopTask' | 'onBackground' | 'onStopCommand' | 'onMessageTask'> & {
      openTerminal: (terminal: (typeof backgroundTerminals.all)[number]) => void
    }
  >({
    onStopTask: () => {},
    onBackground: () => {},
    onStopCommand: () => {},
    onMessageTask: async () => {},
    openTerminal: () => {},
  })
  agentsHostActions.current = {
    onStopTask: runStopTask,
    onBackground: backgroundTool,
    onStopCommand: stopCommand,
    onMessageTask: (task, text) => act(() => invoke('agent.messageTask', view.sessionId, task.agentId, text), true),
    openTerminal: backgroundTerminals.open,
  }
  const agentsHostData = useMemo<AgentsHost>(
    () => ({
      taskId: session?.taskId,
      provider: session?.provider,
      cwd: session?.cwd ?? '',
      live,
      offline: hostOffline,
      readOnly: viewOnly,
      tasks,
      providerCommands,
      events,
      earlierLeft: earlierLeft && !hostOffline,
      readEarlier,
      results,
      backgroundTerminals: {
        all: backgroundTerminals.all,
        stale: backgroundTerminals.stale,
        error: backgroundTerminals.error,
        open: (terminal) => agentsHostActions.current.openTerminal(terminal),
      },
      onStopTask: (task) => agentsHostActions.current.onStopTask(task),
      onBackground: (toolUseId) => agentsHostActions.current.onBackground?.(toolUseId),
      onStopCommand: (command, force) => agentsHostActions.current.onStopCommand(command, force),
      onMessageTask: (task, text) => agentsHostActions.current.onMessageTask(task, text),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- actions stay fresh through agentsHostActions ref
    [
      session?.taskId,
      session?.provider,
      session?.cwd,
      live,
      hostOffline,
      viewOnly,
      tasks,
      events,
      earlierLeft,
      readEarlier,
      results,
      backgroundTerminals.all,
      backgroundTerminals.stale,
      backgroundTerminals.error,
    ],
  )
  const agentsHostRef = useRef(agentsHostData)
  agentsHostRef.current = agentsHostData
  useEffect(() => registerAgentsHost(view.sessionId, agentsHostRef.current), [view.sessionId])
  useEffect(() => {
    updateAgentsHost(view.sessionId, agentsHostData)
  }, [view.sessionId, agentsHostData])
  // Quote, a side question and Quote in new chat from a reply's ⋯ menu (MessageMore).
  const messageAction = useRef<(detail: MessageActionDetail) => void>(() => {})
  messageAction.current = ({ action, text, from, seq }) => {
    if (action === 'quote') quoteIntoDraft(text)
    else if (action === 'quote-new') quoteIntoNewChat(text)
    else if (action === 'fork') {
      if (seq !== undefined && !viewOnly) void threadFork.forkFromReply(seq)
    } else if (action === 'start-thread') {
      if (!viewOnly) {
        setStartThreadError(null)
        setStartFrom({ text, ...(seq !== undefined ? { seq } : {}) })
      }
    } else setOpenAside({ quote: text, from })
  }
  useEffect(() => {
    const el = root.current
    const listener = (event: Event) => messageAction.current((event as CustomEvent<MessageActionDetail>).detail)
    el?.addEventListener(MESSAGE_ACTION_EVENT, listener)
    return () => el?.removeEventListener(MESSAGE_ACTION_EVENT, listener)
  }, [])
  /** Interactive Content from "Ask about this" waits as a chip and goes out as hidden context with the next message. */
  const [contentAttachments, setContentAttachments] = useJsonDraft<InteractiveAttachment[]>(
    `interactive:${view.sessionId}`,
    host.id,
    [],
    (value): value is InteractiveAttachment[] => Array.isArray(value),
    (items) => items.length === 0,
  )
  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<InteractiveFollowupDetail>).detail
      if (detail?.host === host.id && detail.session === view.sessionId) {
        setContentAttachments((current) => addInteractiveAttachment(current, detail.attachment))
        requestAnimationFrame(() => focusComposer(root.current, Number.MAX_SAFE_INTEGER))
      }
    }
    window.addEventListener(INTERACTIVE_FOLLOWUP_EVENT, receive)
    return () => window.removeEventListener(INTERACTIVE_FOLLOWUP_EVENT, receive)
  }, [host.id, view.sessionId, setContentAttachments])
  /** Terminal output added from a terminal of this thread waits as a chip and goes out as hidden context too. */
  const [terminalAttachments, setTerminalAttachments] = useJsonDraft<TerminalAttachment[]>(
    terminalDraftKey(view.sessionId),
    host.id,
    [],
    isTerminalAttachmentList,
    (items) => items.length === 0,
  )
  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<TerminalContextDetail>).detail
      if (viewOnly || detail?.host !== host.id || detail.session !== view.sessionId || detail.taken) return
      detail.taken = true
      setTerminalAttachments((current) => addTerminalAttachment(current, detail.attachment))
      requestAnimationFrame(() => focusComposer(root.current, Number.MAX_SAFE_INTEGER))
    }
    window.addEventListener(TERMINAL_CONTEXT_EVENT, receive)
    return () => window.removeEventListener(TERMINAL_CONTEXT_EVENT, receive)
  }, [host.id, view.sessionId, viewOnly, setTerminalAttachments])

  /** Elements picked in this thread's browser wait as chips; their pictures go out as image attachments. */
  const [elementAttachments, setElementAttachments] = useJsonDraft<ElementAttachment[]>(
    elementDraftKey(view.sessionId),
    host.id,
    [],
    isElementAttachmentList,
    (items) => items.length === 0,
  )
  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<ElementContextDetail>).detail
      if (viewOnly || detail?.host !== host.id || detail.session !== view.sessionId || detail.taken) return
      detail.taken = true
      setElementAttachments((current) => addElementAttachment(current, detail.attachment))
      requestAnimationFrame(() => focusComposer(root.current, Number.MAX_SAFE_INTEGER))
    }
    window.addEventListener(ELEMENT_CONTEXT_EVENT, receive)
    return () => window.removeEventListener(ELEMENT_CONTEXT_EVENT, receive)
  }, [host.id, view.sessionId, viewOnly, setElementAttachments])

  const queuedEdit = useQueuedEdit({
    sessionId: view.sessionId,
    // A message kept on this device (offline, or a send that failed) is edited where it is, like one the host queued.
    queued: hydrating
      ? null
      : [
          ...queued,
          ...pending,
          ...submissions
            .filter((item) => item.state === 'failed' || isWaitingSend(item.id))
            .map((item) => ({ id: item.id, text: item.payload.outgoing, attachments: item.attachments })),
        ],
    local: {
      outbox: {
        hold: (id, held) => outbox(host.id).hold(id, held),
        save: (id, text, files) => void outbox(host.id).edit(id, text, files),
      },
      unsent: { hold: holdWaitingSend, save: (id, text, files) => resendEdited(id, text, files) },
    },
    draft: draft.get,
    setDraft: draft.set,
    attachments,
    setAttachments,
    act,
    notify: (notice) => setError(translate(notice)),
    focus: (caret) => focusComposer(root.current, caret),
  })
  // Shown once: above the queued rows, or without any, on the first message waiting in the conversation.
  const sendAllOn =
    sendableNow.length && !queueTray.rows.length && !trayPending.length
      ? pendingSteers.rows.find((row) => sendableNow.includes(row.item.id))?.item.id
      : undefined
  /** What a message this window still holds says while its files upload, with Edit and Cancel; null for any other. */
  const waitingRow = (sentAs: string) => {
    const item = submissions.find((entry) => sentId(entry) === sentAs)
    const waits = item && sendWaitsFor(item, submissions)
    if (!item || !waits) return null
    return {
      note: waitingSendNote(waits),
      ...(viewOnly
        ? {}
        : {
            onEdit: () =>
              queuedEdit.start({ id: item.id, text: item.payload.outgoing, attachments: item.attachments }, 'unsent'),
            onCancel: () => cancelSubmission(item.id),
          }),
    }
  }
  const steerRows = pendingSteers.rows.map((row, index) => ({
    key: row.key,
    node: (
      <PendingSteer
        message={row.item}
        rise={row.mine}
        follows={sameSender(pendingSteers.rows[index - 1]?.item.from, row.item.from)}
        editing={queuedEdit.edit?.id === row.item.id}
        {...(viewOnly || row.local || hostOffline
          ? (waitingRow(row.item.id) ?? {})
          : {
              onSendNow: () => sendQueued(row.item.id, true),
              ...(row.item.id === sendAllOn ? { onSendAll: sendAllQueued } : {}),
              onEdit: () => queuedEdit.start(row.item, 'steer'),
              onRelease: () => void act(() => invoke('agent.holdQueued', view.sessionId, row.item.id, false)),
              onQueue: () => queueSteer(row.key, row.item.id),
              onCancel: () => {
                pendingSteers.forget(row.key)
                void act(() => invoke('agent.removeQueued', view.sessionId, row.item.id))
              },
            })}
      />
    ),
  }))
  const editMessage = (text: string, files: Attachment[], seq?: number) => {
    if (viewOnly || seq === undefined) return
    setEditing({ seq, text, files })
  }
  /** After a rewind the message comes back into the box above anything already typed there, ready to change and send. */
  const editRewound = (text: string, files: Attachment[]) => {
    setEditing(null)
    setAttachments((current) => [...files, ...current.filter((file) => !files.some((entry) => entry.id === file.id))])
    draft.set((current) => (current.trim() ? `${text}\n\n${current}` : text))
    stick.current = true
    requestAnimationFrame(() => focusComposer(root.current, text.length))
  }
  /** What the person sent in this thread themselves, newest first, for ↑ in an empty message box. */
  const sentPrompts = useMemo(
    () =>
      promptHistory(
        turns.flatMap((turn) => {
          const event = turn.user?.kind === 'event' ? turn.user.event : null
          return event?.kind === 'user' &&
            !event.agentId &&
            !event.from &&
            !parseAnswerMessage(event.text) &&
            !parseTaskStop(event.text) &&
            !parseTaskMessage(event.text)
            ? [event.text]
            : []
        }),
      ),
    [turns],
  )
  /** "/aside question" (or Claude Code's "/btw") asks about the whole chat beside it: the agent keeps working and never sees it. */
  const askAside = (question: string) => {
    const { text: submitted, consume } = takeDraft()
    const consumed = consume()
    if (!consumed.persisted) notifyError(translate('Message sent, but the local draft could not be cleared.'), 'Draft')
    if (consumed.unchanged) draft.set((current) => (current === submitted ? '' : current))
    // The panel shows it as asked at once, sends it, and keeps it in its own box if that fails.
    setOpenAside({ quote: '', from: 'assistant', keepFocus: true, ask: question })
  }
  const send = (mode: 'queue' | 'steer' = action, context: FileContext[] = [], files = attachments) => {
    const { text: submitted, consume } = takeDraft()
    if (submitted.trim() === '/mcp') {
      const consumed = consume()
      if (!consumed.persisted) notifyError(translate('The local draft could not be cleared.'), 'Draft')
      if (consumed.unchanged) draft.set((current) => (current === submitted ? '' : current))
      setMcpOpen(true)
      return
    }
    const side = /^\/(?:aside|btw)\s+(\S[\s\S]*)$/.exec(submitted.trim())
    return side &&
      !files.length &&
      !attached.length &&
      !contentAttachments.length &&
      !terminalAttachments.length &&
      !elementAttachments.length
      ? askAside(side[1]!.trim())
      : sendToAgent(mode, context, files)
  }
  /** `files` are the box's, with stand-ins for those still on their way to the host. */
  const sendToAgent = (mode: 'queue' | 'steer', context: FileContext[], files: Attachment[]) =>
    act(async () => {
      const { text: submitted, consume } = takeDraft()
      const submittedElements = elementAttachments
      const submittedFiles = [
        ...files,
        ...submittedElements.flatMap((item) =>
          item.image && !files.some((file) => file.id === item.image!.id) ? [item.image] : [],
        ),
      ]
      const submittedContent = contentAttachments
      const submittedTerminal = terminalAttachments
      const hidden = [
        submittedContent.length ? interactiveAttachmentBlock(submittedContent) : '',
        submittedTerminal.length ? terminalAttachmentBlock(submittedTerminal) : '',
        submittedElements.length ? elementAttachmentBlock(submittedElements) : '',
      ]
        .filter(Boolean)
        .join('\n')
      const outgoing = withHiddenContext(submitted, hidden)
      const clearContent = () => {
        setContentAttachments((current) => current.filter((item) => !submittedContent.includes(item)))
        setTerminalAttachments((current) => current.filter((item) => !submittedTerminal.includes(item)))
        setElementAttachments((current) => current.filter((item) => !submittedElements.includes(item)))
      }
      // Review comments live on the host, so a message carrying them waits for the connection rather than the outbox.
      if (hostOffline && attached.length)
        throw new Error(translate('Review comments send once {0} is back. Your message is kept.', { 0: hostName }))
      // One with files to upload, or behind such a message, waits here and goes once they are there.
      const waits = submittedFiles.some(isUploading) || submissionsRef.current.some((item) => isWaitingSend(item.id))
      if (hostOffline && !waits) {
        if (!outbox(host.id).add(view.sessionId, outgoing, submittedFiles, context, session?.taskId))
          throw outboxFullError(hostName)
        clearContent()
        const consumed = consume()
        if (!consumed.persisted)
          notifyError(translate('Message queued, but the local draft could not be cleared.'), 'Draft')
        if (consumed.unchanged) draft.set((current) => (current === submitted ? '' : current))
        setAttachments((current) => current.filter((file) => !submittedFiles.some((sent) => sent.id === file.id)))
        stick.current = true
        return
      }
      // The message box clears and the message shows at once; the host's copy replaces it when it arrives.
      const item: Submission = {
        id: crypto.randomUUID(),
        text: submitted,
        attachments: submittedFiles,
        sentAt: Date.now(),
        state: 'sending',
        taskId: session?.taskId,
        uploads: submittedFiles.filter(isUploading).length || undefined,
        payload: {
          outgoing,
          mode,
          context,
          reviews: attached.map((group) => ({ reviewId: group.review.id, ids: group.ids })),
        },
      }
      // Kept before the draft is cleared, so there is always a copy.
      if (session) markStatesSeen(host.id, session.taskId, finishedStateKeys(states))
      submissionsRef.current = [...submissionsRef.current, item]
      saveUnsentSubmissions(draftStore(host.id), view.sessionId, submissionsRef.current)
      const consumed = consume()
      if (!consumed.persisted)
        notifyError(translate('Message sent, but the local draft could not be cleared.'), 'Draft')
      if (consumed.unchanged) draft.set((current) => (current === submitted ? '' : current))
      setAttachments((current) => current.filter((file) => !submittedFiles.some((sent) => sent.id === file.id)))
      clearContent()
      stick.current = true
      scrollToEnd.current?.()
      setSubmissions(submissionsRef.current)
      // A reply typed while an approval waits answers it: the request is declined and the message tells the agent
      // what to do instead.
      const decline = () =>
        Promise.allSettled(
          pendingApprovals.map((request) =>
            host.invoke(
              'agent.replyPermission',
              view.sessionId,
              request.requestId,
              false,
              'The user declined this and sent a message instead; follow that message.',
              'once',
            ),
          ),
        )
      // Not before the message can follow, or the agent would go on without hearing why.
      if (!waits) await decline()
      deliver(item.id, {
        ...(waits ? { first: decline } : {}),
        ...(mode === 'queue' && waits ? { behind: queued.map((message) => message.id) } : {}),
      })
    }, true)
  const submissionsRef = useRef(submissions)
  submissionsRef.current = submissions
  const updateSubmission = (id: string, patch: Partial<Submission>) => {
    submissionsRef.current = submissionsRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item))
    setSubmissions(submissionsRef.current)
  }
  const applySettingsRef = useRef(applyPendingSettings)
  applySettingsRef.current = applyPendingSettings
  const sending = useRef<Promise<unknown>>(Promise.resolve())
  // A thread reopened while its messages are still going out follows them, and sends anything new after them.
  useEffect(() => {
    const underway = submissionsRef.current.flatMap((item) => {
      const result = sendUnderway(item.id)
      return result ? [result.then((end) => updateSubmission(item.id, end))] : []
    })
    if (underway.length) sending.current = Promise.allSettled([sending.current, ...underway])
    // Those the app closed on while their files were going out go on from where they were.
    if (!viewOnly)
      for (const item of submissionsRef.current)
        if (item.state === 'sending' && !sendUnderway(item.id)) {
          uploadAgain(item)
          deliver(item.id)
        }
    return subscribeWaitingSends((id, item) => {
      if (!submissionsRef.current.some((entry) => entry.id === id)) return
      if (item) updateSubmission(id, item)
      else removeSubmission(id)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per opened thread; what it calls reads through refs
  }, [])
  /** Sends the files of a message that did not reach the host once more; those still on their way go on. */
  const uploadAgain = (item: Submission) => {
    for (const file of item.attachments)
      if (isUploading(file)) void resumeUpload(host.id, file, invoke, (withinMs) => hostReachable(host.id, withinMs))
  }
  /** Sends go out one at a time in the order they were written; one held behind a failed send waits with it. */
  const deliver = (
    id: string,
    {
      first,
      behind,
    }: {
      /** Done once its files are there, just before it goes. */
      first?: () => Promise<unknown>
      /** What the host's queue held when it was sent, so it takes that place in it however long its files took. */
      behind?: string[]
    } = {},
  ) => {
    const store = draftStore(host.id)
    const sent = submissionsRef.current.find((entry) => entry.id === id)
    if (!sent) return
    addWaitingSend(host.id, sent, (item) => settleUnsent(store, view.sessionId, id, item))
    const finish = (end: SendResult) => {
      settleUnsent(draftStore(host.id), view.sessionId, id, end)
      updateSubmission(id, end)
      return end
    }
    const run = async (): Promise<SendResult> => {
      const ready = await sendReady(id)
      if (ready === 'cancelled') {
        settleUnsent(store, view.sessionId, id, { state: 'sent' })
        return { state: 'sent' }
      }
      if ('failed' in ready) return finish({ state: 'failed', error: ready.failed })
      const { item } = ready
      const list = submissionsRef.current
      const index = list.findIndex((entry) => entry.id === id)
      if (list.slice(0, index).some((entry) => entry.state === 'failed'))
        return finish({ state: 'failed', error: translate('The message before it was not sent.') })
      const payload: SubmissionPayload = item.payload
      const files = item.attachments.map((file) => file.id)
      // An edit sends new words, so they go under a new id, which also keys the operation.
      const key = sentId(item)
      try {
        await first?.()
        await applySettingsRef.current()
        // Each step has its own operation key: a host that took it before the reply was lost answers Retry with that
        // first result instead of taking it again.
        if (payload.reviews.length) {
          // Review comments go out with this message, as one request to the agent.
          for (const [at, send] of commentSends(payload.reviews, payload.outgoing, files, payload.context).entries()) {
            const args = [send.reviewId, send.ids, send.note, send.attachments, send.context] as const
            // The first of them is the message shown here, so it takes its id.
            await (at
              ? bridge.invokeOnce(`${key}-review-${at}`, host.id, 'reviews.sendComments', ...args)
              : bridge.invokeOnce(key, host.id, 'reviews.sendComments', ...args, key))
          }
        } else
          await bridge.invokeOnce(
            key,
            host.id,
            'agent.submit',
            view.sessionId,
            payload.outgoing,
            payload.mode,
            files,
            payload.context,
            key,
          )
        if (behind)
          // Those queued meanwhile, from another device, come after it.
          await invoke('agent.reorderQueued', view.sessionId, [...behind, key]).catch(() => {})
        return finish({ state: 'sent', error: undefined })
      } catch (error) {
        return finish({ state: 'failed', error: errorText(error) })
      }
    }
    sending.current = trackSend(id, sending.current.then(run, run))
  }
  const retrySubmission = (id: string) => {
    if (viewOnly) return
    const at = submissionsRef.current.findIndex((item) => item.id === id)
    // Those that only waited behind it go on after it.
    const again = submissionsRef.current.filter(
      (item, index) =>
        item.id === id ||
        (index > at && item.state === 'failed' && item.error === translate('The message before it was not sent.')),
    )
    for (const item of again) updateSubmission(item.id, { state: 'sending', error: undefined })
    for (const item of again) {
      uploadAgain(item)
      deliver(item.id)
    }
  }
  /** Sends a message that failed without the files that did not get to the host. */
  const sendWithoutFailed = (id: string) => {
    const item = submissionsRef.current.find((entry) => entry.id === id)
    if (!item || viewOnly) return
    const kept = item.attachments.filter((file) => !isUploading(file) || !uploadOf(file.id)?.error)
    dropMissing(item.attachments, kept)
    updateSubmission(id, { attachments: kept })
    retrySubmission(id)
  }
  const removeSubmission = (id: string) => {
    dropMissing(submissionsRef.current.find((item) => item.id === id)?.attachments ?? [], [])
    submissionsRef.current = submissionsRef.current.filter((item) => item.id !== id)
    setSubmissions(submissionsRef.current)
  }
  /** Takes back a message whose files are still on their way, ending an edit of it. */
  const cancelSubmission = (id: string) => {
    queuedEdit.drop(id)
    if (!cancelWaitingSend(id)) return
    removeSubmission(id)
  }
  /**
   * A failed send changed where it is and sent again in its place. It goes under a key of its own, so a host that took
   * the old words still takes the new ones.
   */
  const resendEdited = (id: string, outgoing: string, files: Attachment[]) => {
    const item = submissionsRef.current.find((entry) => entry.id === id)
    if (!item || viewOnly) return
    const change = {
      text: visibleText(outgoing),
      attachments: files,
      uploads: files.filter(isUploading).length || undefined,
      payload: { ...item.payload, outgoing },
    }
    if (changeWaitingSend(id, change)) return holdWaitingSend(id, false)
    if (item.state !== 'failed') return
    dropMissing(item.attachments, files)
    updateSubmission(id, { ...change, key: crypto.randomUUID() })
    retrySubmission(id)
  }

  const resuming = useRef(false)
  /** One at a time, and offered again when the host did not take it. */
  const resume = () => {
    if (resuming.current) return
    void act(async () => {
      resuming.current = true
      const stoppedHere = interrupted
      setInterrupted(false)
      try {
        // A model picked in the message box and not applied yet is what the person expects this to run on.
        await applyPendingSettings()
        await invoke('agent.submit', view.sessionId, RESUME_PROMPT, 'steer', [], [])
      } catch (error) {
        if (stoppedHere) setInterrupted(true)
        throw error
      } finally {
        resuming.current = false
      }
    })
  }

  // The turns get handlers that stay the same, and the same context while nothing in it changed, so this view drawn
  // again for something else does not draw every turn again.
  const onBackground = useHandler(backgroundTool)
  const onForgetApproval = useHandler((requestId: string, scope: 'project' | 'user' | 'destination') =>
    host.invoke('agent.forgetPermission', view.sessionId, requestId, scope).then(() => undefined),
  )
  const onStopTask = useHandler(runStopTask)
  const onOpenGoal = useHandler(() => {
    openSummary(true)
    setGoalOpen(true)
  })
  const onOpenQuestion = useHandler(openQuestion)
  const onReviewAccess = useHandler(() => setMcpOpen(true))
  const onEditMessage = useHandler(editMessage)
  const onRetry = useHandler(() => {
    stick.current = true
    resume()
  })
  const onContinue = useHandler(() => setConfirmContinue(true))
  const waitingOn = useMemo(() => {
    const list = allTasks
      .filter(holdsTurn)
      .map((task) => ({ name: task.name, isCommand: task.taskType === 'local_bash' }))
    return list.length ? list : undefined
  }, [allTasks])
  const turnStart = useMemo(() => turnStartedAt(events), [events])
  const liveTurnStart = thread?.turnStartedAt ?? turnStart
  const heldPauses = useRef(NO_PAUSES)
  const eventPauses = useMemo(() => turnPauses(events), [events])
  heldPauses.current = keepPauses(heldPauses.current, eventPauses)
  const pauses = heldPauses.current
  const lastTurnPaused =
    liveTurnStart === null ? null : (pausedSince(pauses, liveTurnStart) ?? thread?.turnPaused ?? null)
  const lastTurnClock = liveTurnStart === null ? null : workClock(liveTurnStart, lastTurnPaused)
  const thinking = useMemo(() => isTurnThinking(events), [events])
  const [turnClock] = useState(createTurnClock)
  const [shownRows] = useState(createShownSteps)
  const transcript: TranscriptContext = useSameFields<TranscriptContext>({
    turnClock,
    sessionId: view.sessionId,
    cwd: session?.cwd ?? '',
    taskId: session?.taskId,
    steerKeys: pendingSteers.keys,
    blocks,
    results,
    outcomes,
    resolutions,
    toolApprovals,
    questionStates,
    askedQuestions,
    interactive,
    goalNotes,
    liveText,
    live,
    working,
    starting: session?.state === 'starting',
    offline: hostOffline,
    needsInput: session?.state === 'needs-input',
    busyAgent,
    statusGroup,
    toolCalls,
    stopped,
    failed: session?.state === 'failed',
    restored: session?.state === 'restored',
    goalActive: liveGoal?.status === 'active',
    turnStartedAt: liveTurnStart,
    turnPaused: thread?.turnPaused,
    pauses,
    helpersWorking: !!waitingOn?.length,
    waitingOn,
    latestAssistant,
    reports,
    hasSourceSeq: !!view.sourceSeq,
    eventSequences,
    onBackground: canMoveCommands({
      provider: session?.provider,
      running: session?.state === 'running',
      viewOnly,
      online: !hostOffline,
    })
      ? onBackground
      : undefined,
    onForgetApproval: viewOnly ? undefined : onForgetApproval,
    claimArrival,
    freshArrival,
    onOpenAgent: agentsTab.open,
    onOpenAgentInNewTab: agentsTab.openInNewTab,
    onOpenGoal: shownGoal ? onOpenGoal : undefined,
    onStopTask,
    onOpenQuestion,
    onReviewAccess,
    // While the strip above the message box offers trying again, a second button here would race it.
    onRetry: viewOnly || providerWait || failureSaid || hostOffline ? undefined : onRetry,
    onContinue: viewOnly || hostOffline || !session || session.parentId ? undefined : onContinue,
    readOnly: viewOnly,
    onEditMessage: viewOnly ? undefined : onEditMessage,
    canFork: !viewOnly && !hostOffline && !!session && !session.parentId,
    chat: inChat,
  })
  useTurnFolds(chatKey, turns, eventSequences)

  // Each row draws itself when the list puts it on the page; the list keeps only the rows near the view there.
  const namedTurns = new Set<string>()
  const turnKeys = pageTurns.map((turn) => {
    const key = turnRowKey(turn, eventSequences)
    const unique = namedTurns.has(key) ? `${key}:${turn.key}` : key
    namedTurns.add(unique)
    return unique
  })
  // While the host is unreachable its last word may be old; the note above the message box says it is offline.
  // Also show when awaited background commands or sub-agents hold the turn after the main agent went idle.
  const turnStatus = (() => {
    const waitingStatus =
      !statusLabel && !stopped && session?.state !== 'failed' && session?.state !== 'needs-input' && !!waitingOn?.length
    // One slot from Send to the end of the turn: it stays below a live tool group rather than giving way to it, and
    // after the result it stays until the agent stops working, so it leaves in the same frame the finished turn folds.
    // Either way it never leaves the end and comes back, which moved everything above it.
    const atWork = (statusLabel && (!afterResult || stayedBusy || working)) || waitingStatus
    // With the host away only a turn it last reported running is worth a word.
    if (!atWork || (hostOffline && (!working || session?.state === 'needs-input'))) return null
    const lastTurn = turns.at(-1)
    const liveWorking = !turnHold && !compacting && !openingShown && (activityLabel === 'Working' || waitingStatus)
    // With tool calls hidden this line is where the latest call shows, as its row would: in place, until the next one or
    // the turn's end.
    const call =
      toolCalls === 'hidden' && liveWorking && !waitingStatus && !hostOffline
        ? latestCall(events, (id) => !!queuedCall(thread?.hold, id))
        : null
    const state: StatusLineState = {
      offline: hostOffline,
      held: turnHold || openingShown ? (statusLabel ?? undefined) : undefined,
      compacting,
      sending: activityLabel === 'Sending…',
      starting: activityLabel === 'Starting…' || (liveWorking && session?.state === 'starting'),
      call: call ? ('words' in call ? call.words : translate(call.label, call.values)) : undefined,
      waitingOn: lastTurn?.ended || waitingStatus ? waitingOn : undefined,
      thinking: thinking && !lastTurn?.ended && !waitingStatus,
      goal: liveGoal?.status === 'active',
      paused: hostOffline ? undefined : lastTurnClock?.why,
      messageLast: messageLast(events),
    }
    const stepsKey =
      toolCalls === 'hidden' && lastTurn?.items.some((block) => !conversationBlocks([block], toolCalls).length)
        ? hiddenTurnKey(lastTurn.items[0], eventSequences)
        : undefined
    return () => (
      <TurnStatus
        callId={call?.id}
        onBackground={call?.movable ? transcript.onBackground : undefined}
        state={state}
        clock={turnClock}
        since={lastTurnClock?.since ?? null}
        worked={lastTurnClock?.worked}
        stepsKey={stepsKey}
        icon={call ? <WorkRowIcon icon={call.icon} className={TOOL_ICON_CLASS} /> : undefined}
        // The starting thread's view drew this line already; it stays rather than fading in again.
        enter={!openingShown}
      />
    )
  })()
  /** What stands under the turns. */
  const laterRows: TranscriptRow[] = [
    ...(heldSettings && session
      ? [
          {
            key: 'settings:held',
            render: () => (
              <PendingSettingsChange
                next={heldSettings}
                turn={model.held?.turn}
                previous={session.settings}
                onCancel={() => void act(() => invoke('agent.configure', view.sessionId, session.settings))}
                onApplyNow={() =>
                  void act(async () => setSession(await invoke('agent.configure', view.sessionId, heldSettings, 'now')))
                }
              />
            ),
          },
        ]
      : []),
    ...(pendingSettings &&
    !heldSettings &&
    session &&
    !busyAgent &&
    // Before the first message the conversation simply starts on it.
    events.some((event) => event.kind === 'user') &&
    !sameAgentSettings(pendingSettings, session.settings)
      ? [
          {
            key: 'settings:pending',
            render: () => (
              <PendingSettingsChange
                next={pendingSettings}
                previous={session.settings}
                applying={!!providerWait}
                onCancel={() => setPendingSettings(null)}
              />
            ),
          },
        ]
      : []),
    // A new thread whose first message the host holds still reads as started.
    ...(!hydrating && !events.some((event) => event.kind === 'user')
      ? openingQueue.map((message) => ({
          key: `queued-opening:${message.id}`,
          render: () => (
            <div className={TURN_CLASS}>
              <QueuedOpening message={message} />
            </div>
          ),
        }))
      : []),
    ...transcriptSubmissions.map((item, index) => {
      const openEnd = index === transcriptSubmissions.length - 1
      // Laid out as the turn it becomes, day separator included, so the host's copy lands in the same place instead of
      // pushing it down.
      const date = index === 0 ? nextTurnDate(turns, item.sentAt) : undefined
      return {
        key: sentRowKey(sentId(item)),
        openEnd,
        render: () => (
          <div className={TURN_CLASS} data-open-end={openEnd ? '' : undefined}>
            {date !== undefined && <TurnDate at={date} now={dateNow} />}
            <PendingSubmission
              submission={item}
              onRetry={() => retrySubmission(item.id)}
              editing={queuedEdit.edit?.id === item.id}
              onEdit={() =>
                queuedEdit.start({ id: item.id, text: item.payload.outgoing, attachments: item.attachments }, 'unsent')
              }
              onRemove={() => removeSubmission(item.id)}
              onSendWithout={() => sendWithoutFailed(item.id)}
              waiting={waitingRow(sentId(item))}
            />
          </div>
        ),
      }
    }),
    // With no turn drawn to end, a waiting steer has a row of its own.
    ...(pageTurns.length
      ? []
      : steerRows.map((row) => ({
          key: `${SENT_ROW}${row.key}`,
          render: () => <div className={TURN_CLASS}>{row.node}</div>,
        }))),
  ]
  const turnRows: TranscriptRow[] = [
    // The first message, until the host's copy is read: the agent's rows that arrive live before that read came after it.
    ...(openingShown
      ? [
          {
            key: openingShown.messageId ? sentRowKey(openingShown.messageId) : 'opening:',
            openEnd: !pageTurns.length && !laterRows.length,
            render: () => (
              <OpeningTurn
                text={openingShown.text}
                attachments={openingShown.attachments}
                sentAt={openingShown.sentAt}
                now={dateNow}
                openEnd={!pageTurns.length && !laterRows.length}
              />
            ),
          },
        ]
      : []),
    ...pageTurns.map((turn, ti) => ({
      key: turnKeys[ti]!,
      openEnd: ti === pageTurns.length - 1 && !laterRows.length && !turnFinished(turn, transcript),
      render: () => (
        <TranscriptTurn
          turn={turn}
          // A message just sent after a finished turn already starts the next one: until the host's copy arrives, the
          // thread turning busy must not read as this turn resuming.
          isLast={ti === pageTurns.length - 1 && !(transcriptSubmissions.length > 0 && turn.ended)}
          statusFollows={ti === pageTurns.length - 1 && !laterRows.length}
          dateSeparator={pageTurnDate(turnDates, hiddenTurns, ti)}
          dateNow={dateNow}
          reviews={turnReviews.get(turn.key)}
          completedGoals={completedGoals.get(turn.key)}
          steers={ti === pageTurns.length - 1 && steerRows.length ? steerRows : undefined}
          ctx={transcript}
        />
      ),
    })),
    ...laterRows,
  ]
  // While the history is still on its way the loading shape stands: the status line alone would be drawn before it.
  const statusRow = (line: () => React.ReactNode) => (openEnd: boolean) => (
    <div className={openEnd ? undefined : '-mb-6'}>{line()}</div>
  )
  const transcriptRows = withStatusRow(
    turnRows,
    turnStatus && !(hydrating && !turnRows.length) ? statusRow(turnStatus) : null,
    statusRow(() => <div className={WORKING_CLASS} aria-hidden />),
  )
  // A thread that waits for its host draws its message box first; its rows are built after that, in pieces the reader's
  // next key or click can come between. Rows held here come with the box: what the host answers meanwhile would
  // otherwise start them over, and the reader looks at an empty pane until then.
  const rowsDue = useDeferredValue(transcriptRows.length > 0, seeded)
  // With nothing of the chat to draw, the pane shows the chat's shape while it loads, why it failed, or that its host is
  // away; never an empty column.
  const loadState = conversationLoad({
    shown: transcriptRows.length > 0,
    loading: hydrating,
    connecting: hostConnecting,
    offline: hostOffline && !hostConnecting,
    error: !!loadError,
  })

  return (
    <CommandThread.Provider value={view.sessionId}>
      <MarkdownLinks.Provider value={linkedMarkdown}>
        <RunCommandProvider taskId={session?.taskId}>
          <div
            ref={root}
            className={`agent-view flex flex-col flex-1 min-h-0 min-w-0 relative${drop.dropping ? ' dropping' : ''}`}
            data-state={session?.state}
            data-chat-visible={visible || undefined}
            data-settling={settling || undefined}
            {...drop.area}
          >
            <DraftPersistence
              draft={draft}
              storageKey={draftKey.chat(view.sessionId)}
              host={host.id}
              drawn={drawnDraft}
            />
            {drop.dropping && <DropOverlay label={translate('Drop to add to the message')} />}
            {session?.parentId && <HelperBreadcrumb parentId={session.parentId} />}
            <AgentHeader
              summary={visible}
              history={history}
              goal={
                shownGoal && (
                  <GoalChip
                    goal={shownGoal}
                    open={goalOpen}
                    onOpenChange={setGoalOpen}
                    waitingOnThreads={goalWaitsOnThreads}
                    readOnly={viewOnly}
                    onControl={(action) => void act(() => invoke('agent.goal.control', view.sessionId, action))}
                  />
                )
              }
              plan={threadDoneAt ? null : plan}
              sessionId={view.sessionId}
              cost={threadCost}
              settings={session?.settings}
              pendingQuestionCount={pendingQuestions.length}
              showQuestions={showQuestions}
              onToggleQuestions={() => setShowQuestions((open) => !open)}
              asideMark={asideMarkNow}
              onOpenAside={() => aside.open()}
              readOnly={viewOnly}
              agentCount={tasks.length}
              agentsRunning={runningTasks.length}
              agentTasks={tasks}
              agentsLive={live}
              onOpenAgent={agentsTab.open}
              onOpenAgentInNewTab={agentsTab.openInNewTab}
              onStopAgent={runStopTask}
              onFind={() => openFind()}
              taskId={session?.taskId}
              canContinue={!!session && events.length > 0}
              onContinue={() => setConfirmContinue(true)}
              onContinueOnHost={setContinueHost}
              onMergeBack={threadFork.mergeTarget ? threadFork.openMerge : undefined}
              chat={inChat}
              latestRequest={
                events.findLast(
                  (event): event is Extract<typeof event, { kind: 'user' }> =>
                    event.kind === 'user' && !event.agentId && !event.from,
                )?.text
              }
            />
            <div className="agent-split relative flex flex-1 min-h-0 min-w-0">
              <div className="agent-main relative flex flex-col [flex:1_1_0] min-w-0 min-h-0">
                {mcpOpen && (
                  <McpStatusDialog
                    key={`${host.id}:${view.sessionId}:${session?.provider}`}
                    sessionId={view.sessionId}
                    onClose={() => setMcpOpen(false)}
                  />
                )}
                {editing && (
                  <EditFromHereDialog
                    edit={editing}
                    readOnly={viewOnly}
                    sessionId={view.sessionId}
                    live={live || busyAgent}
                    offlineHost={hostOffline ? hostName : undefined}
                    onCancel={() => setEditing(null)}
                    onRewound={editRewound}
                  />
                )}
                {finding && (
                  <TranscriptFind
                    ref={visible ? findInset : undefined}
                    // The title bar floats over the conversation.
                    className="top-[calc(var(--pane-bar-h,0px)+8px)]"
                    scroller={scroller}
                    source={findSource}
                    found={found}
                    loading={earlier.loading}
                    focusRequest={findRequest}
                    initialQuery={findQuery}
                    onSearch={setSearching}
                    onFound={setFound}
                    onClose={closeFind}
                  />
                )}

                {confirmContinue && (
                  <ContinueChatDialog
                    busy={continuing}
                    chat={inChat}
                    canUseWorktree={canUseWorktree}
                    onCancel={() => setConfirmContinue(false)}
                    onConfirm={(worktree) => void continueInNewChat(worktree)}
                  />
                )}
                {startFrom && (
                  <StartThreadDialog
                    chatId={session?.taskId ?? ''}
                    busy={startingThread}
                    error={startThreadError}
                    onCancel={() => setStartFrom(null)}
                    onStart={(projectId) => void startThreadFrom(projectId)}
                    onFork={
                      startFrom.seq === undefined
                        ? undefined
                        : () => {
                            const seq = startFrom.seq!
                            setStartFrom(null)
                            void threadFork.forkFromReply(seq)
                          }
                    }
                  />
                )}
                {threadFork.merging && threadFork.mergeTarget && (
                  <MergeBackDialog
                    sourceTitle={threadFork.mergeTarget.title}
                    ownCheckout={threadFork.ownCheckout}
                    busy={threadFork.merging === 'busy'}
                    error={threadFork.mergeError}
                    onCancel={threadFork.closeMerge}
                    onConfirm={(choice) => void threadFork.mergeBack(choice)}
                  />
                )}
                {continueHost && session && (
                  <ContinueOnHostDialog
                    taskId={session.taskId}
                    targetId={continueHost}
                    chat={inChat}
                    onClose={() => setContinueHost(null)}
                  />
                )}
                {showQuestions && pendingQuestions.length > 0 && (
                  <PendingQuestionsBar
                    questions={pendingQuestions}
                    states={questionStates}
                    scroller={scroller}
                    reach={reach}
                    onOpenQuestion={openQuestion}
                  />
                )}
                <ShowQuote.Provider value={showSentQuote}>
                  <ThreadAgents.Provider value={allTasks}>
                    <div className="transcript-frame relative flex-1 min-h-0 min-w-0 flex flex-col">
                      <div
                        className={`transcript relative flex size-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${hydrating && !turns.length && !openingShown ? 'chat-loading' : ''}`}
                      >
                        {rowsDue && transcriptRows.length > 0 ? (
                          <FindingText.Provider value={jumpNeedle}>
                            <FindScope found={found} work={earlier.work}>
                              <EventSequences.Provider value={steadySequences}>
                                <TranscriptShown.Provider value={visible}>
                                  <ShownRows.Provider value={shownRows}>
                                    <TranscriptList
                                      key={chatKey}
                                      rows={transcriptRows}
                                      header={
                                        moreTurns && (
                                          <div className="pb-2">
                                            <Button
                                              variant="ghost"
                                              size="sm"
                                              className="mx-auto flex text-muted-foreground"
                                              onClick={showEarlierTurns}
                                              disabled={readingEarlier}
                                            >
                                              {earlierLeft
                                                ? translate('Show earlier turns')
                                                : hiddenTurns === 1
                                                  ? translate('Show 1 earlier turn')
                                                  : translate('Show {0} earlier turns', { '0': hiddenTurns })}
                                            </Button>
                                          </div>
                                        )
                                      }
                                      initial={savedPosition}
                                      stick={stick}
                                      anchor={anchor}
                                      everything={reaching}
                                      pinned={foundRow ?? pinned}
                                      working={working}
                                      scrollToEnd={scrollToEnd}
                                      behind={seeded && !fresh && catchingUp}
                                      onViewport={attach}
                                      jumpSlot={scrollButtonSlot}
                                      conversation={chatKey}
                                      onEarlier={moreTurns ? showEarlierTurns : undefined}
                                      onFill={moreTurns ? fillTurns : undefined}
                                      filling={readingEarlier}
                                    />
                                  </ShownRows.Provider>
                                </TranscriptShown.Provider>
                              </EventSequences.Provider>
                            </FindScope>
                          </FindingText.Provider>
                        ) : (
                          <div className="flex min-h-0 flex-1 flex-col pb-(--composer-inset)">
                            <ConversationState
                              state={loadState}
                              error={loadError}
                              hostName={hostName}
                              onRetry={retryLoad}
                            />
                          </div>
                        )}
                        {jumping ? (
                          <ChatSyncStatus label={jumpLoadingText(translate)} />
                        ) : (
                          syncShown && <ChatSyncStatus label={translate('Catching up on messages…')} />
                        )}
                        {reconnectShown && speaksForHost && (
                          <ChatSyncStatus label={translate('Reconnecting to {host}…', { host: hostName })} />
                        )}
                      </div>
                      <SelectionActions
                        scroller={scroller}
                        readOnly={viewOnly}
                        chat={inChat}
                        onQuote={quoteIntoDraft}
                        onQuoteNew={quoteIntoNewChat}
                        onAside={(quote, from) => setOpenAside({ quote, from })}
                      />
                    </div>
                  </ThreadAgents.Provider>
                </ShowQuote.Provider>
                <div ref={composerInset} className={COMPOSER_DOCK_CLASS}>
                  <div
                    ref={setScrollButtonSlot}
                    data-scroll-to-latest-slot=""
                    className="@container/next pointer-events-none! relative mx-auto h-0 w-full max-w-(--chat-column-width)"
                  >
                    {session && !session.parentId && <NextWaitingPill taskId={session.taskId} />}
                  </div>
                  <ComposerStack>
                    <ComputerGrantDialog state={computerActivity} />
                    <ConfirmStopDialog
                      command={stopping ? stopping.command.name : null}
                      force={stopping?.force}
                      onCancel={() => setStopping(null)}
                      onConfirm={() => {
                        if (stopping?.command.kind === 'provider') runStopTask(stopping.command.task)
                        else if (stopping) void backgroundTerminals.stop(stopping.command.terminal, stopping.force)
                        setStopping(null)
                      }}
                    />
                    <span role="status" className="sr-only">
                      {submissions.some((item) => sendWaitsFor(item, submissions))
                        ? translate('Your message goes once its files are uploaded')
                        : null}
                    </span>
                    {/* A pane that already says why the conversation did not load is not repeated here. */}
                    {!session && sessionError && loadState !== 'error' && (
                      <div
                        role="status"
                        className="mx-auto mb-2 flex w-full max-w-(--chat-column-width) items-center gap-2 px-4 text-control text-muted-foreground"
                      >
                        <span className="min-w-0 flex-1">
                          {translate('You can’t send yet, because this conversation didn’t load: {error}', {
                            error: sessionError,
                          })}
                        </span>
                        <Button size="sm" variant="ghost" onClick={retryLoad}>
                          {translate('Retry')}
                        </Button>
                      </div>
                    )}
                    {thread && <ThreadStateWatch taskId={thread.id} states={states} visible={visible} />}
                    {/* An approval waits above the message box, where Enter, A and Esc answer it and typing redirects. */}
                    {pendingApprovals.length > 0 && (
                      <div className="mx-auto mb-2 flex w-full max-w-(--chat-column-width) flex-col gap-2 px-4">
                        {pendingApprovals.map((request) => (
                          <PermissionRequestCard
                            key={request.requestId}
                            event={request}
                            sessionId={view.sessionId}
                            pending
                            outcome={undefined}
                          />
                        ))}
                      </div>
                    )}
                    {(hostAway && speaksForHost) ||
                    folderNotice ||
                    recording ||
                    commands.length > 0 ||
                    threadServers.servers.length > 0 ||
                    browserActivity.tabs.length > 0 ||
                    !!computerActivity.session ||
                    !!computerActivity.device ||
                    queueTray.rows.length > 0 ||
                    trayPending.length > 0 ||
                    agentsChip ||
                    states.length > 0 ||
                    dockQuestions.length > 0 ? (
                      <ComposerTray className="chat-tray">
                        {dockQuestions.length > 0 && (
                          <QuestionDock
                            sessionId={view.sessionId}
                            taskId={session?.taskId}
                            requests={dockQuestions}
                            states={questionStates}
                            open={questionDockOpen}
                            onOpenChange={setQuestionDockOpen}
                            focus={questionFocus}
                            place={`thread:${chatKey}`}
                            shown={visible}
                          />
                        )}
                        {hostAway && speaksForHost && <HostWaitNote name={hostName} hostId={host.id} />}
                        {folderNotice}
                        {recording && session && (
                          <RecordingNote taskId={session.taskId} recording={recording} readOnly={viewOnly} />
                        )}
                        {thread && states.length > 0 && (
                          <ThreadStateStrip
                            task={thread}
                            states={states}
                            readOnly={viewOnly}
                            sessionId={view.sessionId}
                            limit={limitActions}
                            onContinue={() => {
                              stick.current = true
                              scrollToEnd.current?.()
                              return applyPendingSettings()
                            }}
                          />
                        )}
                        {/* One row of chips under the thread's own state. */}
                        <TrayStack>
                          {agentsChip && (
                            <AgentsSection
                              agents={tasks}
                              readOnly={viewOnly}
                              onOpen={(agentId) => agentsTab.open(agentId)}
                              onOpenNewTab={agentsTab.openInNewTab}
                              onOpenAll={() => agentsTab.open('*')}
                              onStop={runStopTask}
                            />
                          )}
                          {browserActivity.tabs.length > 0 && <BrowserActivity state={browserActivity} />}
                          {visible && browserActivity.taskId && <OpenAskedBrowser taskId={browserActivity.taskId} />}
                          <ComputerActivity state={computerActivity} />
                          {(threadServers.servers.length > 0 || commands.length > 0) && (
                            <RunningSection
                              servers={threadServers}
                              commands={commands}
                              stale={backgroundTerminals.stale}
                              error={backgroundTerminals.error}
                              readOnly={viewOnly}
                              onOpen={agentsTab.openCommand}
                              onStop={stopCommand}
                            />
                          )}
                          {(queueTray.rows.length > 0 || trayPending.length > 0) && (
                            <QueuedMessages
                              sessionId={view.sessionId}
                              queued={queueTray.rows}
                              leaving={queueTray.leaving}
                              onRemoved={(messageId) => {
                                queueTray.forget(messageId)
                                queuedEdit.drop(messageId)
                              }}
                              readOnly={viewOnly}
                              pending={trayPending}
                              waitingRow={waitingRow}
                              hostName={hostName}
                              hostOffline={hostOffline}
                              busyAgent={busyAgent}
                              paused={queuePaused}
                              stopped={queueStopped}
                              steers={queueSteers}
                              supportsSteering={supportsSteering}
                              configuring={configuring}
                              act={act}
                              onSend={sendQueued}
                              {...(sendableNow.length ? { onSendAll: sendAllQueued } : {})}
                              onEditPending={(item) => queuedEdit.start(item, 'outbox')}
                              editingId={queuedEdit.edit?.id ?? null}
                              onEdit={(message) =>
                                queuedEdit.start(message, message.mode === 'steer' ? 'steer' : 'queued')
                              }
                            />
                          )}
                        </TrayStack>
                      </ComposerTray>
                    ) : null}
                    {threadArchived && !viewOnly ? (
                      // An archived thread takes no messages; it is unarchived first, which is offered here.
                      <div className="mx-auto mb-3 flex w-full max-w-(--chat-column-width) items-center gap-3 rounded-(--radius-m) bg-card px-4 py-3 text-control shadow-[inset_0_0_0_1px_var(--line)]">
                        <Archive size={16} className="text-muted-foreground" />
                        <span className="flex-1 text-muted-foreground">{archivedByText(thread?.archivedBy)}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void act(() =>
                              ws.changeThread(
                                session!.taskId,
                                { status: 'idle' },
                                async () => {
                                  await invoke('tasks.archive', session!.taskId, false)
                                  offerRoutines([{ call: invoke, taskId: session!.taskId }])
                                },
                                `${session!.taskId}:archive`,
                              ),
                            )
                          }
                        >
                          {translate('Unarchive')}
                        </Button>
                      </div>
                    ) : (
                      <>
                        <DraftComposer
                          draft={draft}
                          attachments={attachments}
                          onAttachmentsChange={setAttachments}
                          attachmentsDraft={{ key: `files:${view.sessionId}`, host: host.id }}
                          stop={{
                            // Unreachable, the host can neither stop nor resume: a message to it can still be written.
                            active: live && busyAgent && !hostOffline,
                            onStop: () => {
                              setInterrupted(true)
                              void act(async () => {
                                try {
                                  await invoke('agent.interrupt', view.sessionId)
                                } catch (error) {
                                  // It was not stopped, so the turn does not say so.
                                  setInterrupted(false)
                                  throw error
                                }
                              })
                            },
                          }}
                          resume={{
                            ...limitResume(limitView),
                            active:
                              !busyAgent && !!session && !hostOffline && (stopped || limitResume(limitView).active),
                            onResume: () => {
                              if (limitResume(limitView).active) {
                                stick.current = true
                                limitRetry.tryNow()
                                return
                              }
                              stick.current = true
                              resume()
                            },
                          }}
                          nextMessages={nextMessages}
                          allowEmpty={
                            attached.length > 0 || terminalAttachments.length > 0 || elementAttachments.length > 0
                          }
                          chips={
                            <>
                              {queuedEdit.edit && (
                                <QueuedEditChip kind={queuedEdit.edit.kind} onCancel={queuedEdit.cancel} />
                              )}
                              {thread?.channel?.asks && !viewOnly && <OpenAnswerChip sessionId={view.sessionId} />}
                              {session && (
                                <ProviderRouteChip
                                  sessionId={view.sessionId}
                                  settings={pendingSettings ?? session.settings}
                                  limited={!!providerWait}
                                  readOnly={viewOnly}
                                  // At a limit the note above the message box holds Auto-resume; offered here too, it was
                                  // one choice in three places.
                                  autoResume={providerWait ? undefined : autoResume}
                                />
                              )}
                              {contentAttachments.map((attachment) => (
                                <InteractiveAttachmentChip
                                  key={`${attachment.id}:${attachment.version}`}
                                  attachment={attachment}
                                  onRemove={() =>
                                    setContentAttachments((current) => current.filter((item) => item !== attachment))
                                  }
                                />
                              ))}
                              {terminalAttachments.map((attachment) => (
                                <TerminalAttachmentChip
                                  key={attachment.id}
                                  attachment={attachment}
                                  onRemove={() =>
                                    setTerminalAttachments((current) => current.filter((item) => item !== attachment))
                                  }
                                />
                              ))}
                              {elementAttachments.map((attachment) => (
                                <ElementAttachmentChip
                                  key={attachment.id}
                                  element={attachment}
                                  onRemove={() =>
                                    setElementAttachments((current) => current.filter((item) => item !== attachment))
                                  }
                                />
                              ))}
                              {attached.length > 0 && (
                                <CommentsChip
                                  groups={attached}
                                  onRemove={() =>
                                    void act(async () => {
                                      for (const group of attached)
                                        await invoke('reviews.select', group.review.id, group.ids, false)
                                    })
                                  }
                                />
                              )}
                            </>
                          }
                          disabled={!session}
                          controls={
                            session && (
                              <AskerModels asks={!!thread?.channel?.asks}>
                                <AgentControls
                                  // A change the host still holds is the person's choice, so the picker keeps naming it.
                                  settings={pendingSettings ?? heldSettings ?? session.settings}
                                  current={session.settings}
                                  onChange={pickSettings}
                                  disabled={viewOnly}
                                  running={working}
                                  trailing={<ContextMeter context={context} />}
                                />
                              </AskerModels>
                            )
                          }
                          onShowQuote={showQuote}
                          history={viewOnly ? undefined : sentPrompts}
                          chat
                          helpers={composerHelpers}
                          onSubmit={(context, files) =>
                            queuedEdit.save(files) ? undefined : send(action, context, files)
                          }
                          onAlternateSubmit={
                            queuedEdit.edit
                              ? undefined
                              : busyAgent && supportsSteering && !hostOffline
                                ? (context, files) => send(opposite, context, files)
                                : undefined
                          }
                          alternateDisabled={!session}
                          alternateLabel={
                            busyAgent && supportsSteering && !hostOffline
                              ? opposite === 'queue'
                                ? 'Queue'
                                : 'Steer'
                              : undefined
                          }
                          onSendAndNext={
                            queuedEdit.edit
                              ? undefined
                              : sendThenNext(goToNextWaiting, (context: FileContext[], files: Attachment[]) =>
                                  send(action, context, files),
                                )
                          }
                          sendAndNextLabel="Send and go to next thread that needs you"
                          placeholder={
                            !session
                              ? translate('You can write once the conversation loads')
                              : hostAway
                                ? translate('Message · sends when {0} is back', { 0: hostName })
                                : limitView
                                  ? limitPlaceholder(limitView, autoResume.effective.value)
                                  : live || busyAgent
                                    ? translate('Reply to the agent')
                                    : translate('Message the agent')
                          }
                          submitLabel={
                            queuedEdit.edit
                              ? 'Save'
                              : hostAway || limitView
                                ? 'Queue'
                                : busyAgent
                                  ? action === 'queue'
                                    ? 'Queue'
                                    : 'Steer'
                                  : 'Send'
                          }
                          footer={
                            thread && session && !session.parentId && !viewOnly && <ThreadPlaceRow task={thread} />
                          }
                        />
                      </>
                    )}
                  </ComposerStack>
                </div>
              </div>
            </div>
          </div>
        </RunCommandProvider>
      </MarkdownLinks.Provider>
    </CommandThread.Provider>
  )
})
