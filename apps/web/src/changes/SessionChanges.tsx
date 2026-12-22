import { FileDiff } from '@/icons'
import { memo, useMemo } from 'react'
import type { ChangeReview } from '@ramu/shared/types'
import { turnChanges, type TurnChangeFile } from '@ramu/shared/review/reviewGroups'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { TranscriptRow } from '../chat/TranscriptRow'
import { UndoReview } from '../chat/UndoRun'
import { LineStats } from '../git/LineStats'
import { openReview } from '../git/reviews'
import { VirtualList } from '../lib/VirtualList'
import { FilePath } from './FilePath'
import { CountBadge } from '@/components/count-badge'

/**
 * The files a turn (or one part of it, between steers) changed, as one row however many reviews it recorded. It opens to
 * each file once, which opens in the newest review that changed it. View changes opens the newest review; Undo walks back from the
 * newest edits.
 */
export const TurnChanges = memo(function TurnChanges({ reviews }: { reviews: ChangeReview[] }) {
  useLanguage()
  const ws = useWorkspace()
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
  const manyRepos = new Set(files.map((file) => file.repoId)).size > 1
  const stats = (file: TurnChangeFile) => ({ binary: file.binary, addedLines: file.added, removedLines: file.removed })
  const discussions = (file: TurnChangeFile) =>
    file.copies.reduce((sum, copy) => sum + (commentCounts.get(`${copy.reviewId}\0${copy.fileId}`) ?? 0), 0)
  const renderFile = (file: TurnChangeFile) => {
    const open = discussions(file)
    return (
      <Button
        variant="ghost"
        className="h-7 min-h-7 w-full justify-start gap-3 rounded-(--radius-row) px-2 py-0 text-left text-control font-normal"
        title={`${file.repoName}/${file.path}`}
        onClick={() => openReview(ws, { id: file.reviewId, taskId: latest.taskId, fileId: file.fileId })}
      >
        <FilePath className="min-w-0 flex-1 truncate" path={manyRepos ? `${file.repoName}/${file.path}` : file.path} />
        <LineStats files={[stats(file)]} />
        {file.binary && <span className="muted text-muted-foreground small text-caption">{t('Binary')}</span>}
        <CountBadge count={open} title={t('Open discussions')} />
      </Button>
    )
  }
  const title = single
    ? t('Edited {0}', { '0': files[0]!.path.split('/').pop()! })
    : t('Edited {0} files', { '0': files.length })
  return (
    <TranscriptRow
      label={t('Files changed in this turn')}
      icon={<FileDiff />}
      title={title}
      titleText={single ? files[0]!.path : title}
      note={turn.undone ? t('Changes undone') : undefined}
      ongoing={!turn.undone}
      aside={
        <>
          {/* Counted per file in the opened row; a lone file has no list to say it in. */}
          {single && <CountBadge count={discussions(files[0]!)} title={t('Open discussions')} />}
          <LineStats files={files.map(stats)} />
        </>
      }
      // The first review stays the first while the turn goes on, so an opened row stays open.
      memoryKey={`changes:${files[0]!.copies[0]!.reviewId}`}
      actions={
        <>
          <span className="flex items-center gap-1 [&>.error]:max-w-45">
            <UndoReview
              reviewId={(turn.undoNext ?? latest).id}
              // A run whose contents are no longer kept has nothing to restore from.
              disabled={!turn.undoNext || !!turn.undoNext.contentsRemovedAt}
            />
          </span>
          <Button size="sm" variant="ghost" onClick={() => openReview(ws, { id: latest.id, taskId: latest.taskId })}>
            {t('View changes')}
          </Button>
        </>
      }
    >
      {single ? null : files.length > 100 ? (
        <VirtualList
          items={files}
          rowHeight={28}
          itemKey={(file) => file.key}
          renderItem={renderFile}
          overlay
          className="max-h-[320px] w-full"
        />
      ) : (
        <ul className="m-0 w-full list-none p-0">
          {files.map((file) => (
            <li key={file.key}>{renderFile(file)}</li>
          ))}
        </ul>
      )}
    </TranscriptRow>
  )
})
