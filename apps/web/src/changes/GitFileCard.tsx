import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ChangeFile, DiffContents, PullRequestFile, RepositoryBinding } from '@ramu/shared/types'
import { reviewRichKind } from '@ramu/shared/review/reviewRich'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { useDiffOptions } from '../git/diffLayout'
import { FileDiff } from '../git/PullRequestFiles'
import { estimatedDiffHeight } from '../git/ReviewDiff'
import { t, useLanguage } from '../i18n'
import { errorText, isOlderServiceError } from '../lib/errors'
import { useWorkspace } from '../workspace/workspace'
import { DiffBody } from './DiffBody'
import { DiffCard, DiffCardNote, useDiffFold, type StackFile } from './DiffCard'
import { ImageDiff } from './ReviewImageDiff'
import { ReviewRichDiff } from './ReviewRichDiff'

/** A file of the checkout's own changes, a comparison or a commit, whose two sides are read once its card is reached. */
export interface GitStackFile extends StackFile {
  /** What a Viewed tick is kept under; null where the file can't be told from an earlier version of it. */
  mark: string | null
  /** Said after its path, such as "Staged". */
  note?: string
  /** What its text is cached under: another key reads it again. */
  read: readonly unknown[]
  /** Its hunks, shown when the host is too old to hand over the whole file. */
  patch?: PullRequestFile
}

const never = async () => false
const nothing = () => {}

/** How a file's two sides are read, by its card and ahead of it. */
export const gitFileQuery = (file: GitStackFile, load: (file: GitStackFile) => Promise<DiffContents>) => ({
  queryKey: file.read,
  queryFn: () => load(file),
  staleTime: Infinity,
  gcTime: 60_000,
})

export function GitFileCard({
  list,
  file,
  taskId,
  binding,
  load,
  viewed,
  onViewed,
  sideBySide,
  visible,
}: {
  list: string
  file: GitStackFile
  taskId: string
  binding: RepositoryBinding
  load: (file: GitStackFile) => Promise<DiffContents>
  viewed: boolean
  onViewed?: (viewed: boolean) => void
  sideBySide: boolean
  visible: boolean
}) {
  useLanguage()
  const ws = useWorkspace()
  const [options] = useDiffOptions()
  const [collapsed, setOpen] = useDiffFold(list, file.id, { viewed })
  const { data, error, refetch } = useQuery({
    enabled: !collapsed && visible,
    ...gitFileQuery(file, load),
    // While a file is being edited, what was read last stays until its new text is in.
    placeholderData: (previous) => previous,
  })
  const whole = useMemo<ChangeFile | null>(
    () =>
      data
        ? {
            ...file,
            repoId: binding.repoId,
            repoName: binding.repoName,
            binary: !!data.binary,
            oldContent: data.original,
            newContent: data.modified,
            oldSize: data.binary?.original?.size,
            newSize: data.binary?.modified?.size,
          }
        : null,
    [data, file, binding.repoId, binding.repoName],
  )
  const kind = reviewRichKind(file.path)
  const drawn = () => {
    if (!whole || !data) return null
    if (kind === 'image') {
      const picture = (side: 'original' | 'modified') =>
        data.binary ? (data.binary[side]?.url ?? null) : data[side] ? svgUrl(data[side]) : null
      const [before, after] = [picture('original'), picture('modified')]
      // One over the size the host sends has none, and only its sizes are said.
      return before || after ? <ImageDiff file={whole} before={before} after={after} /> : null
    }
    // A 3D model is drawn from a run's own copy of it.
    return kind && kind !== 'model' && !data.binary ? <ReviewRichDiff kind={kind} reviewId="" file={whole} /> : null
  }
  const body = () => {
    if (whole && !whole.binary && whole.oldContent === whole.newContent)
      return (
        <p className="m-0 p-3 text-control text-muted-foreground">
          {t('No text changes to show: a binary file, a rename or a mode change.')}
        </p>
      )
    if (whole) return <DiffBody file={whole} drawn={drawn()} sideBySide={sideBySide} visible={visible} />
    if (error && file.patch?.patch && isOlderServiceError(error))
      return (
        <FileDiff
          file={file.patch}
          keptAs=""
          threads={[]}
          pending={[]}
          canComment={false}
          wrap={options.wordWrap}
          highlight=""
          onAdd={nothing}
          onRemove={nothing}
          onWrite={never}
        />
      )
    if (error)
      return (
        <div className="flex items-center gap-2 p-3 text-control text-bad" role="alert">
          <span className="min-w-0 [overflow-wrap:anywhere]">{errorText(error)}</span>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )
    return (
      <div className="relative" style={{ height: file.binary ? 100 : estimatedDiffHeight(file) }}>
        <LoadingLine className="absolute inset-0 overflow-hidden" />
      </div>
    )
  }
  return (
    <DiffCard
      file={file}
      viewed={viewed}
      onViewed={file.mark === null ? undefined : onViewed}
      collapsed={collapsed}
      onFold={setOpen}
      onOpen={() => ws.openView(taskId, { kind: 'file', repoId: binding.repoId, path: file.path })}
      notes={file.note && <DiffCardNote>{file.note}</DiffCardNote>}
    >
      {body()}
    </DiffCard>
  )
}

const svgUrl = (text: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`
