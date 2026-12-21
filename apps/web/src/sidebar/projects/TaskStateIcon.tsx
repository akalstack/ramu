import { useEffect, useState, type ReactNode } from 'react'
import type { Task } from '@ramu/shared/types'
import { t, useLanguage } from '../../i18n'
import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { resumeTime } from '../../models/limitCopy'
import { StatusGlyph } from '@/components/status-glyph'
import { Check, CircleHelp, GitPullRequest } from '@/icons'
import { timeAgo } from '../../Menu'
import { statusKind, threadStatus, type ThreadStatus } from '@ramu/shared/chat/threadStatus'
import { useHeld } from '../../lib/steadyActivity'
import { rowWaits } from './WaitedThreads'
import {
  rowEmphasis,
  rowStateWord,
  stateIsPullRequest,
  threadRowState,
  type RowEmphasis,
} from '@ramu/shared/chat/threadRowFact'

/** A row's colour by how it reads (`rowEmphasis`); waiting its turn keeps the running colour, drawn softer. */
const TEXT: Record<RowEmphasis, string> = {
  ongoing: 'text-(--run)',
  held: 'text-(--run) opacity-70',
  'needs-you': 'text-need',
  failed: 'text-bad',
  quiet: 'text-muted-foreground',
}

const isWorking = (status: ThreadStatus | null) => !!status && statusKind(status) === 'running'

/**
 * What a row's state icon says, the same in every list and on the phone (`threadRowState`); null when it says nothing.
 */
function useRowState(task: Task, unread: boolean, done: boolean) {
  useLanguage()
  const status = threadStatus(task, unread, task.goalState)
  // Anything that needs the person shows at once; only a plain stop waits to see whether the turn carries on.
  const held = useHeld(isWorking(status)) && (!status || status.kind === 'finished')
  // Waiting on threads at work reads as work under way; one of them needing the person or failing takes its colour.
  const waits = held ? null : rowWaits(task)
  const state = held ? 'running' : threadRowState({ status, waits, pullRequest: task.pullRequest, done })
  return { status, held, waits, state }
}

/**
 * Whether the row's state icon is itself a pull request mark (its checks run or failed), so the row says nothing more
 * of the pull request: one marker per row, never the icon and a second one beside the age.
 */
export function useStateIconIsPullRequest(task: Task, unread: boolean, done: boolean): boolean {
  const { state } = useRowState(task, unread, done)
  return stateIsPullRequest(state)
}

function RowStateGlyph({ task, row }: { task: Task; row: ReturnType<typeof useRowState> }) {
  const { status, held, waits, state } = row
  if (!state) return null
  const statusLabel = waits
    ? t(waits.text, waits.values)
    : held || !status
      ? t('Agent working')
      : status.kind === 'limit' && task.waitingUntil
        ? t('Limit reached · resumes around {0}', { '0': resumeTime(task.waitingUntil) })
        : t(status.full, status.values)
  if (state === 'running')
    return <StatusGlyph status="running" goal={status?.kind === 'goal'} label={statusLabel} className="task-state" />
  if (state === 'failed') return <StatusGlyph status="failed" label={statusLabel} className="task-state" />
  if (state === 'held' || state === 'waiting-threads')
    return (
      <StatusGlyph
        status="idle"
        held
        waiting={state === 'waiting-threads'}
        label={statusLabel}
        className="task-state"
      />
    )
  const [Icon, tone, label] =
    state === 'needs-you'
      ? ([CircleHelp, 'text-need', statusLabel] as const)
      : state === 'checks-failed'
        ? ([GitPullRequest, 'text-bad', t('Checks failed')] as const)
        : state === 'checks-running'
          ? ([GitPullRequest, 'text-warn', t('Checks running')] as const)
          : ([Check, 'text-muted-foreground opacity-60', t('Done')] as const)
  return (
    <span
      className={`task-state inline-flex size-3.5 flex-none items-center justify-center ${tone}`}
      role="img"
      aria-label={label}
      title={label}
      data-state={state}
    >
      <Icon size={14} aria-hidden="true" />
    </span>
  )
}

/**
 * A thread row's leading column, kept whether or not it has anything to say, so titles line up with each other (and,
 * at `chat` width, with chat titles) and nothing moves when the state changes.
 */
