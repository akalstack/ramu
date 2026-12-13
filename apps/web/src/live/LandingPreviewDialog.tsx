import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { Suspense, lazy, useMemo } from 'react'
import { foldedInPreview, previewFiles, previewSummary, type LandingPreview } from '@ramu/shared/landingPreview'
import { CircleX, GitMerge, TriangleAlert } from '@/icons'
import { ContentSkeleton } from '@/components/content-skeleton'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useLoadState } from '../lib/useLoadState'
import { useHost } from '../workspace/HostProvider'
import type { NewCommits } from '../git/PullRequestFiles'

// Loaded when a preview opens, so the delivery card that offers it does not carry the diff view.
const PullRequestFiles = lazy(() =>
  import('../git/PullRequestFiles').then((module) => ({ default: module.PullRequestFiles })),
)

export type PreviewTarget = { threadId: string } | { repoId: string }

/**
 * Preview landing: exactly what would land on main now, the batch merged onto current main, with any conflicts named.
 * The host computes it in a temporary checkout and changes nothing; asking again for the same commits answers at once.
 */
export function LandingPreviewDialog({
  target,
  onOpenChange,
}: {
  target: PreviewTarget | null
  onOpenChange: (open: boolean) => void
}) {
  useLanguage()
  const host = useHost()
  const preview = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'ship.previewLanding', target),
    queryFn: () => host.invoke('ship.previewLanding', target!),
    enabled: !!target,
    staleTime: 30_000,
    retry: false,
  })
  const previews = preview.data
  const load = useLoadState({ hasData: !!previews, loading: preview.isFetching, error: preview.isError })
  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100vh-48px)] flex-col bg-surface sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{t('Preview landing')}</DialogTitle>
          <DialogDescription>
            {t('What would land on main now: this work merged onto current main. Nothing changes until it lands.')}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto" data-landing-preview aria-busy={load.refreshing || undefined}>
          {load.state === 'first-load' && load.skeleton && <ContentSkeleton variant="editor" rows={8} />}
          {load.state === 'error' && (
            <p role="alert" className="m-0 py-6 text-center text-control text-bad">
              {errorText(preview.error)}
            </p>
          )}
          {previews && !previews.length && (
            <p className="m-0 py-6 text-center text-control text-muted-foreground">{t('Nothing would land.')}</p>
          )}
          {previews?.map((item) => (
            <RepoPreview
              key={item.repoId}
              preview={item}
              several={previews.length > 1}
              threadId={target && 'threadId' in target ? target.threadId : ''}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Nothing to write on a preview: it has no threads to reply to and no newer commits to load. */
const NO_COMMITS: NewCommits = { loaded: undefined, moved: false, count: null, loading: false, load: async () => {} }
const noWrite = async () => {}
const noPending = () => {}

function RepoPreview({ preview, several, threadId }: { preview: LandingPreview; several: boolean; threadId: string }) {
  const summary = previewSummary(preview)
  const files = useMemo(() => previewFiles(preview), [preview])
  return (
    <section className="mb-4 flex flex-col gap-2" aria-label={preview.repo} data-landing-preview-repo>
      {/* 36px, pinned, so the file list's own pinned bars sit right beneath it as they do under a pull request's tabs. */}
      <h3 className="sticky top-0 z-20 m-0 flex h-9 min-w-0 items-center gap-1.5 bg-surface text-control font-medium">
        <GitMerge size={13} className="flex-none text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 truncate">
          {several ? `${preview.repo} · ` : ''}
          {t(summary.files === 1 ? '{0} file' : '{0} files', { 0: summary.files })}
        </span>
        <span className="flex-none text-ok tabular-nums">+{summary.added}</span>
        <span className="flex-none text-bad tabular-nums">−{summary.removed}</span>
        <span className="min-w-0 truncate text-caption font-normal text-muted-foreground">
          {t('against {0} at {1}', { 0: preview.defaultBranch, 1: preview.base.slice(0, 7) })}
        </span>
        {summary.conflicts > 0 && (
          <span className="flex-none text-caption text-bad">
            {t(summary.conflicts === 1 ? '1 conflict' : '{0} conflicts', { 0: summary.conflicts })}
          </span>
        )}
      </h3>
      <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t('Threads')}>
        {preview.threads.map((thread) => (
          <li key={thread.taskId} className="flex min-w-0 flex-col text-control">
            <span className={cn('flex min-w-0 items-center gap-1.5', thread.conflict && 'text-bad')}>
              {thread.conflict ? <CircleX size={12} className="flex-none" aria-hidden="true" /> : null}
              <span className="min-w-0 truncate">{thread.title}</span>
              {thread.nothing && (
                <span className="flex-none text-caption text-muted-foreground">{t('Already on main')}</span>
              )}
            </span>
            {thread.conflict && (
              <span className="ml-5 text-caption">
                {thread.conflict.length
                  ? t('Conflicts with main in {0}, so it would go back to its thread', {
                      0: thread.conflict.join(', '),
                    })
                  : t('Could not be merged, so it would go back to its thread')}
              </span>
            )}
            {thread.uncommitted && (
              <span className="ml-5 flex items-center gap-1 text-caption text-warn">
                <TriangleAlert size={11} aria-hidden="true" />
                {t('Has uncommitted changes, which are committed as it lands and not shown here')}
              </span>
            )}
          </li>
        ))}
      </ul>
      {(preview.keptMain > 0 || preview.generated.length > 0) && (
        <p className="m-0 text-caption text-muted-foreground">
          {[
            ...(preview.keptMain
              ? [
                  t(
                    preview.keptMain === 1
                      ? 'Main’s translation would be kept for 1 key.'
                      : 'Main’s translation would be kept for {0} keys.',
                    { 0: preview.keptMain },
                  ),
                ]
              : []),
            ...(preview.generated.length
              ? [t('{0} is rebuilt as it lands.', { 0: preview.generated.join(', ') })]
              : []),
          ].join(' ')}
        </p>
      )}
      {files.length > 0 && (
        <Suspense fallback={<ContentSkeleton variant="editor" rows={6} />}>
          <PullRequestFiles
            taskId={threadId}
            repoId={preview.repoId}
            url={`landing-preview:${preview.repoId}:${preview.base}`}
            service="github"
            commits={NO_COMMITS}
            writeThread={noWrite}
            threads={[]}
            canReview={false}
            pending={[]}
            setPending={noPending}
            given={{ files, more: false }}
            foldedAtFirst={(file) => foldedInPreview(file.path, preview.generated)}
          />
        </Suspense>
      )}
      {preview.truncated && (
        <p className="m-0 text-caption text-muted-foreground">
          {t('The diff is long, so only its first part is shown.')}
        </p>
      )}
    </section>
  )
}
