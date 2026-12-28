import { useEffect, useRef, useState } from 'react'
import { goalReasons, goalRowStatus, type GoalRowView } from '@ramu/shared/chat/goalHold'
import { type ChatGoal } from '@ramu/shared/types'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Target } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Row, RowArrow, SUMMARY_POPOVER } from '../workspace/summaryParts'
import { GoalPanel } from './GoalBar'
import { GOAL_TONE, GoalStateText } from './GoalStateText'

/** How long a goal that just completed keeps its chip before the chip leaves. */
const COMPLETED_SHOWN_MS = 6000

/** Why a goal stands where it does, in a few words: the first line of its reason. */
export function goalChipReason(goal: Parameters<typeof goalReasons>[0]): string {
  const line = (goalReasons(goal)[0] ?? '').split('\n')[0]!.trim()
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
 * The thread's goal as a row of its summary: the target tinted by state, the goal's own words, its state and an arrow.
 * It opens the whole objective, why it stands where it does, and Pause, Resume and Clear.
 */
export function GoalChip({
  goal,
  open,
  onOpenChange,
  waitingOnThreads = false,
  readOnly = false,
  onControl,
}: {
  goal: ChatGoal
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Blocked only while threads its agent started run: nothing for the person to answer. */
  waitingOnThreads?: boolean
  readOnly?: boolean
  onControl: (action: 'pause' | 'resume' | 'clear') => void
}) {
  useLanguage()
  const row: GoalRowView = waitingOnThreads ? { tone: 'idle', label: 'Waiting on threads' } : goalRowStatus(goal)
  const reason = row.tone === 'need' ? goalChipReason(goal) : ''
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Row
            icon={<Target data-tinted className={GOAL_TONE[row.tone]} aria-hidden="true" />}
            className="goal-chip"
            aria-label={`${t('Goal: {0}', { 0: goal.objective })} · ${t(row.label, row.values)}`}
            title={[goal.objective, reason].filter(Boolean).join('\n\n')}
            value={
              <>
                <GoalStateText view={row} />
                <RowArrow open={open} />
              </>
            }
          >
            <span className="min-w-0 truncate">{goal.objective}</span>
          </Row>
        }
      />
      <PopoverContent {...SUMMARY_POPOVER} aria-label={t('Thread goal')}>
        <GoalPanel goal={goal} state={row} readOnly={readOnly} onControl={onControl} />
      </PopoverContent>
    </Popover>
  )
}
