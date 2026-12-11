import { ChevronDown, RefreshCw } from '@/icons'
import { t } from '../i18n'
import { Button } from './desktop-button'

/**
 * The row at the end of a list that reads its next page. Its spinner replaces the button's own icon, so the row keeps
 * its size while it reads; a failure shows under it and the same button tries again. `notes` name lists the host shows
 * only the start of, with or without the button.
 */
export function LoadMoreRow({
  label,
  more,
  loading,
  error,
  notes = [],
  onLoadMore,
}: {
  label: string
  /** Whether any list has a next page. */
  more: boolean
  loading: boolean
  error: string | null
  notes?: readonly string[]
  onLoadMore: () => void
}) {
  if (!more && !notes.length) return null
  return (
    <div className="flex flex-col items-center gap-1 px-2 pt-3 pb-1 text-center">
      {more && (
        <Button variant="ghost" size="sm" aria-busy={loading} disabled={loading} onClick={onLoadMore}>
          {loading ? (
            <RefreshCw size={13} className="animate-spin" aria-hidden />
          ) : (
            <ChevronDown size={13} aria-hidden />
          )}
          {label}
        </Button>
      )}
      {more && error && (
        <p role="status" className="m-0 text-caption text-destructive">
          {t('Could not load more: {0}', { '0': error })}
        </p>
      )}
      {notes.map((note) => (
        <p key={note} className="m-0 text-caption text-muted-foreground">
          {note}
        </p>
      ))}
    </div>
  )
}
