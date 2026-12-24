import { GitPullRequest } from '@/icons'
import { Button } from '@/components/desktop-button'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'
import { openThreadPullRequestAt } from '../../../git/openThreadPullRequest'
import { showPullRequest } from '../../../git/PullRequestsPage'

/**
 * Where the agent drafted a review of a pull request, or replies to its review: the drafts are checked and sent from the
 * pull request's view, so the thread keeps one row that opens it.
 */
export function ReviewDraftCard({
  taskId,
  url,
  number,
  drafts,
}: {
  taskId?: string
  url: string
  number: number
  drafts: 'review' | 'replies'
}) {
  useLanguage()
  const ws = useWorkspace()
  const title =
    drafts === 'review' ? t('Drafted a review of #{0}', { '0': number }) : t('Drafted replies on #{0}', { '0': number })
  return (
    <TranscriptRow
      label={title}
      icon={<GitPullRequest />}
      title={title}
      note={t('Open the pull request to check and send it')}
      ongoing
      actions={
        <Button
          variant="secondary"
          size="xs"
          onClick={() => (taskId ? openThreadPullRequestAt(ws, taskId, url) : showPullRequest(ws, url, false))}
        >
          {t('Open')}
        </Button>
      }
    />
  )
}
