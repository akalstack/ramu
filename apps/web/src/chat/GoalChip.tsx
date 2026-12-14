import { useEffect, useRef, useState } from 'react'
import {
  goalIdle,
  goalReason,
  goalRowStatus,
  goalState,
  type GoalRowView,
  type GoalState,
} from '@ramu/shared/chat/goalHold'
import { goalTurnsCopy, type ChatGoal } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ChevronDown, Target } from '@/icons'
import { cn } from 'cn'
import { t, useLanguage } from '../i18n'
import { useAppSettings } from '../settings/AppSettings'
import { GoalPanel } from './GoalBar'

const TONE: Record<GoalRowView['tone'], string> = {
  run: 'text-(--run)',
  need: 'text-need',
  ok: 'text-ok',
  idle: 'text-muted-foreground',
}

/** The state in a word: the chip already says it is the goal. */
const STATE: Record<GoalState, string> = {
  active: 'Active',
  completed: 'Completed',
  blocked: 'Blocked',
  paused: 'Paused',
  'turn-limit': 'Turn limit reached',
  limit: 'Limit reached',
}

/** How long a goal that just completed keeps its chip before the chip leaves. */
const COMPLETED_SHOWN_MS = 6000

/** Why a goal stands where it does, in a few words: the first line of its reason. */
export function goalChipReason(goal: Pick<ChatGoal, 'reason'>): string {
  const line = goalReason(goal.reason).split('\n')[0]!.trim()
  return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

/**
 * The goal the chip shows: a goal still open, or one that completed while this thread was on screen, for a few
 * seconds, so its end is seen before the chip leaves. A goal already complete when the thread opened shows nothing:
 * the transcript says where it ended.
 */
export function useShownGoal(goal: ChatGoal | null, done: boolean): ChatGoal | null {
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
 * The thread's goal as a chip in its header, beside Changes: the target tinted by state, the state and the turn it is
 * on of those it may take. Opening it shows the objective, why it stands there, the latest progress note and every
 * control (pause, resume, clear, turn limit).
 */
export function GoalChip({
  goal,
  open,
  onOpenChange,
  waitingOnThreads = false,
  readOnly = false,
  onControl,
  onLimit,
}: {
  goal: ChatGoal
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Blocked only while threads its agent started run: nothing for the person to answer. */
  waitingOnThreads?: boolean
  readOnly?: boolean
  onControl: (action: 'pause' | 'resume' | 'clear') => void
  onLimit: (limit: number | null | 'default') => void
}) {
  useLanguage()
  const row = waitingOnThreads ? ({ tone: 'idle', label: 'Waiting on threads' } as const) : goalRowStatus(goal)
  const state = waitingOnThreads ? t('Waiting on threads') : goalIdle(goal) ? t('Waiting') : t(STATE[goalState(goal)])
  const reason = row.tone === 'need' ? goalChipReason(goal) : ''
  const { preferences } = useAppSettings()
  const turns = goalTurnsCopy(goal, preferences.goals).short
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            type="button"
            className={cn(
              'goal-chip h-7 gap-1.5 px-2 font-normal text-control aria-expanded:bg-hover',
              goal.status === 'completed' && 'bg-ok/10',
            )}
            data-status={row.tone}
            aria-label={t('Goal: {0}', { 0: goal.objective })}
            title={[goal.objective, reason].filter(Boolean).join('\n\n')}
          />
        }
      >
        <Target size={14} className={cn('flex-none', TONE[row.tone])} aria-hidden="true" />
        <span className="header-label font-medium text-foreground">{t('Goal')}</span>
        <span className={TONE[row.tone]}>{state}</span>
        {turns && <span className="header-label text-caption text-muted-foreground tabular-nums">{t(...turns)}</span>}
        <ChevronDown size={13} className="flex-none text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        aria-label={t('Thread goal')}
        className="max-h-[60vh] w-[min(520px,calc(100vw-16px))] overflow-y-auto p-3 text-control"
      >
        <GoalPanel
          goal={goal}
          waitingOnThreads={waitingOnThreads}
          readOnly={readOnly}
          onControl={onControl}
          onLimit={onLimit}
        />
      </PopoverContent>
    </Popover>
  )
}
