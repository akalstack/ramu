import { GoalLoopLine } from './GoalLoopLine'
import { useState } from 'react'
import { cn } from 'cn'
import { CircleAlert, CirclePause, Clock3, Pause, Play, Target, Trash2, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ClampedText } from '@/components/clamped-text'
import type { ChatGoal } from '@ramu/shared/types'
import { goalNoteCopy, goalRunNote, type GoalChange, type GoalChangeType } from '@ramu/shared/chat/goalHistory'
import { t, useLanguage } from '../i18n'
import { Dialog } from '../Menu'
import { TranscriptRow } from './TranscriptRow'
import { resumeTime } from '../models/limitCopy'
import { goalContinues, goalReasons, goalRowStatus, isLimitHold, type GoalRowView } from '@ramu/shared/chat/goalHold'
import { GoalStateText } from './GoalStateText'

/** Everything a goal says beside its state: its objective, why it stands where it does and how far its loop is. */
export function GoalDetails({ goal, whole = false }: { goal: ChatGoal; whole?: boolean }) {
  // The agent and the provider's loop often give the same reason: the newest shows, the other waits behind Show more.
  const [reason, earlier] = goalReasons(goal)
  const [more, setMore] = useState(false)
  // In the transcript an objective of thousands of characters is held to six lines; a popover scrolls it whole.
  const text = (value: string, className: string) =>
    whole ? (
      <p className={cn('m-0 whitespace-pre-wrap [overflow-wrap:anywhere] select-text', className)}>{value}</p>
    ) : (
      <ClampedText text={value} className={className} />
    )
  return (
    <div className="goal-details flex flex-col gap-1.5">
      {text(goal.objective, 'goal-objective-full text-foreground')}
      {reason && text(reason, 'goal-reason text-muted-foreground')}
      {earlier && more && text(earlier, 'goal-reason-earlier text-muted-foreground')}
      {earlier && (
        <Button
          variant="ghost"
          size="xs"
          className="-ml-2 self-start font-normal"
          aria-expanded={more}
          onClick={() => setMore((open) => !open)}
        >
          {more ? t('Show less') : t('Show more')}
        </Button>
      )}
      {goal.resumedBy && goal.status !== 'completed' && (
        <span className="text-caption text-muted-foreground [overflow-wrap:anywhere]">
          {t('Resumed by “{0}”', { '0': goal.resumedBy.title })}
        </span>
      )}
      {goal.status !== 'completed' && <GoalLoopLine goal={goal} />}
      {isLimitHold(goal) && goal.retryAt && (
        <span className="goal-meta text-caption text-muted-foreground">
          {t('Resumes around {0}', { '0': resumeTime(goal.retryAt) })}
        </span>
      )}
    </div>
  )
}

/**
 * The thread's goal in full, under its row in the summary (⌘\\): its state, the objective, why it stands where it
 * does, and Pause or Resume. Clear goal sits apart from them, since it ends the goal.
 */
