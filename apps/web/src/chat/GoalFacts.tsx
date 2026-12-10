import type { ChatGoal } from '@ramu/shared/types'
import { goalFacts, goalLoop, quickCheckState } from '@ramu/shared/chat/goalHistory'
import { providerName } from '@ramu/shared/providers/providers'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'
import { checkOutcomeCopy, quickOutcomeCopy } from './goalLabels'

const code = 'font-mono text-caption [overflow-wrap:anywhere] select-text'

/**
 * The quick check after each turn, in one quiet line: how the latest run ended and when, with the switch that turns it
 * off for this goal. Absent when the project's ramu.json names none.
 */
export function GoalQuickCheck({ goal, onToggle }: { goal: ChatGoal; onToggle?: (on: boolean) => void }) {
  useLanguage()
  const command = goal.quickCommand ?? goal.quick?.command
  if (!command) return null
  const off = goal.quickCheck === false
  const latest = quickCheckState(goal)
  const failed = !!latest && latest.outcome.kind !== 'passed' && latest.outcome.kind !== 'skipped'
  return (
    <span
      className="goal-quick flex min-w-0 flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground"
      title={t('Runs {0} from ramu.json after each turn that changed files. A failure goes to the agent as a note.', {
        '0': command,
      })}
    >
      <span className={failed ? 'text-need' : undefined}>
        {off
          ? t('Quick check off')
          : latest
            ? t('Quick check: {0} · {1}', { '0': t(...quickOutcomeCopy(latest.outcome)), '1': timeAgo(latest.at) })
            : t('Quick check after each turn')}
      </span>
      <code className={`${code} min-w-0 truncate`}>{command}</code>
      {onToggle && (
        <Button variant="ghost" size="xs" className="h-6 min-h-6 px-1.5 text-caption" onClick={() => onToggle(off)}>
          {off ? t('Turn on') : t('Turn off')}
        </Button>
      )}
    </span>
  )
}

/**
 * Which loop drives the goal: the provider's own /goal or Ramu's, with the tokens, time and last reason the provider's
 * loop reported. Ramu still checks completion either way.
 */
export function GoalLoopLine({ goal }: { goal: ChatGoal }) {
  useLanguage()
  const loop = goalLoop(goal)
  const parts = [
    loop.provider ? t('Driven by {0}’s own /goal', { '0': providerName(loop.provider) }) : t('Driven by Ramu'),
    ...(loop.tokens ? [t('{0} tokens', { '0': loop.tokens })] : []),
    ...(loop.time ? [loop.time] : []),
  ]
  return (
    <span
      className="goal-loop flex min-w-0 flex-col gap-0.5 text-caption text-muted-foreground"
      title={t('Ramu checks completion whichever loop drives the goal.')}
    >
      <span>{parts.join(' · ')}</span>
      {loop.reason && <span className="[overflow-wrap:anywhere]">{t('Last reason: {0}', { '0': loop.reason })}</span>}
    </span>
  )
}

/**
 * What a goal knows beyond its objective: the verification command and its latest result (a failure shows the command,
 * how it ended and the end of its output).
 */
export function GoalFacts({ goal }: { goal: ChatGoal }) {
  useLanguage()
  // The agent's evidence (its checks and changed files) stays with Ramu's completion check, not on the goal card.
  const { verify, check } = goalFacts(goal)
  if (!verify && !check) return null
  return (
    <div className="goal-facts flex flex-col gap-1.5 text-caption text-muted-foreground">
      {verify && (
        <p className="goal-verify m-0 [overflow-wrap:anywhere]">
          <span className="text-muted-foreground">{t('Verification')}</span> <code className={code}>{verify}</code>
        </p>
      )}
      {check &&
        (check.ok ? (
          <p className="goal-check m-0 [overflow-wrap:anywhere]">
            <span className="text-ok">{t('Verified')}</span> <code className={code}>{check.command}</code>
          </p>
        ) : (
          <div className="goal-check goal-check-failed flex flex-col gap-1">
            <p className="m-0 [overflow-wrap:anywhere]">
              <span className="text-need">{t('Verification failed')}</span> · {t(...checkOutcomeCopy(check.outcome))}
              {' · '}
              <code className={code}>{check.command}</code>
            </p>
            {check.tail && (
              <pre className="goal-check-output m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-(--radius-s) bg-fill p-1.5 font-mono text-caption select-text [overflow-wrap:anywhere]">
                {check.tail}
              </pre>
            )}
          </div>
        ))}
    </div>
  )
}
