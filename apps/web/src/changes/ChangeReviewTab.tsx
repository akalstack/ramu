import { ArrowRight, FileDiff } from '@/icons'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeReview, ReviewComment, ViewDescriptor } from '@ramu/shared/types'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { LoadingLine } from '@/components/loading-line'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Button } from '@/components/desktop-button'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { enterReviewFile } from '../git/ReviewDiff'
import { useReviews, openReview } from '../git/reviews'
import { DeferredReviewFile } from './DeferredReviewFile'
import { ElsewhereChanges } from './ElsewhereChanges'
import { LargeDiffBanner } from './LargeDiffBanner'
import { isLargeDiff } from '@ramu/shared/largeDiff'
import { ReviewBranchContext } from './ReviewBranchContext'
import { ReviewCommitDock } from './ReviewCommitDock'
import { ReviewFileCard } from './ReviewFileCard'
import { ReviewFileTree } from './ReviewFileTree'
import { ReviewToolbar } from './ReviewToolbar'
import { RemovedContents } from './RemovedContents'
import { useReviewBranches } from './useReviewBranches'
import { useReviewLayout } from './useReviewLayout'
import { nextUnviewed } from '@ramu/shared/review/nextUnviewed'
import { useViewedFiles } from './useViewedFiles'
import { changeViewed, changeViewedKey } from '@ramu/shared/review/viewed'
import { TEXT_BUTTON_CLASS } from './styles'
import { useHost } from '../workspace/HostProvider'
import { fileInView, useDiffSteps, useDiffViewed } from '../git/diffSteps'
import { scrollMotion } from '../workspace/panelMotion'