export function GoalPanel({
  goal,
  state = goalRowStatus(goal),
  onControl,
  readOnly = false,
}: {
  readOnly?: boolean
  goal: ChatGoal
  /** Its state as the row that opened it says it. */
  state?: GoalRowView
  onControl: (action: 'pause' | 'resume' | 'clear') => void
}) {
  useLanguage()
  // Clearing ends what may be hours of automatic work and cannot be undone, so it is confirmed.
  const [clearing, setClearing] = useState(false)
  const active = goalContinues(goal)
  return (
    <div className="goal-panel flex min-h-0 min-w-0 flex-col" aria-label={t('Thread goal')}>
      <div className="min-h-0 overflow-y-auto px-4 py-3">
        <GoalStateText view={state} className="mb-1.5 block text-caption font-medium" />
        <GoalDetails goal={goal} whole />
      </div>
      <div className="flex flex-none items-center gap-1 border-t border-(--line) p-2">
        {goal.status !== 'completed' && (
          <Button
            disabled={readOnly}
            variant="ghost"
            className="px-2 text-foreground"
            onClick={() => onControl(active ? 'pause' : 'resume')}
          >
            {active ? <Pause /> : <Play />}
            {active ? t('Pause goal') : t('Resume goal')}
          </Button>
        )}
        <Button
          disabled={readOnly}
          variant="ghost"
          className="ml-auto px-2 hover:text-bad"
          onClick={() => setClearing(true)}
        >
          <Trash2 />
          {t('Clear goal')}
        </Button>
      </div>
      {clearing && (
        <Dialog
          title={t('Clear this goal?')}
          confirmLabel={t('Clear goal')}
          danger
          onConfirm={() => {
            setClearing(false)
            onControl('clear')
          }}
          onCancel={() => setClearing(false)}
        >
          <p className="m-0">
            {t(
              'A turn already running finishes, then the thread stops working toward it. Its messages and changes stay.',
            )}
          </p>
        </Dialog>
      )}
    </div>
  )
}

/** Opens the goal, at the foot of its opened row in the transcript. */
const openGoalAction = (onOpenGoal: (() => void) | undefined) =>
  onOpenGoal && (
    <Button variant="ghost" size="xs" className="-ml-2 self-start" onClick={onOpenGoal}>
      {t('Open goal')}
    </Button>
  )

/** A finished goal sits in the transcript where the work ended. */
export function GoalDone({ goal, onOpenGoal }: { goal: ChatGoal; onOpenGoal?: () => void }) {
  useLanguage()
  return (
    <TranscriptRow
      label={t('Thread goal')}
      glyph="done"
      state={{ text: t('Goal completed'), tone: 'good' }}
      title={goal.objective}
    >
      <GoalDetails goal={goal} />
      {openGoalAction(onOpenGoal)}
    </TranscriptRow>
  )
}

const NOTE_STYLE: Record<GoalChangeType, { Icon: typeof Target; tone: string }> = {
  set: { Icon: Target, tone: 'text-brand' },
  edited: { Icon: Target, tone: 'text-brand' },
  paused: { Icon: CirclePause, tone: 'text-muted-foreground' },
  resumed: { Icon: Play, tone: 'text-brand' },
  blocked: { Icon: CircleAlert, tone: 'text-need' },
  waiting: { Icon: Clock3, tone: 'text-muted-foreground' },
  stalled: { Icon: CircleAlert, tone: 'text-need' },
  'turn-limit': { Icon: CircleAlert, tone: 'text-need' },
  closed: { Icon: CirclePause, tone: 'text-muted-foreground' },
  cleared: { Icon: X, tone: 'text-muted-foreground' },
}

/**
 * A turning point in a goal's life, left in the transcript where it happened. Several with no work between them are one
 * row: the newest, how many there were, and the `earlier` ones when it is opened.
 */
export function GoalNote({
  change,
  earlier = [],
  onOpenGoal,
}: {
  change: GoalChange
  earlier?: readonly GoalChange[]
  onOpenGoal?: () => void
}) {
  useLanguage()
  const { Icon, tone } = NOTE_STYLE[change.type]
  const run = goalRunNote([...earlier, change])
  return (
    <TranscriptRow
      label={t('Thread goal')}
      icon={<Icon className={tone} />}
      state={{ text: t(...goalNoteCopy(change)), tone: 'muted' }}
      title={change.goal.objective}
      aside={run && <span className={run.troubled ? 'text-need' : undefined}>{t(run.text, run.values)}</span>}
    >
      <GoalDetails goal={change.goal} />
      {earlier.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-caption text-muted-foreground" data-goal-earlier="">
          {earlier.map((each, index) => (
            <li key={index}>{t(...goalNoteCopy(each))}</li>
          ))}
        </ul>
      )}
      {openGoalAction(onOpenGoal)}
    </TranscriptRow>
  )
}
