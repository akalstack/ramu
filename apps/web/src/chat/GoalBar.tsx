import { TOOL_DISCLOSURE_PANEL_CLASS, WORK_ROW_TAG_CLASS } from '../views/agent/styles'
import { StatusGlyph } from '@/components/status-glyph'
import type { StatusKind } from '@ramu/shared/tokens'
import { GoalLoopLine } from './GoalLoopLine'
import { useState } from 'react'
import { ChevronDown, ChevronRight, CircleAlert, CirclePause, Clock3, Pause, Play, Target, X } from '@/icons'
import { ChatActivityButton } from './ChatActivity'
import { Button } from '@/components/desktop-button'
import { ClampedText } from '@/components/clamped-text'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { GOAL_LIMIT_CHOICES, goalLimitNotice, goalTurnsCopy, type ChatGoal } from '@ramu/shared/types'
import { goalNoteCopy, type GoalChange, type GoalChangeType } from '@ramu/shared/chat/goalHistory'
import { t, useLanguage } from '../i18n'
import { Dialog, Dropdown, Menu } from '../Menu'
import { useAppSettings } from '../settings/AppSettings'
import { resumeTime } from '../models/limitCopy'
import { goalContinues, goalIdle, goalReason, goalState, isLimitHold } from '@ramu/shared/chat/goalHold'
import { goalLabel } from './goalLabels'

/** A goal's state as the one status glyph: done, waiting on you (blocked, a limit), paused or waiting its turn, or running. */
const goalGlyph = (goal: ChatGoal, waitingOnThreads: boolean): StatusKind => {
  const state = goalState(goal)
  if ((waitingOnThreads && state !== 'completed') || goalIdle(goal)) return 'idle'
  return state === 'completed'
    ? 'done'
    : state === 'blocked' || state === 'turn-limit' || state === 'limit'
      ? 'needs-you'
      : state === 'paused'
        ? 'idle'
        : 'running'
}

function GoalDetails({ goal, onLimit }: { goal: ChatGoal; onLimit?: (limit: number | null | 'default') => void }) {
  const { preferences } = useAppSettings()
  const fallback = preferences.goals.maxTurns
  const value = goal.maxTurns === undefined ? 'default' : goal.maxTurns === null ? 'none' : String(goal.maxTurns)
  const reason = goalReason(goal.reason)
  const turns = goalTurnsCopy(goal, preferences.goals).long
  return (
    <div className="goal-details flex flex-col gap-1.5 pl-[22px]">
      {/* An objective runs to thousands of characters: six lines keep the state and limit below in view. */}
      <ClampedText text={goal.objective} className="goal-objective-full text-foreground" />
      {reason && <ClampedText text={reason} className="goal-reason text-muted-foreground" />}
      {goal.resumedBy && goal.status !== 'completed' && (
        <span className="text-caption text-muted-foreground [overflow-wrap:anywhere]">
          {t('Resumed by “{0}”', { '0': goal.resumedBy.title })}
        </span>
      )}
      {goal.status !== 'completed' && <GoalLoopLine goal={goal} />}
      {turns && <span className="goal-turns text-caption text-muted-foreground tabular-nums">{t(...turns)}</span>}
      <span className="goal-meta flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-caption">
        {onLimit && (
          <>
            {t('Turn limit')}
            {/* This goal only: Settings keep the limit every other goal starts with. */}
            <Dropdown
              label={t('Turn limit for this goal')}
              value={value}
              options={[
                {
                  value: 'default',
                  label:
                    fallback === null
                      ? t('Settings default (no limit)')
                      : t('Settings default ({0})', { '0': fallback }),
                },
                ...[...new Set([...GOAL_LIMIT_CHOICES, ...(goal.maxTurns ? [goal.maxTurns] : [])])]
                  .sort((a, b) => a - b)
                  .map((n) => ({ value: String(n), label: t('Limit {0}', { '0': n }) })),
                { value: 'none', label: t('No limit') },
              ]}
              onChange={(next) => onLimit(next === 'default' ? 'default' : next === 'none' ? null : Number(next))}
              className="h-6! min-h-6! w-auto! min-w-0! text-caption"
            />
          </>
        )}
        {isLimitHold(goal) && goal.retryAt ? ` · ${t('Resumes around {0}', { '0': resumeTime(goal.retryAt) })}` : ''}
      </span>
    </div>
  )
}

/**
 * Above the message box while a goal is stopped at its turn limit, as a usage limit is: the thread looks finished
 * otherwise, and only the Goal chip's icon said it was not.
 */
