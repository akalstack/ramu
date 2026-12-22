import type { Task } from '@ramu/shared/types'
import { Check, GitPullRequest } from '@/icons'
import { Button } from '@/components/desktop-button'
import { TranscriptCard } from '../../../chat/TranscriptCard'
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
    <TranscriptCard label={t('Ready for a pull request')} className="px-3 py-2.5" data-pull-request-ready="">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-[min(100%,18rem)] flex-1 items-start gap-2">
          <span className="grid size-4 flex-none place-items-center mt-0.5 text-muted-foreground" aria-hidden="true">
            <GitPullRequest size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-medium text-foreground">{t('Ready for a pull request')}</div>
            <p className="m-0 mt-0.5 flex items-center gap-x-1.5 text-caption text-muted-foreground">
              {verified && <Check size={12} className="text-ok" aria-hidden="true" />}
              {t(commits === 1 ? '{0} commit' : '{0} commits', { 0: commits })}
              {verified && ` · ${t('Checks passed')}`}
            </p>
          </div>
        </div>
        <div className="flex-none ml-auto">
          <Button size="xs" variant="secondary" onClick={() => void openCreatePullRequest(task.id, repoId)}>
            <GitPullRequest size={13} aria-hidden="true" />
            {t('Create pull request')}
          </Button>
        </div>
      </div>
    </TranscriptCard>
  )
}
