import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { changeRows } from './changeRows'
import type { ChangesChoice } from './changesChoice'
import { DiffStack } from './DiffStack'
import { DiffSummary } from './DiffSummary'
import { GitFileCard, gitFileQuery, type GitStackFile } from './GitFileCard'
import { workingStack } from './gitStack'
import { useViewedFiles } from './useViewedFiles'

/** Saves arrive in bursts, such as a formatter's over many files: they are read once, after the last. */
const SETTLE_MS = 200

/** Everything not committed yet in one checkout: a file's staged and unstaged part are two cards, as they are in Git. */
export function UncommittedChanges({
  taskId,
  binding,
  status,
  picked,
  visible,
}: {
  taskId: string
  binding: RepositoryBinding
  status: GitStatus
  /** The file picked in the list beside this. */
  picked: ChangesChoice['file']
  visible: boolean
}) {
  useLanguage()
  const { id: host } = useHost()
  const { on } = useHostRuntime()
  const { repoId, cwd } = binding
  const list = `uncommitted:${repoId}:${cwd}`
  const { viewedMarks, markViewed } = useViewedFiles(list)
  const { data, refetch, dataUpdatedAt, errorUpdatedAt } = useQuery({
    enabled: visible,
    queryKey: ipcQueryKeyOn(host, 'git.workingFiles', 'checkout', repoId, cwd),
    queryFn: () => queryInvokerFor(host)('git.workingFiles', taskId, repoId),
    retry: false,
  })
  useEffect(() => {
    if (!visible) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const reread = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void refetch(), SETTLE_MS)
    }
    const off = on('fs:changed', (change) => {
      if (change.cwd === cwd) reread()
    })
    window.addEventListener('ramu:git-updated', reread)
    return () => {
      off()
      clearTimeout(timer)
      window.removeEventListener('ramu:git-updated', reread)
    }
  }, [on, cwd, visible, refetch])
  const rows = useMemo(() => changeRows(status.entries), [status.entries])
  // An older host can't tell whether a file changed again, so each reading of the checkout reads the files anew.
  const reading = data ? 0 : Math.max(dataUpdatedAt, errorUpdatedAt)
  const files = useMemo(
    () =>
      workingStack(list, rows, data).map(({ row, ...file }): GitStackFile => ({
        ...file,
        ...(row.staged ? { note: t('Staged') } : {}),
        read: ipcQueryKeyOn(
          host,
          'git.diff',
          'checkout',
          repoId,
          cwd,
          row.entry.path,
          row.staged,
          file.mark ?? reading,
        ),
      })),
    [list, rows, data, host, repoId, cwd, reading],
  )
  const viewed = useMemo(
    () => new Set(files.filter((file) => file.mark && viewedMarks.has(file.mark)).map((file) => file.id)),
    [files, viewedMarks],
  )
  const reveal =
    picked &&
    (files.find(
      (file) => file.path === picked.path && file.id.startsWith(`${list}:${picked.staged === true ? 's' : 'u'}:`),
    ) ??
      files.find((file) => file.path === picked.path))
  const load = (file: GitStackFile) =>
    queryInvokerFor(host)('git.diff', taskId, repoId, file.path, file.id.startsWith(`${list}:s:`), { images: true })
  return (
    <DiffStack
      key={list}
      files={files}
      viewedFiles={viewed}
      onViewed={(file, now) => file.mark && markViewed(file.mark, now)}
      reveal={reveal ? { fileId: reveal.id, request: picked } : null}
      prepare={(file) => void queryClient.prefetchQuery(gitFileQuery(file, load))}
      visible={visible}
      bar={<DiffSummary list={list} files={files} viewedCount={viewed.size} />}
      card={(file, state) => (
        <GitFileCard {...state} list={list} file={file} taskId={taskId} binding={binding} load={load} />
      )}
    />
  )
}
