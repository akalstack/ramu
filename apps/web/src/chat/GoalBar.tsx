import { TOOL_DISCLOSURE_PANEL_CLASS, WORK_ROW_TAG_CLASS } from '../views/agent/styles'
import { StatusGlyph } from '@/components/status-glyph'
import { GoalLoopLine } from './GoalLoopLine'
import { useState } from 'react'
import { cn } from 'cn'
import { ChevronRight, CircleAlert, CirclePause, Clock3, Pause, Play, Target, Trash2, X } from '@/icons'
import { ChatActivityButton } from './ChatActivity'
import { Button } from '@/components/desktop-button'
import { ClampedText } from '@/components/clamped-text'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { ChatGoal } from '@ramu/shared/types'
import { goalNoteCopy, type GoalChange, type GoalChangeType } from '@ramu/shared/chat/goalHistory'
import { t, useLanguage } from '../i18n'
import { Dialog } from '../Menu'
import { resumeTime } from '../models/limitCopy'
import { goalContinues, goalReason, isLimitHold } from '@ramu/shared/chat/goalHold'

/** Everything a goal says beside its state: its objective, why it stands where it does and how far its loop is. */
function GoalDetails({ goal, whole = false }: { goal: ChatGoal; whole?: boolean }) {
  const reason = goalReason(goal.reason)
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
 * The thread's goal in full, under its row in the summary (⌘\\), which already names its state: the objective, why it
 * stands where it does, and Pause or Resume. Clear goal sits apart from them, since it ends the goal.
 */
export function GoalPanel({
  goal,
  onControl,
  readOnly = false,
}: {
  readOnly?: boolean
  goal: ChatGoal
  onControl: (action: 'pause' | 'resume' | 'clear') => void
}) {
  useLanguage()
  // Clearing ends what may be hours of automatic work and cannot be undone, so it is confirmed.
  const [clearing, setClearing] = useState(false)
  const active = goalContinues(goal)
  return (
    <div className="goal-panel flex min-h-0 min-w-0 flex-col" aria-label={t('Thread goal')}>
      <div className="min-h-0 overflow-y-auto px-4 py-3">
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

/** A finished goal sits in the transcript where the work ended, as quiet as the turn's tool rows. */
export function GoalDone({ goal, onOpenGoal }: { goal: ChatGoal; onOpenGoal?: () => void }) {
  useLanguage()
  return (
    <Collapsible
      className="goal-done chat-activity-disclosure grid grid-cols-[minmax(0,1fr)_auto] items-center [&_.goal-details]:pl-[22px] [&_.goal-details]:text-chat"
      aria-label={t('Thread goal')}
    >
      <CollapsibleTrigger render={<ChatActivityButton />}>
        <StatusGlyph status="done" label={null} className="goal-icon" />
        <span className="tool-group-label text-[length:inherit]">{t('Goal completed')}</span>
        <span
          className="goal-objective chat-activity-meta flex-initial min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
          title={goal.objective}
        >
          {goal.objective}
        </span>
        <ChevronRight
          size={14}
          className="caret [&.open]:[transform:rotate(90deg)] [:is(.tool-group,_.tool)_>_[data-slot='collapsible-trigger']:is(:hover,_:focus-visible)_&]:opacity-100 [:is(.tool-group,_.tool)[data-open]_>_[data-slot='collapsible-trigger']_>_&]:[transform:rotate(90deg)] text-muted-foreground flex-none [transition:transform_0.15s_var(--ease)]"
        />
      </CollapsibleTrigger>
      {onOpenGoal && (
        <Button variant="ghost" size="sm" className={WORK_ROW_TAG_CLASS} title={t('Open goal')} onClick={onOpenGoal}>
          {t('Goal')}
        </Button>
      )}
      <CollapsibleContent className={`${TOOL_DISCLOSURE_PANEL_CLASS} col-span-full min-w-0`}>
        <GoalDetails goal={goal} />
      </CollapsibleContent>
    </Collapsible>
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

/** A turning point in a goal's life, left in the transcript where it happened. Same quiet line as a finished goal. */
export function GoalNote({ change, onOpenGoal }: { change: GoalChange; onOpenGoal?: () => void }) {
  useLanguage()
  const { Icon, tone } = NOTE_STYLE[change.type]
  return (
    <Collapsible
      className="goal-note chat-activity-disclosure grid grid-cols-[minmax(0,1fr)_auto] items-center [&_.goal-details]:pl-[22px] [&_.goal-details]:text-chat"
      aria-label={t('Thread goal')}
    >
      <CollapsibleTrigger render={<ChatActivityButton />}>
        <Icon size={14} className={`goal-icon ${tone}`} />
        <span className="tool-group-label text-[length:inherit]">{t(...goalNoteCopy(change))}</span>
        <span
          className="goal-objective chat-activity-meta flex-initial min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
          title={change.goal.objective}
        >
          {change.goal.objective}
        </span>
        <ChevronRight
          size={14}
          className="caret flex-none text-muted-foreground [transition:transform_0.15s_var(--ease)] [[data-open]>_[data-slot='collapsible-trigger']_&]:[transform:rotate(90deg)]"
        />
      </CollapsibleTrigger>
      {onOpenGoal && (
        <Button variant="ghost" size="sm" className={WORK_ROW_TAG_CLASS} title={t('Open goal')} onClick={onOpenGoal}>
          {t('Goal')}
        </Button>
      )}
      <CollapsibleContent className={`${TOOL_DISCLOSURE_PANEL_CLASS} col-span-full min-w-0`}>
        <GoalDetails goal={change.goal} />
      </CollapsibleContent>
    </Collapsible>
  )
}
