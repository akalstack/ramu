import { FileArchive, GitCommitHorizontal } from '@/icons'
import type { ReviewBranchState } from '@ramu/shared/types'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Button } from '@/components/desktop-button'
import { t } from '../i18n'

/**
 * In place of the diffs of a run whose files' contents the host no longer keeps: what stays (its files, line counts
 * and comments are in the tree and toolbar) and, while the repository still has it, the commit the run ended on.
 */
export function RemovedContents({
  branches,
  loading,
  onOpenCommit,
}: {
  branches: ReviewBranchState[]
  /** The branch context is still being read, so whether a commit can be offered is not known yet. */
  loading: boolean
  onOpenCommit: (branch: ReviewBranchState & { recordedCommit: string }) => void
}) {
  const commits = branches.filter((branch): branch is ReviewBranchState & { recordedCommit: string } =>
    Boolean(branch.recordedCommit),
  )
  return (
    <Empty className="review-contents-removed">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileArchive />
        </EmptyMedia>
        <EmptyTitle>{t('File contents no longer kept')}</EmptyTitle>
        <EmptyDescription>
          {t(
            'Ramu keeps the files of recent runs in open threads. This run’s files, line counts and comments are still here, but its diffs can’t be shown or undone.',
          )}
        </EmptyDescription>
      </EmptyHeader>
      {!loading && (
        <EmptyContent>
          {commits.length ? (
            <div className="flex flex-wrap justify-center gap-2">
              {commits.map((branch) => (
                <Button key={branch.repoId} variant="outline" size="sm" onClick={() => onOpenCommit(branch)}>
                  <GitCommitHorizontal size={14} />
                  {commits.length > 1
                    ? t('Open {0} commit {1}', { '0': branch.repoName, '1': branch.recordedCommit.slice(0, 8) })
                    : t('Open commit {0}', { '0': branch.recordedCommit.slice(0, 8) })}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-caption text-muted-foreground">
              {t('The commit this run ended on is no longer in the repository.')}
            </p>
          )}
        </EmptyContent>
      )}
    </Empty>
  )
}
