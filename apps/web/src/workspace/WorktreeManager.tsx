import { useState } from 'react'
import { Pencil, Trash2 } from '@/icons'
import type { Project, Task, WorktreeWorkspace } from '@ramu/shared/types'
import { worktreeMatches } from '@ramu/shared/workspace/worktreePath'
import { Button } from '@/components/desktop-button'
import { Dialog, timeAgo } from '../Menu'
import { SearchInput } from '../SearchInput'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { DeleteThreadDialog } from '../chat/DeleteThreadDialog'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { useHost } from './HostProvider'
import { WorkspaceNameDialog } from './WorkspaceNameDialog'
import { useWorkspace, worktreeCtx } from './workspace'
import { WorktreePlace, worktreeTitle } from './WorktreePlace'

/**
 * Every worktree of one project in one place: which threads use it, a name that says what it is for, and a way to
 * remove it. A worktree is made for each thread that asks for one, so a project gathers many, and the ones whose
 * threads are gone had no way out before.
 */
export function WorktreeManager({
  project,
  go = (show) => show(),
  onClose,
}: {
  project: Project
  /** Runs what shows one of its threads, so a page over them can close first. */
  go?: (show: () => void) => void
  onClose: () => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const [query, setQuery] = useState('')
  const [renaming, setRenaming] = useState<WorktreeWorkspace | null>(null)
  const [deleting, setDeleting] = useState<Task | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const online = !viewOnly && host.status === 'connected'
  const wanted = query.trim().toLowerCase()
  const worktrees = ws.workspaces
    .filter((entry) => entry.projectId === project.id && worktreeMatches(entry, wanted))
    .sort((a, b) => b.createdAt - a.createdAt)
  const threadsOf = (id: string) => ws.tasks.filter((task) => task.workspaceId === id)
  const remove = async (worktree: WorktreeWorkspace) => {
    setError(null)
    if (!canWrite()) return setError(t(VIEW_ONLY_WRITE_NOTICE))
    setBusy(worktree.id)
    try {
      await host.invoke('workspaces.remove', worktree.id)
      await ws.refresh()
    } catch (reason) {
      setError(t(errorText(reason)))
    } finally {
      setBusy(null)
    }
  }
  return (
    <Dialog
      title={t('Worktrees in {0}', { 0: project.name })}
      confirmLabel={t('Done')}
      cancellable={false}
      error={error}
      onConfirm={onClose}
      onCancel={onClose}
    >
      <p>{t('Removing a worktree deletes its files only when nothing in it is uncommitted. Its branch is kept.')}</p>
      <SearchInput
        autoFocus
        aria-label={t('Search worktrees')}
        placeholder={t('Search worktrees…')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <ul className="m-0 mt-2 flex max-h-[min(360px,50vh)] list-none flex-col gap-0.5 overflow-y-auto p-0">
        {worktrees.map((worktree) => {
          const threads = threadsOf(worktree.id)
          const only = threads.length === 1 ? threads[0]! : null
          return (
            <li
              key={worktree.id}
              className="flex min-h-11 items-center gap-2 rounded-(--radius-s) px-2 py-1 hover:bg-hover"
            >
              <Button
                variant="ghost"
                className="h-auto min-w-0 flex-1 flex-col items-start gap-0 bg-transparent p-0 text-left font-normal hover:bg-transparent"
                title={t('Open {0}', { 0: worktreeTitle(worktree) })}
                onClick={() => {
                  go(() => ws.openTask(threads[0]?.id ?? worktreeCtx(worktree.id)))
                  onClose()
                }}
              >
                <span className="w-full truncate text-control">{worktree.name}</span>
                <WorktreePlace worktree={worktree} />
                <span className="w-full truncate text-caption text-muted-foreground">
                  {[
                    threads.length === 0
                      ? t('No threads')
                      : threads.length === 1
                        ? t('1 thread')
                        : t('{0} threads', { 0: threads.length }),
                    timeAgo(worktree.createdAt),
                  ].join(' · ')}
                </span>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="flex-none"
                aria-label={t('Rename {0}', { 0: worktree.name })}
                title={t('Rename')}
                disabled={!online}
                onClick={() => setRenaming(worktree)}
              >
                <Pencil size={13} />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="flex-none"
                aria-label={t('Remove {0}', { 0: worktree.name })}
                // A worktree several threads share goes when the last of them does, so none loses its files unasked.
                title={
                  threads.length > 1
                    ? t('Used by {0} threads. Delete them to remove it.', { 0: threads.length })
                    : only
                      ? t('Delete its thread and remove the worktree…')
                      : t('Remove')
                }
                disabled={!online || threads.length > 1 || busy === worktree.id}
                onClick={() => (only ? setDeleting(only) : void remove(worktree))}
              >
                <Trash2 size={14} />
              </Button>
            </li>
          )
        })}
        {!worktrees.length && (
          <li className="px-2 py-3 text-caption text-muted-foreground">
            {t(wanted ? 'No matching worktrees' : 'This repository has no worktrees.')}
          </li>
        )}
      </ul>
      {/* Nested so the dialog system stacks them on this one: it stays open and ignores clicks and Escape while
            one is open, so its Done cannot pull a delete or rename out from under the person mid-request. */}
      {renaming && (
        <WorkspaceNameDialog
          key={renaming.id}
          workspace={renaming}
          online={online}
          onSave={async (name, before) => {
            if (!canWrite()) throw new Error(t(VIEW_ONLY_WRITE_NOTICE))
            await host.invoke('workspaces.rename', renaming.id, name, before)
            await ws.refresh()
          }}
          onClose={() => setRenaming(null)}
        />
      )}
      {deleting && (
        <DeleteThreadDialog
          task={deleting}
          sharedWorktree={false}
          onDeleted={async () => {
            setDeleting(null)
            await ws.refresh()
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </Dialog>
  )
}
