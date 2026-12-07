import { Sparkles } from '@/icons'
import type { GitStatus } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../../i18n'
import { PRIMARY_BUTTON } from './classes'

const SECONDARY = 'bg-fill hover:bg-fill-hover small text-caption'

/**
 * A rebase or merge in progress, with its one next step as the primary button: Resolve with AI while conflicts are
 * left, Stage resolved once their markers are gone, then Finish merge (or Continue rebase). Abort stays beside it. The
 * commit box and pull request steps are hidden meanwhile, so nothing competes with finishing it.
 */
export function OperationBanner({
  operation,
  conflictCount,
  resolvedCount,
  busy,
  resolving,
  onResolveWithAi,
  onStageResolved,
  onContinue,
  onAbort,
}: {
  operation: NonNullable<GitStatus['operation']>
  conflictCount: number
  /** Conflicted files whose markers are gone and only need staging. */
  resolvedCount: number
  busy: boolean
  resolving: boolean
  onResolveWithAi: () => void
  onStageResolved: () => void
  onContinue: () => void
  onAbort: () => void
}) {
  useLanguage()
  const rebase = operation === 'rebase'
  const left = conflictCount - resolvedCount
  const text = !conflictCount
    ? rebase
      ? t('Rebasing. Every conflict is resolved, so the rebase can go on.')
      : t('Merging. Every conflict is resolved, so the merge can be finished.')
    : left === 0
      ? t('Merging. Every conflict is resolved; stage the files to finish.')
      : left === 1
        ? t('1 file still has conflicts. Open it to choose a side, or let AI resolve it.')
        : t('{0} files still have conflicts. Open each to choose a side, or let AI resolve them.', { 0: left })
  return (
    <div
      className="scm-operation flex flex-col gap-2 p-2.5 mb-2 [border:1px_solid_color-mix(in_srgb,_var(--need)_40%,_transparent)] rounded-(--radius-s) [background:var(--need-wash)] text-muted-foreground text-control leading-[18px]"
      role="status"
    >
      <span className="font-medium text-foreground">{rebase ? t('Rebase in progress') : t('Merge in progress')}</span>
      <span>{text}</span>
      <div className="flex gap-1.5 [&_button]:h-[26px] [&_button]:flex-1 [&_button]:justify-center [&_button]:whitespace-nowrap">
        {left > 0 ? (
          <Button
            variant="default"
            size="sm"
            className={`${PRIMARY_BUTTON} small text-caption`}
            disabled={busy || resolving}
            onClick={onResolveWithAi}
          >
            <Sparkles size={13} />
            {resolving ? t('Starting…') : t('Resolve with AI')}
          </Button>
        ) : conflictCount > 0 ? (
          <Button
            variant="default"
            size="sm"
            className={`${PRIMARY_BUTTON} small text-caption`}
            disabled={busy}
            onClick={onStageResolved}
          >
            {t('Stage resolved ({0})', { 0: resolvedCount })}
          </Button>
        ) : (
          <Button
            variant="default"
            size="sm"
            className={`${PRIMARY_BUTTON} small text-caption`}
            disabled={busy}
            onClick={onContinue}
          >
            {rebase ? t('Continue rebase') : t('Finish merge')}
          </Button>
        )}
        <Button variant="secondary" size="sm" className={SECONDARY} disabled={busy} onClick={onAbort}>
          {rebase ? t('Abort rebase') : t('Abort merge')}
        </Button>
      </div>
    </div>
  )
}
