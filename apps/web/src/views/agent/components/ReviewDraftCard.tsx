import { ChevronRight, GitPullRequest } from '@/icons'
import { Button } from '@/components/desktop-button'
import { TranscriptCard } from '../../../chat/TranscriptCard'
import { t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'
import { showPullRequest } from '../../../git/PullRequestsPage'

/**
 * Where the agent drafted a review of a pull request, or replies to its review: the drafts are checked and sent from the
 * pull request's page, so the thread keeps one row that opens it.
 */
export function ReviewDraftCard({
  url,
  number,
  drafts,
}: {
  url: string
  number: number
  drafts: 'review' | 'replies'
}) {
  useLanguage()
  const ws = useWorkspace()
  const title =
    drafts === 'review' ? t('Drafted a review of #{0}', { '0': number }) : t('Drafted replies on #{0}', { '0': number })
  return (
    <TranscriptCard label={title}>
      <Button
        variant="ghost"
        className="h-auto w-full min-w-0 justify-start gap-2 rounded-(--radius-m) px-3 py-2 text-left font-normal"
        onClick={() => showPullRequest(ws, url, false)}
      >
        <span className="grid size-4 flex-none place-items-center text-muted-foreground" aria-hidden="true">
          <GitPullRequest size={16} />
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate font-medium text-foreground">{title}</span>
          <span className="block truncate text-caption text-muted-foreground">
            {t('Open the pull request to check and send it')}
          </span>
        </span>
        <ChevronRight size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
      </Button>
    </TranscriptCard>
  )
}
