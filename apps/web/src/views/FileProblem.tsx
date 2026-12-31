import { useContext, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RepositoryBinding } from '@ramu/shared/types'
import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'
import { fileProblemView, type FileProblemKind } from '@ramu/shared/systemErrors'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Button } from '@/components/desktop-button'
import { ChevronDown, CircleHelp, Copy, File, FileCode, FileLock, FileMinus2, FolderOpen, WifiOff } from '@/icons'
import { t } from '../i18n'
import { PinnedTab } from '../workspace/pinned'
import { copyText } from '../ipc'
import { repositoryQueryKey } from '../git/repositoryQueryKey'
import { queryInvokerFor } from '../git/hostQuery'
import { useViewOnly } from '../composer/useViewOnly'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { showInExplorer } from '../sidebar/explorer/explorerReveal'
import { useWorkspace } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { formatSize } from '@ramu/shared/formatSize'
import { FilePageActions, fileActions } from './fileActions'

const ICONS: Record<FileProblemKind, typeof File> = {
  missing: FileMinus2,
  denied: FileLock,
  folder: FolderOpen,
  tooLarge: File,
  binary: FileCode,
  offline: WifiOff,
  unknown: CircleHelp,
}

/**
 * What a file tab shows when its file cannot be read: a plain headline naming no path, one line on why, and the next
 * steps that fit (view the deletion in Changes, restore it, show a folder in the tree, open it in another app, retry).
 * The raw error stays behind Details. A deleted file that comes back is read again by the view that shows this.
 */
export function FileProblem({
  error,
  taskId,
  viewId,
  binding,
  path,
  onRetry,
}: {
  error: unknown
  taskId: string
  viewId: string
  binding: RepositoryBinding
  path: string
  onRetry(): void
}) {
  const ws = useWorkspace()
  const pinned = useContext(PinnedTab)
  const fileHost = useHost()
  const { id: host, invoke } = fileHost
  const { name: hostName } = useHostConnection()
  const viewOnly = useViewOnly()
  const kind = fileProblemView(error, { hostName }).kind
  const git = kind === 'missing' && !viewOnly && !binding.folderOnly && binding.repoId !== HOST_FILES_REPO
  const call = queryInvokerFor(host)
  const { data: status } = useQuery({
    enabled: git,
    queryKey: repositoryQueryKey(host, 'git.status', binding),
    queryFn: () => call('git.status', taskId, binding.repoId),
  })
  const change = git ? (status?.entries.find((entry) => entry.path === path) ?? null) : null
  const problem = fileProblemView(error, { hostName, change })
  const [open, setOpen] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const name = path.split('/').at(-1) || path
  const reveal = () =>
    showInExplorer(ws.setSidebar, { hostId: host, workspace: ws.workspaceOf(taskId), repoId: binding.repoId, path })
  // A folder opened as a file belongs in the tree: show it there at once, as a folder link does.
  const revealed = useRef(false)
  useEffect(() => {
    if (problem.kind !== 'folder' || revealed.current) return
    revealed.current = true
    reveal()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per folder problem by design
  }, [problem.kind])
  // The file is there, Ramu only could not show it: say what it is and where else it can go.
  const shownElsewhere = problem.kind === 'tooLarge' || problem.kind === 'binary' || problem.kind === 'unknown'
  const { data: info } = useQuery({
    enabled: shownElsewhere,
    queryKey: ['file-info', host, taskId, binding.repoId, binding.cwd, path],
    queryFn: () => call('files.info', taskId, binding.repoId, path),
    retry: false,
  })
  const facts = [
    name.includes('.', 1) ? name.slice(name.lastIndexOf('.') + 1).toUpperCase() : '',
    info ? formatSize(info.size) : '',
    fileHost.isLocal ? '' : t('on {0}', { '0': hostName }),
  ].filter(Boolean)
  const Icon = ICONS[problem.kind]
  return (
    <Empty className="file-problem flex-1">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{t(problem.title, problem.values)}</EmptyTitle>
        <EmptyDescription>
          <span className="block truncate font-medium text-foreground" title={path}>
            {name}
          </span>
          {shownElsewhere && facts.length > 0 && <span className="block tabular-nums">{facts.join(' · ')}</span>}
          {t(problem.body)}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {shownElsewhere && <FilePageActions actions={fileActions(fileHost, taskId, binding.repoId, path)} />}
          {problem.actions.map((action) =>
            action === 'viewChange' ? (
              <Button
                key={action}
                variant={problem.actions.includes('restore') ? 'secondary' : 'default'}
                onClick={() => ws.openView(taskId, { kind: 'diff', repoId: binding.repoId, path, staged: 'all' })}
              >
                {t('View the change')}
              </Button>
            ) : action === 'restore' ? (
              <Button
                key={action}
                disabled={restoring}
                title={t('Bring back the last committed version')}
                onClick={() => {
                  setRestoring(true)
                  setRestoreError(null)
                  invoke('git.discard', taskId, binding.repoId, [path]).then(
                    () => onRetry(),
                    (reason: unknown) => {
                      setRestoring(false)
                      setRestoreError(errorText(reason))
                    },
                  )
                }}
              >
                {restoring ? t('Restoring…') : t('Restore')}
              </Button>
            ) : action === 'reveal' ? (
              <Button key={action} onClick={reveal}>
                {t('Show in file tree')}
              </Button>
            ) : action === 'retry' ? (
              <Button key={action} variant={problem.kind === 'offline' ? 'default' : 'secondary'} onClick={onRetry}>
                {t('Retry')}
              </Button>
            ) : (
              <Button key={action} variant="secondary" onClick={() => ws.closeView(taskId, viewId)}>
                {pinned ? t('Unpin') : t('Close tab')}
              </Button>
            ),
          )}
          {problem.detail && (
            <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              {open ? t('Hide details') : t('Details')}
              <ChevronDown aria-hidden="true" className={open ? 'rotate-180' : undefined} />
            </Button>
          )}
        </div>
        {restoreError && (
          <p className="m-0 text-caption text-bad" role="alert">
            {restoreError}
          </p>
        )}
        {open && problem.detail && (
          <div className="flex w-full flex-col items-end gap-1">
            <pre className="m-0 max-h-32 w-full overflow-y-auto rounded-(--radius-s) bg-fill p-2 text-left font-mono text-caption whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere] select-text">
              {problem.detail.slice(0, 2000)}
            </pre>
            <Button variant="ghost" size="sm" onClick={() => void copyText(problem.detail ?? '').catch(() => {})}>
              <Copy aria-hidden="true" />
              {t('Copy details')}
            </Button>
          </div>
        )}
      </EmptyContent>
    </Empty>
  )
}
