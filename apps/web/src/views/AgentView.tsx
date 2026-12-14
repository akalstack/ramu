import { archivedByText } from '../work/archivedThreads'
import { useViewOnly } from '../composer/useViewOnly'
import { deliveryOutcome } from '@ramu/shared/chat/deliveryTimeline'
import { settlePendingDelivery, threadDeliverable, usePendingDelivery } from '../workspace/deliverThread'
import { DeliverFooter } from './agent/components/DeliverFooter'
import { LatestDelivery } from './agent/components/DeliveryCard'
import { useAsideMark } from './agent/hooks/useAsideMark'
import { nextMessagePoint } from '@ramu/shared/chat/nextMessage'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { McpStatusDialog } from './agent/components/McpStatusDialog'
import { ComputerActivity, ComputerGrantDialog, useComputerActivity } from '../chat/ComputerActivity'
import { BrowserActivity, OpenAskedBrowser, useBrowserActivity } from '../chat/BrowserActivity'
import { withQueueActions, type QueueAction } from '@ramu/shared/chat/queueActions'
import { RecordingNote } from '../chat/RecordingNote'
import { useRecording } from '../chat/useRecording'
import { useFollowLiveUse } from '../liveView/useFollowLiveUse'
import { backgroundCommands, type BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import { toolInputText } from '@ramu/shared/chat/toolLog'
import { BackgroundCommandsSection, useBackgroundTerminals } from '../chat/BackgroundCommands'
import { CommandThread } from '../chat/CommandOutput'
import { ThreadServersSection, useThreadServers } from '../chat/ThreadServers'
import { ConfirmStopDialog } from '../chat/ConfirmStopDialog'
import { helperActive, holdsTurn } from '@ramu/shared/chat/helperPresentation'
import { useDeferredRequests } from './agent/hooks/useDeferredRequests'
import { HelperBreadcrumb } from './HelperBreadcrumb'
import { NO_PROJECT } from '@ramu/shared/types'
import { focusComposer } from '../composer/ComposerInput'
import { quoteSource } from '@ramu/shared/chat/quoteSource'
import { revealFound, revealQuote } from '../lib/revealFound'
import { quoteRange } from '../lib/quoteRange'
import { ShowQuote } from '../chat/ChatReferences'
import { ThreadAgents } from './agent/lib/threadAgents'
import { Archive, CheckCircle2, RotateCcw } from '@/icons'
import { timeAgo } from '../Menu'
import { t as translate, useLanguage } from '../i18n'
import { Button } from '@/components/desktop-button'
import { reportedStop } from '@ramu/shared/chat/turnResult'
import { TranscriptList } from './agent/components/TranscriptList'
import { sendOnce } from '@ramu/shared/chat/messageIds'
import { SENT_ROW, savedAnchor, sentRowKey, turnRowKey, type TranscriptRow } from './agent/lib/transcriptRows'
import { useSentRows } from './agent/hooks/useSentRows'
import type { FileContext } from '@ramu/shared/types'
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useHandler, useSameFields } from '../lib/steadyProps'
import type { Attachment, AgentEvent } from '@ramu/shared/types'
import { agentActivityLabel, isTurnThinking, turnCalls, turnStartedAt } from '@ramu/shared/chat/agentActivity'
import { turnOutcome, workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { GoalLimitNote } from '../chat/GoalBar'
import { useReviewChanges, useReviewShortcut } from './agent/reviewChanges'
import { GoalStrip, useStripGoal } from '../chat/GoalStrip'
import { PermissionRequestCard } from './agent/components/PermissionRequestCard'
import { FollowUpsSection } from '../ramu/FollowUps'
import { waitsOnThreads } from '@ramu/shared/chat/goalHistory'
import { AgentControls } from '../chat/AgentControls'
import { useAppSettings } from '../settings/AppSettings'
import { reviewsByTurn } from '@ramu/shared/review/reviewGroups'
import { useReviews } from '../git/reviews'
import { FILE_DRAG_TYPE } from '../composer/ComposerSuggestions'
import { ChatFind } from '../chat/ChatFind'
import { FindingText } from '../chat/unfold'
import { EventSequences, useSteadySequences } from './agent/lib/openRows'
import { effectiveStatus, parseTaskMessage, parseTaskStop } from '@ramu/shared/chat/agentTasks'
import type { AgentTask } from '@ramu/shared/types'
import { ProviderRouteChip } from '../models/ProviderRoute'
import { limitPlaceholder, limitResume } from '../models/limitCopy'
import { ContextMeter, useContextUsage, useThreadCost } from '../settings/Usage'
import { CommentsChip } from '../git/ReviewChip'
import { commentSends, pendingComments } from '@ramu/shared/review/pendingComments'
import { errorText } from '../workspace/TaskPane'
import { useWorkspaceActions, useWorkspaceTask } from '../workspace/workspace'
import { QuestionDock } from '../chat/QuestionCard'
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
import { HostWaitNote, ProviderWaitNote } from '../models/ProviderWait'
import { ComposerTray } from '../composer/ComposerTray'
import { ComposerStack } from '../composer/ComposerStack'
import { TrayStack } from '../composer/TrayStack'
import { limitTrayView } from '@ramu/shared/chat/providerWait'
import { useAutoResume } from '../models/useAutoResume'
import { useLimitRetry } from '../models/useLimitRetry'

import { LIVE, RESUME_PROMPT } from './agent/constants'
import { savedChat, useChatPresentation } from './agent/hooks/useChatPresentation'
import { useAgentStream } from './agent/hooks/useAgentStream'
import { useTranscriptScroll } from './agent/hooks/useTranscriptScroll'
import { useTranscriptReach } from './agent/hooks/useTranscriptReach'
import { useChatFind } from './agent/hooks/useChatFind'
import { useTurnFolds } from './agent/hooks/useTurnFolds'
import { useSidePanels } from './agent/hooks/useSidePanels'
import { useTurnPaging } from './agent/hooks/useTurnPaging'
import { useContinueInNewChat } from './agent/hooks/useContinueInNewChat'
import { useThreadFork } from './agent/hooks/useThreadFork'
import { ContinueOnHostDialog } from './agent/components/ContinueOnHostDialog'
import { AgentsSection } from './agent/components/AgentsSection'
import { useModelChange } from './agent/hooks/useModelChange'
import { useJsonDraft } from '../composer/useJsonDraft'
import { sameAgentSettings } from '@ramu/shared/chat/settingsChanges'
import { useTranscriptModel } from './agent/hooks/useTranscriptModel'
import { nextTurnDate, openingLanded, pageTurnDate, turnDatesOf, turnSequences } from './agent/lib/derive'
import { outboxFullError, visibleText } from './agent/lib/messages'
import { withQuote } from '@ramu/shared/chat/asideDraft'
import { useThreadViewing } from './agent/lib/threadViewing'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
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
import type { AgentViewDesc, MessageEdit, TranscriptContext } from './agent/types'
import { AgentHeader } from './agent/components/AgentHeader'
import { ContinueChatDialog } from './agent/components/ContinueChatDialog'
import { NEW_CHAT } from '../workspace/workspaceModel'
import { notify } from '@/components/app-toaster'
import { MergeBackDialog } from './agent/components/MergeBackDialog'
import { StartThreadDialog } from './agent/components/StartThreadDialog'
import { firstSentenceTitle } from '@ramu/shared/chat/followUps'
import { isConversation } from '@ramu/shared/chat/conversations'

import { PendingQuestionsBar } from './agent/components/PendingQuestionsBar'
import { QueuedMessages } from './agent/components/QueuedMessages'
import { QueuedOpening } from './agent/components/QueuedOpening'
import { TranscriptTurn, TurnDate } from './agent/components/TranscriptTurn'
import { OpeningTurn } from './agent/components/StartingThread'
import { useQueueHandover } from './agent/hooks/useQueueHandover'
import { inQueueTray } from '@ramu/shared/chat/queueHandover'
import { inConversation } from '@ramu/shared/chat/steerRows'
import { usePendingSteers } from './agent/hooks/usePendingSteers'
import { PendingSteer } from './agent/components/PendingSteer'
import { COMPOSER_DOCK_CLASS } from './agent/styles'
import type { StartingThread } from '../workspace/startingThreads'
import { isLiveToolGroup } from './agent/lib/toolThinking'
import { useTranscriptArrival } from './agent/hooks/useTranscriptArrival'
import { ChatStatus, ChatSyncStatus } from '../chat/ChatMotion'
import { useToolCallDisplay } from '../chat/toolCallDisplay'
import { HostNotes } from '../chat/HostNotes'
import { holdStatus, holdWaitText } from '@ramu/shared/chat/threadStatus'
import { useDelayedStatus } from '../lib/useDelayedStatus'
import { conversationLoad } from '@ramu/shared/chat/conversationLoad'
import { ConversationState } from '../chat/ConversationState'
import { AsidePanel } from './agent/components/AsidePanel'
import { CommandPanel } from './agent/components/CommandPanel'
import { AgentTaskPanel } from './agent/components/AgentTaskPanel'
import { SelectionActions } from './agent/components/SelectionActions'
import { EditFromHereDialog } from './agent/components/EditFromHereDialog'
import { QueuedEditChip } from './agent/components/QueuedEditChip'
import { useQueuedEdit } from './agent/hooks/useQueuedEdit'
import { MESSAGE_ACTION_EVENT, type MessageActionDetail } from './agent/components/MessageQuoteActions'
import { PendingSettingsChange } from './agent/components/PendingSettingsChange'
import { PendingSubmission } from './agent/components/PendingSubmission'
import { sendThenNext, useNextWaiting } from '../needs-you/NextWaiting'
import {
  placeSubmissions,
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

/** Which side panel a background command opens; a command Ramu runs must not share an id with an agent. */
/** Device preference: whether a thread's goal strip shows its details. The key is the one the inspector used. */
const GOAL_OPEN_KEY = 'ramu:thread-inspector'

const panelId = (command: BackgroundCommand) => (command.kind === 'terminal' ? `terminal:${command.id}` : command.id)

/** What a command was given: the command itself and where it runs, or the call that started it. */
function commandInput(command: BackgroundCommand, events: AgentEvent[]): string {
  if (command.kind === 'terminal') return `${command.name}\n\n${translate('Folder')}: ${command.terminal.cwd}`
  const { toolUseId } = command.task
  const call = toolUseId
    ? events.find((event) => event.kind === 'tool-use' && event.toolUseId === toolUseId)
    : undefined
  return (call?.kind === 'tool-use' && toolInputText(call.input, true)) || command.name
}

/** A chat with an agent: its transcript, the message box and the side panels for sub-agents and asides. */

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
  // Every call of this chat goes to its own host.
  const { invoke } = host
  const viewOnly = useViewOnly()
  const { preferences } = useAppSettings()
  const { reviews } = useReviews()
  const {
    loadEarlierWork,
    session,
    setSession,
    events: sourceEvents,
    eventSequences,
    liveText,
    queued,
    queuePaused,
    hydrating,
    syncing,
    error,
    setError,
    loadError,
    retry: retryLoad,
  } = useAgentStream(view.sessionId, visible)
  useThreadViewing(host.id, view.sessionId, visible)
  // Something the person did here that failed is a notice, as every other failure is: it is read once and goes,
  // instead of a card above the message box that stayed until the next send or a trip to another thread.
  useEffect(() => {
    if (!error || !visible) return
    notifyError(error, translate('That didn’t work'))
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
      if (root.current?.checkVisibility()) setMcpOpen(true)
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
  /** What Send takes: the text as last drawn in the box, and what clears exactly that text from storage. */
  const takeDraft = () => drawnDraft.current!
  const events = useDeferredRequests(sourceEvents, draft.subscribe)
  /** The sent message being edited in place. The composer and its draft are left alone. */
  const [editing, setEditing] = useState<MessageEdit | null>(null)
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
  const configuring = submissions.some((item) => item.state === 'sending')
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
  const [dropping, setDropping] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const savedPosition = savedChat(view.sessionId, host.id)
  const chatKey = `${host.id}:${view.sessionId}`
  const sentRows = useSentRows(chatKey, submissions, echoes, eventSequences)
  const { scroller, attach, stick, anchor } = useTranscriptScroll({ root, chat: chatKey, saved: savedPosition })
  const scrollToEnd = useRef<(() => void) | null>(null)
  const { reach, everything: reaching, pinned } = useTranscriptReach(scroller)
  useChatPresentation({ sessionId: view.sessionId, session, events, draft: draft.get, attachments, stick, anchor })
  const { finding, findRequest, findQuery, findNeedle, setFindNeedle, openFind, closeFind } = useChatFind(root)
  // Find searches what is drawn, so the earlier work a long thread leaves on its host is read first, whenever it arrives.
  const searchesAll = finding && sourceEvents.some((event) => event.kind === 'earlier-work')
  useEffect(() => {
    if (searchesAll)
      void loadEarlierWork().catch(() =>
        setError(translate('Earlier steps could not be loaded, so Find may miss some.')),
      )
  }, [searchesAll, loadEarlierWork, setError])

  // Every row's lookups, read on from the last update: a reply streaming rebuilds only the newest turn.
  const model = useTranscriptModel(events)
  const { outcomes, resolutions, toolApprovals, questionStates, askedQuestions, interactive } = model
  const [showQuestions, setShowQuestions] = useState(false)
  // Questions float above the message box; the transcript row opens them.
  const [questionDockOpen, setQuestionDockOpen] = useState(true)
  const [questionFocus, setQuestionFocus] = useState<{ requestId: string; at: number } | null>(null)
  const openQuestion = (requestId: string) => setQuestionFocus({ requestId, at: Date.now() })
  const { results, blocks, goalNotes, latestAssistant, latestReport, requests } = model
  const { claim: claimArrival, fresh: freshArrival } = useTranscriptArrival(eventSequences, hydrating)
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
  const dockKey = dockQuestions.map((e) => e.requestId).join(',')
  const seenQuestions = useRef(new Set<string>())
  useEffect(() => {
    if (dockQuestions.some((e) => !seenQuestions.current.has(e.requestId))) setQuestionDockOpen(true)
    dockQuestions.forEach((e) => seenQuestions.current.add(e.requestId))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [dockKey] by design; the values it reads beyond these are current as of that run
  }, [dockKey])
  const { helpers: helperSelection, tasks: allTasks } = model
  const tasks = useMemo(() => allTasks.filter((task) => task.taskType !== 'local_bash'), [allTasks])
  const compacts = session?.provider === 'claude-code'
  const composerHelpers = useMemo(() => ({ compact: compacts }), [compacts])
  const { dock, openAgent, openAside, asides, panelOpen, setOpenAgent, setOpenAside, toggleAside } = useSidePanels({
    sessionId: view.sessionId,
    root,
    tasks,
  })
  const closePanel = useCallback(() => setOpenAgent(null), [setOpenAgent])
  const asideMarkNow = useAsideMark(host.id, view.sessionId, asides, openAside !== null)
  useEffect(() => {
    const openHelper = () => {
      try {
        const value = JSON.parse(sessionStorage.getItem('ramu.open-helper') ?? 'null')
        if (value?.parentId === view.sessionId && typeof value.agentId === 'string') {
          setOpenAgent(value.agentId)
          sessionStorage.removeItem('ramu.open-helper')
        }
      } catch {
        /* Ignore stale navigation. */
      }
    }
    openHelper()
    window.addEventListener('ramu:open-helper', openHelper)
    return () => window.removeEventListener('ramu:open-helper', openHelper)
  }, [view.sessionId, setOpenAgent])
  const goalEvent = model.goal
  const goal = goalEvent?.kind === 'goal' ? goalEvent.goal : null
  // Read from the live store, so unarchiving brings the composer back at once; only this thread changing redraws.
  const thread = useWorkspaceTask(host.id, session?.taskId ?? '')
  const threadArchived = thread?.status === 'archived'
  const threadDoneAt = thread?.doneAt ?? null
  // A done thread waits on no usage limit: it resumes only when the person reopens it or sends a message.
  const eventsWait = model.providerWait
  const providerWait = threadDoneAt ? null : eventsWait
  // A done thread's goal is paused with it; its bar shows again when the thread is reopened.
  const doneNote = !!threadDoneAt && !viewOnly && !threadArchived
  // A thread that waits on threads it started shows its follow-ups beside its goal.
  const liveGoal = goal && goal.status !== 'completed' && !threadDoneAt ? goal : null
  const followUps = thread?.followUps ?? []
  const followUpsDone = thread?.followUpsDone ?? []
  // The goal strip under the header: an open goal, or one that just completed, for a moment.
  const stripGoal = useStripGoal(goal, !!threadDoneAt)
  // Its details start folded and then stay as the person left them, on this device.
  const [goalOpen, setGoalOpen] = useState(() => localStorage.getItem(GOAL_OPEN_KEY) === 'open')
  const toggleGoal = useCallback(() => {
    setGoalOpen((current) => {
      localStorage.setItem(GOAL_OPEN_KEY, current ? 'closed' : 'open')
      return !current
    })
  }, [])
  useEffect(() => {
    if (!visible) return
    window.addEventListener('ramu:toggle-inspector', toggleGoal)
    return () => window.removeEventListener('ramu:toggle-inspector', toggleGoal)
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
  const trayAgents = runningTasks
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
  const backgroundTool = (toolUseId: string) =>
    void act(() => invoke('agent.backgroundTool', view.sessionId, toolUseId))
  const browserActivity = useBrowserActivity(session && !session.parentId ? session.taskId : undefined, visible)
  const backgroundTerminals = useBackgroundTerminals(session?.taskId)
  const providerCommands = allTasks.filter((task) => task.taskType === 'local_bash' && task.background)
  const commands = backgroundCommands(
    backgroundTerminals.running,
    providerCommands.filter((task) => effectiveStatus(task, live) === 'running'),
  )
  // The command open beside the chat, found among those that ended too, so it stays open with how it ended, even once
  // the host no longer lists it.
  const lastCommand = useRef<BackgroundCommand>(undefined)
  const openCommand =
    openAgent === null
      ? undefined
      : [
          ...backgroundCommands(backgroundTerminals.all, providerCommands),
          ...(lastCommand.current ? [lastCommand.current] : []),
        ].find((command) => panelId(command) === openAgent)
  lastCommand.current = openCommand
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
  const turnHold = thread?.hold && thread.hold.kind !== 'room' ? holdStatus(thread.hold) : null
  // Heavy commands waiting for room show what holds the lane and how long it has waited.
  const statusLabel = turnHold
    ? thread?.hold?.kind === 'command'
      ? holdWaitText(thread.hold, translate).compact
      : translate(turnHold.full, turnHold.values)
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
  const { hiddenTurns, pageTurns, showEarlierTurns } = useTurnPaging({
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
  })
  const statusGroup =
    working && !turns.at(-1)?.ended ? turns.at(-1)?.items.findLast((block) => block.kind === 'tools') : undefined
  const toolCalls = useToolCallDisplay()
  // A live tool group's headline already says which call the agent is running, so the status line under it says only
  // that the turn works and for how long. With tool calls hidden that group is not drawn, and the line names the call.
  const liveGroup =
    toolCalls === 'shown' && !!statusGroup && isLiveToolGroup(statusGroup, statusGroup, turns.at(-1)!.items)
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
  useEffect(() => {
    const timer = setInterval(() => setDateNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const turnDates = useMemo(() => turnDatesOf(turns), [turns])

  const busyAgent = working || session?.state === 'needs-input'
  // Deliver: the newest delivery card offers the controls, the end of the conversation offers Deliver itself, and a
  // Deliver just pressed shows there at once until the host's card takes its place.
  const pendingDelivery = usePendingDelivery(thread?.id)
  const latestDelivery = useMemo(() => {
    const last = events.findLast((event) => event.kind === 'delivery')
    if (last?.kind !== 'delivery') return null
    const entries = events.flatMap((event) =>
      event.kind === 'delivery' && event.deliveryId === last.deliveryId ? event.entries : [],
    )
    return { id: last.deliveryId, outcome: deliveryOutcome(entries) }
  }, [events])
  useEffect(() => {
    if (thread && pendingDelivery?.deliveryId && latestDelivery?.id === pendingDelivery.deliveryId)
      settlePendingDelivery(thread.id)
  }, [thread, pendingDelivery, latestDelivery])
  const deliverFooter =
    !!thread &&
    !viewOnly &&
    !session?.parentId &&
    (!!pendingDelivery ||
      (!busyAgent &&
        !thread.delivery &&
        threadDeliverable(thread) &&
        !['running', 'failed', 'blocked', 'returned', 'checks', 'proposed'].includes(latestDelivery?.outcome ?? '')))
  const filesChanged =
    reviews.find((review) => review.sessionId === view.sessionId && review.files.length > 0)?.files.length ?? null
  useEffect(() => {
    if (!thread) return
    // The header's delivery status brings its card into view.
    const show = (event: Event) => {
      if ((event as CustomEvent<{ taskId: string }>).detail?.taskId !== thread.id) return
      scrollToEnd.current?.()
      requestAnimationFrame(() =>
        [...document.querySelectorAll<HTMLElement>('[data-delivery-card]')]
          .at(-1)
          ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
      )
    }
    window.addEventListener('ramu:show-delivery', show)
    return () => window.removeEventListener('ramu:show-delivery', show)
  }, [thread])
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
  const { offline: hostOffline, connecting: hostConnecting, name: hostName } = useHostConnection()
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
  const steerRows = pendingSteers.rows.map((row) => ({
    key: row.key,
    node: (
      <PendingSteer
        message={row.item}
        rise={row.mine}
        {...(viewOnly || row.local
          ? {}
          : {
              onQueue: () => queueSteer(row.key, row.item.id),
              onCancel: () => {
                pendingSteers.forget(row.key)
                void act(() => invoke('agent.removeQueued', view.sessionId, row.item.id))
              },
            })}
      />
    ),
  }))
  const trayPending: OutboxItem[] = [
    ...queueing.map((item) => ({
      id: sentId(item),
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
  // ⌘Enter steers or queues against a busy agent; otherwise it sends, then opens the next thread that needs the person.
  const nextWaiting = useNextWaiting(session && !session.parentId ? session.taskId : null)
  const { pendingSettings, setPendingSettings, changeSettings } = useModelChange({
    sessionId: view.sessionId,
    setSession,
    // At a usage limit nothing is running, but a change is made to get unblocked: it applies at once, so the next try or
    // automatic resume uses it.
    applyNow: busyAgent || !!providerWait,
  })
  const context = useContextUsage(view.sessionId)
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
          prompt: `The person picked this reply in their chat with Ramu and started this thread to work on it:\n\n${startFrom.text}`,
        },
        session.settings,
      )
      setStartFrom(null)
      await ws.refresh()
      notify.add({
        title: translate('Thread started'),
        actionProps: { children: translate('Open thread'), onClick: () => ws.openTask(started.taskId) },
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
  /**
   * Leads a quote back to where it was said: that message scrolls into view and lights up for a moment. A quote in a
   * sent message (`from`) came from before it, and what other messages quote is not where it was said. It is looked for in every turn on the page, drawn for the search; a message in turns not on the page yet is
   * found with Find instead, which reaches further back.
   */
  const showQuote = (quote: string, from: Element | null = null) => {
    const holder = scroller.current?.contains(from) ? from?.closest<HTMLElement>('[data-block-index]') : null
    // Kept as its place: searching draws every turn, which can replace the element itself.
    const before = holder ? Number(holder.dataset.blockIndex) : Infinity
    return reach({
      everywhere: true,
      find: () => {
        const messages = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-block-index]') ?? [])]
          .filter((element) => Number(element.dataset.blockIndex) < before)
          .map((element) => {
            const quoted = [...element.querySelectorAll<HTMLElement>('[data-sent-quote]')]
            return { element, text: quoted.reduce((text, part) => text.replace(part.innerText, ''), element.innerText) }
          })
        return quoteSource(messages, quote)?.element ?? null
      },
      reveal: (element) => {
        const range = quoteRange(element, quote)
        if (range) revealQuote(range)
        else revealFound(element)
      },
      missing: () =>
        openFind(
          quote
            .split('\n')
            .map((line) => line.trim())
            .find(Boolean)
            ?.slice(0, 80),
        ),
    })
  }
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
    ws.newTask(project)
  }
  const quoteIntoNewChat = (text: string) => draftIntoNewChat(withQuote('', text))
  // Quote, Ask aside and Quote in new chat from a message's action row (MessageQuoteActions).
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
    queued: [...queued, ...pending, ...submissions.filter((item) => item.state === 'failed')],
    local: {
      outbox: {
        hold: (id, held) => outbox(host.id).hold(id, held),
        save: (id, text, files) => void outbox(host.id).edit(id, text, files),
      },
      unsent: { hold: () => {}, save: (id, text, files) => resendEdited(id, text, files) },
    },
    draft: draft.get,
    setDraft: draft.set,
    attachments,
    setAttachments,
    act,
    focus: (caret) => focusComposer(root.current, caret),
  })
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
  const send = (mode: 'queue' | 'steer' = action, context: FileContext[] = []) => {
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
      !attachments.length &&
      !attached.length &&
      !contentAttachments.length &&
      !terminalAttachments.length &&
      !elementAttachments.length
      ? askAside(side[1]!.trim())
      : sendToAgent(mode, context)
  }
  const sendToAgent = (mode: 'queue' | 'steer', context: FileContext[]) =>
    act(async () => {
      const { text: submitted, consume } = takeDraft()
      const submittedElements = elementAttachments
      const submittedFiles = [
        ...attachments,
        ...submittedElements.flatMap((item) =>
          item.image && !attachments.some((file) => file.id === item.image!.id) ? [item.image] : [],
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
      if (hostOffline) {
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
        afterEvent: sourceEvents.length,
        queuedIds: queued.map((message) => message.id),
        sentAt: Date.now(),
        state: 'sending',
        payload: {
          outgoing,
          mode,
          context,
          reviews: attached.map((group) => ({ reviewId: group.review.id, ids: group.ids })),
        },
      }
      // Kept before the draft is cleared, so there is always a copy.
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
      await Promise.allSettled(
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
      deliver(item.id)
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
  }, [])
  /** Sends go out one at a time in the order they were written; one held behind a failed send waits with it. */
  const deliver = (id: string) => {
    const finish = (end: SendResult) => {
      settleUnsent(draftStore(host.id), view.sessionId, id, end)
      updateSubmission(id, end)
      return end
    }
    const run = async (): Promise<SendResult> => {
      const list = submissionsRef.current
      const index = list.findIndex((entry) => entry.id === id)
      const item = list[index]
      if (!item || item.state !== 'sending') return { state: item?.state ?? 'sent', error: item?.error }
      if (list.slice(0, index).some((entry) => entry.state === 'failed'))
        return finish({ state: 'failed', error: translate('The message before it was not sent.') })
      const payload: SubmissionPayload = item.payload
      const files = item.attachments.map((file) => file.id)
      // An edit sends new words, so they go under a new id, which also keys the operation.
      const key = sentId(item)
      try {
        await applySettingsRef.current()
        // Each step has its own operation key: a host that took it before the reply was lost answers Retry with that
        // first result instead of taking it again.
        if (payload.reviews.length) {
          // Review comments go out with this message, as one request to the agent.
          for (const [at, send] of commentSends(payload.reviews, payload.outgoing, files, payload.context).entries()) {
            const args = [send.reviewId, send.ids, send.note, send.attachments, send.context] as const
            const older = () => bridge.invokeOnce(`${key}-review-${at}`, host.id, 'reviews.sendComments', ...args)
            // The first of them is the message shown here, so it takes its id.
            await (at
              ? older()
              : sendOnce(() => bridge.invokeOnce(key, host.id, 'reviews.sendCommentsOnce', key, ...args), older))
          }
        } else
          await sendOnce<unknown>(
            () =>
              bridge.invokeOnce(
                key,
                host.id,
                'agent.submitOnce',
                view.sessionId,
                key,
                payload.outgoing,
                payload.mode,
                files,
                payload.context,
              ),
            () =>
              bridge.invokeOnce(
                `${key}-older`,
                host.id,
                'agent.submit',
                view.sessionId,
                payload.outgoing,
                payload.mode,
                files,
                payload.context,
              ),
          )
        return finish({ state: 'sent', error: undefined })
      } catch (error) {
        return finish({ state: 'failed', error: errorText(error) })
      }
    }
    sending.current = trackSend(id, sending.current.then(run, run))
  }
  const retrySubmission = (id: string) => {
    if (viewOnly) return
    updateSubmission(id, {
      state: 'sending',
      error: undefined,
      afterEvent: sourceEvents.length,
      queuedIds: queued.map((message) => message.id),
    })
    deliver(id)
  }
  const removeSubmission = (id: string) => {
    submissionsRef.current = submissionsRef.current.filter((item) => item.id !== id)
    setSubmissions(submissionsRef.current)
  }
  /**
   * A failed send changed where it is and sent again in its place. It goes under a key of its own, so a host that took
   * the old words still takes the new ones.
   */
  const resendEdited = (id: string, outgoing: string, files: Attachment[]) => {
    const item = submissionsRef.current.find((entry) => entry.id === id)
    if (!item || item.state !== 'failed' || viewOnly) return
    updateSubmission(id, {
      text: visibleText(outgoing),
      attachments: files,
      key: crypto.randomUUID(),
      payload: { ...item.payload, outgoing },
    })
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
  const onOpenQuestion = useHandler(openQuestion)
  const onReviewAccess = useHandler(() => setMcpOpen(true))
  const onEditMessage = useHandler(editMessage)
  const onRetry = useHandler(() => {
    stick.current = true
    resume()
  })
  const waitingOn = useMemo(() => {
    const list = allTasks
      .filter(holdsTurn)
      .map((task) => ({ name: task.name, isCommand: task.taskType === 'local_bash' }))
    return list.length ? list : undefined
  }, [allTasks])
  const liveTurnStart = thread?.turnStartedAt ?? turnStartedAt(events)
  const activeCalls = useMemo(() => turnCalls(events), [events])
  const thinking = useMemo(() => isTurnThinking(events), [events])
  const transcript: TranscriptContext = useSameFields<TranscriptContext>({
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
    goalActive: liveGoal?.status === 'active',
    turnStartedAt: liveTurnStart,
    helpersWorking: !!waitingOn?.length,
    waitingOn,
    latestAssistant,
    latestReport,
    hasSourceSeq: !!view.sourceSeq,
    eventSequences,
    onBackground: session?.provider === 'claude-code' && live ? onBackground : undefined,
    onForgetApproval: viewOnly ? undefined : onForgetApproval,
    claimArrival,
    freshArrival,
    onOpenAgent: setOpenAgent,
    onStopTask,
    onOpenQuestion,
    onReviewAccess,
    // While a usage limit holds the thread, the tray above the composer owns trying again; a second button here would race it.
    onRetry: viewOnly || providerWait || hostOffline ? undefined : onRetry,
    readOnly: viewOnly,
    onEditMessage: viewOnly ? undefined : onEditMessage,
    canFork: !viewOnly && !hostOffline && !!session && !session.parentId,
    chat: inChat,
  })
  useTurnFolds(chatKey, turns, transcript, eventSequences)

  // Each row draws itself when the list puts it on the page; the list keeps only the rows near the view there.
  const namedTurns = new Set<string>()
  const turnKeys = pageTurns.map((turn) => {
    const name = turnRowKey(turn, eventSequences)
    const key = sentRows.get(name) ?? name
    const unique = namedTurns.has(key) ? `${key}:${turn.key}` : key
    namedTurns.add(unique)
    return unique
  })
  const transcriptRows: TranscriptRow[] = [
    // The first message, until the host's copy is read: the agent's rows that arrive live before that read came after it.
    ...(openingShown
      ? [
          {
            key: openingShown.messageId ? sentRowKey(openingShown.messageId) : 'opening:',
            render: () => (
              <OpeningTurn
                text={openingShown.text}
                attachments={openingShown.attachments}
                sentAt={openingShown.sentAt}
                now={dateNow}
              />
            ),
          },
        ]
      : []),
    ...pageTurns.map((turn, ti) => ({
      key: turnKeys[ti]!,
      render: () => (
        <TranscriptTurn
          turn={turn}
          // A message just sent after a finished turn already starts the next one: until the host's copy arrives, the
          // thread turning busy must not read as this turn resuming.
          isLast={ti === pageTurns.length - 1 && !(transcriptSubmissions.length > 0 && turn.ended)}
          dateSeparator={pageTurnDate(turnDates, hiddenTurns, ti)}
          dateNow={dateNow}
          reviews={turnReviews.get(turn.key)}
          completedGoals={completedGoals.get(turn.key)}
          steers={ti === pageTurns.length - 1 && steerRows.length ? steerRows : undefined}
          ctx={transcript}
        />
      ),
    })),
    ...(heldSettings && session
      ? [
          {
            key: 'settings:held',
            render: () => (
              <PendingSettingsChange
                next={heldSettings}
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
    !sameAgentSettings(pendingSettings, session.settings)
      ? [
          {
            key: 'settings:pending',
            render: () => (
              <PendingSettingsChange
                next={pendingSettings}
                previous={session.settings}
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
          render: () => <QueuedOpening message={message} />,
        }))
      : []),
    ...transcriptSubmissions.map((item, index) => {
      // Laid out as the turn it becomes, day separator included, so the host's copy lands in the same place instead of
      // pushing it down.
      const date = index === 0 ? nextTurnDate(turns, item.sentAt) : undefined
      return {
        key: sentRowKey(sentId(item)),
        render: () => (
          <div className="turn flex flex-col gap-3.5 min-w-0">
            {date !== undefined && <TurnDate at={date} now={dateNow} />}
            <PendingSubmission
              submission={item}
              onRetry={() => retrySubmission(item.id)}
              editing={queuedEdit.edit?.id === item.id}
              onEdit={() =>
                queuedEdit.start({ id: item.id, text: item.payload.outgoing, attachments: item.attachments }, 'unsent')
              }
              onRemove={() => removeSubmission(item.id)}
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
          render: () => <div className="turn flex flex-col gap-3.5 min-w-0">{row.node}</div>,
        }))),
    ...(deliverFooter && thread
      ? [
          {
            key: 'deliver:',
            render: () => <DeliverFooter task={thread} pending={pendingDelivery} filesChanged={filesChanged} />,
          },
        ]
      : []),
    // While the host is unreachable its last word may be old; the note above the message box says it is offline.
    // Also show when awaited background commands or sub-agents hold the turn after the main agent went idle.
    ...(() => {
      const waitingStatus =
        !statusLabel &&
        !stopped &&
        session?.state !== 'failed' &&
        session?.state !== 'needs-input' &&
        !!waitingOn?.length
      // One slot from Send to the end of the turn: it stays below a live tool group rather than giving way to it, and
      // after the result it stays until the agent stops working, so it leaves in the same frame the finished turn folds.
      // Either way it never leaves the end and comes back, which moved everything above it.
      if (!(((statusLabel && (!afterResult || stayedBusy || working)) || waitingStatus) && !hostOffline)) return []
      const lastTurn = turns.at(-1)
      const lastTurnHasWork = !!lastTurn?.items.some(
        (block) => block.kind === 'tools' || block.event.kind === 'thinking' || block.event.kind === 'earlier-work',
      )
      const lastTurnFinished = !!lastTurn && (lastTurn.ended || (!working && session?.state !== 'needs-input'))
      const lastTurnOutcome = lastTurn
        ? turnOutcome({
            resultFailed: lastTurn.ended && !!lastTurn.failed,
            resultInterrupted: lastTurn.ended && !!lastTurn.interrupted,
            endedFailed: !lastTurn.ended && !!lastTurn.failed,
            endedStopped: !lastTurn.ended && !!lastTurn.interrupted,
            isLast: true,
            threadStopped: stopped,
            threadFailed: session?.state === 'failed',
          })
        : 'worked'
      const topCounts =
        toolCalls !== 'hidden' &&
        !!lastTurn &&
        ((!lastTurnFinished && working && session?.state !== 'needs-input') ||
          (lastTurnFinished &&
            lastTurnOutcome === 'worked' &&
            session?.state !== 'needs-input' &&
            (working || !!waitingOn?.length) &&
            lastTurnHasWork))
      const liveWorking = !turnHold && !compacting && !openingShown && (activityLabel === 'Working' || waitingStatus)
      const statusCalls = waitingStatus || liveGroup ? [] : activeCalls
      const statusWaiting = lastTurn?.ended || waitingStatus ? waitingOn : undefined
      const statusThinking = thinking && !lastTurn?.ended && !waitingStatus
      const liveLabel = liveWorking
        ? workingHeadline(statusCalls, translate, {
            goal: liveGoal?.status === 'active',
            starting: session?.state === 'starting',
            thinking: statusThinking,
            waitingOn: statusWaiting,
          })
        : (statusLabel ?? '')
      return [
        {
          key: 'status:',
          render: () => (
            <ChatStatus
              label={liveLabel}
              compacting={compacting}
              // A running turn counts at its own top; this line then only says what the agent is doing. With tool
              // calls hidden (or when no top summary counts) this line counts instead.
              since={liveWorking && !topCounts ? liveTurnStart : null}
              calls={statusCalls}
              goal={liveGoal?.status === 'active'}
              starting={session?.state === 'starting'}
              thinking={statusThinking}
              waitingOn={statusWaiting}
              // The starting thread's view drew this line already; it stays rather than fading in again.
              enter={!openingShown}
            />
          ),
        },
      ]
    })(),
  ]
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
      <LatestDelivery.Provider value={latestDelivery?.id ?? null}>
        <RunCommandProvider taskId={session?.taskId}>
          <div
            ref={root}
            className={`agent-view flex flex-col flex-1 min-h-0 min-w-0 relative${dropping ? ' dropping' : ''}`}
            data-state={session?.state}
            data-chat-visible={visible || undefined}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(FILE_DRAG_TYPE) || event.dataTransfer.types.includes('Files')) {
                event.preventDefault()
                setDropping(true)
              }
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false)
            }}
            onDrop={(event) => {
              setDropping(false)
              // A drop on the message box is already handled by the box itself.
              if ((event.target as Element).closest?.('.composer')) return
              const dragged = event.dataTransfer.getData(FILE_DRAG_TYPE),
                files = [...event.dataTransfer.files]
              if (!dragged && !files.length) return
              event.preventDefault()
              window.dispatchEvent(
                new CustomEvent('ramu:chat-drop', { detail: { root: event.currentTarget, dragged, files } }),
              )
            }}
          >
            <DraftPersistence
              draft={draft}
              storageKey={draftKey.chat(view.sessionId)}
              host={host.id}
              drawn={drawnDraft}
            />
            {dropping && <DropOverlay label={translate('Drop to add to the message')} />}
            {session?.parentId && <HelperBreadcrumb parentId={session.parentId} />}
            <AgentHeader
              history={history}
              sessionId={view.sessionId}
              cost={threadCost}
              pendingQuestionCount={pendingQuestions.length}
              showQuestions={showQuestions}
              onToggleQuestions={() => setShowQuestions((open) => !open)}
              asideOpen={openAside !== null}
              asideMark={asideMarkNow}
              onToggleAside={toggleAside}
              readOnly={viewOnly}
              agentCount={tasks.length}
              agentsRunning={runningTasks.length}
              agentsOpen={openAgent === '*' || tasks.some((task) => task.agentId === openAgent)}
              onToggleAgents={() => setOpenAgent((current) => (current === '*' ? null : '*'))}
              onFind={() => openFind()}
              taskId={session?.taskId}
              canContinue={!!session && events.length > 0}
              continuing={continuing}
              onContinue={() => setConfirmContinue(true)}
              onContinueOnHost={setContinueHost}
              mergeTarget={threadFork.mergeTarget?.title}
              onMergeBack={threadFork.openMerge}
              forking={threadFork.forking}
              chat={inChat}
              latestRequest={
                events.findLast(
                  (event): event is Extract<typeof event, { kind: 'user' }> =>
                    event.kind === 'user' && !event.agentId && !event.from,
                )?.text
              }
            />
            {stripGoal && (
              <GoalStrip
                goal={stripGoal}
                open={goalOpen}
                onToggle={toggleGoal}
                waitingOnThreads={goalWaitsOnThreads}
                readOnly={viewOnly}
                onControl={(action) => void act(() => invoke('agent.goal.control', view.sessionId, action))}
                onVerify={(command) => void act(() => invoke('agent.goal.verify', view.sessionId, command))}
                onLimit={(limit) => void act(() => invoke('agent.goal.limit', view.sessionId, limit))}
                onQuickCheck={(on) => void act(() => invoke('agent.goal.quick', view.sessionId, on))}
              />
            )}
            <div className="agent-split [&_>_.agent-panel]:relative [&_>_.agent-panel]:inset-auto [&_>_.agent-panel]:flex-none [&_>_.agent-panel]:w-[min(440px,_45%)] [&_>_.agent-panel]:h-auto [&_>_.agent-panel]:[box-shadow:none] [&_>_.agent-panel]:[animation:none] [&_>_.agent-panel]:[border-left:var(--pane-border-width)_solid_var(--pane-border-color)] relative flex flex-1 min-h-0 min-w-0 [container:agent-split_/_inline-size]">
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
                  <ChatFind
                    root={scroller}
                    focusRequest={findRequest}
                    initialQuery={findQuery}
                    onQuery={setFindNeedle}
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
                    <div className="transcript-frame [&_>_.agent-panel]:relative [&_>_.agent-panel]:inset-auto [&_>_.agent-panel]:flex-none [&_>_.agent-panel]:w-[min(440px,_45%)] [&_>_.agent-panel]:h-auto [&_>_.agent-panel]:[box-shadow:none] [&_>_.agent-panel]:[animation:none] [&_>_.agent-panel]:[border-left:var(--pane-border-width)_solid_var(--pane-border-color)] relative flex-1 min-h-0 min-w-0 flex [container:transcript-frame_/_inline-size] flex-col">
                      <div
                        className={`transcript relative flex size-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${hydrating && !turns.length && !openingShown ? 'chat-loading' : ''}`}
                      >
                        {transcriptRows.length > 0 ? (
                          <FindingText.Provider value={findNeedle}>
                            <EventSequences.Provider value={steadySequences}>
                              <TranscriptList
                                key={chatKey}
                                rows={transcriptRows}
                                header={
                                  hiddenTurns > 0 && (
                                    <div className="pb-2">
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="mx-auto flex text-muted-foreground"
                                        onClick={showEarlierTurns}
                                      >
                                        {hiddenTurns === 1
                                          ? translate('Show 1 earlier turn')
                                          : translate('Show {0} earlier turns', { '0': hiddenTurns })}
                                      </Button>
                                    </div>
                                  )
                                }
                                initial={
                                  savedPosition && {
                                    ...savedPosition,
                                    anchor: savedAnchor(transcriptRows, savedPosition.anchor, sentRows),
                                  }
                                }
                                stick={stick}
                                anchor={anchor}
                                everything={finding || reaching}
                                pinned={pinned}
                                working={working}
                                scrollToEnd={scrollToEnd}
                                onViewport={attach}
                                conversation={chatKey}
                                onEarlier={hiddenTurns > 0 ? showEarlierTurns : undefined}
                              />
                            </EventSequences.Provider>
                          </FindingText.Provider>
                        ) : (
                          <ConversationState
                            state={loadState}
                            error={loadError}
                            hostName={hostName}
                            onRetry={retryLoad}
                          />
                        )}
                        {syncShown && <ChatSyncStatus label={translate('Catching up on messages…')} />}
                        {reconnectShown && (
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
                <div className={COMPOSER_DOCK_CLASS}>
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
                    {!doneNote && <HostNotes task={thread} readOnly={viewOnly} />}
                    {/* Above the tray, which sits on the message box: between the two it was drawn over. */}
                    {doneNote && (
                      // A done thread holds automatic turns; sending a message or Reopen continues it.
                      <div className="mx-auto mb-2 flex w-full max-w-(--chat-column-width) items-center gap-2 px-4 text-control text-muted-foreground">
                        <CheckCircle2 size={14} className="flex-none text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">
                          {inChat ? translate('This chat is done.') : translate('This thread is done.')}{' '}
                          <span className="text-muted-foreground">{timeAgo(threadDoneAt)}</span>
                          {queued.length > 0 && (
                            <>
                              {' · '}
                              {translate('{count} queued messages held', { count: queued.length })}
                            </>
                          )}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void act(() =>
                              ws.changeThread(
                                session!.taskId,
                                { doneAt: null },
                                () => invoke('tasks.done', session!.taskId, false),
                                `${session!.taskId}:done`,
                              ),
                            )
                          }
                        >
                          <RotateCcw size={14} /> {translate('Reopen')}
                        </Button>
                      </div>
                    )}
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
                    {hostOffline ||
                    recording ||
                    commands.length > 0 ||
                    threadServers.servers.length > 0 ||
                    browserActivity.tabs.length > 0 ||
                    !!computerActivity.session ||
                    !!computerActivity.device ||
                    providerWait ||
                    liveGoal ||
                    followUps.length > 0 ||
                    followUpsDone.length > 0 ||
                    queueTray.rows.length > 0 ||
                    trayPending.length > 0 ||
                    (!!session && trayAgents.length > 0) ||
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
                          />
                        )}
                        {hostOffline && <HostWaitNote name={hostName} hostId={host.id} />}
                        {recording && session && (
                          <RecordingNote taskId={session.taskId} recording={recording} readOnly={viewOnly} />
                        )}
                        {providerWait && (
                          <ProviderWaitNote retry={limitRetry} autoResume={autoResume} readOnly={viewOnly} />
                        )}
                        {liveGoal && (
                          <GoalLimitNote
                            goal={liveGoal}
                            readOnly={viewOnly}
                            onResume={() => {
                              void act(() => invoke('agent.goal.control', view.sessionId, 'resume'))
                            }}
                            onLimit={(limit) => {
                              void act(() => invoke('agent.goal.limit', view.sessionId, limit))
                            }}
                          />
                        )}
                        {/* Live work and the queue are chips in one row; what needs the person stays a full row above. The goal
                        leads: it lasts the whole thread, so it keeps its place while servers and terminals come and go. */}
                        <TrayStack>
                          {(followUps.length > 0 || followUpsDone.length > 0) && (
                            <FollowUpsSection followUps={followUps} done={followUpsDone} readOnly={viewOnly} />
                          )}
                          {session && trayAgents.length > 0 && (
                            <AgentsSection
                              agents={tasks}
                              readOnly={viewOnly}
                              onOpen={(agentId) => setOpenAgent(agentId)}
                              onOpenAll={helperSelection.selected.length > 0 ? () => setOpenAgent('*') : undefined}
                              onStop={runStopTask}
                            />
                          )}
                          {browserActivity.tabs.length > 0 && <BrowserActivity state={browserActivity} />}
                          {visible && browserActivity.taskId && <OpenAskedBrowser taskId={browserActivity.taskId} />}
                          <ComputerActivity state={computerActivity} />
                          {threadServers.servers.length > 0 && <ThreadServersSection state={threadServers} />}
                          {commands.length > 0 && (
                            <BackgroundCommandsSection
                              commands={commands}
                              stale={backgroundTerminals.stale}
                              error={backgroundTerminals.error}
                              readOnly={viewOnly}
                              onOpen={(command) => setOpenAgent(panelId(command))}
                              onStop={stopCommand}
                            />
                          )}
                          {(queueTray.rows.length > 0 || trayPending.length > 0) && (
                            <QueuedMessages
                              sessionId={view.sessionId}
                              queued={queueTray.rows}
                              leaving={queueTray.leaving}
                              onRemoved={queueTray.forget}
                              readOnly={viewOnly}
                              pending={trayPending}
                              paused={queuePaused}
                              hostName={hostName}
                              hostOffline={hostOffline}
                              busyAgent={busyAgent}
                              supportsSteering={supportsSteering}
                              configuring={configuring}
                              act={act}
                              onSend={sendQueued}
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
                        <span className="flex-1 text-muted-foreground">
                          {archivedByText(thread?.archivedBy, (taskId) => ws.task(taskId)?.title)}
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void act(() =>
                              ws.changeThread(
                                session!.taskId,
                                { status: 'idle' },
                                () => invoke('tasks.archive', session!.taskId, false),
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
                              {session && (
                                <ProviderRouteChip
                                  sessionId={view.sessionId}
                                  settings={pendingSettings ?? session.settings}
                                  limited={!!providerWait}
                                  readOnly={viewOnly}
                                  // At a limit the note above the message box holds Auto-resume; offered here too, it was
                                  // one choice in three places.
                                  autoResume={providerWait ? undefined : autoResume}
                                  onSession={setSession}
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
                              <AgentControls
                                settings={pendingSettings ?? session.settings}
                                current={session.settings}
                                onChange={changeSettings}
                                disabled={viewOnly}
                                running={working}
                                trailing={<ContextMeter context={context} />}
                              />
                            )
                          }
                          onShowQuote={showQuote}
                          history={viewOnly ? undefined : sentPrompts}
                          chat
                          helpers={composerHelpers}
                          onSubmit={(context) => (queuedEdit.save() ? undefined : send(action, context))}
                          onAlternateSubmit={
                            queuedEdit.edit
                              ? undefined
                              : busyAgent && supportsSteering && !hostOffline
                                ? (context) => send(opposite, context)
                                : sendThenNext(nextWaiting.go, (context: FileContext[]) => send(action, context))
                          }
                          alternateDisabled={!session}
                          alternateLabel={
                            busyAgent && supportsSteering && !hostOffline
                              ? opposite === 'queue'
                                ? 'Queue'
                                : 'Steer'
                              : 'Send and open the next waiting thread'
                          }
                          placeholder={
                            !session && loadState === 'loading'
                              ? translate('You can write once the conversation loads')
                              : hostOffline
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
                              : hostOffline || limitView
                                ? 'Queue'
                                : busyAgent
                                  ? action === 'queue'
                                    ? 'Queue'
                                    : 'Steer'
                                  : 'Send'
                          }
                        />
                      </>
                    )}
                  </ComposerStack>
                </div>
              </div>
              <div
                ref={dock}
                className={`agent-dock [&.open]:w-[min(440px,_45cqw)] [&_>_.agent-panel]:relative [&_>_.agent-panel]:inset-auto [&_>_.agent-panel]:w-[min(440px,_45cqw)] [&_>_.agent-panel]:h-full [&_>_.agent-panel]:[box-shadow:none] [&_>_.agent-panel]:[animation:none] [&_>_.agent-panel]:[border-left:var(--pane-border-width)_solid_var(--pane-border-color)] flex-none w-0 min-h-0 overflow-hidden ${panelOpen ? ' open' : ''}`}
                inert={!panelOpen}
                aria-hidden={!panelOpen}
              >
                {openAside && (
                  <AsidePanel
                    sessionId={view.sessionId}
                    asides={asides}
                    readOnly={viewOnly}
                    open={openAside}
                    chat={inChat}
                    taskId={session?.taskId}
                    settings={pendingSettings ?? session?.settings}
                    onClose={() => setOpenAside(null)}
                    onQuote={quoteIntoDraft}
                    onPromote={draftIntoNewChat}
                  />
                )}
                {openCommand && (
                  <CommandPanel
                    key={openAgent}
                    command={openCommand}
                    input={commandInput(openCommand, events)}
                    stale={backgroundTerminals.stale}
                    error={backgroundTerminals.error}
                    readOnly={viewOnly}
                    onStop={stopCommand}
                    onOpenTerminal={
                      openCommand.kind === 'terminal' ? () => backgroundTerminals.open(openCommand.terminal) : undefined
                    }
                    onClose={closePanel}
                  />
                )}
                {openAgent && !openCommand && (
                  <AgentTaskPanel
                    tasks={tasks}
                    openId={openAgent}
                    events={events}
                    results={results}
                    cwd={session?.cwd ?? ''}
                    live={live}
                    taskId={session?.taskId}
                    onSelect={setOpenAgent}
                    onClose={closePanel}
                    onStop={runStopTask}
                    readOnly={viewOnly}
                    sessionId={view.sessionId}
                    onMessage={(task, text) =>
                      act(() => invoke('agent.messageTask', view.sessionId, task.agentId, text), true)
                    }
                  />
                )}
              </div>
            </div>
          </div>
        </RunCommandProvider>
      </LatestDelivery.Provider>
    </CommandThread.Provider>
  )
})
