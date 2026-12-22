import type { Task } from '@ramu/shared/types'
import { GitPullRequest } from '@/icons'
import { Button } from '@/components/desktop-button'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { openCreatePullRequest } from '../../../git/CreatePullRequestHost'
import { t, useLanguage } from '../../../i18n'

/**
 * The end of a thread's conversation, where the person's eyes are when its work is done: its committed work has no pull
 * request yet, and one click drafts it.
 */
export function PullRequestReady({ task, repoId }: { task: Task; repoId: string }) {
  useLanguage()
  const commits = task.lifecycle?.ahead?.commits ?? 0
  const verified = !!task.lifecycle?.verified
  return (
    <TranscriptRow
      label={t('Ready for a pull request')}
      icon={<GitPullRequest />}
      title={t('Ready for a pull request')}
      note={[t(commits === 1 ? '{0} commit' : '{0} commits', { 0: commits }), verified && t('Checks passed')]
        .filter(Boolean)
        .join(' · ')}
      ongoing
      actions={
        <Button size="xs" variant="secondary" onClick={() => void openCreatePullRequest(task.id, repoId)}>
          {t('Create pull request')}
        </Button>
      }
      data-pull-request-ready=""
    />
  )
}
