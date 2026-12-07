import { useEffect, useState, type ReactNode } from 'react'
import { Check, Target } from '@/icons'
import type { Task } from '@ramu/shared/types'
import { t, useLanguage } from '../../i18n'
import { ProviderWaitIcon } from '../../models/ProviderWait'
import { timeAgo } from '../../Menu'
import { marksGoal, threadStatus, type ThreadStatus } from '@ramu/shared/chat/threadStatus'
import { useHeld, useSteadyPulse } from '../../lib/steadyActivity'

// Each colour has a class of its own: a grey every dot also had would win over the red, which comes before it in the CSS.
const STATE_CLASS =
  "task-state [&.dot::before]:[content:''] [&.dot::before]:w-2 [&.dot::before]:h-2 [&.dot::before]:rounded-full [&.quiet::before]:[background:var(--muted)] [&.unread::before]:[background:var(--accent)] [&.warn::before]:[background:var(--warn)] [&.bad::before]:[background:var(--bad)] w-3.5 h-3.5 flex-none inline-flex items-center justify-center mr-1"

type Tone = 'accent' | 'warn' | 'bad' | 'quiet'
const DOT: Record<Tone, string> = {
  accent: 'dot unread',
  warn: 'dot warn text-warn',
  bad: 'dot bad',
  quiet: 'dot quiet',
}
const TEXT: Record<Tone, string> = {
  accent: '[color:var(--accent)]',
  warn: 'text-warn',
  bad: 'text-bad',
  quiet: 'text-muted-foreground',
}

export function StateDot({ kind, label }: { kind: string; label: string }) {
  return <span className={`${STATE_CLASS} ${kind}`} role="img" aria-label={label} title={label} />
}

/** A state's mark: the dot, or for a goal the target, in the same place and colour. */
function StateShape({ tone, goal, label }: { tone: Tone; goal: boolean; label: string }) {
  if (!goal) return <StateDot kind={DOT[tone]} label={label} />
  return (
    <span className={`${STATE_CLASS} ${TEXT[tone]}`} role="img" aria-label={label} title={label}>
      <Target size={13} strokeWidth={2.2} aria-hidden="true" />
    </span>
  )
}

/** A thread at work: the accent dot, or a goal's target, breathing on a clock every working mark shares. */
export function WorkingDot({ label, goal = false }: { label?: string; goal?: boolean }) {
  const ref = useSteadyPulse<HTMLSpanElement>(!goal)
  return (
    <span
      ref={ref}
      className={`${STATE_CLASS} ${goal ? TEXT.accent : DOT.accent}`}
      {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}
    >
      {goal ? <Target size={13} strokeWidth={2.2} aria-hidden="true" /> : null}
    </span>
  )
}

const isWorking = (status: ThreadStatus | null) =>
  status?.kind === 'working' || status?.kind === 'goal' || status?.kind === 'verifying' || status?.kind === 'checks'

/** A status's colour, the same on its mark and on the time beside it. */
const toneOf = (status: ThreadStatus): Tone =>
  isWorking(status) || status.kind === 'finished'
    ? 'accent'
    : status.kind === 'paused' || status.kind === 'stopped' || status.kind === 'waiting'
      ? 'quiet'
      : status.kind === 'failed'
        ? 'bad'
        : 'warn'

/** The indicator for a thread's status, shared by every list that shows threads; null when there is none to show. */
export function StatusMark({ task, status }: { task: Task; status: ThreadStatus | null }) {
  useLanguage()
  if (!status) return null
  const goal = marksGoal(status, task.goalState)
  const label = t(status.full, status.values)
  if (isWorking(status)) return <WorkingDot label={label} goal={goal} />
  if (status.kind === 'limit' && task.waitingUntil) return <ProviderWaitIcon retryAt={task.waitingUntil} />
  return <StateShape tone={toneOf(status)} goal={goal} label={label} />
}

/**
 * The end of a row's first line, the same in every list and on the phone: the thread's mark beside its age, in one
 * colour, or a check once it is done. On hover the row's actions (`children`) take the age's place and the mark stays.
 */
export function TaskEnd({
  task,
  unread,
  done,
  timeOnly = false,
  children,
}: {
  task: Task
  unread: boolean
  done: boolean
  /** The row's own line says what the thread waits for, so the end shows its time rather than saying it twice. */
  timeOnly?: boolean
  children?: ReactNode
}) {
  useLanguage()
  const status = threadStatus(task, unread, task.goalState)
  // Anything that needs the person shows at once; only a plain stop waits to see whether the turn carries on.
  const held = useHeld(isWorking(status)) && (!status || status.kind === 'finished')
  const mark = held ? (
    <WorkingDot label={t('Agent working')} />
  ) : status ? (
    <StatusMark task={task} status={status} />
  ) : done ? (
    <Check size={14} className="text-muted-foreground" aria-label={t('Done')} />
  ) : null
  const tone = held ? 'accent' : status ? toneOf(status) : 'quiet'
  return (
    <>
      {mark && <span className="task-mark inline-flex flex-none items-center [&>.task-state]:mr-0">{mark}</span>}
      {children}
      <span className="task-trailing inline-flex min-w-5 flex-none items-center justify-center">
        {/* A working thread says how long its turn has run, as the phone does, instead of a "now" that never moves. */}
        {!timeOnly && (status?.kind === 'waiting' || status?.kind === 'checks') ? (
          // What it waits for says more than its age; the place in line or the commands are on the mark and hover card.
          <span
            className={`task-time text-caption whitespace-nowrap ${status.kind === 'checks' ? TEXT.accent : 'text-muted-foreground'}`}
          >
            {t(status.short, status.values)}
          </span>
        ) : (held || isWorking(status)) && task.turnStartedAt ? (
          <RunTime since={task.turnStartedAt} className={`task-time text-caption tabular-nums ${TEXT[tone]}`} />
        ) : (
          <span className={`task-time text-caption tabular-nums ${TEXT[tone]}`}>{timeAgo(task.lastActiveAt)}</span>
        )}
      </span>
    </>
  )
}

/**
 * How long a turn has run, in whole minutes ("<1m", "4m", "1h 5m"), as the phone shows it: one update a minute keeps a
 * list of working threads from redrawing every second.
 */
function RunTime({ since, className }: { since: number; className: string }) {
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
    <span className={className} title={t('Working for {0}', { 0: text })}>
      {text}
    </span>
  )
}
