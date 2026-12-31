import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { askerLeft } from '@ramu/shared/providers/askers'
import { limitHolder } from '@ramu/shared/chat/providerWait'
import {
  finishedStateKeys,
  threadPullRequestMark,
  threadStates,
  threadStateWords,
  type ThreadState,
} from '@ramu/shared/chat/threadStates'
import { offersConflictWork } from '@ramu/shared/pullRequestConflicts'
import { pausedByLine } from '@ramu/shared/chat/chatPause'
import { creationWords } from '@ramu/shared/pullRequestCreation'
import type { AgentSettings, PullRequestCreation, Task } from '@ramu/shared/types'
import { CheckCircle2, CirclePause, CircleCheck, Clock, Clock3, GitPullRequest, Target } from '@/icons'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ComposerTray } from '../composer/ComposerTray'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { goalContinues, goalRowStatus } from '@ramu/shared/chat/goalHold'
import { GoalDetails } from '../chat/GoalBar'
import { GOAL_TONE } from '../chat/GoalStateText'
import { RoomLine } from '../chat/HostNotes'
import { notifyError } from '../chat/Notifications'
import { openCreatePullRequest } from '../git/CreatePullRequestHost'
import { openThreadPullRequest } from '../git/openThreadPullRequest'
import { useCreationActions } from '../git/PullRequestCreationRow'
import { PullRequestStateMark } from '../git/PullRequestIcon'
import { formatLocale, t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { timeAgo } from '../Menu'
import type { AutoResumeControl } from '../models/autoResumeMenu'
import { LimitMoveButton, LimitMoveRow, openNearbyModels, useLimitMove } from '../models/LimitMove'
import { LimitTrayRow } from '../models/ProviderWait'
import { LoginMenu, useOtherLogins } from '../models/LoginMenu'
import type { LimitRetry } from '../models/useLimitRetry'
import type { LimitRoute } from '../models/useLimitRoute'
import { useAccountLabel } from '../settings/accountNames'
import { WaitingThreadsRow } from '../views/agent/components/WaitingThreads'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { NeedsYouLine } from './NeedsYouLine'
import { resolveConflicts } from './reasonSteps'
import { markStatesSeen, useStateSeen } from './seenStates'
import { StateLine, StateLineEnd, StateText } from './StateLine'

/** What a thread at a usage limit can do about it. */
export interface LimitActions {
  retry: LimitRetry
  autoResume: AutoResumeControl
  route: LimitRoute | null
  /** What the chat is held on; null where it cannot move, such as a dropped connection or a helper's conversation. */
  settings: AgentSettings | null
  follow: RefObject<((next: AgentSettings) => void) | null>
}

interface StripProps {
  task: Task
  /** Its states, the one that matters most first; at least one. */
  states: readonly ThreadState[]
  readOnly: boolean
  /** The conversation its messages and goal belong to. */
  sessionId?: string
  limit?: LimitActions
  /** The thread is about to go on: the conversation follows its end again, on the model the person picked. */
  onContinue?: () => unknown
}

const NO_FOLLOW: LimitActions['follow'] = { current: null }

/**
 * Says the first state to a screen reader once, when it changes, and remembers a finished one as seen when the person
 * moves on from the thread. It is always there, since a region that arrives with its words is not read out.
 */
export function ThreadStateWatch({
  taskId,
  states,
  visible,
}: {
  taskId: string
  states: readonly ThreadState[]
  visible: boolean
}) {
  useLanguage()
  const { id: hostId } = useHost()
  const [first] = states
  // Behind another state a finished one was only counted, so it waits for its turn.
  const shown = useRef<string[]>([])
  useEffect(() => {
    shown.current = first?.tier === 'finished' ? finishedStateKeys(states) : []
  })
  useEffect(() => {
    if (!visible) return
    return () => markStatesSeen(hostId, taskId, shown.current)
  }, [visible, hostId, taskId])
  return (
    <span role="status" aria-live="polite" className="sr-only">
      {visible && first ? threadStateWords(first, t).title : ''}
    </span>
  )
}

/**
 * The strip of a thread with no conversation yet: it waits for room or for another thread, or was marked done. It sits
 * on the message box as an open conversation's does.
 */
export function UnstartedThreadStrip({ task }: { task: Task }) {
  const { id: hostId } = useHost()
  const { viewOnly } = useHostWriteAccess()
  const seen = useStateSeen(hostId, task.id)
  const states = threadStates({ task, goal: null, readOnly: viewOnly }, seen)
  return (
    <>
      <ThreadStateWatch taskId={task.id} states={states} visible />
      {states.length > 0 && (
        <ComposerTray className="chat-tray">
          <ThreadStateStrip task={task} states={states} readOnly={viewOnly} />
        </ComposerTray>
      )}
    </>
  )
}

/**
 * What is true of the thread now, as one row on top of the message box: the state that matters most and its action, with
 * how many more there are. Those open upwards over the conversation, one row each, so the message box keeps its height.
 */
export function ThreadStateStrip(props: StripProps) {
  useLanguage()
  const { task, states, readOnly, limit } = props
  const strip = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [first, ...rest] = states
  const move = useLimitMove({
    taskId: task.id,
    settings: limit?.settings ?? null,
    route: limit?.route ?? null,
    follow: limit?.follow ?? NO_FOLLOW,
  })
  // With nothing left to list the list is closed, and a later state does not open it again by itself.
  const none = !rest.length
  useEffect(() => {
    if (none) setOpen(false)
  }, [none])
  if (!first) return null
  const row = (state: ThreadState) => (
    <StateRow
      key={state.key}
      {...props}
      state={state}
      move={limit?.settings && !readOnly ? move : null}
      onPickModel={() => openNearbyModels(strip.current)}
    />
  )
  return (
    <div ref={strip} role="group" aria-label={t('Thread status')} data-thread-states={states.length}>
      <StateLineEnd
        value={
          none ? null : (
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger
                render={
                  <Button
                    variant="ghost"
                    size="xs"
                    className="h-6 min-h-6 flex-none px-1.5 py-0 text-caption text-muted-foreground tabular-nums"
                    aria-label={t('Show {0} more', { 0: rest.length })}
                    title={rest.map((state) => threadStateWords(state, t).title).join('\n')}
                  />
                }
              >
                +{rest.length}
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="end"
                anchor={strip}
                className="w-(--anchor-width) gap-0.5 p-1"
                aria-label={t('Thread status')}
                data-thread-state-list=""
              >
                <StateLineEnd value={null}>{rest.map(row)}</StateLineEnd>
              </PopoverContent>
            </Popover>
          )
        }
      >
        {row(first)}
      </StateLineEnd>
    </div>
  )
}

function StateRow({
  task,
  state,
  readOnly,
  sessionId,
  limit,
  move,
  onPickModel,
  onContinue = () => {},
}: StripProps & {
  state: ThreadState
  move: ReturnType<typeof useLimitMove> | null
  onPickModel: () => void
}) {
  const ws = useWorkspace()
  const { id: hostId, invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const words = threadStateWords(state, t)
  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .catch((error: unknown) => notifyError(errorText(error)))
      .finally(() => setBusy(false))
  }
  const action = (label: string, onClick: () => void) => (
    <Button size="xs" variant="secondary" disabled={busy} onClick={onClick}>
      {label}
    </Button>
  )
  const dismiss = state.seenKey ? () => markStatesSeen(hostId, task.id, [state.seenKey!]) : undefined
  const line = { ...words, tooltip: [words.title, words.detail].filter(Boolean).join(' · '), onDismiss: dismiss }
  switch (state.kind) {
    case 'paused':
      return state.chat ? (
        <PausedChatLine
          taskId={task.id}
          {...line}
          actions={!readOnly && action(t('Resume'), () => run(() => invoke('chats.resume', task.id)))}
        />
      ) : (
        <StateLine icon={<CirclePause size={14} />} {...line} />
      )
    case 'reason':
      return (
        <NeedsYouLine
          hostId={hostId}
          taskId={task.id}
          reason={state.reason}
          readOnly={readOnly}
          onContinue={onContinue}
        />
      )
    case 'limit':
      return limit?.retry.wait ? (
        <LimitLine limit={limit} readOnly={readOnly} move={move} onPickModel={onPickModel} />
      ) : null
    case 'threads-at-limit':
      return (
        <StateLine
          icon={<Clock3 size={14} />}
          {...line}
          details={<WaitingThreadsRow taskId={task.id} movedWith={limit?.settings ?? undefined} readOnly={readOnly} />}
        />
      )
    case 'creation':
      return <CreationLine creation={state.creation} onDismiss={dismiss} />
    case 'pull-request': {
      const { pullRequest: pr, resolver } = state
      return (
        <StateLine
          icon={<PullRequestStateMark {...threadPullRequestMark(pr)} />}
          {...line}
          actions={
            <>
              {!readOnly &&
                offersConflictWork(pr) &&
                action(t('Resolve conflicts'), () => run(() => resolveConflicts(hostId, task.id, pr)))}
              {resolver
                ? action(t('Open'), () => ws.openTask(resolver.taskId))
                : action(t('Open PR'), () => openThreadPullRequest(ws, task.id, pr))}
            </>
          }
          data-pull-request-state={pr.state}
        />
      )
    }
    case 'queue-paused':
      return (
        <StateLine
          icon={<CirclePause size={14} />}
          {...line}
          actions={
            !readOnly &&
            sessionId &&
            action(t('Resume messages'), () => run(() => invoke('agent.resumeQueue', sessionId)))
          }
        />
      )
    case 'goal':
      return (
        <StateLine
          icon={<Target size={14} className={GOAL_TONE[goalRowStatus(state.goal).tone]} />}
          {...line}
          details={<GoalDetails goal={state.goal} whole />}
          actions={
            !readOnly &&
            sessionId &&
            !goalContinues(state.goal) &&
            action(t('Resume goal'), () => run(() => invoke('agent.goal.control', sessionId, 'resume')))
          }
        />
      )
    case 'ready':
      return (
        <StateLine
          icon={<GitPullRequest size={14} />}
          {...line}
          actions={action(t('Create pull request'), () => void openCreatePullRequest(task.id, state.repoId))}
          data-pull-request-ready=""
        />
      )
    case 'room':
      return <RoomLine task={task} readOnly={readOnly} />
    case 'after-thread':
      return (
        <StateLine
          icon={<Clock size={14} />}
          {...line}
          actions={ws.task(state.threadId) && action(t('Open thread'), () => ws.openTask(state.threadId))}
        />
      )
    case 'pushed':
      return <StateLine icon={<CircleCheck size={14} />} {...line} />
    case 'done':
      return (
        <StateLine
          icon={<CheckCircle2 size={14} />}
          {...line}
          title={t('Done · {time}', { time: timeAgo(state.at) })}
          tooltip={new Date(state.at).toLocaleString(formatLocale())}
          actions={action(t('Reopen'), () =>
            run(() =>
              ws.changeThread(task.id, { doneAt: null }, () => invoke('tasks.done', task.id, false), `${task.id}:done`),
            ),
          )}
        />
      )
  }
}

/** The paused chat's line: it names what runs all the same, so the person is not told everything stopped. */
function PausedChatLine({
  taskId,
  title,
  detail,
  tooltip,
  actions,
}: {
  taskId: string
  title: string
  detail: string
  tooltip: string
  actions: ReactNode
}) {
  const language = useLanguage()
  const { id: hostId, invoke } = useHost()
  const pause = useQuery({
    queryKey: ['chat-pause', hostId, taskId],
    queryFn: () => invoke('chats.pauseState', taskId),
    staleTime: 0,
  }).data
  const named = pause?.running.map((thread) => `${thread.title} (${thread.host})`).join(', ')
  const by = pause && pausedByLine(pause, language)
  const still = named ? t('Still running: {0}', { 0: named }) : ''
  return (
    <StateLine
      icon={<CirclePause size={14} />}
      title={title}
      detail={still || detail}
      tooltip={still || tooltip}
      details={
        <>
          {by && <StateText>{by}</StateText>}
          {still && <StateText>{still}</StateText>}
          <StateText>{detail}</StateText>
          <StateText>{t('Development servers and other commands left running keep running.')}</StateText>
        </>
      }
      actions={actions}
      data-chat-paused=""
    />
  )
}

function LimitLine({
  limit,
  readOnly,
  move,
  onPickModel,
}: {
  limit: LimitActions
  readOnly: boolean
  move: ReturnType<typeof useLimitMove> | null
  onPickModel: () => void
}) {
  const loginLabel = useAccountLabel('mention')
  const wait = limit.retry.wait
  // On a provider it may not run on, no login there helps: its one step is back.
  const left = !!wait && askerLeft(wait.provider, wait.reason)
  const logins = useOtherLogins(move && !left ? limit.settings : null)
  if (!wait) return null
  return (
    <LimitTrayRow
      wait={wait}
      holder={limitHolder(wait, wait.provider ? loginLabel(wait.provider, wait.accountId) : null)}
      noFallback={limit.route?.noFallback}
      readOnly={readOnly}
      autoResume={limit.autoResume}
      stillLimited={limit.retry.stillLimited}
      busy={limit.retry.busy}
      onTry={limit.retry.tryNow}
      move={move?.move && <LimitMoveButton move={move} />}
      logins={
        move && logins
          ? (main) => (
              <LoginMenu
                logins={logins}
                main={main}
                disabled={move.busy}
                onPick={move.pick}
                onOtherModel={onPickModel}
              />
            )
          : undefined
      }
      choices={move && <LimitMoveRow move={move} onPickModel={onPickModel} />}
    />
  )
}

/** A pull request being created, one that could not be, and one that now exists until its thread is linked to it. */
function CreationLine({ creation, onDismiss }: { creation: PullRequestCreation; onDismiss?: () => void }) {
  const { open, again, dismiss, dismissing } = useCreationActions(creation)
  const words = creationWords(creation)
  const failed = creation.state === 'failed'
  const said = failed ? errorText(creation.error) : (creation.setupError ?? null)
  const { url } = creation
  return (
    <StateLine
      icon={
        <StatusGlyph
          status={creation.state === 'running' ? 'running' : failed ? 'failed' : 'done'}
          size={14}
          label={null}
        />
      }
      title={t(words.title, words.values)}
      detail={said?.split('\n')[0] ?? (words.note ? t(words.note) : undefined)}
      details={said ? <StateText>{said}</StateText> : undefined}
      actions={
        failed ? (
          <Button size="xs" variant="secondary" onClick={again}>
            {t('Try again')}
          </Button>
        ) : url ? (
          <Button size="xs" variant="secondary" onClick={() => open(url)}>
            {t('Open PR')}
          </Button>
        ) : null
      }
      // A failed try is over once the person takes it away; the thread is then ready for a pull request again.
      onDismiss={failed ? dismiss : onDismiss}
      dismissing={dismissing}
      data-pull-request-creation={creation.state}
    />
  )
}
