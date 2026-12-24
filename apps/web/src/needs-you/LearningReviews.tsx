import { Sparkles } from '@/icons'
import type { NeedsYouReview } from '@ramu/shared/needsYou'
import { learningLine } from '@ramu/shared/learningReviews'
import { useViewOnly } from '../composer/useViewOnly'
import { t, useLanguage } from '../i18n'
import { LearningReviewActions } from '../learning/LearningReviewActions'
import { learningLineText } from '../learning/learningText'
import { useHostSelection } from '../workspace/HostSelection'
import { NeedsYouMark, NeedsYouRow } from './NeedsYouParts'

/**
 * One learning review waiting for the person's approval (Apply or Dismiss), shown in Needs you's detail pane.
 */
export function LearningReviewDetail({
  review: { computerId, job },
  taskId,
  where,
  online,
}: {
  review: NeedsYouReview
  taskId: string | undefined
  where: string | undefined
  online: boolean
}) {
  useLanguage()
  const viewOnly = useViewOnly()
  const { select } = useHostSelection()
  const line = learningLine(job)
  if (!line) return null
  return (
    <NeedsYouRow
      mark={
        <NeedsYouMark tone="warn">
          <Sparkles />
        </NeedsYouMark>
      }
      title={job.sessionTitle ?? t('Thread')}
      meta={[learningLineText(line), where].filter(Boolean).join(' · ')}
      at={job.createdAt}
      disabled={!online || !taskId}
      onOpen={() =>
        taskId &&
        select(computerId, {
          kind: 'task',
          taskId,
          sessionId: job.sessionId,
          ...(job.seq > 0 ? { sourceSeq: job.seq } : {}),
        })
      }
      actions={<LearningReviewActions host={computerId} job={job} line={line} readOnly={viewOnly || !online} />}
    />
  )
}
