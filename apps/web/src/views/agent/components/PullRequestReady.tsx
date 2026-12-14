import type { Task } from '@ramu/shared/types'
import { Check, GitPullRequest } from '@/icons'
import { Button } from '@/components/desktop-button'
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
    <section
      className="my-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-(--radius-s) border border-line px-3 py-2 text-control"
      aria-label={t('Ready for a pull request')}
      data-pull-request-ready
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 font-medium">
          <GitPullRequest size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
          {t('Ready for a pull request')}
        </div>
        <p className="m-0 mt-0.5 flex items-center gap-x-1.5 text-caption text-muted-foreground">
          {verified && <Check size={11} className="text-ok" aria-hidden="true" />}
          {t(commits === 1 ? '{0} commit' : '{0} commits', { 0: commits })}
          {verified && ` · ${t('Checks passed')}`}
        </p>
      </div>
      <Button size="sm" onClick={() => void openCreatePullRequest(task.id, repoId)}>
        <GitPullRequest size={14} aria-hidden="true" />
        {t('Create pull request')}
      </Button>
    </section>
  )
}
