import { MessageSquarePlus } from '@/icons'
import { useRef, useState } from 'react'
import type { ChangeFile, ChangeReview, ReviewComment } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { CountBadge } from '@/components/count-badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { useReviewDraft } from '../git/reviewDrafts'
import type { InlineReviewBlock } from '../git/ReviewDiff'
import { commentLabel } from '../git/ReviewChip'
import { CommentForm } from './CommentForm'
import { DiffBody } from './DiffBody'
import { DiffCard, DiffCardNote, useDiffFold } from './DiffCard'
import { ReviewThread } from './ReviewThread'
import { ICON_BUTTON_CLASS } from './styles'
import { useHost } from '../workspace/HostProvider'
import { reviewRichKind } from '@ramu/shared/review/reviewRich'
import { ReviewRichDiff } from './ReviewRichDiff'

export function ReviewFileCard({
  file,
  review,
  comments,
  visible,
  sideBySide,
  busy,
  onAct,
  viewed,
  onViewed,
}: {
  viewed: boolean
  onViewed?: (viewed: boolean) => void
  file: ChangeFile
  review: ChangeReview
  sideBySide: boolean
  busy: boolean
  onAct: (fn: () => Promise<ChangeReview>) => Promise<ChangeReview | undefined>
  comments: ReviewComment[]
  visible: boolean
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [composerOpen, setComposerOpen] = useState(false),
    [draftError, setDraftError] = useState<string | null>(null)
  const [location, setLocation] = useReviewDraft<{
    side: 'old' | 'new'
    line: number
    endLine: number
    scope: 'file' | 'line'
  }>(`${review.id}:${file.id}:location`, { side: 'new', line: 1, endLine: 1, scope: 'file' })
  const [draft, setDraft] = useReviewDraft(`${review.id}:${file.id}:text`, ''),
    [editing, setEditing] = useReviewDraft<string | null>(`${review.id}:${file.id}:editing`, null)
  const draftRef = useRef<HTMLTextAreaElement>(null)
  const [startedWithDraft] = useState(!!draft.trim())
  const writing = composerOpen || !!draft.trim() || !!editing
  const [collapsed, setOpen] = useDiffFold(review.id, file.id, { viewed, writing, startOpen: startedWithDraft })
  // Comments leave the diff once they are sent with a chat message.
  const startComment = (side: 'old' | 'new', line: number, endLine: number, scope: 'file' | 'line' = 'line') => {
    if (
      draft.trim() &&
      (location.side !== side || location.line !== line || location.endLine !== endLine || location.scope !== scope)
    ) {
      setDraftError(t('Add or cancel your current draft before starting another comment.'))
      draftRef.current?.focus()
      return
    }
    setLocation({ side, line, endLine, scope })
    setComposerOpen(true)
    setOpen(true)
    setDraftError(null)
    requestAnimationFrame(() => {
      draftRef.current?.scrollIntoView({ block: 'nearest' })
      draftRef.current?.focus()
    })
  }
  const editComment = (comment: ReviewComment) => {
    if (draft.trim() && editing !== comment.id) {
      setDraftError(t('Add or cancel your current draft first.'))
      return
    }
    setEditing(comment.id)
    setLocation({ side: comment.side, line: comment.line, endLine: comment.endLine, scope: comment.scope ?? 'line' })
    setDraft(comment.text)
    setComposerOpen(true)
    setOpen(true)
    setDraftError(null)
    requestAnimationFrame(() => {
      draftRef.current?.scrollIntoView({ block: 'nearest' })
      draftRef.current?.focus()
    })
  }
  const save = async () => {
    const result = await onAct(() =>
      invoke('reviews.comment', review.id, { fileId: file.id, ...location, text: draft }, editing ?? undefined),
    )
    if (result) {
      setDraft('')
      setEditing(null)
      setComposerOpen(false)
      setDraftError(null)
    }
  }
  // An edited comment turns into the form where it stands, as a chat message does.
  const renderThread = (comment: ReviewComment) =>
    comment.id === editing ? (
      composer
    ) : (
      <ReviewThread
        key={comment.id}
        review={review}
        comment={comment}
        busy={busy}
        onEdit={() => editComment(comment)}
        onAct={onAct}
      />
    )
  const original = editing ? comments.find((comment) => comment.id === editing)?.text : undefined
  const cancel = () => {
    setComposerOpen(false)
    setEditing(null)
    setDraft('')
    setDraftError(null)
  }
  const composer = (
    <CommentForm
      key="comment-form"
      inputRef={draftRef}
      path={file.path}
      where={commentLabel(location.side, location.line, location.endLine, location.scope)}
      editing={!!editing}
      value={draft}
      unchanged={original !== undefined && draft.trim() === original.trim()}
      error={draftError}
      busy={busy}
      onChange={setDraft}
      onCancel={cancel}
      onSave={() => void save()}
    />
  )
  const showComposer = writing
  const groups = new Map<string, ReviewComment[]>()
  for (const comment of comments.filter((comment) => comment.scope !== 'file' && comment.state !== 'resolved')) {
    const key = `${comment.side}:${comment.endLine}`
    groups.set(key, [...(groups.get(key) ?? []), comment])
  }
  const inlineBlocks: InlineReviewBlock[] = [...groups].map(([key, threads]) => ({
    key,
    side: threads[0]!.side,
    line: threads[0]!.endLine,
    content: <div className="review-inline-threads">{threads.map(renderThread)}</div>,
  }))
  if (showComposer && !editing && location.scope !== 'file')
    inlineBlocks.push({ key: 'draft', side: location.side, line: location.endLine, content: composer })
  const fileComments = comments.filter((comment) => comment.scope === 'file' && comment.state !== 'resolved'),
    resolved = comments.filter((comment) => comment.state === 'resolved')
  const open = comments.length - resolved.length
  const kind = reviewRichKind(file.path)
  return (
    <DiffCard
      id={`review-file-${review.id}-${file.id}`}
      file={file}
      title={`${file.repoName} · ${file.path}`}
      viewed={viewed}
      onViewed={onViewed}
      collapsed={collapsed}
      onFold={setOpen}
      onOpen={() => ws.openView(review.taskId, { kind: 'file', repoId: file.repoId, path: file.path })}
      notes={
        <>
          {file.sharedWith?.length ? (
            <DiffCardNote title={t('Not undone with this turn, so the other thread keeps its edits.')}>
              {t('Also changed by “{0}”', {
                0: file.sharedWith.map((id) => ws.task(id)?.title ?? t('Another thread')).join(', '),
              })}
            </DiffCardNote>
          ) : file.editedByYou ? (
            <DiffCardNote title={t('Not undone with this turn, so your edits stay.')}>
              {t('Also edited by you')}
            </DiffCardNote>
          ) : null}
          {open > 0 && (
            <CountBadge
              count={open}
              title={t('Open discussions')}
              aria-label={t('{0} open discussions', { '0': open })}
            />
          )}
        </>
      }
      actions={
        <Button
          variant="ghost"
          size="icon-xs"
          className={`${ICON_BUTTON_CLASS} review-file-comment gap-1.5 flex-none`}
          aria-label={t('File comment')}
          title={t('File comment')}
          disabled={busy}
          onClick={() => startComment('new', 1, 1, 'file')}
        >
          <MessageSquarePlus size={14} />
        </Button>
      }
    >
      <DiffBody
        file={file}
        drawn={kind && <ReviewRichDiff kind={kind} reviewId={review.id} file={file} />}
        visible={visible}
        sideBySide={sideBySide}
        comments={comments}
        onComment={(side, line, endLine) => startComment(side, line, endLine)}
        inlineBlocks={inlineBlocks}
        picked={showComposer && !editing && location.scope !== 'file' ? location : null}
      />
      {(fileComments.length > 0 || (showComposer && location.scope === 'file') || resolved.length > 0) && (
        <div className="review-file-discussion p-3 [border-top:1px_solid_var(--line)]">
          {showComposer && !editing && location.scope === 'file' && composer}
          {fileComments.map(renderThread)}
          {resolved.length > 0 && (
            <Collapsible className="review-resolved">
              <CollapsibleTrigger render={<Button variant="ghost" />}>
                {t('Resolved discussions · ')}
                {resolved.length}
              </CollapsibleTrigger>
              <CollapsibleContent>{resolved.map(renderThread)}</CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}
    </DiffCard>
  )
}
