import { useEffect, useRef, useState } from 'react'
import {
  goalIdle,
  goalReason,
  goalRowStatus,
  goalState,
  type GoalRowView,
  type GoalState,
} from '@ramu/shared/chat/goalHold'
import type { ChatGoal } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { ChevronDown, Target } from '@/icons'
import { cn } from 'cn'
import { t, useLanguage } from '../i18n'
import { GoalPanel } from './GoalBar'

const TONE: Record<GoalRowView['tone'], string> = {
  run: 'text-(--run)',
  need: 'text-need',
  ok: 'text-ok',
  idle: 'text-muted-foreground',
}

/** The state in a word: the strip already says it is the goal. */
const STATE: Record<GoalState, string> = {
  active: 'Active',
  completed: 'Completed',
  blocked: 'Blocked',
  paused: 'Paused',
  'turn-limit': 'Turn limit reached',
  limit: 'Limit reached',
}

/** How long a goal that just completed stays in its strip before the strip folds away. */
const COMPLETED_SHOWN_MS = 6000

/** Why a goal stands where it does, as the few words that fit a strip: the first line of its reason. */
export function goalStripReason(goal: Pick<ChatGoal, 'reason'>): string {
  const line = goalReason(goal.reason).split('\n')[0]!.trim()
  return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

/**
 * The goal the strip shows: a goal still open, or one that completed while this thread was on screen, for a few
 * seconds, so its end is seen before the strip leaves. A goal already complete when the thread opened shows nothing:
 * the transcript says where it ended.
 */
export function useStripGoal(goal: ChatGoal | null, done: boolean): ChatGoal | null {
  const [flashed, setFlashed] = useState<string | null>(null)
  const before = useRef<{ id: string; status: ChatGoal['status'] } | null>(null)
  useEffect(() => {
    const was = before.current
    before.current = goal ? { id: goal.id, status: goal.status } : null
    if (!goal || goal.status !== 'completed' || was?.id !== goal.id || was.status === 'completed') return
    setFlashed(goal.id)
    const timer = setTimeout(() => setFlashed(null), COMPLETED_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [goal])
  if (!goal || done) return null
  if (goal.status !== 'completed') return goal
  return flashed === goal.id ? goal : null
}

/**
 * The thread's goal as a strip under its header: the target tinted by state, the objective on one line, the state with
 * why it stands there, and the turn it is on. Opening it shows the objective in full, the latest progress note and
 * every control (pause, resume, clear, verification, turn limit).
 */
export function GoalStrip({
  goal,
  open,
  onToggle,
  waitingOnThreads = false,
  readOnly = false,
  onControl,
  onVerify,
  onLimit,
  onQuickCheck,
}: {
  goal: ChatGoal
  open: boolean
  onToggle: () => void
  /** Blocked only while threads its agent started run: nothing for the person to answer. */
  waitingOnThreads?: boolean
  readOnly?: boolean
  onControl: (action: 'pause' | 'resume' | 'clear') => void
  onVerify: (command: string | null) => void
  onLimit: (limit: number | null | 'default') => void
  onQuickCheck: (on: boolean) => void
}) {
  useLanguage()
  const row = waitingOnThreads ? ({ tone: 'idle', label: 'Waiting on threads' } as const) : goalRowStatus(goal)
  const state = waitingOnThreads ? t('Waiting on threads') : goalIdle(goal) ? t('Waiting') : t(STATE[goalState(goal)])
  const reason = row.tone === 'need' ? goalStripReason(goal) : ''
  const completed = goal.status === 'completed'
  return (
    <section
      className={cn('goal-strip flex min-w-0 flex-none flex-col border-b border-(--line)', completed && 'bg-ok/10')}
      data-status={row.tone}
      aria-label={t('Thread goal')}
    >
      <Button
        variant="ghost"
        className="goal-strip-summary h-8 min-h-8 w-full justify-start gap-2 rounded-none px-4 font-normal text-control"
        aria-expanded={open}
        aria-label={t('Goal: {0}', { 0: goal.objective })}
        onClick={onToggle}
      >
        <Target size={14} className={cn('flex-none', TONE[row.tone])} aria-hidden="true" />
        <span className="flex-none font-medium text-foreground">{t('Goal')}</span>
        <span className="min-w-0 flex-1 truncate text-left text-muted-foreground" title={goal.objective}>
          {goal.objective}
        </span>
        <span className={cn('max-w-[45%] flex-none truncate', TONE[row.tone])}>
          {reason ? `${state} (${reason})` : state}
        </span>
        {goal.turns > 0 && (
          <span className="flex-none text-caption text-muted-foreground tabular-nums">
            {t('turn {0}', { 0: goal.turns })}
          </span>
        )}
        <ChevronDown
          size={13}
          className={cn(
            'flex-none text-muted-foreground transition-transform motion-reduce:transition-none',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </Button>
      {open && (
        <div className="max-h-[50vh] overflow-y-auto px-4 pb-3 text-control">
          <GoalPanel
            goal={goal}
            waitingOnThreads={waitingOnThreads}
            readOnly={readOnly}
            onControl={onControl}
            onVerify={onVerify}
            onLimit={onLimit}
            onQuickCheck={onQuickCheck}
          />
        </div>
      )}
    </section>
  )
}
