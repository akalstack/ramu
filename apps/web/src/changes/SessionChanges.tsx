import { FileDiff } from '@/icons'
import { memo, useMemo, useState } from 'react'
import type { ChangeReview } from '@ramu/shared/types'
import { turnChanges, type TurnChangeFile } from '@ramu/shared/review/reviewGroups'
import { ExpandRow } from '@/components/expand-row'
import { Button } from '@/components/desktop-button'
import { formatLocale, t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { UndoReview } from '../chat/UndoRun'
import { LineStats } from '../git/LineStats'
import { useReviews, openReview } from '../git/reviews'
import { useGitChanges } from '../git/useGitChangeCount'
import { Menu } from '../Menu'
import { VirtualList } from '../lib/VirtualList'
import { FilePath } from './FilePath'
import { DISCUSSION_COUNT_CLASS, TEXT_BUTTON_CLASS } from './styles'

/**
 * Every uncommitted change in the chat's checkout, whoever made it. When this chat's agent changed files too, the button
 * opens a choice between reviewing those and opening Source Control; otherwise it goes straight to Source Control.
 */
export function SessionChangesButton({ sessionId, taskId }: { sessionId?: string; taskId?: string }) {
  useLanguage()
  const ws = useWorkspace(),
    { reviews } = useReviews(),
    review = sessionId ? reviews.find((r) => r.sessionId === sessionId && r.files.length > 0) : undefined
  const checkout = useGitChanges(taskId ?? null, taskId ? (ws.bindings[taskId] ?? []) : [], true),
    total = checkout.count
  // A chat that changed files keeps its review even after they were committed.
  const count = Math.max(total, review?.files.length ?? 0)
  if (!count) return null
  const lines = (n: number) => n.toLocaleString(formatLocale())
  const label = (
    <>
      <FileDiff size={13} />
      <span className="header-label">{t('Changes')}</span>
      {(checkout.added > 0 || checkout.removed > 0) && (
        <span
          className="ml-0.5 inline-flex gap-1 tabular-nums"
          aria-label={t('{0} lines added, {1} lines removed', { '0': checkout.added, '1': checkout.removed })}
        >
          <span className="text-ok">+{lines(checkout.added)}</span>
          <span className="text-bad">−{lines(checkout.removed)}</span>
        </span>
      )}
    </>
  )
  if (!review)
    return (
      <Button
        variant="ghost"
        size="sm"
        className={TEXT_BUTTON_CLASS}
        title={t('Open Source Control')}
        onClick={() => ws.setSidebar('scm')}
      >
        {label}
      </Button>
    )
  return (
    <Menu
      label={t('Changes')}
      icon={label}
      className={TEXT_BUTTON_CLASS}
      items={[
        {
          key: 'review',
          label: t('Review this thread’s changes ({0})', { '0': review.files.length }),
          onSelect: () => openReview(ws, { id: review.id, taskId: review.taskId }),
        },
        {
          key: 'scm',
          label: t('All changes in Source Control ({0})', { '0': total }),
          onSelect: () => ws.setSidebar('scm'),
        },
      ]}
    />
  )
}

/**
 * The files a turn (or one part of it, between steers) changed, as one card however many reviews it recorded: each file
 * once, opening in the newest review that changed it. View changes opens the newest review; Undo walks back from the
 * newest edits.
 */
export const TurnChanges = memo(function TurnChanges({ reviews }: { reviews: ChangeReview[] }) {
  useLanguage()
  const ws = useWorkspace()
  const [expanded, setExpanded] = useState(false)
  const turn = useMemo(() => turnChanges(reviews), [reviews])
  const commentCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const review of reviews)
      for (const comment of review.comments)
        if (comment.state !== 'resolved') {
          const key = `${review.id}\0${comment.fileId}`
          map.set(key, (map.get(key) ?? 0) + 1)
        }
    return map
  }, [reviews])
  const latest = turn.latest
  if (!latest || !turn.files.length) return null
  const files = turn.files
  const single = files.length === 1
  const visible = expanded ? files : files.slice(0, 3)
  const manyRepos = new Set(files.map((file) => file.repoId)).size > 1
  const stats = (file: TurnChangeFile) => ({ binary: file.binary, addedLines: file.added, removedLines: file.removed })
  const discussions = (file: TurnChangeFile) =>
    file.copies.reduce((sum, copy) => sum + (commentCounts.get(`${copy.reviewId}\0${copy.fileId}`) ?? 0), 0)
  const renderFile = (file: TurnChangeFile) => {
    const open = discussions(file)
    return (
      <Button
        variant="ghost"
        className="chat-change-file"
        title={`${file.repoName}/${file.path}`}
        onClick={() => openReview(ws, { id: file.reviewId, taskId: latest.taskId, fileId: file.fileId })}
      >
        <FilePath
          className="chat-change-path flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
          path={manyRepos ? `${file.repoName}/${file.path}` : file.path}
        />
        <LineStats files={[stats(file)]} />
        {file.binary && <span className="muted text-muted-foreground small text-caption">{t('Binary')}</span>}
        {open > 0 && (
          <span className={DISCUSSION_COUNT_CLASS} title={t('Open discussions')}>
            {open}
          </span>
        )}
      </Button>
    )
  }
  return (
    <section
      className="chat-changes [&_ul]:[list-style:none] [&_ul]:m-0 [&_ul]:p-0 [&_ul]:[border-top:1px_solid_var(--line)] [&_button.chat-change-file]:flex [&_button.chat-change-file]:items-center [&_button.chat-change-file]:justify-start [&_button.chat-change-file]:w-full [&_button.chat-change-file]:h-full [&_button.chat-change-file]:min-h-8 [&_button.chat-change-file]:p-[0_14px] [&_button.chat-change-file]:gap-3 [&_button.chat-change-file]:[border:0] [&_button.chat-change-file]:[border-radius:0] [&_button.chat-change-file]:bg-transparent [&_button.chat-change-file]:text-foreground [&_button.chat-change-file]:text-left [&_button.chat-change-file]:text-control [&_button.chat-change-file]:font-normal [&_button.chat-change-file:hover:not(:disabled)]:bg-hover m-[12px_0_16px] [border:1px_solid_transparent] rounded-(--radius-m) overflow-hidden bg-card text-control"
      aria-label={t('Files changed in this turn')}
    >
      <div className="chat-changes-heading flex items-center gap-3 p-[12px_12px_12px_14px]">
        <span
          className="chat-changes-icon [&_svg]:w-[18px] [&_svg]:h-[18px] flex items-center justify-center flex-none w-[36px] h-[36px] rounded-(--radius-s) bg-fill text-muted-foreground"
          aria-hidden="true"
        >
          <FileDiff size={21} strokeWidth={1.6} />
        </span>
        <div className="chat-changes-summary [&_strong]:overflow-hidden [&_strong]:text-ellipsis [&_strong]:whitespace-nowrap [&_strong]:text-foreground [&_strong]:font-medium flex flex-col gap-0.5 flex-1 min-w-0">
          <strong title={single ? files[0]!.path : undefined}>
            {single
              ? t('Edited {0}', { '0': files[0]!.path.split('/').pop()! })
              : t('Edited {0} files', { '0': files.length })}
          </strong>
          <LineStats files={files.map(stats)} />
          {turn.undone && <span className="muted text-muted-foreground small text-caption">{t('Changes undone')}</span>}
        </div>
        <div className="chat-changes-actions [&_>_.error]:max-w-[180px] flex items-center gap-1 flex-none">
          <UndoReview
            reviewId={(turn.undoNext ?? latest).id}
            // A run whose contents are no longer kept has nothing to restore from.
            disabled={!turn.undoNext || !!turn.undoNext.contentsRemovedAt}
          />
          <Button
            size="sm"
            variant="secondary"
            className="small"
            onClick={() => openReview(ws, { id: latest.id, taskId: latest.taskId })}
          >
            {t('View changes')}
          </Button>
        </div>
      </div>
      {!single &&
        (expanded && files.length > 100 ? (
          <VirtualList
            items={files}
            rowHeight={32}
            itemKey={(file) => file.key}
            renderItem={renderFile}
            overlay
            className="chat-change-list max-h-[320px] [border-top:1px_solid_var(--line)]"
          />
        ) : (
          <ul>
            {visible.map((file) => (
              <li key={file.key}>{renderFile(file)}</li>
            ))}
          </ul>
        ))}
      {!single && files.length > 3 && (
        <ExpandRow expanded={expanded} onToggle={() => setExpanded((value) => !value)}>
          {expanded ? t('Show fewer files') : t('Show {0} more files', { '0': files.length - 3 })}
        </ExpandRow>
      )}
    </section>
  )
})
