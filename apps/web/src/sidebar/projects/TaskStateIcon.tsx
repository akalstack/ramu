import { threadTime } from '@ramu/shared/doneThreads'
import { useEffect, useState, type ReactNode } from 'react'
import type { Task, TurnPaused } from '@ramu/shared/types'
import { t, useLanguage } from '../../i18n'
import { pausedHeadline, workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { workClock, workedFor } from '@ramu/shared/chat/turnPauses'
import { resumeTime } from '../../models/limitCopy'
import { StatusGlyph } from '@/components/status-glyph'
import { Check, CircleHelp, Clock, GitPullRequest } from '@/icons'
import { timeAgo } from '../../Menu'
import { statusKind, type ThreadStatus } from '@ramu/shared/chat/threadStatus'
import { useHeld } from '../../lib/steadyActivity'
import { rowWaits } from './WaitedThreads'
import { useRowStatus } from './useRowStatus'
import {
  rowEmphasis,
  rowStateWords,
  stateIsPullRequest,
  threadRowState,
  type RowEmphasis,
} from '@ramu/shared/chat/threadRowFact'

/** A row's colour by how it reads (`rowEmphasis`); only work going on has the running colour. */
const TEXT: Record<RowEmphasis, string> = {
  ongoing: 'text-(--run)',
  held: 'text-muted-foreground',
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
  const status = useRowStatus(task, unread, done)
  // Anything that needs the person shows at once; only a plain stop waits to see whether the turn carries on.
  const held = useHeld(isWorking(status)) && !done && (!status || status.kind === 'finished')
  // While it waits on threads, one of them needing the person or failing takes its colour.
  const waits = held || done ? null : rowWaits(task)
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

function RowStateGlyph({ row }: { row: ReturnType<typeof useRowState> }) {
  const { status, held, waits, state } = row
  if (!state) return null
  const statusLabel = waits
    ? t(waits.text, waits.values)
    : held || !status
      ? t('Agent working')
      : status.kind === 'limit'
        ? rowStateWords(status, t, resumeTime)
        : t(status.full, status.values)
  if (state === 'running')
    return <StatusGlyph status="running" goal={status?.kind === 'goal'} label={statusLabel} className="task-state" />
  if (state === 'failed') return <StatusGlyph status="failed" label={statusLabel} className="task-state" />
  const [Icon, tone, label] =
    state === 'needs-you'
      ? ([CircleHelp, 'text-need', statusLabel] as const)
      : state === 'held'
        ? ([Clock, 'text-muted-foreground', statusLabel] as const)
        : state === 'checks-failed'
          ? ([GitPullRequest, 'text-bad', t('Checks failed')] as const)
          : state === 'checks-running'
            ? ([GitPullRequest, 'text-muted-foreground', t('Checks running')] as const)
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

/** What a thread waits for, with how long it has or until when, kept current by the minute while it shows. */
export function WaitWords({ status }: { status: ThreadStatus }) {
  useLanguage()
  const [now, setNow] = useState(Date.now)
  const timed = status.since !== undefined || status.until !== undefined
  useEffect(() => {
    if (!timed) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [timed, status.since, status.until])
  return <>{rowStateWords(status, t, resumeTime, now)}</>
}

/**
 * The end of a row's first line, the same in every list and on the phone: the thread's state mark beside its age, in
 * one colour. The row places the two, handed to `children`, where its actions take their place on hover.
 */
export function TaskEnd({
  task,
  unread,
  done,
  timeOnly = false,
  hidePullRequestState = false,
  word,
  children,
}: {
  task: Task
  unread: boolean
  done: boolean
  /** The row's own line says what the thread waits for, so the end shows its time rather than saying it twice. */
  timeOnly?: boolean
  /** The row already shows how its pull request stands on its own line, so the end skips a second mark of it. */
  hidePullRequestState?: boolean
  /** A word that takes the age's place, on a one-line row with no other room to say it. */
  word?: ReactNode
  /** Draws the row around its end, the mark and the age together; a one-line row that starts with its mark takes the two apart. */
  children: (end: ReactNode, parts: { mark: ReactNode; time: ReactNode }) => ReactNode
}) {
  const row = useRowState(task, unread, done)
  const { status, held, waits } = row
  const tone: RowEmphasis = held ? 'ongoing' : rowEmphasis(status, waits)
  const hidesMark = hidePullRequestState && stateIsPullRequest(row.state)
  const mark = row.state && !hidesMark ? <RowStateGlyph row={row} /> : null
  const time = (
    <span className="task-trailing inline-flex min-w-5 flex-none items-center justify-end">
      {/* A working thread says how long its turn has run, as the phone does, instead of a "now" that never moves. */}
      {word ??
        (!timeOnly && waits ? (
          <span className={`task-time text-caption whitespace-nowrap ${TEXT[tone]}`}>
            {t(waits.text, waits.values)}
          </span>
        ) : !timeOnly && (status?.kind === 'waiting' || status?.kind === 'limit' || status?.kind === 'checks') ? (
          // What it waits for says more than its age; the place in line or the commands are on the mark and hover card.
          <span className={`task-time text-caption whitespace-nowrap ${TEXT[tone]}`}>
            <WaitWords status={status} />
          </span>
        ) : (held || isWorking(status)) && task.turnStartedAt ? (
          <RunTime
            startedAt={task.turnStartedAt}
            paused={task.turnPaused}
            goal={status?.kind === 'goal'}
            className={`task-time text-caption tabular-nums ${TEXT[tone]}`}
          />
        ) : (
          <span className={`task-time text-caption tabular-nums ${TEXT[tone]}`}>{timeAgo(threadTime(task))}</span>
        ))}
    </span>
  )
  const markSpan = mark && <span className="task-mark inline-flex flex-none items-center">{mark}</span>
  return children(
    <>
      {markSpan}
      {time}
    </>,
    { mark, time },
  )
}

/**
 * How long a turn has run, in whole minutes ("<1m", "4m", "1h 5m"), as the phone shows it: one update a minute keeps a
 * list of working threads from redrawing every second.
 */
export function RunTime({
  startedAt,
  paused,
  goal,
  className,
}: {
  startedAt: number
  paused?: TurnPaused | null
  goal: boolean
  className?: string
}) {
  const clock = workClock(startedAt, paused)
  const { since, why } = clock
  const still = clock.worked !== undefined
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (still) return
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
  }, [since, still])
  const minutes = Math.floor(workedFor(clock, now) / 60_000)
  const text = minutes < 1 ? '<1m' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return (
    <span
      className={className}
      title={why ? pausedHeadline(t, why, text) : workingHeadline(t, { elapsed: text, goal })}
    >
      {text}
    </span>
  )
}
