import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, FilePenLine, FolderDown, FolderOpen, MoreHorizontal, Trash2 } from '@/icons'
import { CountBadge } from '@/components/count-badge'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { formatSize } from '@ramu/shared/formatSize'
import { visibleName } from '@ramu/shared/text'
import type { RepositoryBinding } from '@ramu/shared/types'
import {
  SCRATCHPAD_REPO,
  scratchpadRepoId,
  type ScratchpadFile,
  type ScratchpadListing,
} from '@ramu/shared/workspace/scratchpad'
import { t, useLanguage } from '../../i18n'
import { copyText } from '../../ipc'
import { Dialog, Dropdown, Menu, timeAgo, useContextMenu, type MenuEntry } from '../../Menu'
import { notifyError } from '../../chat/Notifications'
import { errorText } from '../../lib/errors'
import { useHostWriteAccess } from '../../composer/useHostWriteAccess'
import { useHost } from '../../workspace/HostProvider'
import { usePaneLive } from '../../lib/paneLive'
import { shareRead } from '../../lib/shareValues'
import { useWorkspace } from '../../workspace/workspace'
import { useListPicked } from '../../lib/listDetail'
import { isWorkspaceCtx } from '../../workspace/workspaceModel'
import { ipcQueryKeyOn } from '../../dataQueries'
import { queryInvokerFor } from '../../git/hostQuery'
import { FileRowLabel } from '../FileRow'
import { COLUMN_SCROLL, ICON_BUTTON_CLASS, TREE_CHILDREN_CLASS } from './constants'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { SectionFrame } from '@/components/stacked-sections'
import { GrowingRows } from '@/components/growing-rows'

/** How often the scratchpad is read again while its agent may be writing there; nothing watches it for changes. */
const REFRESH_MS = 6000

type Pending =
  | { kind: 'delete'; file: ScratchpadFile }
  | { kind: 'clear' }
  | { kind: 'move'; file: ScratchpadFile; repoId: string; target: string }

/**
 * The thread's scratchpad: what its agent made along the way (scripts, logs, drafts), kept out of the project. It
 * lists here, or nothing for a host from before scratchpads or a context that is no thread.
 */
export function useScratchpad(taskId: string) {
  const host = useHost()
  const live = usePaneLive()
  // A project's own Files belong to no thread.
  const has = !isWorkspaceCtx(taskId)
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'scratchpad.list', taskId),
    queryFn: () => queryInvokerFor(host.id)('scratchpad.list', taskId),
    enabled: has,
    retry: false,
    refetchInterval: live ? REFRESH_MS : false,
    structuralSharing: shareRead,
  })
  const refresh = () => {
    if (has) void query.refetch()
  }
  useEffect(() => {
    window.addEventListener('ramu:refresh-explorer', refresh)
    return () => window.removeEventListener('ramu:refresh-explorer', refresh)
  })
  return { listing: query.data, refresh }
}

