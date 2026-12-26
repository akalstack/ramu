import { useState, type ReactNode } from 'react'
import { Button } from '@/components/desktop-button'
import { ChevronsDownUp, ChevronsUpDown } from '@/icons'
import { LineStats } from '../git/LineStats'
import { t, useLanguage } from '../i18n'
import { changeKept } from '../lib/folds'
import { diffFoldKey, type StackFile } from './DiffCard'
import { ICON_BUTTON_CLASS } from './styles'

/** The strip over a stack of changed files: how many there are, their size, how many were viewed, and folding them all. */
export function DiffSummary({
  list,
  files,
  viewedCount,
  children,
  end,
}: {
  /** What the files' folds are kept under. */
  list: string
  files: readonly StackFile[]
  viewedCount: number
  children?: ReactNode
  end?: ReactNode
}) {
  useLanguage()
  const [folded, setFolded] = useState(false)
  const foldAll = () => {
    // Files far down the page have no card yet; they come in as this leaves them.
    for (const file of files) changeKept(diffFoldKey(list, file.id), undefined as boolean | undefined, () => folded)
    window.dispatchEvent(new CustomEvent('ramu:review-fold', { detail: { list, open: folded } }))
    setFolded(!folded)
  }
  const foldLabel = folded ? t('Expand all') : t('Collapse all')
  return (
    <div className="review-toolbar pair-review-bar flex h-8 min-w-0 flex-none items-center gap-2 overflow-hidden whitespace-nowrap bg-surface p-[0_8px_0_12px] [border-bottom:1px_solid_var(--line)] [&_>_*]:flex-none [&_>_.review-branch-context]:flex-[0_1_auto]!">
      <span className="review-bar-summary inline-flex items-center gap-2 text-control [&_.line-stats]:font-mono">
        <strong className="font-semibold">
          {files.length === 1 ? t('1 file') : t('{0} files', { '0': files.length })}
        </strong>
        <LineStats files={[...files]} />
      </span>
      {children}
      <span className="min-w-0 flex-1!" />
      <span className="review-viewed-progress text-caption text-text-3 tabular-nums" role="status">
        {t('{0} / {1} viewed', { '0': viewedCount, '1': files.length })}
      </span>
      {files.length > 1 && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={foldLabel}
          title={foldLabel}
          onClick={foldAll}
        >
          {folded ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
        </Button>
      )}
      {end}
    </div>
  )
}
