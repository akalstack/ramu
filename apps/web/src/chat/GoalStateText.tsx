import { cn } from 'cn'
import type { GoalRowView } from '@ramu/shared/chat/goalHold'
import { t, useLanguage } from '../i18n'

export const GOAL_TONE: Record<GoalRowView['tone'], string> = {
  run: 'text-(--run)',
  need: 'text-need',
  ok: 'text-ok',
  idle: 'text-muted-foreground',
}

/** A goal's state in the words and colour every surface uses. */
export function GoalStateText({ view, className }: { view: GoalRowView; className?: string }) {
  useLanguage()
  return <span className={cn(GOAL_TONE[view.tone], className)}>{t(view.label, view.values)}</span>
}
