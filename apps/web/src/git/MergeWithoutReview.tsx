import { useState } from 'react'
import type { MergeMethod, MissingReview } from '@ramu/shared/types'
import { MERGE_WITHOUT_REVIEW, mergeWithoutReviewAction, mergeWithoutReviewQuestion } from '@ramu/shared/mergeWait'
import { Button } from '@/components/desktop-button'
import { Dialog } from '../Menu'
import { t } from '../i18n'
import { useHost } from '../workspace/HostProvider'

/** Merges now, on the pull request's host, the commit the missing review was read for. */
export function useMergeWithoutReview(taskId: string | undefined, repoId: string, url: string) {
  const host = useHost()
  return async (missing: MissingReview, method: MergeMethod, deleteBranch: boolean) => {
    if (!taskId) return
    const action = mergeWithoutReviewAction(missing, method, deleteBranch)
    await host.invoke('forge.pullRequestAction', taskId, repoId, url, action)
  }
}

/** Merges past the one thing missing, after asking once. Nothing shows where the service would not let this account. */
export function MergeWithoutReview({
  missing,
  size,
  disabled = false,
  onMerge,
}: {
  missing: MissingReview
  size?: 'xs'
  disabled?: boolean
  onMerge: () => void
}) {
  const [asking, setAsking] = useState(false)
  if (missing.refused) return null
  const question = mergeWithoutReviewQuestion(missing)
  return (
    <>
      <Button size={size} variant="outline" disabled={disabled} onClick={() => setAsking(true)}>
        {t(MERGE_WITHOUT_REVIEW)}
      </Button>
      {asking && (
        <Dialog
          title={t(MERGE_WITHOUT_REVIEW)}
          confirmLabel={t(MERGE_WITHOUT_REVIEW)}
          initialFocus="cancel"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false)
            onMerge()
          }}
        >
          <p>{t(question.text, question.values)}</p>
        </Dialog>
      )}
    </>
  )
}
