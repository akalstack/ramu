import { deletingHere } from '../navigation/findThread'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Archive, ArchiveRestore, Trash2 } from '@/icons'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { ContentSkeleton } from '@/components/content-skeleton'
import { notify } from '@/components/app-toaster'
import { ARCHIVED_PAGE } from '@ramu/shared/archivedThreads'
import { showsHost } from '@ramu/shared/chat/threadRowFact'
import type { Task } from '@ramu/shared/types'
import { t, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'
import { invokerFor } from '../ipc'
import { ownHostId } from '../hosts'
import { useLoadState } from '../lib/useLoadState'
import { errorText, isOfflineError } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { TOAST_MS } from '../chat/notificationCenter'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { openThread } from '../navigation/openThread'
import { ramuHosts } from '../navigation/hostGroups'
import { threadProjectName } from '../sidebar/projects/threadLists'
import { useHostThreads } from './hostThreads'
import {
  archivedByText,
  archivedRowKey,
  archivedRows,
  moreArchived,
  nextArchivedCursor,
  withArchivedPage,
  type ArchivedRow,
  type HostArchive,
} from './archivedThreads'

/** Deletions waiting out their Undo; kept outside the page, so closing it does not cancel or lose one. */
const pendingDeletes = new Map<string, ReturnType<typeof setTimeout>>()

/**
 * Every paired host's archived chats and threads in one list, newest first, read a page at a time: each with its
 * project, host and who archived it, and Unarchive and Delete, both with Undo. Opening a row opens it read-only.
 */
export function ArchivedThreadsDialog({ onClose }: { onClose: () => void }) {
  useLanguage()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const computers = useComputers()?.computers ?? []
  const own = ownHostId()
  const hosts = ramuHosts(computers, own)
  const many = showsHost(hosts.length)
  const sources = useHostThreads(hosts)
  const [archives, setArchives] = useState<Record<string, HostArchive>>({})
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [loading, setLoading] = useState(0)
  const [failed, setFailed] = useState<{ offline: boolean } | null>(null)
  const connected = hosts.filter((host) => host.status === 'connected').map((host) => host.id)
  const connectedKey = connected.join(',')
  const latest = useRef(archives)
  latest.current = archives

  /** Reads each host's next page, or its first when `fresh`, so a refresh keeps what shows until the read lands. */
  const read = useCallback(async (ids: readonly string[], fresh: boolean) => {
    if (!ids.length) return
    setLoading((count) => count + 1)
    try {
      const pages = await Promise.all(
        ids.map(async (host) => {
          const held = fresh ? undefined : latest.current[host]
          try {
            const page = await invokerFor(host)('tasks.archived', nextArchivedCursor(held), ARCHIVED_PAGE)
            return { host, archive: withArchivedPage(held, page), error: null }
          } catch (error) {
            return { host, archive: null, error }
          }
        }),
      )
      setArchives((current) => {
        const next = { ...current }
        for (const page of pages) if (page.archive) next[page.host] = page.archive
        return next
      })
      const error = pages.find((page) => page.error)?.error
      setFailed(error === undefined ? null : { offline: isOfflineError(error) })
    } finally {
      setLoading((count) => count - 1)
    }
  }, [])
  useEffect(() => {
    void read(connectedKey ? connectedKey.split(',') : [], true)
  }, [connectedKey, read])

  const rows = archivedRows(archives, hidden)
  const load = useLoadState({
    hasData: rows.length > 0,
    loading: loading > 0,
    offline: !connected.length || failed?.offline === true,
    error: !!failed,
  })
  const sourceOf = (host: string) => sources.find((source) => source.host === host)
  const titleOf = (host: string) => (taskId: string) => sourceOf(host)?.tasks.find((task) => task.id === taskId)?.title
  const hostName = (host: string) => computers.find((computer) => computer.id === host)?.name

  const hide = (key: string, gone: boolean) =>
    setHidden((current) => {
      const next = new Set(current)
      if (gone) next.add(key)
      else next.delete(key)
      return next
    })

  const open = ({ host, task }: ArchivedRow) => {
    onClose()
    if (host === own) openThread(ws, task.id)
    else select(host, { kind: 'task', taskId: task.id })
  }

  const unarchive = ({ host, task }: ArchivedRow) => {
    const key = archivedRowKey(host, task.id)
    const invoke = invokerFor(host)
    hide(key, true)
    void invoke('tasks.archive', task.id, false).then(
      () =>
        notify.add({
          timeout: TOAST_MS.info,
          title: t('Unarchived'),
          actionProps: {
            children: t('Undo'),
            onClick: () =>
              void (
                task.archivedBy
                  ? invoke('tasks.archive', task.id, true, task.archivedBy)
                  : invoke('tasks.archive', task.id, true)
              ).then(
                () => hide(key, false),
                (error: unknown) => notifyError(errorText(error)),
              ),
          },
        }),
      (error: unknown) => {
        hide(key, false)
        notifyError(errorText(error), t('Unarchive'))
      },
    )
  }

  const remove = ({ host, task }: ArchivedRow) => {
    const key = archivedRowKey(host, task.id)
    hide(key, true)
    const toast = notify.add({
      timeout: TOAST_MS.info,
      title: t('Deleted “{0}”', { 0: task.title }),
      actionProps: {
        children: t('Undo'),
        onClick: () => {
          clearTimeout(pendingDeletes.get(key))
          pendingDeletes.delete(key)
          hide(key, false)
          notify.close(toast)
        },
      },
    })
    // Deleted only once its Undo has passed; a thread with uncommitted work is refused by the host and comes back.
    pendingDeletes.set(
      key,
      setTimeout(() => {
        pendingDeletes.delete(key)
        deletingHere(task.id)
        void invokerFor(host)('tasks.delete', task.id, true).catch((error: unknown) => {
          hide(key, false)
          notifyError(errorText(error), t('Delete'))
        })
      }, TOAST_MS.info),
    )
  }

  const reason = (row: ArchivedRow, task: Task) =>
    [
      threadProjectName(sourceOf(row.host)?.projects ?? [], task.projectId),
      many ? hostName(row.host) : undefined,
      archivedByText(task.archivedBy, titleOf(row.host)),
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="[[data-slot='dialog-content']&]:max-w-[none] [[data-slot='dialog-content']&]:p-0 [[data-slot='dialog-content']&]:gap-0 flex h-[min(720px,_calc(100vh_-_96px))] w-[min(760px,_calc(100vw_-_48px))] flex-col overflow-hidden bg-surface"
        aria-describedby={undefined}
      >
        <div className="flex h-11 flex-none items-center gap-2 border-b border-(--line) px-5">
          <Archive size={16} className="text-muted-foreground" />
          <DialogTitle className="text-control font-semibold">{t('Archived')}</DialogTitle>
          <span className="truncate text-caption text-muted-foreground">{t('Chats and threads you archived')}</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2" role="list" aria-label={t('Archived')}>
          {load.state === 'first-load' ? (
            <ContentSkeleton rows={6} label={t('Loading archived chats and threads')} />
          ) : load.state === 'ready' ? (
            <>
              {rows.map((row) => (
                <div
                  key={archivedRowKey(row.host, row.task.id)}
                  role="listitem"
                  className="group flex items-center gap-1"
                >
                  <Row
                    className="flex-1"
                    lines={2}
                    lead={<Archive size={14} />}
                    title={row.task.title}
                    reason={reason(row, row.task)}
                    meta={timeAgo(row.task.archivedAt ?? row.task.lastActiveAt)}
                    onClick={() => open(row)}
                  />
                  <Button size="sm" variant="ghost" onClick={() => unarchive(row)}>
                    <ArchiveRestore size={14} />
                    {t('Unarchive')}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('Delete')}
                    title={t('Delete')}
                    onClick={() => remove(row)}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
              {moreArchived(archives) && (
                <div className="flex justify-center p-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={loading > 0}
                    onClick={() =>
                      void read(
                        Object.entries(archives)
                          .filter(([host, archive]) => archive.remaining > 0 && connected.includes(host))
                          .map(([host]) => host),
                        false,
                      )
                    }
                  >
                    {t('Show more')}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p role="status" className="m-auto p-6 text-center text-control text-muted-foreground">
              {load.state === 'offline'
                ? t('Archived chats and threads show once a host is connected.')
                : load.state === 'error'
                  ? t('Archived chats and threads could not be read.')
                  : t('Nothing archived. Archiving a chat or thread takes it out of every list; it waits here.')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