export function GoalLimitNote({
  goal,
  onResume,
  onLimit,
  readOnly = false,
}: {
  goal: ChatGoal
  onResume: () => void
  onLimit: (limit: number | null) => void
  readOnly?: boolean
}) {
  useLanguage()
  const { preferences } = useAppSettings()
  const notice = goalLimitNotice(goal, preferences.goals)
  if (!notice) return null
  return (
    <div
      role="status"
      title={goal.objective}
      className="provider-wait flex flex-wrap items-center gap-2 min-h-7 px-1 text-caption"
    >
      <CircleAlert size={14} className="flex-none text-need" aria-hidden="true" />
      <strong className="flex-none font-medium text-need">{t('Goal needs you')}</strong>
      <span className="min-w-48 flex-1 break-words text-muted-foreground">
        {t('It stopped at its turn limit before it was finished')}
      </span>
      <Button size="xs" className="h-6 min-h-6 flex-none px-2 py-0 text-caption" disabled={readOnly} onClick={onResume}>
        {t('Resume')}
      </Button>
      <Menu
        disabled={readOnly}
        label={t('Raise limit')}
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover flex-none h-6 gap-1 px-1.5 text-caption font-normal"
        align="end"
        icon={
          <>
            <span>{t('Raise limit')}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </>
        }
        items={[
          ...notice.raise.map((limit) => ({
            key: String(limit),
            label: t('Limit {0}', { '0': limit }),
            onSelect: () => onLimit(limit),
          })),
          { key: 'none', label: t('No limit'), onSelect: () => onLimit(null) },
        ]}
      />
    </div>
  )
}

/**
 * The thread's goal in full, under the goal strip (⌘\\): its state, the objective, why it stands where it does, its
 * turns and turn limit, and Pause or Resume and Clear.
 */
export function GoalPanel({
  goal,
  onControl,
  onLimit,
  readOnly = false,
  waitingOnThreads = false,
}: {
  readOnly?: boolean
  goal: ChatGoal
  /** Blocked only while threads its agent started run: nothing for the person to answer. */
  waitingOnThreads?: boolean
  onControl: (action: 'pause' | 'resume' | 'clear') => void
  /** Sets how many automatic turns this goal may take: a number, null for none, or `default` for Settings'. */
  onLimit?: (limit: number | null | 'default') => void
}) {
  useLanguage()
  // Clearing ends what may be hours of automatic work and cannot be undone, so it is confirmed.
  const [clearing, setClearing] = useState(false)
  const active = goalContinues(goal)
  return (
    <div
      className="goal-panel flex min-w-0 flex-col gap-1"
      data-status={waitingOnThreads || goalIdle(goal) ? 'waiting' : goalState(goal)}
      aria-label={t('Thread goal')}
    >
      <div className="flex min-w-0 items-center gap-2">
        <StatusGlyph status={goalGlyph(goal, waitingOnThreads)} label={null} className="goal-icon" />
        <strong className="goal-status min-w-0 flex-1 truncate font-medium text-foreground">
          {t(waitingOnThreads ? 'Waiting on threads' : goalIdle(goal) ? 'Waiting' : goalLabel(goal))}
        </strong>
        {goal.status !== 'completed' && (
          <Button
            disabled={readOnly}
            variant="ghost"
            size="icon-xs"
            className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon flex-none justify-center p-0 size-(--action-compact) goal-action [&:hover:not(:disabled)]:text-foreground rounded-(--radius-s)"
            aria-label={active ? t('Pause goal') : t('Resume goal')}
            title={active ? t('Pause goal') : t('Resume goal')}
            onClick={() => onControl(active ? 'pause' : 'resume')}
          >
            {active ? <Pause size={14} /> : <Play size={14} />}
          </Button>
        )}
        <Button
          disabled={readOnly}
          variant="ghost"
          size="icon-xs"
          className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon flex-none justify-center p-0 size-(--action-compact) goal-action [&:hover:not(:disabled)]:text-foreground rounded-(--radius-s)"
          aria-label={t('Clear goal')}
          title={t('Clear goal')}
          onClick={() => setClearing(true)}
        >
          <X size={14} />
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
              'The thread stops working toward it on its own. Its messages and changes stay; start another with /goal.',
            )}
          </p>
        </Dialog>
      )}
      <GoalDetails goal={goal} onLimit={readOnly ? undefined : onLimit} />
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
