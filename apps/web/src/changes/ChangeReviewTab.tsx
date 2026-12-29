import { ArrowRight, FileDiff } from '@/icons'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeReview, ReviewComment, ViewDescriptor } from '@ramu/shared/types'
import { LoadingLine } from '@/components/loading-line'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Button } from '@/components/desktop-button'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { useReviews, openReview } from '../git/reviews'
import { DiffStack } from './DiffStack'
import { ElsewhereChanges } from './ElsewhereChanges'
import { ReviewBranchContext } from './ReviewBranchContext'
import { ReviewFileCard } from './ReviewFileCard'
import { ReviewToolbar } from './ReviewToolbar'
import { RemovedContents } from './RemovedContents'
import { useReviewBranches } from './useReviewBranches'
import { useViewedFiles } from './useViewedFiles'
import { changeViewed, changeViewedKey } from '@ramu/shared/review/viewed'
import { TEXT_BUTTON_CLASS } from './styles'
import { useHost } from '../workspace/HostProvider'
import { scrollMotion } from '../workspace/panelMotion'

export function ChangeReviewTab({
  view,
  visible = true,
}: {
  view: Extract<ViewDescriptor, { kind: 'review' }>
  visible?: boolean
}) {
  useLanguage()
  const ws = useWorkspace(),
    { reviews } = useReviews(view.taskId)
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const id = view.reviewId
  const { viewedMarks, markViewed } = useViewedFiles(id)
  const [review, setReview] = useState<ChangeReview | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null)
  const currentId = useRef(id)
  currentId.current = id
  useEffect(() => {
    setReview(null)
    setError(null)
  }, [id])
  const threadTarget = view.threadId
  useEffect(() => {
    const fileId = review?.comments.find((c) => c.id === threadTarget)?.fileId
    // Its file comes in and unfolds, or it alone is shown in a large change.
    if (fileId) window.dispatchEvent(new CustomEvent('ramu:review-file', { detail: { fileId } }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [threadTarget, review?.id] by design; the values it reads beyond these are current as of that run
  }, [threadTarget, review?.id])
  const reload = useCallback(async () => {
    if (!id) return
    const r = await invoke('reviews.get', id)
    if (currentId.current !== id) return
    setReview(r)
    setError(null)
  }, [invoke, id])
  useEffect(() => {
    if (!visible) return
    void reload().catch((e) => setError(errorText(e)))
    return on('background:changed', () => {
      void reload().catch(() => {})
    })
  }, [on, reload, visible])
  const { branches, branchError, branchesLoaded } = useReviewBranches(id, review?.id, visible)
  useEffect(() => {
    if (!threadTarget || review?.id !== id) return
    const frame = requestAnimationFrame(() => {
      const thread = document.getElementById(`review-thread-${threadTarget}`)
      const details = thread?.closest('details')
      if (details) details.open = true
      thread?.scrollIntoView({ block: 'center', behavior: scrollMotion() })
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [threadTarget, review?.id] by design; the values it reads beyond these are current as of that run
  }, [threadTarget, review?.id])
  const act = async (fn: () => Promise<ChangeReview>) => {
    setBusy(true)
    setError(null)
    try {
      const r = await fn()
      if (currentId.current !== r.id) return
      setReview(r)
      return r
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const revisions = reviews.filter((r) => r.taskId === review?.taskId)
  const reviewFiles = review?.files
  const files = useMemo(() => reviewFiles ?? [], [reviewFiles])
  const viewedFiles = useMemo(
    () => new Set(files.filter((file) => changeViewed(viewedMarks, file)).map((file) => file.id)),
    [files, viewedMarks],
  )
  const commentsByFile = useMemo(() => {
    const map = new Map<string, ReviewComment[]>()
    for (const comment of review?.comments ?? [])
      if (comment.state === 'draft') {
        const group = map.get(comment.fileId) ?? []
        group.push(comment)
        map.set(comment.fileId, group)
      }
    return map
  }, [review?.comments])
  const openChat = () => {
    if (review?.sessionId) {
      ws.openTask(review.taskId)
      ws.openView(review.taskId, { kind: 'agent', sessionId: review.sessionId })
    }
  }
  const empty = !review && (
    <>
      {id && !error && <LoadingLine label={t('Loading changes…')} />}
      {(!id || error) && (
        <Empty className="routines-empty">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileDiff />
            </EmptyMedia>
            <EmptyTitle>{error ? t('Could not load changes') : t('No changes to review')}</EmptyTitle>
            <EmptyDescription>
              {error
                ? t('Check the connection to the host, then try again.')
                : t('Changed files appear here after the agent finishes.')}
            </EmptyDescription>
          </EmptyHeader>
          {error && (
            <EmptyContent>
              <p className="error text-bad small text-caption" role="alert">
                {error}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setError(null)
                  void reload().catch((e) => setError(errorText(e)))
                }}
              >
                {t('Try again')}
              </Button>
            </EmptyContent>
          )}
        </Empty>
      )}
    </>
  )
  const elsewhere = review?.elsewhere?.length ? (
    <ElsewhereChanges
      groups={review.elsewhere}
      busy={busy}
      onClaim={(fileIds) => void act(() => invoke('reviews.claimElsewhere', review.id, fileIds))}
    />
  ) : null
  if (!review) return <div className="review-page flex h-full w-full min-w-0 flex-1 flex-col bg-surface">{empty}</div>
  return (
    <DiffStack
      key={review.id}
      files={files}
      viewedFiles={viewedFiles}
      onViewed={(file, viewed) => markViewed(changeViewedKey(file), viewed)}
      visible={visible}
      reveal={view.fileId && !view.threadId ? { fileId: view.fileId, request: view.requestId ?? view.fileId } : null}
      bar={
        <ReviewToolbar
          context={<ReviewBranchContext branches={branches} error={branchError} />}
          review={review}
          revisions={revisions}
          viewedCount={viewedFiles.size}
          busy={busy}
          onOpenRevision={(value) => openReview(ws, { id: value }, invoke)}
          onOpenChat={openChat}
        />
      }
      intro={
        <>
          {revisions[0] && revisions[0].id !== review.id && (
            <div className="review-newer flex items-center justify-between gap-3 bg-brand-wash p-[6px_12px] text-caption">
              <span>{t("You're viewing an earlier revision.")}</span>
              <Button
                variant="ghost"
                size="sm"
                className={TEXT_BUTTON_CLASS}
                onClick={() => openReview(ws, { id: revisions[0]!.id }, invoke)}
              >
                {t('View latest changes ')}
                <ArrowRight size={13} />
              </Button>
            </div>
          )}
          {(error || review.error) && (
            <p className="error m-0 px-3 py-2 text-bad small text-caption" role="alert">
              {error ?? review.error}
            </p>
          )}
          {review.undoneAt && (
            <p className="muted m-0 px-3 py-2 text-muted-foreground small text-caption">
              {review.undoFileIds?.length ?? 0} {t(' files undone. This diff shows the original changes.')}
            </p>
          )}
        </>
      }
      after={elsewhere}
      card={(file, state) => (
        <ReviewFileCard
          {...state}
          file={file}
          review={review}
          comments={commentsByFile.get(file.id) ?? []}
          busy={busy}
          onAct={act}
        />
      )}
    >
      {review.contentsRemovedAt ? (
        <RemovedContents
          branches={branches}
          loading={!branchesLoaded}
          onOpenCommit={(branch) =>
            ws.openView(review.taskId, {
              kind: 'git',
              repoId: branch.repoId,
              oid: branch.recordedCommit,
              title: t('Commit {0}', { '0': branch.recordedCommit.slice(0, 8) }),
            })
          }
        />
      ) : null}
    </DiffStack>
  )
}
