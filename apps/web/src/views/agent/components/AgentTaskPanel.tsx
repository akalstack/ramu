import { VIEW_ONLY_WRITE_NOTICE } from '../../../composer/viewerAccess'
import {
  helperActions,
  helperActive,
  helperMessageNotice,
  helperRoster,
  helperStatusLabel,
  type HelperNoticeReason,
} from '@ramu/shared/chat/helperPresentation'
import { useHost, useHostConnection } from '../../../workspace/HostProvider'
import { invoke as invokeOwn } from '../../../ipc'
import { focusComposer } from '../../../composer/ComposerInput'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import { ArrowLeft, Bot, History, MessageSquareOff, Square, SquareTerminal, WifiOff, X, type LucideIcon } from '@/icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentEvent, AgentQuestion, AgentTask } from '@ramu/shared/types'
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
import { HelperIcon, RoleTag, TaskStatusIcon, taskMeta } from './TaskStatus'
import { ActivityText } from '../../../chat/ActivityText'
import { cn } from 'cn'
import { AgentTaskRow } from './AgentTaskRow'
import { TranscriptTurn } from './TranscriptTurn'
import {
  GHOST_TEXT_BUTTON_CLASS,
  ICON_BUTTON_CLASS,
  PANEL_BODY_CLASS,
  PANEL_HEADER_CLASS,
  PANEL_TITLE_CLASS,
  SIDE_PANEL_CLASS,
} from '../styles'
import { TranscriptList } from './TranscriptList'
import type { TranscriptRow } from '../lib/transcriptRows'

// A helper's conversation has no questions, goals, documents or saved positions of its own: the thread's carry those.
const NONE = {
  outcomes: new Map<string, string>(),
  questionStates: new Map<string, QuestionState>(),
  askedQuestions: new Map<string, AgentQuestion[]>(),
  goalNotes: new Map<AgentEvent, GoalChange>(),
  eventSequences: new Map<AgentEvent, number>(),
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

/** One sub-agent's own conversation beside the chat, or the list of all of them. */
export function AgentTaskPanel({
  tasks,
  openId,
  events,
  results,
  cwd,
  live,
  taskId,
  onSelect,
  onClose,
  onStop,
  readOnly = false,
  sessionId,
  onMessage,
}: {
  tasks: AgentTask[]
  openId: string
  events: AgentEvent[]
  results: Map<string, ToolResult>
  cwd: string
  live: boolean
  taskId?: string
  onSelect: (id: string | null) => void
  onClose: () => void
  readOnly?: boolean
  onStop: (task: AgentTask) => void
  sessionId: string
  /** Rejects when the message was not sent, so it goes back into its box. */
  onMessage: (task: AgentTask, text: string) => Promise<void>
}) {
  useLanguage()
  const { offline } = useHostConnection()
  const task = openId === '*' ? undefined : tasks.find((entry) => entry.agentId === openId)
  const [showHistory, setShowHistory] = useState(false)
  // Listed as the agents chip lists them, so a long history stays short until asked for.
  const roster = helperRoster(tasks)
  const historical = roster.earlier
  const row = (entry: AgentTask) => (
    <AgentTaskRow
      key={entry.agentId}
      task={entry}
      live={live}
      wrap
      onOpen={() => onSelect(entry.agentId)}
      onStop={onStop}
      readOnly={readOnly}
    />
  )
  const { draft, setDraft, putBack } = usePanelDraft(`agent:${sessionId}:${openId}`)
  const [pending, setPending] = useState<PendingTaskMessage[]>([])
  const sending = useRef(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const actions = task ? helperActions(task, !offline) : { canStop: false, canMessage: false }
  const status = task ? effectiveStatus(task, live) : 'stopped'
  const running = status === 'running' && live
  const working = !offline && !!task && helperActive(task)
  const meta = task ? taskMeta(task, status) : ''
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
      latestReport: undefined,
      hasSourceSeq: false,
      onBackground: undefined,
      onOpenAgent: onSelect,
      readOnly,
      onStopTask: onStop,
      onOpenQuestion: nothing,
      onReviewAccess: nothing,
    }),
    [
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
      readOnly,
      onStop,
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
  // Back to the thread, in its own message box: the nearest one around this panel once the panel has gone.
  const openMain = () => {
    let around = panel.current?.parentElement ?? null
    onClose()
    requestAnimationFrame(() => {
      while (around && !around.querySelector('[data-composer-input]')) around = around.parentElement
      focusComposer(around)
    })
  }
  const send = async () => {
    const text = draft.trim()
    if (readOnly || !task || !text || sending.current) return
    sending.current = true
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
  return (
    <aside
      ref={panel}
      className={SIDE_PANEL_CLASS}
      aria-label={task ? translate('Agent {0}', { '0': task.name }) : translate('Agents')}
    >
      <header className={cn(PANEL_HEADER_CLASS, task && 'min-h-14 gap-2.5 py-2 [border-bottom:1px_solid_var(--line)]')}>
        {task && tasks.length > 1 && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={translate('All agents')}
            title={translate('All agents')}
            onClick={() => onSelect('*')}
          >
            <ArrowLeft size={14} />
          </Button>
        )}
        {task ? (
          <>
            <HelperIcon task={task} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-2">
                <span className={PANEL_TITLE_CLASS} title={task.name}>
                  {task.name}
                </span>
                <RoleTag task={task} />
              </span>
              <span className="flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
                <TaskStatusIcon status={status} active={working} />
                <ActivityText active={status === 'running' && working} className="flex-none">
                  {offline ? `${translate('Last known')} · ` : ''}
                  {translate(helperStatusLabel(task))}
                </ActivityText>
                {meta && (
                  <span className="min-w-0 truncate" title={meta}>
                    · {meta}
                  </span>
                )}
              </span>
            </span>
          </>
        ) : (
          <>
            <Bot size={15} />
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
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={translate('Close agent panel')}
          title={translate('Close (Esc)')}
          onClick={onClose}
        >
          <X size={14} />
        </Button>
      </header>
      {!task ? (
        <div className={`${PANEL_BODY_CLASS} agent-panel-list gap-0.5 pt-2`}>
          {(
            [
              ['Running', roster.running],
              ['Done', roster.recent],
            ] as const
          ).map(
            ([heading, group]) =>
              group.length > 0 && (
                <section key={heading} aria-label={translate(heading)} className="flex flex-col gap-px pb-2">
                  <h3 className="m-0 px-1.5 pb-1 text-caption font-medium text-muted-foreground">
                    {translate(heading)} · {group.length}
                  </h3>
                  {group.map(row)}
                </section>
              ),
          )}
          {historical.length > 0 && (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="justify-start px-1.5 text-caption text-muted-foreground"
                aria-expanded={showHistory}
                onClick={() => setShowHistory((value) => !value)}
              >
                {translate('Earlier agents ({0})', { 0: historical.length })}
              </Button>
              {showHistory && historical.map(row)}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <TranscriptList
              key={task.agentId}
              layout="panel"
              rows={rows}
              header={null}
              initial={undefined}
              everything={false}
              pinned={null}
              working={running}
            />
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
    </aside>
  )
}