export function ChangeReviewTab({
  view,
  visible = true,
  embedded = false,
}: {
  view: Extract<ViewDescriptor, { kind: 'review' }>
  visible?: boolean
  /** The Changes tab's Last turn: its file column and Git menu stand in for the tree and the commit dock. */
  embedded?: boolean
}) {
  useLanguage()
  const ws = useWorkspace(),
    { reviews } = useReviews()
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const id = view.reviewId
  const { viewedMarks, markViewed } = useViewedFiles(id)
  const [review, setReview] = useState<ChangeReview | null>(null)
  const [activeFileId, setActiveFileId] = useState<string | null>(null),
    [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null)
  // The page holds the bars, the tree and the dock; the root is the scrolling column of file cards inside it.
  const page = useRef<HTMLDivElement>(null),
    root = useRef<HTMLDivElement>(null)
  const layout = useReviewLayout(page, review?.id)
  const { narrow, split, toggleTree, changeLayout, closeNarrowTree } = layout
  const showTree = !embedded && layout.showTree
  const currentId = useRef(id)
  currentId.current = id
  useEffect(() => {
    setReview(null)
    setError(null)
  }, [id])
  const threadTarget = view.threadId
  useEffect(() => {
    const activate = (event: Event) => {
      const fileId = (event as CustomEvent).detail?.fileId
      if (fileId) setActiveFileId(fileId)
    }
    window.addEventListener('ramu:review-file', activate)
    window.addEventListener('ramu:review-line', activate)
    return () => {
      window.removeEventListener('ramu:review-file', activate)
      window.removeEventListener('ramu:review-line', activate)
    }
  }, [])
  useEffect(() => {
    if (view.fileId) setActiveFileId(view.fileId)
  }, [view.fileId, view.requestId])
  useEffect(() => {
    const fileId = review?.comments.find((c) => c.id === threadTarget)?.fileId
    if (fileId) setActiveFileId(fileId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [threadTarget, review?.id] by design; the values it reads beyond these are current as of that run
  }, [threadTarget, review?.id])
  useEffect(() => {
    setActiveFileId(null)
    setShowAll(false)
  }, [id])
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
  useEffect(() => {
    if (review?.id === view.reviewId && view.fileId && !view.threadId) {
      const frame = requestAnimationFrame(() => {
        const card = root.current?.querySelector<HTMLElement>(`[data-file-id="${view.fileId}"]`)
        window.dispatchEvent(new CustomEvent('ramu:review-file', { detail: { fileId: view.fileId } }))
        card?.scrollIntoView({ block: 'start' })
      })
      return () => cancelAnimationFrame(frame)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [review?.id, view.requestId] by design; the values it reads beyond these are current as of that run
  }, [review?.id, view.requestId])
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
  const changedLines = useMemo(
    () => files.reduce((sum, file) => sum + (file.addedLines ?? 0) + (file.removedLines ?? 0), 0),
    [files],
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
  const draftCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const comment of review?.comments ?? [])
      if (comment.state === 'draft') map.set(comment.fileId, (map.get(comment.fileId) ?? 0) + 1)
    return map
  }, [review?.comments])
  const repoIds = useMemo(() => [...new Set(files.map((file) => file.repoId))], [files])
  const large = isLargeDiff(files.length, changedLines)
  const oneAtATime = large && !showAll
  const activeIndex = Math.max(
    0,
    files.findIndex((file) => file.id === activeFileId),
  )
  const visibleFiles = oneAtATime && files.length ? [files[activeIndex]!] : files
  // Stepping past a file's last (or first) change continues in the next file with a text diff, wrapping at the ends.
  const filesRef = useRef(files)
  filesRef.current = files
  useEffect(() => {
    const move = (event: Event) => {
      const { fileId, direction } = (event as CustomEvent).detail ?? {},
        all = filesRef.current,
        from = all.findIndex((file) => file.id === fileId)
      if (from < 0) return
      const step = direction === 'next' ? 1 : -1
      for (let i = 1; i <= all.length; i++) {
        const target = all[(from + ((step * i) % all.length) + all.length) % all.length]!
        if (target.binary) continue
        window.dispatchEvent(new CustomEvent('ramu:review-file', { detail: { fileId: target.id } }))
        enterReviewFile(target.id, direction)
        return
      }
    }
    window.addEventListener('ramu:review-nav-file', move)
    return () => window.removeEventListener('ramu:review-nav-file', move)
  }, [])
  // The shortcut steps through the file holding focus, else the one at the top of the view; past its last change it
  // goes on to the next file, as the file's own buttons do.
  // The card holding focus, else the one at the top of the view: what the step and Viewed shortcuts act on.
  const currentCard = () => {
    const scroller = root.current
    // Past 80px of a card it is the one being read, not the one scrolled away.
    return scroller ? fileInView(scroller, '[data-file-id]', scroller.getBoundingClientRect().top + 40) : null
  }
  useDiffSteps(page, (direction) => {
    const card = currentCard()
    const fileId = card?.dataset.fileId
    if (!card || !fileId) return
    // Binary and rendered files have no text diff to step through.
    const event = card.querySelector('.review-diff') ? 'ramu:review-nav' : 'ramu:review-nav-file'
    window.dispatchEvent(new CustomEvent(event, { detail: { fileId, direction } }))
  })
  const pickFile = (fileId: string) => {
    window.dispatchEvent(new CustomEvent('ramu:review-file', { detail: { fileId } }))
    if (oneAtATime) {
      setActiveFileId(fileId)
      root.current?.scrollTo?.({ top: 0 })
    } else
      root.current
        ?.querySelector<HTMLElement>(`[data-file-id="${fileId}"]`)
        ?.scrollIntoView({ block: 'start', behavior: scrollMotion() })
  }
  const setViewed = (fileId: string, viewed: boolean) => {
    const file = files.find((each) => each.id === fileId)
    if (!file) return
    markViewed(changeViewedKey(file), viewed)
    const next = viewed ? nextUnviewed(files, viewedFiles, fileId) : null
    if (!next) return
    // Focus stays with the review, not on the file just left, so the next shortcut acts on the file now in view.
    root.current?.focus({ preventScroll: true })
    if (oneAtATime) return pickFile(next)
    window.dispatchEvent(new CustomEvent('ramu:review-file', { detail: { fileId: next } }))
    // Once the viewed file has folded: before that its height is still in the way. At once rather than gliding, since
    // the fold has already moved everything below it.
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLElement>(`[data-file-id="${next}"]`)?.scrollIntoView({ block: 'start' }),
    )
  }
  useDiffViewed(page, () => {
    const fileId = currentCard()?.dataset.fileId
    if (fileId) setViewed(fileId, !viewedFiles.has(fileId))
  })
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
  return (
    <div
      ref={page}
      data-diff-steps
      className="review-page isolate flex h-full w-full min-w-0 flex-1 flex-col bg-surface [container-type:inline-size]"
    >
      {review && (
        <div className="pair-review-bar flex-none">
          <ReviewBranchContext branches={branches} error={branchError} />
          <ReviewToolbar
            review={review}
            revisions={revisions}
            viewedCount={files.filter((file) => viewedFiles.has(file.id)).length}
            busy={busy}
            embedded={embedded}
            showTree={showTree}
            split={split}
            narrow={narrow}
            onToggleTree={toggleTree}
            onOpenRevision={(value) => openReview(ws, { id: value }, invoke)}
            onChangeLayout={changeLayout}
            onOpenChat={openChat}
          />
        </div>
      )}
      <div
        className={`review-split grid min-h-0 flex-1 [grid-template-columns:232px_minmax(0,_1fr)] [&.no-tree]:[grid-template-columns:minmax(0,_1fr)]${review && showTree ? '' : ' no-tree'}`}
      >
        {review && showTree && (
          <ReviewFileTree
            files={review.files}
            counts={draftCounts}
            viewedFiles={viewedFiles}
            activeId={oneAtATime ? files[activeIndex]?.id : (activeFileId ?? undefined)}
            onPick={(fileId) => {
              pickFile(fileId)
              if (narrow) closeNarrowTree()
            }}
          >
            {elsewhere && <div className="mt-auto pt-2 [border-top:1px_solid_var(--line)]">{elsewhere}</div>}
          </ReviewFileTree>
        )}
        <div className="flex min-h-0 min-w-0 flex-col">
          <OverlayScrollArea
            className="min-h-0 flex-1"
            viewportClassName="changes-page pair-review changes-tab h-full"
            viewportRef={root}
            viewportProps={{ tabIndex: -1 }}
            contentClassName="flex flex-col gap-2.5 p-[12px_16px] min-h-full"
          >
            {empty}
            {review && (
              <>
                {revisions[0] && revisions[0].id !== review.id && (
                  <div className="review-newer flex items-center justify-between gap-3 bg-brand-wash rounded-(--radius-s) p-[6px_12px] text-caption">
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
                  <p className="error text-bad small text-caption" role="alert">
                    {error ?? review.error}
                  </p>
                )}
                {review.undoneAt && (
                  <p className="muted text-muted-foreground small text-caption">
                    {review.undoFileIds?.length ?? 0} {t(' files undone. This diff shows the original changes.')}
                  </p>
                )}
                <div
                  className="review-main min-w-0 flex flex-col gap-2.5"
                  style={large ? ({ '--review-banner-height': '52px' } as React.CSSProperties) : undefined}
                >
                  {large && !review.contentsRemovedAt && (
                    // Pinned at the top so the file count and Previous/Next stay in reach; file headers pin beneath it.
                    <div className="sticky top-0 z-12 h-[52px] bg-surface pb-2">
                      <LargeDiffBanner
                        oneAtATime={oneAtATime}
                        activeIndex={activeIndex}
                        count={files.length}
                        onStep={(delta) => pickFile(files[activeIndex + delta]!.id)}
                        onToggleAll={() => setShowAll(!showAll)}
                      />
                    </div>
                  )}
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
                  ) : (
                    <div className="review-file-stack flex flex-col gap-2.5">
                      {visibleFiles.map((file) => (
                        <DeferredReviewFile key={`${review.id}:${file.id}`} file={file} visible={visible}>
                          <ReviewFileCard
                            file={file}
                            review={review}
                            viewed={viewedFiles.has(file.id)}
                            onViewed={(viewed) => setViewed(file.id, viewed)}
                            comments={commentsByFile.get(file.id) ?? []}
                            visible={visible}
                            sideBySide={split}
                            busy={busy}
                            onAct={act}
                          />
                        </DeferredReviewFile>
                      ))}
                    </div>
                  )}
                  {!showTree && elsewhere}
                </div>
              </>
            )}
          </OverlayScrollArea>
          {review && !embedded && <ReviewCommitDock taskId={review.taskId} repoIds={repoIds} />}
        </div>
      </div>
    </div>
  )
}
