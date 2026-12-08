import { useEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import type { ChatGoal } from '@ramu/shared/types'
import type { StatusKind } from '@ramu/shared/tokens'
import { goalRowStatus, type GoalRowView } from '@ramu/shared/chat/goalHold'
import {
  INSPECTOR_CHECKS_SHOWN,
  INSPECTOR_FILES_SHOWN,
  WORK_CHECK_LABELS,
  inspectorChecks,
  type WorkCheckVerdict,
} from '@ramu/shared/workCards'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { CircleCheck, FileDiff, Target, X } from '@/icons'
import { GoalPanel } from '../../../chat/GoalBar'
import { formatKeys } from '../../../commands'
import { openReview, useReviews } from '../../../git/reviews'
import { useGitChanges } from '../../../git/useGitChangeCount'
import { formatLocale, t, useLanguage } from '../../../i18n'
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

const GOAL_ROW_BAR: Record<GoalRowView['tone'], string> = {
  run: 'bg-(--run)',
  need: 'bg-need',
  ok: 'bg-ok',
  idle: 'bg-(--text-3)',
}

/** The goal pinned under the thread's header: what it works toward, its state and turn progress, opening the inspector. */
export function GoalRow({
  goal,
  limit,
  onOpen,
}: {
  goal: ChatGoal
  /** The goal's turn limit, from the goal or Settings; null is no limit. */
  limit: number | null
  onOpen: () => void
}) {
  useLanguage()
  const row = goalRowStatus(goal, limit)
  return (
    <Button
      variant="ghost"
      className="goal-row relative flex h-9 w-full min-w-0 flex-none cursor-default items-center justify-start gap-2 rounded-none border-0 border-b border-(--line) bg-(--fill) px-4 text-left text-control font-normal hover:bg-hover"
      title={goal.objective}
      onClick={onOpen}
    >
      <Target size={14} className={cn('flex-none', GOAL_ROW_TONE[row.tone])} aria-hidden="true" />
      <span className="flex-none font-semibold text-foreground">{t('Goal')}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{goal.objective}</span>
      <span className="flex flex-none items-center gap-1.5 text-caption tabular-nums text-muted-foreground">
        <span className={row.tone === 'need' || row.tone === 'ok' ? GOAL_ROW_TONE[row.tone] : undefined}>
          {t(row.label, row.values)}
        </span>
        {row.turns && (
          <>
            <span aria-hidden="true">·</span>
            <span>{t(row.turns.label, row.turns.values)}</span>
          </>
        )}
      </span>
      {row.progress !== null && (
        <span
          aria-hidden="true"
          className={cn('pointer-events-none absolute bottom-0 left-0 h-[2px]', GOAL_ROW_BAR[row.tone])}
          style={{ width: `${Math.round(row.progress * 100)}%` }}
        />
      )}
    </Button>
  )
}

/**
 * The thread inspector on the right (⌘\\): its Goal with every control, the Checks the host saw by exit code, and the
 * Changes with their line totals and Review changes (⌘D). Edited files are listed once the turn ends, as the transcript
 * does.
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
  const ws = useWorkspace()
  const card = useThreadCard(taskId ?? null).data
  const read = card && 'card' in card ? card.card : null
  const checkout = useGitChanges(taskId ?? null, taskId ? (ws.bindings[taskId] ?? []) : [], true)
  const review = useReviewChanges(sessionId, taskId)
  const [allChecks, setAllChecks] = useState(false)
  const [allFiles, setAllFiles] = useState(false)
  useEffect(() => {
    setAllChecks(false)
    setAllFiles(false)
  }, [sessionId, taskId])
  const checks = read ? inspectorChecks(read.checks) : []
  const shownChecks = allChecks ? checks : checks.slice(0, INSPECTOR_CHECKS_SHOWN)
  const hiddenChecks = checks.length - shownChecks.length
  const files = read?.files ?? []
  const shownFiles = allFiles ? files : files.slice(0, INSPECTOR_FILES_SHOWN)
  const hiddenFiles = files.length - shownFiles.length
  const lines = (n: number) => n.toLocaleString(formatLocale())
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
      <section className="flex flex-col gap-1 border-b border-(--line) p-4" aria-label={t('Checks')}>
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
      <section className="flex flex-col gap-1 p-4" aria-label={t('Changes')}>
        <header className="flex items-center gap-2 text-muted-foreground">
          <FileDiff size={14} aria-hidden="true" />
          <h3 className="m-0 flex-1 text-control font-medium">{t('Changes')}</h3>
          {(checkout.added > 0 || checkout.removed > 0) && (
            <span
              className="inline-flex gap-1.5 text-caption tabular-nums"
              aria-label={t('{0} lines added, {1} lines removed', { '0': checkout.added, '1': checkout.removed })}
            >
              <span className="text-ok">+{lines(checkout.added)}</span>
              <span className="text-bad">−{lines(checkout.removed)}</span>
            </span>
          )}
        </header>
        {/* Files are the turn's outcome: listed once the thread stops, not while they are still changing. */}
        {read?.working ? (
          <p className="m-0 text-muted-foreground">{t('Listed when the turn ends.')}</p>
        ) : files.length ? (
          <>
            <ul className="m-0 flex list-none flex-col p-0">
              {shownFiles.map((file) => (
                <li
                  key={`${file.repoName}/${file.path}`}
                  className="flex h-7 min-w-0 items-center font-mono text-caption"
                  title={file.path}
                >
                  <span className="min-w-0 truncate [direction:rtl] text-left">
                    <bdi dir="ltr">{file.path}</bdi>
                  </span>
                </li>
              ))}
            </ul>
            {files.length > INSPECTOR_FILES_SHOWN && (
              <Button
                variant="link"
                className="mt-0.5 self-start text-caption"
                onClick={() => setAllFiles((shown) => !shown)}
              >
                {allFiles ? t('Show less') : t('Show {0} more', { 0: hiddenFiles })}
              </Button>
            )}
          </>
        ) : (
          <p className="m-0 text-muted-foreground">{t('No changes yet.')}</p>
        )}
        {review && (
          <Button variant="outline" size="sm" className="review-changes mt-2 gap-1.5 self-start" onClick={review}>
            {t('Review changes')}
            <kbd className="font-sans text-caption text-(--text-3)">{formatKeys('mod+d')}</kbd>
          </Button>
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