/** The scratchpad's section once the host has listed it; a stacked section of the Files tree. */
export function ScratchpadSection({
  taskId,
  bindings,
  listing,
  refresh,
}: {
  taskId: string
  bindings: RepositoryBinding[]
  listing: ScratchpadListing
  refresh: () => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const [target, setTarget] = useState<ScratchpadFile | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const targetInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (pending?.kind === 'move') targetInput.current?.select()
  }, [pending?.kind])

  const folders = bindings.filter((binding) => binding.setupState === 'ready')
  const absolute = (file: ScratchpadFile | null) => (file ? `${listing.path}/${file.path}` : listing.path)
  const fail = (reason: unknown) => notifyError(errorText(reason), 'Files')
  const listPicked = useListPicked()
  const openFile = (file: ScratchpadFile, preview: boolean) => {
    // The thread's checkout may share its file tabs with other threads, so the tab names whose scratchpad it shows.
    ws.openView(taskId, { kind: 'file', repoId: scratchpadRepoId(taskId), path: file.path, preview })
    listPicked()
  }
  const reveal = (file: ScratchpadFile | null) =>
    void host.invoke('files.reveal', taskId, SCRATCHPAD_REPO, file?.path ?? '').catch(fail)
  const askMove = (file: ScratchpadFile) =>
    folders[0] && setPending({ kind: 'move', file, repoId: folders[0].repoId, target: file.path })
  const run = async () => {
    if (!pending || !canWrite()) return
    setBusy(true)
    setError(null)
    try {
      if (pending.kind === 'delete') await host.invoke('scratchpad.delete', taskId, pending.file.path)
      else if (pending.kind === 'clear') await host.invoke('scratchpad.clear', taskId)
      else {
        const landed = await host.invoke(
          'scratchpad.moveToProject',
          taskId,
          pending.file.path,
          pending.repoId,
          pending.target.trim(),
        )
        ws.openView(taskId, { kind: 'file', repoId: pending.repoId, path: landed, preview: false })
        window.dispatchEvent(new Event('ramu:refresh-explorer'))
      }
      setPending(null)
      refresh()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  const fileItems = (file: ScratchpadFile): MenuEntry[] => [
    { key: 'open', label: t('Open'), onSelect: () => openFile(file, false) },
    {
      key: 'copy-path',
      label: (
        <>
          <Copy size={14} />
          {t('Copy path')}
        </>
      ),
      onSelect: () => void copyText(absolute(file)).catch(fail),
    },
    // Finder shows only this computer's disk.
    ...(host.isLocal
      ? [
          {
            key: 'reveal',
            label: (
              <>
                <FolderOpen size={14} />
                {t('Reveal in Finder')}
              </>
            ),
            onSelect: () => reveal(file),
          },
        ]
      : []),
    { key: 'separator', separator: true },
    {
      key: 'move',
      disabled: viewOnly || !folders.length,
      label: (
        <>
          <FolderDown size={14} />
          {t('Move to repository…')}
        </>
      ),
      onSelect: () => askMove(file),
    },
    {
      key: 'delete',
      danger: true,
      disabled: viewOnly,
      label: (
        <>
          <Trash2 size={14} />
          {t('Delete file')}
        </>
      ),
      onSelect: () => setPending({ kind: 'delete', file }),
    },
  ]
  const folderItems: MenuEntry[] = [
    {
      key: 'copy-path',
      label: (
        <>
          <Copy size={14} />
          {t('Copy path')}
        </>
      ),
      onSelect: () => void copyText(listing.path).catch(fail),
    },
    ...(host.isLocal && listing.exists
      ? [
          {
            key: 'reveal',
            label: (
              <>
                <FolderOpen size={14} />
                {t('Reveal in Finder')}
              </>
            ),
            onSelect: () => reveal(null),
          },
        ]
      : []),
    { key: 'separator', separator: true },
    {
      key: 'clear',
      danger: true,
      disabled: viewOnly || !listing.count,
      label: (
        <>
          <Trash2 size={14} />
          {t('Clear scratchpad')}
        </>
      ),
      onSelect: () => setPending({ kind: 'clear' }),
    },
  ]
  const context = useContextMenu('Scratchpad actions', target ? fileItems(target) : folderItems)
  const used = listing.capBytes
    ? t('{0} of {1}', { 0: formatSize(listing.bytes), 1: formatSize(listing.capBytes) })
    : formatSize(listing.bytes)

  return (
    <SectionFrame
      label={t('Scratchpad')}
      icon={<FilePenLine size={14} className="flex-none text-muted-foreground" />}
      title={`${t('Scripts, logs and drafts the agent keeps outside the repository')}\n${used}`}
      onContextMenu={(event) => {
        setTarget(null)
        context.onContextMenu(event)
      }}
      meta={
        <>
          <CountBadge
            count={listing.count}
            need={listing.full}
            showZero
            aria-label={listing.count === 1 ? t('1 file') : t('{0} files', { 0: listing.count })}
          />
          {listing.count > 0 && (
            <span
              className={`small text-caption min-w-0 overflow-hidden text-ellipsis ${listing.full ? 'text-need' : 'muted text-muted-foreground'}`}
            >
              {formatSize(listing.bytes)}
            </span>
          )}
        </>
      }
      actions={
        <Menu
          label={t('Scratchpad actions')}
          icon={<MoreHorizontal size={14} />}
          className={ICON_BUTTON_CLASS}
          align="end"
          items={folderItems}
        />
      }
    >
      {context.menu}
      {
        <OverlayScrollArea className={`min-h-0 flex-1 ${COLUMN_SCROLL}`} contentClassName="px-2 pb-1">
          <div className={TREE_CHILDREN_CLASS} style={{ '--tree-guide-left': '14px' } as CSSProperties}>
            {listing.full && (
              <p className="text-caption text-need py-1 pl-5 pr-2 leading-[1.45]" role="status">
                {t('The scratchpad is full ({0}). Its agent is told to clear room; delete files here to make some.', {
                  0: used,
                })}
              </p>
            )}
            {listing.files.length === 0 ? (
              <p className="muted text-muted-foreground text-caption py-1 pl-5 pr-2 leading-[1.45]">
                {t('Empty. The agent puts helper scripts, logs, downloads and drafts here instead of the repository.')}
              </p>
            ) : (
              <GrowingRows items={listing.files} itemKey={(file) => file.path}>
                {(file) => (
                  <Button
                    variant="tree"
                    data-path={`${SCRATCHPAD_REPO}:${file.path}`}
                    className="tree-row [&:hover:not(:disabled)]:bg-hover [&:hover:not(:disabled)]:[border:none] flex items-center h-7 min-h-7 rounded-(--radius-s) gap-1.5 whitespace-nowrap w-full bg-transparent [border:none] p-[3px_8px_3px_20px] text-left justify-start text-foreground"
                    title={`${file.path}\n${formatSize(file.bytes)} · ${new Date(file.modifiedAt).toLocaleString()}`}
                    onClick={() => openFile(file, true)}
                    onDoubleClick={() => openFile(file, false)}
                    onContextMenu={(event) => {
                      setTarget(file)
                      context.onContextMenu(event)
                    }}
                    onKeyDown={(event) => {
                      setTarget(file)
                      context.onKeyDown(event)
                    }}
                  >
                    <FileRowLabel
                      path={file.path}
                      name={visibleName(file.path.slice(file.path.lastIndexOf('/') + 1))}
                      dir={file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : undefined}
                      gutter={false}
                    />
                    <span className="ml-auto flex-none pl-2 text-micro tabular-nums text-muted-foreground">
                      {formatSize(file.bytes)} · {timeAgo(file.modifiedAt)}
                    </span>
                  </Button>
                )}
              </GrowingRows>
            )}
            {listing.count > listing.files.length && (
              <p className="muted text-muted-foreground text-caption py-1 pl-5">
                {t('Showing the newest {0} of {1} files.', {
                  0: listing.files.length.toLocaleString(),
                  1: listing.count.toLocaleString(),
                })}
              </p>
            )}
          </div>
        </OverlayScrollArea>
      }
      {pending && (
        <Dialog
          title={
            pending.kind === 'move'
              ? t('Move to repository')
              : pending.kind === 'clear'
                ? t('Clear scratchpad?')
                : t('Delete permanently?')
          }
          confirmLabel={pending.kind === 'move' ? t('Move') : pending.kind === 'clear' ? t('Clear') : t('Delete')}
          danger={pending.kind !== 'move'}
          busy={busy}
          confirmDisabled={viewOnly || (pending.kind === 'move' && !pending.target.trim())}
          error={error}
          onCancel={() => {
            setPending(null)
            setError(null)
          }}
          onConfirm={() => void run()}
        >
          {pending.kind === 'clear' ? (
            <p>
              {t('All {0} files in the scratchpad will be deleted permanently. Its folder stays for the agent.', {
                0: listing.count,
              })}
            </p>
          ) : pending.kind === 'delete' ? (
            <>
              <p>{t('This item and its contents will be deleted permanently.')}</p>
              <pre className="confirm-paths max-h-[240px] overflow-auto p-2.5 rounded-(--radius-s) text-caption bg-fill">
                {pending.file.path}
              </pre>
            </>
          ) : (
            <>
              <p>{t('Moves it out of the scratchpad into the thread’s working folder.')}</p>
              {folders.length > 1 && (
                <Dropdown
                  label={t('Folder')}
                  value={pending.repoId}
                  options={folders.map((folder) => ({ value: folder.repoId, label: folder.repoName }))}
                  onChange={(repoId) => setPending({ ...pending, repoId })}
                />
              )}
              <label className="explorer-name-field [&_input]:w-full flex flex-col items-stretch">
                {t('Path in the working folder')}
                <Input
                  ref={targetInput}
                  readOnly={viewOnly}
                  value={pending.target}
                  maxLength={4096}
                  onChange={(event) => setPending({ ...pending, target: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !busy && pending.target.trim()) void run()
                  }}
                />
              </label>
            </>
          )}
        </Dialog>
      )}
    </SectionFrame>
  )
}
