import { formatCount, t, useLanguage } from '../i18n'
import type { ChangeFile } from '@ramu/shared/types'
export function LineStats({ files }: { files: Pick<ChangeFile, 'binary' | 'addedLines' | 'removedLines'>[] }) {
  useLanguage()
  const text = files.filter((file) => !file.binary)
  if (!text.length || text.some((file) => file.addedLines === undefined || file.removedLines === undefined)) return null
  const added = text.reduce((sum, file) => sum + file.addedLines!, 0),
    removed = text.reduce((sum, file) => sum + file.removedLines!, 0)
  // A renamed or emptied file has no lines to count, and a zero beside the other count says nothing.
  if (!added && !removed) return null
  return (
    <span
      className="line-stats inline-flex gap-1.5 items-center flex-none text-caption tabular-nums whitespace-nowrap"
      aria-label={t('{0} lines added, {1} lines removed', { '0': formatCount(added), '1': formatCount(removed) })}
      title={t('{0} lines added · {1} lines removed', { '0': formatCount(added), '1': formatCount(removed) })}
    >
      {added > 0 && <span className="lines-added text-ok">+{formatCount(added)}</span>}
      {removed > 0 && <span className="lines-removed text-bad">−{formatCount(removed)}</span>}
    </span>
  )
}
