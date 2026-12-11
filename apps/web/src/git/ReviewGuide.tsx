import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReviewGuide, ReviewGuideStop } from '@ramu/shared/reviewGuide'
import { Button } from '@/components/desktop-button'
import { ContentSkeleton } from '@/components/content-skeleton'
import { BookOpen } from '@/icons'
import { t } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../workspace/TaskPane'
import { useLoadState } from '../lib/useLoadState'
import { FileIcon } from '../editor/FileIcon'
import { timeAgo } from '../Menu'
import { queryInvokerFor } from './hostQuery'

/**
 * The Guide tab: an ordered tour of the pull request an agent writes when asked, kept on the host for the head it was
 * written at. Each stop opens Files changed at its file and line.
 */
export function ReviewGuidePanel({
  taskId,
  repoId,
  url,
  head,
  onOpen,
}: {
  taskId: string
  repoId: string
  url: string
  /** The head the diff shows, to say when the guide was written for an earlier one. */
  head: string | undefined
  onOpen: (stop: Pick<ReviewGuideStop, 'path' | 'line'>) => void
}) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const queryClient = useQueryClient()
  const key = ipcQueryKeyOn(host.id, 'forge.reviewGuide', taskId, repoId, url)
  const kept = useQuery({ queryKey: key, queryFn: () => call('forge.reviewGuide', taskId, repoId, url) })
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const guide = kept.data ?? null
  const load = useLoadState({ hasData: kept.data !== undefined, loading: kept.isPending, error: kept.isError })
  const write = async () => {
    setWriting(true)
    setError(null)
    try {
      queryClient.setQueryData(key, await host.invoke('forge.writeReviewGuide', taskId, repoId, url))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setWriting(false)
    }
  }
  if (load.state === 'first-load') return load.skeleton ? <ContentSkeleton rows={4} /> : null
  if (load.state === 'error') return <p className="m-0 text-caption text-bad">{errorText(kept.error)}</p>
  const outdated = !!guide && !!head && guide.head !== head
  const action = (
    <Button size="sm" variant={guide ? 'secondary' : 'default'} disabled={writing} onClick={() => void write()}>
      {writing ? t('Writing…') : guide ? t('Write again for the latest commit') : t('Write the guide')}
    </Button>
  )
  if (!guide)
    return (
      <div className="flex flex-col items-start gap-2.5 rounded-(--radius-m) border border-line p-4">
        <span className="flex items-center gap-2 text-control font-medium text-foreground">
          <BookOpen size={14} />
          {t('Review guide')}
        </span>
        <p className="m-0 text-caption text-muted-foreground">
          {t(
            'An agent reads the diff and writes a tour: what the pull request does, the files to read closely first and why, and the mechanical changes last.',
          )}
        </p>
        {action}
        {error && (
          <p role="alert" className="m-0 text-caption text-bad">
            {error}
          </p>
        )}
      </div>
    )
  const close = guide.stops.filter((stop) => !stop.mechanical)
  const mechanical = guide.stops.filter((stop) => stop.mechanical)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
        <span>{t('Written by {0} · {1}', { '0': guide.model, '1': timeAgo(guide.at) })}</span>
        {outdated && <span className="text-need">· {t('Written for an earlier commit.')}</span>}
        {outdated && <span className="ml-auto">{action}</span>}
      </div>
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {error}
        </p>
      )}
      <p className="m-0 text-control whitespace-pre-wrap text-foreground">{guide.summary}</p>
      {close.length > 0 && <GuideStops title={t('Read closely first')} stops={close} onOpen={onOpen} />}
      {mechanical.length > 0 && (
        <GuideStops title={t('Mechanical changes')} stops={mechanical} onOpen={onOpen} start={close.length + 1} />
      )}
    </div>
  )
}

function GuideStops({
  title,
  stops,
  start = 1,
  onOpen,
}: {
  title: string
  stops: ReviewGuide['stops']
  start?: number
  onOpen: (stop: Pick<ReviewGuideStop, 'path' | 'line'>) => void
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="m-0 text-caption font-medium text-(--text-3)">{title}</h3>
      <ol start={start} className="m-0 flex list-none flex-col gap-1 p-0">
        {stops.map((stop, index) => (
          <li key={`${stop.path}:${stop.line ?? ''}`} className="flex gap-2">
            <span className="w-5 flex-none pt-1.5 text-right text-caption text-muted-foreground tabular-nums">
              {start + index}.
            </span>
            <div className="flex min-w-0 flex-1 flex-col items-start">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto max-w-full justify-start gap-1.5 px-1.5 py-1 font-mono text-[12px] font-normal"
                title={t('Open in Files changed')}
                onClick={() => onOpen(stop)}
              >
                <FileIcon path={stop.path} size={13} className="flex-none" />
                <span className="truncate">{stop.path}</span>
                {stop.line ? <span className="flex-none text-muted-foreground">:{stop.line}</span> : null}
              </Button>
              {stop.why && <p className="m-0 px-1.5 text-caption text-muted-foreground">{stop.why}</p>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
