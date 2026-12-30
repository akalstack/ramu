import { hostAway } from '@ramu/shared/chat/waitingSend'
import { deletingHere } from '../navigation/findThread'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Archive, ArchiveRestore, Trash2 } from '@/icons'
import { Dialog, DialogContent, DialogTitle } from '@/components/dialog'
import {
  createDeletionTracker,
  deletionLines,
  deletionNotes,
  deletionTitle,
  planArchivedDeletion,
  type DeletionPlan,
} from '@ramu/shared/archivedDeletion'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { RowMark } from '@/components/project-mark'
import { LoadingLine } from '@/components/loading-line'
import { notify } from '@/components/app-toaster'
import { ARCHIVED_PAGE } from '@ramu/shared/archivedThreads'
import { showsHost } from '@ramu/shared/chat/threadRowFact'
import type { Task } from '@ramu/shared/types'
import { t, useLanguage } from '../i18n'
import { Dialog as ConfirmDialog, timeAgo } from '../Menu'
import { invokerFor } from '../ipc'
import { ownHostId } from '../hosts'
import { useLoadState } from '../lib/useLoadState'
import { errorText, isOfflineError } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { confirmArchive, offerRoutines } from '../chat/ThreadRoutinesDialog'
import { TOAST_MS } from '../chat/notificationCenter'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { openThread } from '../navigation/openThread'
import { ramuHosts } from '../navigation/hostGroups'
import { threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'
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

const deletions = createDeletionTracker()
let pageOpen = false
const invokeOn = (host: string, method: string, ...args: unknown[]) =>
  (invokerFor(host) as (method: string, ...args: unknown[]) => Promise<unknown>)(method, ...args)

/**
 * Every paired host's archived chats and threads in one list, newest first, read a page at a time: each with its
 * project, host and who archived it, and Unarchive and Delete, both with Undo. Opening a row opens it read-only. **Delete
 * all** deletes the rest after a confirmation, with no Undo.
 */
export function ArchivedThreadsDialog({ onClose }: { onClose: () => void }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: shownHost } = useHost()
  const { select } = useHostSelection()
  const computers = useComputers()?.computers ?? []
  const own = ownHostId()
  const hosts = ramuHosts(computers, own)
  const many = showsHost(hosts.length)
  const sources = useHostThreads(hosts)
  const [archives, setArchives] = useState<Record<string, HostArchive>>({})
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [loading, setLoading] = useState(0)
  // Hosts whose next page could not be read, which the others' rows do not wait for.
  const [unread, setUnread] = useState<readonly string[]>([])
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
      setUnread(pages.flatMap((page) => (page.archive ? [] : [page.host])))
      const error = pages.find((page) => page.error)?.error
      setFailed(error === undefined ? null : { offline: isOfflineError(error) })
    } finally {
      setLoading((count) => count - 1)
    }
  }, [])
  useEffect(() => {
    void read(connectedKey ? connectedKey.split(',') : [], true)
  }, [connectedKey, read])

  const run = useSyncExternalStore(deletions.subscribe, deletions.get)
  const [plan, setPlan] = useState<DeletionPlan | null>(null)
  const [planning, setPlanning] = useState(false)
  useEffect(() => {
    for (const host of hosts)
      if (host.status === 'connected') void deletions.attach({ id: host.id, name: host.name }, invokeOn)
    // Only when the hosts that answer change, not on each render of their list.
  }, [connectedKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // A finished run's threads are gone: read the list again. Its result has been seen once the page closes.
  const running = !!run?.running
  const wasRunning = useRef(running)
  useEffect(() => {
    if (wasRunning.current && !running) void read(connectedKey ? connectedKey.split(',') : [], true)
    wasRunning.current = running
  }, [running, connectedKey, read])
  useEffect(() => {
    pageOpen = true
    return () => {
      pageOpen = false
      deletions.clear()
    }
  }, [])

  const confirmDeleteAll = async () => {
    setPlanning(true)
    try {
      setPlan(
        await planArchivedDeletion(
          hosts.map((host) => ({
            id: host.id,
            name: host.name,
            state: host.status === 'connected' ? 'online' : hostAway(host.status) ? 'offline' : 'unread',
          })),
          invokeOn,
          (host, taskId) => pendingDeletes.has(archivedRowKey(host, taskId)),
        ),
      )
    } finally {
      setPlanning(false)
    }
  }
  const deleteAll = (confirmed: DeletionPlan) => {
    setPlan(null)
    if (!confirmed.total) return
    for (const host of confirmed.hosts) if (host.id === own) for (const ref of host.refs) deletingHere(ref.id)
    void deletions.start(confirmed, invokeOn).then(() => {
      // The page was left while it ran: say what happened where the person is now.
      const done = deletions.get()
      if (!pageOpen && done) notify.add({ timeout: TOAST_MS.info, title: deletionLines(done, t).join(' ') })
    })
  }

  const rows = archivedRows(
    archives,
    hidden,
    (host) => !unread.includes(host) && hosts.some((entry) => entry.id === host && entry.status === 'connected'),
  )
  const connecting = hosts.some((host) => host.status === 'connecting')
  const load = useLoadState({
    hasData: rows.length > 0,
    loading: loading > 0 || (!connected.length && connecting),
    offline: (!connected.length && !connecting) || failed?.offline === true,
    error: !!failed,
  })
  const sourceOf = (host: string) => sources.find((source) => source.host === host)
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
    if (host === shownHost) openThread(ws, task.id)
    else select(host, { kind: 'task', taskId: task.id })
  }

  const unarchive = ({ host, task }: ArchivedRow) => {
    const key = archivedRowKey(host, task.id)
    const invoke = invokerFor(host)
    hide(key, true)
    const thread = { call: invoke, taskId: task.id }
    const again = async () => {
      const archiving = await confirmArchive([thread])
      if (!archiving) return
      // Kept as whoever archived it, unless archiving it again pauses what the person has just resumed.
      if (archiving.pauses || !task.archivedBy) await archiving.archive(thread)
      else await invoke('tasks.archive', task.id, true, task.archivedBy)
      hide(key, false)
    }
    void invoke('tasks.archive', task.id, false).then(
      () => {
        notify.add({
          timeout: TOAST_MS.info,
          title: t('Unarchived'),
          actionProps: {
            children: t('Undo'),
            onClick: () => void again().catch((error: unknown) => notifyError(errorText(error))),
          },
        })
        offerRoutines([thread])
      },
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
      archivedByText(task.archivedBy),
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
          <DialogTitle className="m-0! pr-0 text-control! font-semibold">{t('Archived')}</DialogTitle>
          <span className="truncate text-caption text-muted-foreground">{t('Projects and threads you archived')}</span>
          {(rows.length > 0 || moreArchived(archives)) && (
            <Button
              size="sm"
              variant="ghost"
              className="mr-7 ml-auto flex-none"
              disabled={running || planning || !connected.length}
              onClick={() => void confirmDeleteAll()}
            >
              <Trash2 size={14} />
              {t('Delete all')}
            </Button>
          )}
        </div>
        {run && (
          <div role="status" className="flex-none border-b border-(--line) px-5 py-2 text-caption">
            {deletionLines(run, t).join(' ')}
          </div>
        )}
        {plan && (
          <ConfirmDialog
            title={plan.total ? deletionTitle(plan.total, t) : t('Delete all')}
            confirmLabel={plan.total ? t('Delete all') : t('Close')}
            cancellable={!!plan.total}
            danger={!!plan.total}
            initialFocus={plan.total ? 'cancel' : 'confirm'}
            onConfirm={() => deleteAll(plan)}
            onCancel={() => setPlan(null)}
          >
            {deletionNotes(plan, many, t).map((note) => (
              <p key={note}>{note}</p>
            ))}
          </ConfirmDialog>
        )}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2" role="list" aria-label={t('Archived')}>
          {load.state === 'first-load' ? (
            <LoadingLine label={t('Loading archived projects and threads')} />
          ) : load.state === 'ready' ? (
            <>
              {rows.map((row) => (
                <div
                  key={archivedRowKey(row.host, row.task.id)}
                  role="listitem"
                  className="group row-fill flex items-center gap-1 rounded-(--radius-row) pr-1"
                >
                  <Row
                    className="row-main flex-1"
                    lines={2}
                    lead={
                      <HostProvider hostId={row.host}>
                        <RowMark
                          task={row.task}
                          repository={threadProjectIcon(sourceOf(row.host)?.projects ?? [], row.task.projectId)}
                        />
                      </HostProvider>
                    }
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
                    size="icon-xs"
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
                ? t('Archived projects and threads show once a host is connected.')
                : load.state === 'error'
                  ? t('Archived projects and threads could not be read.')
                  : t('Nothing archived. Archiving a project or thread takes it out of every list; it waits here.')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
