import { MessageSquare, PanelLeft } from '@/icons'
import { DiffLayoutToggle, DiffOptionToggles, useDiffOptions } from '../git/diffLayout'
import type { ChangeReview } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { formatChatDate } from '@ramu/shared/chat/chatDates'
import { t, formatLocale, currentLanguage } from '../i18n'
import { Dropdown } from '../Menu'
import { LineStats } from '../git/LineStats'
import { DROPDOWN_CHIP_CLASS, ICON_BUTTON_CLASS } from './styles'

export function ReviewToolbar({
  review,
  revisions,
  viewedCount,
  busy,
  showTree,
  split,
  narrow,
  embedded = false,
  onToggleTree,
  onOpenRevision,
  onChangeLayout,
  onOpenChat,
}: {
  review: ChangeReview
  revisions: ChangeReview[]
  viewedCount: number
  busy: boolean
  showTree: boolean
  split: boolean
  narrow: boolean
  /** Inside the Changes tab, which has the file list, layout and option controls itself. */
  embedded?: boolean
  onToggleTree: () => void
  onOpenRevision: (id: string) => void
  onChangeLayout: (split: boolean) => void
  onOpenChat: () => void
}) {
  const [diffOptions, setDiffOptions] = useDiffOptions()
  return (
    <div className="review-toolbar flex h-10 min-w-0 flex-none items-center gap-2 overflow-hidden whitespace-nowrap p-[0_12px_0_8px] [border-bottom:1px_solid_var(--line)] [&_>_*]:flex-none">
      {!embedded && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-pressed={showTree}
          aria-label={showTree ? t('Hide file tree') : t('Show file tree')}
          title={showTree ? t('Hide file tree') : t('Show file tree')}
          onClick={onToggleTree}
        >
          <PanelLeft size={14} />
        </Button>
      )}
      <span className="review-bar-summary inline-flex items-center gap-2 text-control [&_.line-stats]:font-mono">
        <strong className="font-semibold">
          {review.files.length === 1 ? t('1 file') : t('{0} files', { '0': review.files.length })}
        </strong>
        <LineStats files={review.files} />
      </span>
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
      <span className="min-w-0 flex-1!" />
      <span className="review-viewed-progress text-caption text-text-3 tabular-nums" role="status">
        {t('{0} / {1} viewed', {
          '0': viewedCount,
          '1': review.files.length,
        })}
      </span>
      {!embedded && <DiffOptionToggles options={diffOptions} onChange={setDiffOptions} />}
      {!embedded && (
        <DiffLayoutToggle
          split={split}
          narrow={narrow}
          labelled
          label={t('Layout for all file diffs')}
          onChange={onChangeLayout}
        />
      )}
      {review.sessionId && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={t('Open thread')}
          title={t('Open thread')}
          onClick={onOpenChat}
        >
          <MessageSquare size={14} />
        </Button>
      )}
    </div>
  )
}
