import type { ChatGoal } from '@ramu/shared/types'
import { goalLoop } from '@ramu/shared/chat/goalHistory'
import { providerName } from '@ramu/shared/providers/providers'
import { t, useLanguage } from '../i18n'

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