export function RowStateSlot({
  task,
  unread,
  done,
  narrow = false,
}: {
  task: Task
  unread: boolean
  done: boolean
  /** A one-line row under a chat, whose column is only as wide as the icon. */
  narrow?: boolean
}) {
  const row = useRowState(task, unread, done)
  return (
    <span className={`task-lead flex flex-none items-center justify-center self-center ${narrow ? 'w-3.5' : 'w-5'}`}>
      <RowStateGlyph task={task} row={row} />
    </span>
  )
}

/**
 * The end of a row's first line, the same in every list and on the phone: the thread's age in its state's colour. A
 * chat's row, whose lead is its chat mark, also draws its state here. On hover the row's actions (`children`) take the
 * age's place and the mark stays.
 */
export function TaskEnd({
  task,
  unread,
  done,
  chatRow = false,
  timeOnly = false,
  word,
  children,
}: {
  task: Task
  unread: boolean
  done: boolean
  /** A row led by its chat mark, which has no `RowStateSlot`. */
  chatRow?: boolean
  /** The row's own line says what the thread waits for, so the end shows its time rather than saying it twice. */
  timeOnly?: boolean
  /** A word that takes the age's place, on a one-line row with no other room to say it. */
  word?: ReactNode
  /**
   * The row's content after the mark. As a function it is handed the mark and the age together to place them, so a
   * row of several lines can end its first line with them.
   */
  children?: ReactNode | ((end: ReactNode, parts: { mark: ReactNode; time: ReactNode }) => ReactNode)
}) {
  const row = useRowState(task, unread, done)
  const { status, held, waits } = row
  const tone: RowEmphasis = held ? 'ongoing' : rowEmphasis(status, waits)
  const mark = chatRow && row.state ? <RowStateGlyph task={task} row={row} /> : null
  const time = (
    <span className="task-trailing inline-flex min-w-5 flex-none items-center justify-center">
      {/* A working thread says how long its turn has run, as the phone does, instead of a "now" that never moves. */}
      {word ??
        (!timeOnly && waits ? (
          <span className={`task-time text-caption whitespace-nowrap ${TEXT[tone]}`}>
            {t(waits.text, waits.values)}
          </span>
        ) : !timeOnly && (status?.kind === 'waiting' || status?.kind === 'checks') ? (
          // What it waits for says more than its age; the place in line or the commands are on the mark and hover card.
          <span className={`task-time text-caption whitespace-nowrap ${TEXT[tone]}`}>
            {t(rowStateWord(status), status.values)}
          </span>
        ) : (held || isWorking(status)) && task.turnStartedAt ? (
          <RunTime
            since={task.turnStartedAt}
            goal={status?.kind === 'goal'}
            className={`task-time text-caption tabular-nums ${TEXT[tone]}`}
          />
        ) : (
          <span className={`task-time text-caption tabular-nums ${TEXT[tone]}`}>{timeAgo(task.lastActiveAt)}</span>
        ))}
    </span>
  )
  const markSpan = mark && <span className="task-mark inline-flex flex-none items-center">{mark}</span>
  if (typeof children === 'function')
    return children(
      <>
        {markSpan}
        {time}
      </>,
      { mark: markSpan, time },
    )
  return (
    <>
      {markSpan}
      {children}
      {time}
    </>
  )
}

/**
 * How long a turn has run, in whole minutes ("<1m", "4m", "1h 5m"), as the phone shows it: one update a minute keeps a
 * list of working threads from redrawing every second.
 */
function RunTime({ since, goal, className }: { since: number; goal: boolean; className: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    // Each minute as it passes since the start, so a new turn reads its own time at once.
    setNow(Date.now())
    let timer: ReturnType<typeof setInterval> | undefined
    const first = setTimeout(
      () => {
        setNow(Date.now())
        timer = setInterval(() => setNow(Date.now()), 60_000)
      },
      60_000 - (Math.max(0, Date.now() - since) % 60_000),
    )
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [since])
  const minutes = Math.max(0, Math.floor((now - since) / 60_000))
  const text = minutes < 1 ? '<1m' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return (
    <span className={className} title={workingHeadline(t, { elapsed: text, goal })}>
      {text}
    </span>
  )
}
