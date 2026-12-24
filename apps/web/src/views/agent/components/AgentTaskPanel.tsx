import { createTurnClock } from '../lib/turnClock'
import { canMoveCommands } from '@ramu/shared/chat/workRow'
import { VIEW_ONLY_WRITE_NOTICE } from '../../../composer/viewerAccess'
import {
  helperActions,
  helperActive,
  helperMessageNotice,
  helperStatusLabel,
  type HelperNoticeReason,
} from '@ramu/shared/chat/helperPresentation'
import { useHost, useHostConnection } from '../../../workspace/HostProvider'
import { invoke as invokeOwn } from '../../../ipc'
import { focusComposer } from '../../../composer/ComposerInput'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import {
  ArrowLeft,
  Bot,
  ExternalLink,
  History,
  MessageSquareOff,
  Square,
  SquareTerminal,
  WifiOff,
  type LucideIcon,
} from '@/icons'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { AgentEvent, AgentQuestion, AgentTask } from '@ramu/shared/types'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { placeReports } from '@ramu/shared/chat/reportPlaces'
import type { GoalChange } from '@ramu/shared/chat/goalHistory'
import {
  effectiveStatus,
  helperConversation,
  helperThread,
  pendingTaskMessage,
  stillPending,
  withPendingMessages,
  type PendingTaskMessage,
} from '@ramu/shared/chat/agentTasks'
import { usePanelDraft } from '../../../composer/usePanelDraft'
import { notifyError } from '../../../chat/Notifications'
import { errorText } from '../../../lib/errors'
import { Composer } from '../../../composer/Composer'
import type { QuestionState } from '@ramu/shared/chat/questions'
import type { InteractiveRevision, InteractiveUpdate } from '@ramu/shared/interactiveRevisions'
import type { ToolResult, TranscriptContext } from '../types'
import { matchedApprovalsOf, toBlocks } from '../lib/blocks'
import { resolutionsOf } from '../lib/derive'
import { toTurns } from '../lib/turns'
import { RoleTag, TaskStatusIcon, taskMeta } from './TaskStatus'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { ThreadProvider } from '../lib/threadAgents'
import { ActivityText } from '../../../chat/ActivityText'
import { cn } from 'cn'
import { AgentRoster } from './AgentRoster'
import { TranscriptTurn } from './TranscriptTurn'
import {
  GHOST_TEXT_BUTTON_CLASS,
  ICON_BUTTON_CLASS,
  PANEL_BODY_CLASS,
  PANEL_HEADER_CLASS,
  PANEL_TITLE_CLASS,
} from '../styles'
import { EventSequences, useSteadySequences } from '../lib/openRows'
import { TranscriptList } from './TranscriptList'
import type { TranscriptRow } from '../lib/transcriptRows'

// A helper's conversation has no questions, goals, documents or saved positions of its own: the thread's carry those.
const NONE = {
  // A helper's thread has no status line under it to defer to.
  turnClock: createTurnClock(),
  outcomes: new Map<string, string>(),
  questionStates: new Map<string, QuestionState>(),
  askedQuestions: new Map<string, AgentQuestion[]>(),
  goalNotes: new Map<AgentEvent, GoalChange>(),
  reports: placeReports<ChatBlock>([]),
  interactive: { revisions: new Map<string, InteractiveRevision>(), updates: new Map<string, InteractiveUpdate>() },
} satisfies Partial<TranscriptContext>
const nothing = () => {}

const NOTICE_ICONS: Record<HelperNoticeReason, LucideIcon> = {
  command: SquareTerminal,
  recovered: History,
  offline: WifiOff,
  unsupported: MessageSquareOff,
}

/**
 * Where the message box would be, in its shape and fill, when the helper takes no messages: why, and the next step
 * where there is one (reconnect, or go on in the main thread).
 */
