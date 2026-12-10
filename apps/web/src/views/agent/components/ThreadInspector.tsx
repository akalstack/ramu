import { useEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import type { ChatGoal } from '@ramu/shared/types'
import type { StatusKind } from '@ramu/shared/tokens'
import { goalRowStatus, type GoalRowView } from '@ramu/shared/chat/goalHold'
import {
  INSPECTOR_CHECKS_SHOWN,
  WORK_CHECK_LABELS,
  inspectorChecks,
  type WorkCheckVerdict,
} from '@ramu/shared/workCards'
import { Button } from '@/components/desktop-button'
import { CHIP_CLASS } from '@/components/button-classes'
import { StatusGlyph } from '@/components/status-glyph'
import { CircleCheck, Target, X } from '@/icons'
import { GoalPanel } from '../../../chat/GoalBar'
import { formatKeys } from '../../../commands'
import { openReview, useReviews } from '../../../git/reviews'
import { useGitChanges } from '../../../git/useGitChangeCount'
import { t, useLanguage } from '../../../i18n'
import { CHECK_TONE, useThreadCard } from '../../../ramu/WorkCard'
import { useWorkspace } from '../../../workspace/workspace'
import { ICON_BUTTON_CLASS } from '../styles'

const CHECK_GLYPH: Record<WorkCheckVerdict, StatusKind> = {
  passed: 'done',
  failed: 'failed',
  running: 'running',
  stale: 'needs-you',
  masked: 'idle',
  'no-tests': 'needs-you',
}

const GOAL_ROW_TONE: Record<GoalRowView['tone'], string> = {
  run: 'text-(--run)',
  need: 'text-need',
  ok: 'text-ok',
  idle: 'text-muted-foreground',
}

/**
 * The thread's goal as a chip in its header: the target tinted by state, "Goal", and the state unless it runs, with the
 * objective on hover. It opens the inspector, where the goal reads in full with its controls and turn limit.
 */
export function GoalChip({
  goal,
  open,
  onOpen,
}: {
  goal: ChatGoal
  /** Whether the inspector holding the full goal is open. */
  open: boolean
  onOpen: () => void
}) {
  useLanguage()
  const row = goalRowStatus(goal)
  const short = row.tone === 'run' ? null : t(row.label)
  return (
    <Button
      variant="ghost"
      className={cn(
        CHIP_CLASS,
        'goal-chip header-fit max-w-[220px] flex-none gap-1.5 aria-pressed:bg-hover aria-pressed:text-foreground',
      )}
      aria-pressed={open}
      aria-label={t('Goal: {0}', { 0: goal.objective })}
      title={goal.objective}
      onClick={onOpen}
    >
      <Target size={13} className={cn('flex-none', GOAL_ROW_TONE[row.tone])} aria-hidden="true" />
      <span className="header-label text-foreground">{t('Goal')}</span>
      {short && (
        <span
          className={cn('truncate', row.tone === 'need' || row.tone === 'ok' ? GOAL_ROW_TONE[row.tone] : undefined)}
        >
          {short}
        </span>
      )}
    </Button>
  )
}

/**
 * The thread inspector on the right (⌘\\): its Goal with every control and the Checks the host saw by exit code. Changes
 * live in the header's Changes tab, with Review changes (⌘D).
 */
export function ThreadInspector({
  sessionId,
  taskId,
  goal,
  waitingOnThreads,
  readOnly,
  onGoalControl,
  onGoalVerify,
  onGoalLimit,
  onGoalQuickCheck,
  onClose,
}: {
  sessionId: string
  taskId: string | undefined
  goal: ChatGoal | null
  waitingOnThreads: boolean
  readOnly: boolean
  onGoalControl: (action: 'pause' | 'resume' | 'clear') => void
  onGoalVerify: (command: string | null) => void
  onGoalLimit: (limit: number | null | 'default') => void
  onGoalQuickCheck: (on: boolean) => void
  onClose: () => void
}) {
  useLanguage()
  const card = useThreadCard(taskId ?? null).data
  const read = card && 'card' in card ? card.card : null
  const [allChecks, setAllChecks] = useState(false)
  useEffect(() => {
    setAllChecks(false)
  }, [sessionId, taskId])
  const checks = read ? inspectorChecks(read.checks) : []
  const shownChecks = allChecks ? checks : checks.slice(0, INSPECTOR_CHECKS_SHOWN)
  const hiddenChecks = checks.length - shownChecks.length
  return (
    <aside
      className="thread-inspector flex w-[300px] min-w-0 flex-none flex-col overflow-y-auto border-l border-(--line) text-control"
      aria-label={t('Inspector')}
    >
      <section className="flex flex-col gap-2 border-b border-(--line) p-4" aria-label={t('Goal')}>
        <header className="flex items-center gap-2 text-muted-foreground">
          <Target size={14} aria-hidden="true" />
          <h3 className="m-0 flex-1 text-control font-medium">{t('Goal')}</h3>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('Close inspector')}
            title={`${t('Close inspector')} (${formatKeys('mod+\\')})`}
            onClick={onClose}
          >
            <X size={14} />
          </Button>
        </header>
        {goal ? (
          <GoalPanel
            goal={goal}
            waitingOnThreads={waitingOnThreads}
            readOnly={readOnly}
            onControl={onGoalControl}
            onVerify={onGoalVerify}
            onLimit={onGoalLimit}
            onQuickCheck={onGoalQuickCheck}
          />
        ) : (
          <p className="m-0 text-muted-foreground">{t('No goal. Type /goal to give the thread one.')}</p>
        )}
      </section>
      <section className="flex flex-col gap-1 p-4" aria-label={t('Checks')}>
        <header className="flex items-center gap-2 text-muted-foreground">
          <CircleCheck size={14} aria-hidden="true" />
          <h3 className="m-0 flex-1 text-control font-medium">{t('Checks')}</h3>
          {checks.length > 0 && <span className="text-caption tabular-nums">{checks.length}</span>}
        </header>
        {checks.length ? (
          <>
            <ul className="m-0 flex list-none flex-col p-0">
              {shownChecks.map((check) => (
                <li key={check.command} className="flex h-8 min-w-0 items-center gap-2">
                  <StatusGlyph status={CHECK_GLYPH[check.verdict]} label={null} />
                  <span className="min-w-0 flex-1 truncate font-mono text-caption" title={check.command}>
                    {check.command}
                  </span>
                  <span className={cn('flex-none text-caption', CHECK_TONE[check.verdict])}>
                    {t(WORK_CHECK_LABELS[check.verdict])}
                  </span>
                </li>
              ))}
            </ul>
            {checks.length > INSPECTOR_CHECKS_SHOWN && (
              <Button
                variant="link"
                className="mt-0.5 self-start text-caption"
                onClick={() => setAllChecks((shown) => !shown)}
              >
                {allChecks ? t('Show less') : t('Show {0} more', { 0: hiddenChecks })}
              </Button>
            )}
          </>
        ) : (
          <p className="m-0 text-muted-foreground">{t('No checks ran yet.')}</p>
        )}
      </section>
    </aside>
  )
}

/**
 * What Review changes (⌘D) opens for a thread: its own changes when its agent changed files, else Source Control while the
 * checkout has any. Null when there is nothing to review. ⌘D runs it while the thread is shown.
 */
export function useReviewChanges(sessionId: string, taskId: string | undefined) {
  const ws = useWorkspace()
  const { reviews } = useReviews()
  const review = reviews.find((entry) => entry.sessionId === sessionId && entry.files.length > 0)
  const checkout = useGitChanges(taskId ?? null, taskId ? (ws.bindings[taskId] ?? []) : [])
  const open = review
    ? () => openReview(ws, { id: review.id, taskId: review.taskId })
    : checkout.count > 0
      ? () => ws.setSidebar('scm')
      : null
  return open
}

/** Runs Review changes when ⌘D asks for it while this thread is shown. */
export function useReviewShortcut(open: (() => void) | null, visible: boolean) {
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    if (!visible) return
    const run = () => latest.current?.()
    window.addEventListener('ramu:review-changes', run)
    return () => window.removeEventListener('ramu:review-changes', run)
  }, [visible])
}
