import { useEffect, useState, type ReactNode } from 'react'
import type { Task } from '@ramu/shared/types'
import { t, useLanguage } from '../../i18n'
import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { resumeTime } from '../../models/limitCopy'
import { StatusGlyph } from '@/components/status-glyph'
import { timeAgo } from '../../Menu'
import { statusKind, threadStatus, type ThreadStatus } from '@ramu/shared/chat/threadStatus'
import { useHeld } from '../../lib/steadyActivity'
import type { WaitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import { rowWaits } from './WaitedThreads'
import { showsDoneCheck, showsStatusMark } from '@ramu/shared/chat/threadRowFact'

type Tone = 'run' | 'need' | 'bad' | 'quiet'
const TEXT: Record<Tone, string> = {
  run: 'text-(--run)',
  need: 'text-need',
  bad: 'text-bad',
  quiet: 'text-muted-foreground',
}

/** A thread at work: the breathing violet dot. */
export function WorkingDot({ label }: { label?: string }) {
  return <StatusGlyph status="running" label={label ?? null} className="task-state" />
}

const isWorking = (status: ThreadStatus | null) => !!status && statusKind(status) === 'running'

/** A status's colour, the same on its glyph and on the time beside it. */
const toneOf = (status: ThreadStatus): Tone => {
  const kind = statusKind(status)
  return kind === 'running' ? 'run' : kind === 'needs-you' ? 'need' : kind === 'failed' ? 'bad' : 'quiet'
}

const WAIT_TONE: Record<WaitedThreadsLine['tone'], Tone> = { quiet: 'quiet', need: 'need', bad: 'bad' }

/** The glyph for a thread's status, shared by every list that shows threads; null when there is none to show. */
export function StatusMark({ task, status }: { task: Task; status: ThreadStatus | null }) {
  useLanguage()
  if (!status) return null
  const label =
    status.kind === 'limit' && task.waitingUntil
      ? t('Limit reached · resumes around {0}', { '0': resumeTime(task.waitingUntil) })
      : t(status.full, status.values)
  return (
    <StatusGlyph
      status={statusKind(status)}
      goal={status.kind === 'goal' || status.kind === 'verifying'}
      label={label}
      className="task-state"
    />
  )
}

/**
 * The end of a row's first line, the same in every list and on the phone: the thread's mark beside its age, in one
 * colour, or a check once it is marked done. A finished result not yet viewed draws no mark: the row's unread dot says
 * it. On hover the row's actions (`children`) take the age's place and the mark stays.
 */
export function TaskEnd({
  task,
  unread,
  done,
  ready = false,
  timeOnly = false,
  children,
}: {
  task: Task
  unread: boolean
  done: boolean
  /**
   * Finished with work that has not landed: its row says Ready to deliver, so the end leaves out the check that would
   * read as all done.
   */
  ready?: boolean
  /** The row's own line says what the thread waits for, so the end shows its time rather than saying it twice. */
  timeOnly?: boolean
  /**
   * The row's content after the mark. As a function it is handed the mark and the age together to place them, so a
   * row of several lines can end its first line with them.
   */
  children?: ReactNode | ((end: ReactNode) => ReactNode)
}) {
  useLanguage()
  const status = threadStatus(task, unread, task.goalState)
  // Anything that needs the person shows at once; only a plain stop waits to see whether the turn carries on.
  const held = useHeld(isWorking(status)) && (!status || status.kind === 'finished')
  // Waiting on threads at work is normal and reads muted; one of them needing the person or failing takes its colour.
  const waits = held || ready ? null : rowWaits(task)
  const mark = held ? (
    <WorkingDot label={t('Agent working')} />
  ) : ready ? null : waits ? (
    <StatusGlyph
      status={waits.tone === 'need' ? 'needs-you' : waits.tone === 'bad' ? 'failed' : 'idle'}
      waiting={waits.tone === 'quiet'}
      label={t(waits.text, waits.values)}
      className="task-state"
    />
  ) : showsStatusMark(status) ? (
    <StatusMark task={task} status={status} />
  ) : showsDoneCheck(status, done, unread) ? (
    <StatusGlyph status="done" label={t('Done')} className="task-state" />
  ) : null
  const tone = held ? 'run' : waits ? WAIT_TONE[waits.tone] : status ? toneOf(status) : 'quiet'
  const time = (
    <span className="task-trailing inline-flex min-w-5 flex-none items-center justify-center">
      {/* A working thread says how long its turn has run, as the phone does, instead of a "now" that never moves. */}
      {!timeOnly && waits ? (
        <span className={`task-time text-caption whitespace-nowrap ${TEXT[tone]}`}>{t(waits.text, waits.values)}</span>
      ) : !timeOnly && (status?.kind === 'waiting' || status?.kind === 'checks') ? (
        // What it waits for says more than its age; the place in line or the commands are on the mark and hover card.
        <span
          className={`task-time text-caption whitespace-nowrap ${status.kind === 'checks' ? TEXT.run : 'text-muted-foreground'}`}
        >
          {t(status.short, status.values)}
        </span>
      ) : (held || isWorking(status)) && task.turnStartedAt ? (
        <RunTime
          since={task.turnStartedAt}
          goal={status?.kind === 'goal'}
          className={`task-time text-caption tabular-nums ${TEXT[tone]}`}
        />
      ) : (
        <span className={`task-time text-caption tabular-nums ${TEXT[tone]}`}>{timeAgo(task.lastActiveAt)}</span>
      )}
    </span>
  )
  const markSpan = mark && <span className="task-mark inline-flex flex-none items-center">{mark}</span>
  if (typeof children === 'function')
    return children(
      <>
        {markSpan}
        {time}
      </>,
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
    <span className={className} title={workingHeadline([], t, { elapsed: text, goal })}>
      {text}
    </span>
  )
}