function HelperNotice({ task, onOpenMain }: { task: AgentTask; onOpenMain: () => void }) {
  const { id: hostId } = useHost()
  const notice = helperMessageNotice(task)
  const Icon = NOTICE_ICONS[notice.reason]
  return (
    <div className="flex-none min-w-0 p-[0_10px_10px]">
      <div
        role="status"
        className="agent-panel-hint flex min-h-[52px] min-w-0 items-center gap-2.5 rounded-(--radius-l) bg-raised p-[8px_10px_8px_16px] text-control text-muted-foreground"
      >
        <Icon size={15} aria-hidden="true" className="flex-none text-muted-foreground" />
        <span className="min-w-0 flex-1">{translate(notice.text)}</span>
        {notice.action === 'Reconnect' && (
          <Button
            variant="secondary"
            size="sm"
            className="flex-none"
            onClick={() => void invokeOwn('computers.retry', hostId).catch((reason) => notifyError(errorText(reason)))}
          >
            {translate('Reconnect')}
          </Button>
        )}
        {notice.action === 'Open main thread' && (
          <Button variant="secondary" size="sm" className="flex-none" onClick={onOpenMain}>
            {translate('Open main thread')}
          </Button>
        )}
      </div>
    </div>
  )
}

/** One sub-agent's own conversation inside the Agents tab, or the list of all of them. */
export function AgentTaskPanel({
  tasks,
  openId,
  dedicated = false,
  backLabel,
  events,
  results,
  cwd,
  live,
  taskId,
  onSelect,
  onBack,
  onOpenNewTab,
  onClose,
  onStop,
  onBackground,
  readOnly = false,
  sessionId,
  onMessage,
}: {
  tasks: AgentTask[]
  openId: string
  /** True when this agent has its own dedicated tab rather than sharing the thread's Agents tab. */
  dedicated?: boolean
  /** Accessible label and tooltip for the back button. */
  backLabel?: string
  events: AgentEvent[]
  results: Map<string, ToolResult>
  cwd: string
  live: boolean
  taskId?: string
  onSelect: (id: string | null, fromAgent?: string) => void
  onBack?: () => void
  onOpenNewTab?: (agentId: string) => void
  onClose: () => void
  readOnly?: boolean
  onStop: (task: AgentTask) => void
  onBackground?: (toolUseId: string) => void | Promise<void>
  sessionId: string
  /** Rejects when the message was not sent, so it goes back into its box. */
  onMessage: (task: AgentTask, text: string) => Promise<void>
}) {
  useLanguage()
  const { offline } = useHostConnection()
  const threadProvider = useContext(ThreadProvider)
  const { id: hostId } = useHost()
  const task = openId === '*' ? undefined : tasks.find((entry) => entry.agentId === openId)
  const { draft, setDraft, putBack } = usePanelDraft(`agent:${sessionId}:${openId}`)
  const [pending, setPending] = useState<PendingTaskMessage[]>([])
  const sending = useRef(false)
  // Sending goes to the end and follows from there, as in the thread.
  const scrollToEnd = useRef<(() => void) | null>(null)
  const actions = task ? helperActions(task, !offline) : { canStop: false, canMessage: false }
  const status = task ? effectiveStatus(task, live) : 'stopped'
  const running = status === 'running' && live
  const working = !offline && !!task && helperActive(task)
  const meta = task ? taskMeta(task, status) : ''
  const provider = task?.provider ?? threadProvider
  const resolvedBackLabel = backLabel ?? translate('All agents')
  // Its own output and what you sent it through the main agent, read as a thread: its task opens it as your message
  // would, and its end closes the turn, so it is drawn by the thread's own turns.
  const thread = useMemo(
    () =>
      task
        ? helperThread(withPendingMessages(helperConversation(events, task), pending, task.agentId), task, status)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on the helper's identity and the fields its thread reads; the rest of the task does not change it
    [
      events,
      pending,
      status,
      task?.agentId,
      task?.address,
      task?.taskType,
      task?.toolUseId,
      task?.prompt,
      task?.summary,
      task?.error,
      task?.startedAt,
      task?.endedAt,
      task?.durationMs,
    ],
  )
  const own = useMemo(() => toBlocks(thread), [thread])
  // Its rows only join at the end, so a row's place names what the person opened in it.
  const eventSequences = useMemo(() => new Map(thread.map((event, index) => [event, index])), [thread])
  const steadySequences = useSteadySequences(eventSequences)
  const toolApprovals = useMemo(() => matchedApprovalsOf(thread), [thread])
  const resolutions = useMemo(() => resolutionsOf(thread), [thread])
  const turns = useMemo(() => toTurns(own, thread), [own, thread])
  useEffect(() => {
    if (!task || !pending.length) return
    const conversation = helperConversation(events, task)
    const left = pending.filter((entry) => entry.agentId !== task.agentId || stillPending(conversation, entry))
    if (left.length < pending.length) setPending(left)
  }, [events, pending, task])
  const ctx = useMemo<TranscriptContext>(
    () => ({
      ...NONE,
      eventSequences,
      sessionId,
      cwd,
      taskId,
      blocks: own,
      results,
      resolutions,
      toolApprovals,
      liveText: null,
      live,
      working: running,
      offline,
      needsInput: false,
      busyAgent: running,
      // The newest group of a helper at work names what it is doing now, as the thread's does.
      statusGroup:
        running && !turns.at(-1)?.ended ? turns.at(-1)?.items.findLast((block) => block.kind === 'tools') : undefined,
      stopped: status === 'stopped',
      helpersWorking: false,
      latestAssistant: own.findLast((block) => block.kind === 'event' && block.event.kind === 'text'),
      hasSourceSeq: false,
      onBackground: canMoveCommands({ provider, running, viewOnly: readOnly, online: !offline })
        ? onBackground
        : undefined,
      onOpenAgent: (id) => onSelect(id, task?.agentId),
      onOpenAgentInNewTab: onOpenNewTab,
      readOnly,
      onStopTask: onStop,
      onOpenQuestion: nothing,
      onReviewAccess: nothing,
    }),
    [
      eventSequences,
      sessionId,
      cwd,
      taskId,
      own,
      turns,
      results,
      resolutions,
      toolApprovals,
      live,
      running,
      offline,
      status,
      onSelect,
      onOpenNewTab,
      task?.agentId,
      readOnly,
      onStop,
      onBackground,
      provider,
    ],
  )
  // Each turn is a row of the list, so only those near the view are drawn; it opens at the end and follows the
  // helper's output while the reader stays there.
  const rows: TranscriptRow[] = !task
    ? []
    : [
        ...(task.recoveryError
          ? [
              {
                key: 'recovery:',
                render: () => (
                  <p className="muted text-muted-foreground small text-caption" role="status">
                    {translate(
                      'Saved provider history could not be fully recovered. Previously received output is still shown.',
                    )}{' '}
                    {task.recoveryError}
                  </p>
                ),
              },
            ]
          : []),
        ...turns.map((turn, index) => ({
          key: `turn:${turn.key}`,
          render: () => (
            <TranscriptTurn
              turn={turn}
              isLast={index === turns.length - 1}
              dateSeparator={undefined}
              dateNow={0}
              reviews={undefined}
              completedGoals={undefined}
              ctx={ctx}
            />
          ),
        })),
        ...(!turns.length
          ? [
              {
                key: 'empty:',
                render: () => (
                  <p className="muted text-muted-foreground small text-caption">
                    {status === 'running'
                      ? translate('Working… its messages and tool calls appear here.')
                      : translate('This agent left no transcript.')}
                  </p>
                ),
              },
            ]
          : []),
      ]
  const panel = useRef<HTMLElement>(null)
  // Back to the thread's own message box inside the same pane.
  const openMain = () => {
    const pane = panel.current?.closest('.task-pane') ?? (typeof document === 'undefined' ? null : document)
    onClose()
    requestAnimationFrame(() => {
      focusComposer(pane?.querySelector<HTMLElement>('.main-chat') ?? null)
    })
  }
  const send = async () => {
    const text = draft.trim()
    if (readOnly || !task || !text || sending.current) return
    sending.current = true
    scrollToEnd.current?.()
    const message = pendingTaskMessage(helperConversation(events, task), pending, task.agentId, text, Date.now())
    setPending((current) => [...current, message])
    setDraft('')
    try {
      await onMessage(task, text)
    } catch (reason) {
      setPending((current) => current.filter((entry) => entry !== message))
      putBack(text)
      notifyError(errorText(reason), translate('Could not send'))
    } finally {
      sending.current = false
    }
  }
  const missingDedicated = dedicated && openId !== '*' && !task
  return (
    <section
      ref={panel}
      className="agents-tab flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden bg-surface"
      aria-label={task ? translate('Agent {0}', { '0': task.name }) : translate('Agents')}
    >
      <header className={cn(PANEL_HEADER_CLASS, 'border-b border-(--line)', task ? 'min-h-14 gap-2 py-2' : 'min-h-10')}>
        {task && (tasks.length > 1 || onBack) && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={resolvedBackLabel}
            title={resolvedBackLabel}
            onClick={() => (onBack ? onBack() : onSelect('*'))}
          >
            <ArrowLeft size={14} />
          </Button>
        )}
        {task ? (
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-2">
              <span className={PANEL_TITLE_CLASS} title={task.name}>
                {task.name}
              </span>
              <RoleTag task={task} />
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
              <TaskStatusIcon status={status} active={working} />
              <ActivityText active={status === 'running' && working} className="flex-none">
                {offline ? `${translate('Last known')} · ` : ''}
                {translate(helperStatusLabel(task))}
              </ActivityText>
              {(provider || meta) && (
                <>
                  <span aria-hidden="true">·</span>
                  {provider && task.taskType !== 'local_bash' && (
                    <ProviderIcon provider={provider} size={12} className="flex-none" />
                  )}
                  {meta && (
                    <span className="min-w-0 truncate" title={meta}>
                      {meta}
                    </span>
                  )}
                </>
              )}
            </span>
          </span>
        ) : (
          <>
            <Bot size={15} className="flex-none text-muted-foreground" aria-hidden="true" />
            <span className={PANEL_TITLE_CLASS}>{translate('Agents')}</span>
            <span className="grow flex-1 min-w-0 text-left" />
          </>
        )}
        {task && actions.canStop && !readOnly && (
          <Button variant="ghost" size="sm" className={GHOST_TEXT_BUTTON_CLASS} onClick={() => onStop(task)}>
            <Square size={11} />
            {translate('Stop')}
          </Button>
        )}
        {task && !dedicated && onOpenNewTab && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={translate('Open in new tab')}
            title={translate('Open in new tab')}
            onClick={() => onOpenNewTab(task.agentId)}
          >
            <ExternalLink size={13} />
          </Button>
        )}
      </header>
      {!task ? (
        <div className={`${PANEL_BODY_CLASS} agent-panel-list gap-0.5 pt-2`}>
          {missingDedicated && (
            <p className="m-0 px-1.5 pb-2 text-caption text-muted-foreground" role="status">
              {translate('This agent is no longer in this thread.')}
            </p>
          )}
          {tasks.length > 0 ? (
            <AgentRoster
              tasks={tasks}
              live={live}
              onOpen={(entry) => onSelect(entry.agentId)}
              onOpenNewTab={onOpenNewTab ? (entry) => onOpenNewTab(entry.agentId) : undefined}
              onStop={onStop}
              readOnly={readOnly}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-1 px-6 py-16 text-center">
              <Bot size={20} className="text-muted-foreground" aria-hidden="true" />
              <p className="m-0 mt-1 text-control">{translate('No agents yet')}</p>
              <p className="m-0 max-w-[300px] text-caption text-muted-foreground">
                {translate('Sub-agents and helpers started by this thread appear here.')}
              </p>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <EventSequences.Provider value={steadySequences}>
              <TranscriptList
                key={task.agentId}
                layout="panel"
                conversation={`${hostId}:${sessionId}:agent:${task.agentId}`}
                rows={rows}
                header={null}
                initial={undefined}
                everything={false}
                pinned={null}
                working={running}
                scrollToEnd={scrollToEnd}
              />
            </EventSequences.Provider>
          </div>
          {readOnly && (
            <p className="px-3 text-caption text-muted-foreground" role="status">
              {translate(VIEW_ONLY_WRITE_NOTICE)}
            </p>
          )}
          {actions.canMessage ? (
            // The thread's own composer, focused on this agent: no files or model, since a message reaches it as text
            // through the thread's agent.
            <div className="flex-none min-w-0 p-[0_10px_10px]">
              <Composer
                value={draft}
                scopeId={taskId}
                onChange={setDraft}
                onSubmit={send}
                placeholder={translate('Message {0}…', { '0': task.name })}
                submitLabel={translate('Send to agent')}
                submitTitle={translate('Send through the main agent')}
                disabled={readOnly}
              />
            </div>
          ) : (
            <HelperNotice task={task} onOpenMain={openMain} />
          )}
        </>
      )}
    </section>
  )
}
