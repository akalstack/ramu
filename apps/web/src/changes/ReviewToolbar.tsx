import type { ReactNode } from 'react'
import { MessagesSquare } from '@/icons'
import type { ChangeReview } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { formatChatDate } from '@ramu/shared/chat/chatDates'
import { t, formatLocale, currentLanguage } from '../i18n'
import { Dropdown } from '../Menu'
import { DiffSummary } from './DiffSummary'
import { DROPDOWN_CHIP_CLASS, ICON_BUTTON_CLASS } from './styles'

/** The strip under the Changes toolbar while it shows a run's changes: its size, revision, snapshot branches and progress. */
export function ReviewToolbar({
  review,
  revisions,
  viewedCount,
  busy,
  context,
  onOpenRevision,
  onOpenChat,
}: {
  review: ChangeReview
  revisions: ChangeReview[]
  viewedCount: number
  busy: boolean
  /** Which branch the snapshot sits on, in the same row as the summary. */
  context?: ReactNode
  onOpenRevision: (id: string) => void
  onOpenChat: () => void
}) {
  return (
    <DiffSummary
      list={review.id}
      files={review.files}
      viewedCount={viewedCount}
      end={
        review.sessionId && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('Open thread')}
            title={t('Open thread')}
            onClick={onOpenChat}
          >
            <MessagesSquare size={14} />
          </Button>
        )
      }
    >
      {revisions.length > 1 ? (
        <Dropdown
          label={t('Review revision')}
          className={`${DROPDOWN_CHIP_CLASS} ml-1.5 shrink! min-w-0! max-w-[min(100%,280px)] overflow-hidden`}
          disabled={busy}
          value={review.id}
          onChange={(value) => onOpenRevision(value)}
          options={revisions.map((r, i) => ({
            value: r.id,
            label: t('{0}Revision {1} · {2}', {
              '0': i === 0 ? t('Latest · ') : '',
              '1': revisions.length - i,
              '2': formatChatDate(r.createdAt, Date.now(), currentLanguage()),
            }),
          }))}
        />
      ) : (
        <time
          className="review-bar-date ml-1.5 text-caption text-text-3 tabular-nums"
          dateTime={new Date(review.createdAt).toISOString()}
          title={new Date(review.createdAt).toLocaleString(formatLocale())}
        >
          {formatChatDate(review.createdAt, Date.now(), currentLanguage())}
        </time>
      )}
      {context}
    </DiffSummary>
  )
}
