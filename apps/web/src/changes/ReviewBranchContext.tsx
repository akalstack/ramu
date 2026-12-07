import { ChevronRight, History } from '@/icons'
import type { ReviewBranchState } from '@ramu/shared/types'
import { t } from '../i18n'

/** The strip over the review: which branch the run's snapshot sits on and where it is headed. */
export function ReviewBranchContext({ branches, error }: { branches: ReviewBranchState[]; error: string | null }) {
  return (
    <div
      className="review-branch-context flex h-[30px] min-w-0 flex-none items-center gap-1.5 overflow-hidden whitespace-nowrap bg-sunken px-5 text-caption text-text-3 [border-bottom:1px_solid_var(--line)]"
      aria-label={t('Snapshot branch context')}
    >
      <History size={13} className="flex-none" />
      <span className="flex-none">{t('Run snapshot')}</span>
      {branches.map((branch) => (
        <span key={branch.repoId} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden className="mx-1 size-[3px] flex-none rounded-full bg-current opacity-60" />
          {branches.length > 1 && <span className="flex-none font-medium text-foreground">{branch.repoName}</span>}
          <span className="flex-none">{t('Current')}</span>
          <span className="max-w-72 truncate font-mono text-text-2" title={branch.currentBranch ?? undefined}>
            {branch.currentBranch ?? t('No branch')}
          </span>
          <ChevronRight size={12} className="flex-none" />
          <span className="flex-none">{t('Target')}</span>
          <span className="max-w-72 truncate font-mono text-text-2" title={branch.targetBranch ?? undefined}>
            {branch.targetBranch ?? t('No target')}
          </span>
          {branch.recordedBranch && branch.recordedBranch !== branch.currentBranch && (
            <span className="min-w-0 truncate" title={branch.recordedBranch}>
              {t('Recorded on {0}', { '0': branch.recordedBranch })}
            </span>
          )}
        </span>
      ))}
      {error && (
        <span role="status" title={error}>
          {t('Branch context unavailable')}
        </span>
      )}
    </div>
  )
}
