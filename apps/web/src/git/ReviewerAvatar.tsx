import { CircleAlert, CircleCheck, Clock, Users } from '@/icons'
import { cn } from 'cn'
import { t } from '../i18n'
import { CommentAvatar } from './CommentAvatar'
import type { ReviewerStatus } from './pullRequestChips'

/** The words for each stand, in a tooltip and for a screen reader: no state is told by its glyph alone. */
export const REVIEWER_STATUS_TEXT: Record<ReviewerStatus, string> = {
  approved: 'Approved',
  changes: 'Changes requested',
  pending: 'Review requested',
}

const GLYPH: Record<ReviewerStatus, { Icon: typeof Clock; className: string }> = {
  approved: { Icon: CircleCheck, className: 'text-ok' },
  changes: { Icon: CircleAlert, className: 'text-need' },
  pending: { Icon: Clock, className: 'text-(--text-3)' },
}

/**
 * A reviewer's picture with a small mark in its corner for where they stand: a check once approved, an alert for
 * changes requested, a clock while the review is only asked for. A team has no picture, so it wears the people mark.
 */
export function ReviewerAvatar({
  name,
  url,
  team,
  status,
  size = 20,
}: {
  name: string
  url?: string
  team?: boolean
  status?: ReviewerStatus
  size?: number
}) {
  const glyph = status ? GLYPH[status] : null
  return (
    <span className="relative inline-flex flex-none" style={{ width: size, height: size }}>
      {team ? (
        <span
          aria-hidden="true"
          className="flex size-full items-center justify-center rounded-full bg-fill text-muted-foreground [box-shadow:inset_0_0_0_1px_var(--line)]"
        >
          <Users size={Math.round(size * 0.55)} />
        </span>
      ) : (
        <CommentAvatar name={name} url={url} size={size} />
      )}
      {glyph && status && (
        <span
          role="img"
          aria-label={t(REVIEWER_STATUS_TEXT[status])}
          className={cn(
            'absolute -right-1 -bottom-1 flex size-3 items-center justify-center rounded-full bg-background',
            glyph.className,
          )}
        >
          <glyph.Icon size={12} strokeWidth={2.4} aria-hidden="true" />
        </span>
      )}
    </span>
  )
}
