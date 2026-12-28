import type { ChatGoal } from '@ramu/shared/types'
import { goalLoop } from '@ramu/shared/chat/goalHistory'
import { providerName } from '@ramu/shared/providers/providers'
import { t, useLanguage } from '../i18n'

/** The provider loop driving the goal, with the tokens and time it reported. */
export function GoalLoopLine({ goal }: { goal: ChatGoal }) {
  useLanguage()
  const loop = goalLoop(goal)
  const parts = [
    ...(loop.provider ? [t('Driven by {0}’s own /goal', { '0': providerName(loop.provider) })] : []),
    ...(loop.tokens ? [t('{0} tokens', { '0': loop.tokens })] : []),
    ...(loop.time ? [loop.time] : []),
  ]
  if (!parts.length) return null
  return <span className="goal-loop min-w-0 text-caption text-muted-foreground">{parts.join(' · ')}</span>
}
