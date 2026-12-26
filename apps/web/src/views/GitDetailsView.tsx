import { useEffect, useMemo } from 'react'
import { QuietNote } from '@/components/quiet-note'
import { ExternalLink, FileDiff } from '@/icons'
import type { RepositoryBinding, ViewDescriptor } from '@ramu/shared/types'
import { LoadingLine } from '@/components/loading-line'
import { Button } from '@/components/desktop-button'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { STATUS_LABEL } from '../git/PullRequestFiles'
import type { ChangesChoice } from '../changes/changesChoice'
import { DiffStack } from '../changes/DiffStack'
import { DiffSummary } from '../changes/DiffSummary'
import { GitFileCard, gitFileQuery, type GitStackFile } from '../changes/GitFileCard'
import { patchStack } from '../changes/gitStack'
import { patchTotals, useGitPatch } from '../changes/useComparison'
import { useViewedFiles } from '../changes/useViewedFiles'
import { formatLocale, t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'

/**
 * One commit in full, or what a branch has that its upstream does not: the files that changed, each with its diff, under
 * the commit's message. Read-only: nothing here can be commented on or staged.
 */
export function GitDetailsView({
  taskId,
  view,
  binding,
  base,
  visible = true,
  embedded = false,
  onTotals,
  reveal,
}: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'git' }>
  binding: RepositoryBinding
  /** A comparison's other side; the branch's upstream when absent. */
  base?: string
  visible?: boolean
  /** Inside the Changes tab, whose toolbar says what is shown and, for a comparison, its size. */
  embedded?: boolean
  onTotals?: (totals: { added: number; removed: number } | null) => void
  /** The file picked in the list beside this. */
  reveal?: ChangesChoice['comparedFile']
}) {
  useLanguage()
  const { id: host } = useHost()
  const { repoId, cwd } = binding
  // The same ticks the phone keeps, per commit and per repository compared.
  const list = view.oid ? `commit:${view.oid}` : `compare:${repoId}`
  const { viewedMarks, markViewed } = useViewedFiles(list)
  const { patch, error } = useGitPatch(taskId, binding, view.oid ? { oid: view.oid } : { base })
  const files = useMemo(
    () =>
      patchStack(list, patch?.files ?? []).map((file): GitStackFile => {
        const label = STATUS_LABEL[file.patch.status]
        const from = file.patch.previousPath
        return {
          ...file,
          ...(from ? { note: t('Renamed from {0}', { 0: from }) } : label ? { note: t(label) } : {}),
          // A comparison's file is read again once its own diff changes.
          read: ipcQueryKeyOn(host, 'git.compareFileDiff', repoId, cwd, view.oid ?? base ?? null, file.mark),
        }
      }),
    [list, patch, host, repoId, cwd, view.oid, base],
  )
  const totals = useMemo(() => patchTotals(patch?.files ?? []), [patch])
  useEffect(() => onTotals?.(patch ? totals : null), [onTotals, patch, totals])
  const viewed = useMemo(
    () => new Set(files.filter((file) => viewedMarks.has(file.mark!)).map((file) => file.id)),
    [files, viewedMarks],
  )
  const commit = patch?.commit
  const load = (file: GitStackFile) => {
    const call = queryInvokerFor(host)
    return view.oid
      ? call('git.commitFileDiff', taskId, repoId, view.oid, file.path, { images: true })
      : call('git.compareFileDiff', taskId, repoId, file.path, base, { images: true })
  }

  return (
    <div className="file-view flex min-h-0 min-w-0 flex-1 flex-col">
      {!embedded && (
        <div className="view-header flex h-8 min-w-0 flex-none items-center gap-2.5 p-[0_12px] text-control text-muted-foreground">
          <span className="font-semibold">{binding.repoName}</span>
          <span className="min-w-0 flex-1 truncate" title={view.title}>
            {view.title}
          </span>
          {view.url && (
            <Button variant="ghost" size="sm" onClick={() => window.open(view.url, '_blank', 'noopener,noreferrer')}>
              <ExternalLink size={13} />
              {t('Open on the hosting service')}
            </Button>
          )}
        </div>
      )}
      {error && <div className="flex-none p-[7px_12px] text-control text-bad">{errorText(error)}</div>}
      {!patch && !error && <LoadingLine className="flex-1" />}
      {patch && (
        <DiffStack
          key={`${list}:${base ?? ''}`}
          files={files}
          viewedFiles={viewed}
          onViewed={(file, now) => markViewed(file.mark!, now)}
          reveal={reveal ? { fileId: `${list}:${reveal.path}`, request: reveal.request } : null}
          prepare={(file) => void queryClient.prefetchQuery(gitFileQuery(file, load))}
          visible={visible}
          bar={files.length > 0 && <DiffSummary list={list} files={files} viewedCount={viewed.size} />}
          intro={
            commit && (
              <header className="flex flex-col gap-1.5 px-3 py-3 [border-bottom:1px_solid_var(--line)]">
                <h2 className="m-0 text-[length:var(--font-title,18px)] font-semibold leading-snug [overflow-wrap:anywhere] select-text">
                  {commit.subject}
                </h2>
                {commit.body && (
                  <p className="m-0 text-control whitespace-pre-wrap text-muted-foreground select-text">
                    {commit.body}
                  </p>
                )}
                <p className="m-0 text-caption text-muted-foreground">
                  {[
                    commit.author,
                    Number.isNaN(Date.parse(commit.date))
                      ? commit.date
                      : new Date(commit.date).toLocaleString(formatLocale()),
                    commit.oid.slice(0, 7),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </header>
            )
          }
          card={(file, state) => (
            <GitFileCard {...state} list={list} file={file} taskId={taskId} binding={binding} load={load} />
          )}
        >
          {files.length ? null : (
            <QuietNote icon={FileDiff}>
              {view.oid
                ? t('This commit changes no files.')
                : base
                  ? t('No differences with {0}.', { '0': base })
                  : t('No differences with upstream.')}
            </QuietNote>
          )}
        </DiffStack>
      )}
    </div>
  )
}
